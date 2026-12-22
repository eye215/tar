import postgres from 'postgres'
import type { Db, Q } from './db.ts'

/** 내 컴퓨터의 DB가 아니면 반드시 암호화해서 접속한다. */
export const sslFor = (url: string) => (/^(localhost|127\.0\.0\.1|\[::1\])$/.test(new URL(url).hostname) ? false : 'require' as const)

/** Supabase 풀러(transaction mode)를 고려해 prepared statement를 쓰지 않는다. */
export function openPostgres(url: string, max = 5): Db & { close(): Promise<void> } {
  const sql = postgres(url, { ssl: sslFor(url), prepare: false, max, idle_timeout: 20, connect_timeout: 10, onnotice: () => {} })
  const wrap = (s: any): Q => ({ query: async (text, params = []) => [...(await s.unsafe(text, params as any[]))] as any })
  return { ...wrap(sql), tx: fn => sql.begin(s => fn(wrap(s))) as any, close: () => sql.end() }
}
