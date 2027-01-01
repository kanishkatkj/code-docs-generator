import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Diagram } from '../../server/src/documents/diagram.ts';
import { HEIGHT, place, type Point } from '../src/layout.ts';

/** If a line touches the inside of a box. */
function crosses(a: Point, b: Point, box: Point & { width: number }): boolean {
  for (let i = 0; i <= 200; i++) {
    const [x, y] = [a.x + ((b.x - a.x) * i) / 200, a.y + ((b.y - a.y) * i) / 200];
    if (Math.abs(x - box.x) < box.width / 2 - 1 && Math.abs(y - box.y) < HEIGHT / 2 - 1) return true;
  }
  return false;
}

test('no arrow runs through or behind a box, also with loops', () => {
  let seed = 7;
  const random = (n: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
  for (let round = 0; round < 60; round++) {
    const size = 3 + random(18);
    const boxes = Array.from({ length: size }, (_, i) => ({ name: 'n'.repeat(1 + random(20)) + i, detail: 'x' }));
    const pairs = new Map<string, [number, number]>();
    for (let i = 0; i < size * 1.5; i++) {
      const [from, to] = [random(size), random(size)];
      if (from !== to) pairs.set(`${from} ${to}`, [from, to]);
    }
    const diagram: Diagram = { boxes, arrows: [...pairs.values()].map(([from, to]) => ({ from, to, count: 1 + random(3), next: round % 2 === 1 && to === from + 1 })) };
    const { left, width, nodes, edges } = place(diagram);
    assert.equal(edges.length, diagram.arrows.length);
    for (const e of edges) {
      assert.ok(!e.path.includes('NaN'));
      assert.ok(e.points.every((p) => p.x >= left && p.x <= left + width), 'inside the picture');
      for (let i = 1; i < e.points.length; i++) for (const n of nodes) assert.ok(!crosses(e.points[i - 1], e.points[i], n), `round ${round}: ${e.from} > ${e.to} through ${n.name}`);
    }
  }
});
