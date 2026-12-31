import { graphlib, layout } from '@dagrejs/dagre';
import { useId, useMemo } from 'react';
import type { Diagram } from '../../server/src/documents/diagram.ts';
import type { Open } from './ProjectPage.tsx';

const HEIGHT = 58;

/** Places the boxes in rows, with what is used below what uses it. */
function place({ boxes, arrows: all }: Diagram) {
  const arrows = all.filter((a) => !a.hidden);
  const graph = new graphlib.Graph();
  graph.setGraph({ rankdir: 'TB', nodesep: 26, ranksep: 54, marginx: 4, marginy: 4 });
  graph.setDefaultEdgeLabel(() => ({}));
  boxes.forEach((b, i) => graph.setNode(String(i), { width: Math.max(110, Math.max(b.name.length * 9.8, b.detail.length * 8) + 32), height: HEIGHT }));
  for (const a of arrows) graph.setEdge(String(a.from), String(a.to), a.count > 1 ? { width: 30, height: 20, labelpos: 'c' } : {});
  layout(graph);
  const { width = 0, height = 0 } = graph.graph();
  return {
    width, height,
    nodes: boxes.map((b, i) => ({ ...b, ...graph.node(String(i)) })),
    edges: arrows.map((a) => ({ ...a, ...(graph.edge(String(a.from), String(a.to)) as { points: { x: number; y: number }[]; x?: number; y?: number }) })),
  };
}

/** A line through all points, rounded at each bend. */
function curve(points: { x: number; y: number }[]): string {
  const [first, ...rest] = points;
  const last = rest.at(-1)!;
  const bends = rest.slice(0, -1).map((p, i) => {
    const next = rest[i + 1];
    const end = next === last ? last : { x: (p.x + next.x) / 2, y: (p.y + next.y) / 2 };
    return `Q${p.x},${p.y} ${end.x},${end.y}`;
  });
  return `M${first.x},${first.y}${bends.join('') || `L${last.x},${last.y}`}`;
}

export function DiagramView({ diagram, title, open }: { diagram: Diagram; title: string; open: Open }) {
  const { width, height, nodes, edges } = useMemo(() => place(diagram), [diagram]);
  const tip = useId();
  return (
    <div className="scroll diagram" tabIndex={0} role="group" aria-label={title}>
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`}>
        <defs><marker id={tip} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto"><path d="M0,0L10,5L0,10z" /></marker></defs>
        <g aria-hidden="true">
          {edges.map((e) => <path key={`${e.from} ${e.to}`} className="arrow" d={curve(e.points)} markerEnd={`url(#${tip})`} />)}
          {edges.map((e) => e.count > 1 && e.x !== undefined && e.y !== undefined && <g key={`${e.from} ${e.to}`} className="count"><rect x={e.x - 15} y={e.y - 11} width="30" height="21" rx="5" /><text x={e.x} y={e.y + 5}>{e.count}</text></g>)}
        </g>
        {nodes.map((n, i) => {
          const box = <><rect x={n.x - n.width / 2} y={n.y - HEIGHT / 2} width={n.width} height={HEIGHT} rx="9" /><text x={n.x} y={n.y - 3} className="name">{n.name}</text><text x={n.x} y={n.y + 17}>{n.detail}</text></>;
          const { file } = n;
          return file
            ? <g key={i} className="box" role="button" tabIndex={0} aria-label={`Open ${file}`} onClick={() => open(file)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(file); } }}>{box}</g>
            : <g key={i} className="box">{box}</g>;
        })}
      </svg>
    </div>
  );
}
