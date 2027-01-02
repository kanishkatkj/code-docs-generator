import { useId, useLayoutEffect, useMemo, useRef } from 'react';
import type { Diagram } from '../../server/src/documents/diagram.ts';
import { placeLink } from '../../server/src/documents/markdown.ts';
import { HEIGHT, place } from './layout.ts';
import type { Target } from './ProjectPage.tsx';

export function DiagramView({ diagram, title, open }: { diagram: Diagram; title: string; open: Target }) {
  const { left, width, height, nodes, edges } = useMemo(() => place(diagram), [diagram]);
  const tip = useId();
  // In a request, the order and what the steps use look different.
  const ordered = diagram.arrows.some((a) => a.next);
  // On a small screen, a request starts at its first step instead of at the left edge.
  const view = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const { current } = view;
    if (current && ordered) current.scrollLeft = ((nodes[0].x - left) / width) * current.scrollWidth - current.clientWidth / 2;
  }, [nodes, left, width, ordered]);
  return (
    <div ref={view} className="scroll diagram" tabIndex={0} role="group" aria-label={title}>
      <svg width={width} height={height} style={{ minWidth: width * 0.75 }} viewBox={`${left} 0 ${width} ${height}`}>
        <defs><marker id={tip} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto"><path d="M0,0L10,5L0,10z" /></marker></defs>
        <g aria-hidden="true">
          {edges.map((e) => <path key={`${e.from} ${e.to}`} className={ordered && !e.next ? 'arrow uses' : 'arrow'} d={e.path} markerEnd={`url(#${tip})`} />)}
          {edges.map((e) => e.count > 1 && e.x !== undefined && e.y !== undefined && <g key={`${e.from} ${e.to}`} className="count"><rect x={e.x - 15} y={e.y - 11} width="30" height="21" rx="5" /><text x={e.x} y={e.y + 5}>{e.count}</text></g>)}
        </g>
        {nodes.map((n, i) => {
          const box = <><rect x={n.x - n.width / 2} y={n.y - HEIGHT / 2} width={n.width} height={HEIGHT} rx="9" /><text x={n.x} y={n.y - 3} className="name">{n.name}</text><text x={n.x} y={n.y + 17}>{n.detail}</text></>;
          const { file, lines } = n;
          if (!file || (typeof open !== 'function' && !('repo' in open))) return <g key={i} className="box">{box}</g>;
          const label = `Open ${lines ? n.name : file}`;
          return typeof open === 'function'
            ? <g key={i} className="box" role="button" tabIndex={0} aria-label={label} onClick={() => open(file, lines)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(file, lines); } }}>{box}</g>
            : <a key={i} className="box" href={placeLink({ file, lines }, open)} target="_blank" rel="noreferrer" aria-label={label}>{box}</a>;
        })}
      </svg>
    </div>
  );
}
