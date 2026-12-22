import postgres from 'postgres'
import type { Db, Q } from './db.ts'

/** 내 컴퓨터의 DB가 아니면 반드시 암호화해서 접속한다. */
export const sslFor = (url: string) => (/^(localhost|127\.0\.0\.1|\[::1\])$/.test(new URL(url).hostname) ? false : 'require' as const)

/** Hyperdrive는 조회 결과를 1분쯤 캐시한다. 설정에서 끄는 것이 원칙이고, 깜빡했을 때를 위해 캐시하지 않는 함수 이름을 붙여 둔다. */
const FRESH = '/* NOW() */ '

/** Supabase 풀러(transaction mode)를 고려해 prepared statement와 묶음 전송을 쓰지 않는다. 일부 버전은 묶음 전송에 답하지 않고 멈춘다.
 *  Hyperdrive는 반대로 prepared statement를 켜야 한다. 끄면 간헐적으로 멈춘다. */
export function openPostgres(url: string, { max = 5, hyperdrive = false } = {}): Db & { close(): Promise<void> } {
  const sql = postgres(url, { ssl: hyperdrive ? false : sslFor(url), fetch_types: false, prepare: hyperdrive, max_pipeline: 1, query_timeout: 10, max, idle_timeout: 20, connect_timeout: 10, onnotice: () => {} })
  const wrap = (s: any): Q => ({ query: async (text, params = []) => [...(await s.unsafe(hyperdrive ? FRESH + text : text, params as any[], { prepare: hyperdrive }))] as any })
  return { ...wrap(sql), tx: fn => sql.begin(s => fn(wrap(s))) as any, close: () => sql.end() }
}
