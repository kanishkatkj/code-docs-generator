import { graphlib, layout } from '@dagrejs/dagre';
import type { Diagram } from '../../server/src/documents/diagram.ts';

export const HEIGHT = 58;
const ROUND = 14;

export interface Point {
  x: number;
  y: number;
}

/** Places the boxes in rows, with what is used below what uses it, and finds a way for each arrow. */
export function place({ boxes, arrows: all }: Diagram) {
  const arrows = all.filter((a) => !a.hidden);
  // The steps of a request are kept close together, in a line that is as straight as possible.
  const ordered = arrows.some((a) => a.next);
  const graph = new graphlib.Graph();
  graph.setGraph({ rankdir: 'TB', nodesep: 26, ranksep: ordered ? 36 : 60, marginx: 4, marginy: 4 });
  graph.setDefaultEdgeLabel(() => ({}));
  boxes.forEach((b, i) => graph.setNode(String(i), { width: Math.max(110, Math.max(b.name.length * 9.8, b.detail.length * 8) + 32), height: HEIGHT }));
  for (const a of arrows) graph.setEdge(String(a.from), String(a.to), { weight: a.next ? 20 : 1, ...(a.count > 1 && { width: 30, height: 20, labelpos: 'c' }) });
  layout(graph);
  const { width = 0, height = 0 } = graph.graph();
  const nodes = boxes.map((b, i) => ({ ...b, ...(graph.node(String(i)) as Point & { width: number }) }));
  const rows = new Set(nodes.map((n) => Math.round(n.y)));

  const edges = arrows.map((a) => {
    const edge = graph.edge(String(a.from), String(a.to)) as { points: Point[]; x?: number; y?: number };
    const [from, to] = [nodes[a.from], nodes[a.to]];
    const down = from.y < to.y;
    // Between boxes of a row the line goes straight, so that it can't run behind one of them.
    const middle = edge.points.slice(1, -1).flatMap((p) => {
      if (!rows.has(Math.round(p.y))) return [p];
      const [above, below] = [{ x: p.x, y: p.y - HEIGHT / 2 }, { x: p.x, y: p.y + HEIGHT / 2 }];
      return down ? [above, below] : [below, above];
    });
    const side = (box: Point & { width: number }, next: Point, y: number) => {
      const most = box.width / 2 - 16;
      return { x: box.x + Math.max(-most, Math.min(most, (next.x - box.x) / 4)), y };
    };
    const points = [
      side(from, middle[0] ?? to, from.y + (down ? HEIGHT : -HEIGHT) / 2), ...middle,
      side(to, middle.at(-1) ?? from, to.y - (down ? HEIGHT : -HEIGHT) / 2),
    ];
    return { ...a, x: edge.x, y: edge.y, points, path: line(points) };
  });
  // Lines can go further to the side than the boxes do.
  const sides = edges.flatMap((e) => e.points.map((p) => p.x));
  const left = Math.min(0, ...sides.map((x) => x - 4));
  return { left, width: Math.max(width, ...sides.map((x) => x + 4)) - left, height, nodes, edges };
}

/** A line through all points, with small round corners. */
function line(points: Point[]): string {
  const towards = (a: Point, b: Point) => {
    const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const part = Math.min(ROUND, length / 2) / length;
    return `${a.x + (b.x - a.x) * part},${a.y + (b.y - a.y) * part}`;
  };
  const corners = points.slice(1, -1).map((p, i) => `L${towards(p, points[i])}Q${p.x},${p.y} ${towards(p, points[i + 2])}`);
  return `M${points[0].x},${points[0].y}${corners.join('')}L${points.at(-1)!.x},${points.at(-1)!.y}`;
}
