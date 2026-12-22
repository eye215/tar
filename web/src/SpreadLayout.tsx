import type { CSSProperties, ReactNode } from 'react'
import type { Position, Spread } from '../../shared/schema.ts'

/** 배열 좌표대로 놓되, 좁은 화면에서 5열 이상이면 순서대로 흐르게 한다. */
export function SpreadLayout({ spread, children }: { spread: Spread; children: (p: Position, i: number) => ReactNode }) {
  const rank = (k: 'x' | 'y') => { const u = [...new Set(spread.positions.map(p => p[k]))].sort((a, b) => a - b); return (v: number) => u.indexOf(v) + 1 }
  const minX = Math.min(...spread.positions.map(p => p.x)), cols = Math.max(...spread.positions.map(p => p.x)) - minX + 1, y = rank('y')
  const wide = cols > 7, n = spread.positions.length
  const X = rank('x'), width = wide ? new Set(spread.positions.map(p => p.x)).size : cols
  return (
    <ol className={`spread ${width <= 4 ? 'exact' : ''}`} style={{ '--cols': width, '--flow': Math.min(4, n) } as CSSProperties}>
      {spread.positions.map((p, i) => <li key={p.id} className="min-w-0" style={{ '--x': wide ? X(p.x) : p.x - minX + 1, '--y': y(p.y) } as CSSProperties}>{children(p, i)}</li>)}
    </ol>
  )
}
