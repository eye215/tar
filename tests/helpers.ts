import { readdirSync, readFileSync } from 'node:fs'
import { createApp, type Deps } from '../server/app.ts'
import type { AiEnv } from '../server/ai.ts'
import { openPglite } from '../server/db-pglite.ts'
import { openPostgres } from '../server/db-postgres.ts'
import type { Db } from '../server/db.ts'

export const OWNER = '00000000-0000-4000-8000-000000000001'
/** 기본은 PGlite. TEST_DATABASE_URL을 주면 실제 Postgres에서 같은 테스트를 돌린다(스키마 초기화 주의). */
export async function openTestDb(): Promise<Db & { close(): Promise<void> }> {
  const url = process.env.TEST_DATABASE_URL
  if (!url) return openPglite()
  const db = openPostgres(url)
  await db.query('drop schema public cascade'); await db.query('create schema public')
  const postgres = (await import('postgres')).default
  const s = postgres(url, { max: 1, onnotice: () => {} })
  const root = new URL('../supabase/migrations/', import.meta.url)
  for (const f of readdirSync(root).sort()) await s.unsafe(readFileSync(new URL(f, root), 'utf8'))
  await s.end()
  return db
}
export async function client(db: Db, over: Partial<Deps> = {}, login = true) {
  const ai: AiEnv = over.ai ?? { keys: {}, freeConfirmed: [] }
  const app = createApp(() => ({ db, ownerEmail: 'me@test.dev', secret: 'test-secret', production: false, authenticate: async (email, pw) => (pw === 'correct' ? { id: OWNER, email } : null), ...over, ai }))
  let cookie = ''
  const raw = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}, signal?: AbortSignal) => {
    const res = await app.request('http://app.test/api' + path, { method, signal, headers: { host: 'app.test', cookie, ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers }, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) })
    const text = await res.text()
    return { status: res.status, text, json: text && !res.headers.get('content-type')?.includes('ndjson') ? JSON.parse(text) : null, headers: res.headers }
  }
  if (login) {
    const r = await raw('POST', '/auth/login', { email: 'me@test.dev', password: 'correct' })
    cookie = r.headers.get('set-cookie')!.split(';')[0]!
  }
  const ok = async (method: string, path: string, body?: unknown) => { const r = await raw(method, path, body); if (r.status !== 200) throw new Error(`${method} ${path} ${r.status} ${r.text}`); return r.json }
  /** 질문부터 공개까지 한 번에 */
  const draw = async (question: string, slots?: number[], conversationId?: string) => {
    const p = await ok('POST', '/plan', { question, conversationId })
    let r = (await ok('POST', '/decks', { readingId: p.readingId })).reading
    r = slots ? await ok('PUT', `/readings/${r.id}/selection`, { slots, version: r.version }) : await ok('POST', `/readings/${r.id}/auto-select`, { version: r.version })
    r = await ok('POST', `/readings/${r.id}/lock`, { version: r.version })
    return ok('POST', `/readings/${r.id}/reveal`, { positionIds: r.spread.positions.map((x: any) => x.id) })
  }
  return { raw, ok, draw, setCookie: (v: string) => { cookie = v } }
}
