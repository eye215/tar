import { PGlite } from '@electric-sql/pglite'
import { mkdirSync, readdirSync, readFileSync } from 'node:fs'
import type { Db, Q } from './db.ts'
import { seedCards } from './seed.ts'

export async function openPglite(dir?: string): Promise<Db & { close(): Promise<void> }> {
  if (dir) mkdirSync(dir, { recursive: true })
  const pg = await PGlite.create(dir)
  const root = new URL('../migrations/', import.meta.url)
  for (const f of readdirSync(root).filter(f => f.endsWith('.sql')).sort()) await pg.exec(readFileSync(new URL(f, root), 'utf8'))
  const wrap = (c: { query: typeof pg.query }): Q => ({ query: async (s, p) => (await c.query(s, p as any[])).rows as any })
  const db = { ...wrap(pg), tx: <T,>(fn: (q: Q) => Promise<T>) => pg.transaction(t => fn(wrap(t as any))) as Promise<T>, close: () => pg.close() }
  await seedCards(db)
  return db
}
