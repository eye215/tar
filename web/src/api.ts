import { QueryClient } from '@tanstack/react-query'

export class ApiError extends Error {
  status: number; code: string; retryable: boolean
  constructor(status: number, code: string, message: string, retryable: boolean) { super(message); this.status = status; this.code = code; this.retryable = retryable }
}
export const qc = new QueryClient({ defaultOptions: { queries: { retry: (n, e) => n < 1 && !(e instanceof ApiError && !e.retryable), refetchOnWindowFocus: false, networkMode: 'always' }, mutations: { networkMode: 'always' } } })
export const newKey = () => crypto.randomUUID()

type Opts = { key?: string; signal?: AbortSignal; wait?: number }
/** 지금 오가는 요청 수. 요청 중에는 새 버전으로 바꾸지 않는다 */
export const flying = { n: 0 }
export async function api<T = any>(method: string, path: string, body?: unknown, o: Opts = {}): Promise<T> {
  flying.n++
  try { return await send<T>(method, path, body, o) } finally { flying.n-- }
}
async function send<T>(method: string, path: string, body: unknown, o: Opts): Promise<T> {
  for (let i = 0; ; i++) {
    let res: Response
    try {
      res = await fetch('/api' + path, {
        method, signal: o.signal, credentials: 'same-origin',
        headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...(o.key ? { 'idempotency-key': o.key } : {}) },
        body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
      })
    } catch (e) {
      if (o.signal?.aborted) throw new ApiError(0, 'aborted', '요청을 중단했어요', true)
      throw new ApiError(0, 'offline', navigator.onLine ? '서버에 연결하지 못했어요. 잠시 뒤에 다시 시도해 주세요' : '인터넷이 끊겼어요. 연결되면 다시 시도해 주세요', true)
    }
    const json = await res.json().catch(() => null)
    if (res.ok) return json as T
    if (json?.code === 'in_progress' && i < (o.wait ?? 15)) { await new Promise(r => setTimeout(r, 1000)); continue }
    if (res.status === 401 && path !== '/auth/login') qc.setQueryData(['me'], null)
    throw new ApiError(res.status, json?.code ?? 'http', json?.message ?? '잠시 문제가 생겼어요. 다시 시도해 주세요', json?.retryable ?? true)
  }
}
/** 오래 걸리는 요청. 화면을 떠났다 와서 연결이 끊겨도 같은 키로 이어서 받는다. */
export async function patient<T = any>(path: string, body: unknown, o: { key: string; signal?: AbortSignal; max?: number }): Promise<T> {
  // 아무리 늦어도 정해 둔 시간 안에는 끝낸다. 끝없이 기다리게 두지 않는다
  const max = o.max ?? 75, timer = new AbortController(), limit = timer.signal, signal = limit, clock = setTimeout(() => timer.abort(), max * 1000)   // 옛 아이폰에는 AbortSignal.any와 timeout이 없다
  o.signal?.addEventListener('abort', () => timer.abort(), { once: true })
  const mineAborted = () => !!o.signal?.aborted
  const late = () => new ApiError(0, 'timeout', `${max}초를 기다렸지만 답이 오지 않았어요. 다시 보내 주세요`, true)
  try { for (let n = 0; ; n++) {
    try { return await api<T>('POST', path, body, { key: o.key, signal, wait: max }) }
    catch (e) {
      if (limit.aborted && !mineAborted()) throw late()
      if (e instanceof ApiError && e.code === 'in_progress') throw late()
      if (!(e instanceof ApiError) || e.code !== 'offline' || n >= 2) throw e
      if (document.visibilityState !== 'visible') await new Promise<void>(r => document.addEventListener('visibilitychange', function f() { if (document.visibilityState === 'visible') { document.removeEventListener('visibilitychange', f); r() } }))
      await new Promise(r => setTimeout(r, 1500))
    }
  } } finally { clearTimeout(clock) }
}
type Piece = { t: 'reset'; model: string } | { t: 'd'; s: string }
/** 답이 쓰이는 대로 한 조각씩 받는다. 끝까지 받으면 돌아오고, 실패하면 이유를 던진다. */
export async function stream(path: string, body: unknown, signal: AbortSignal, on: (e: Piece) => void): Promise<void> {
  flying.n++
  try { await read(path, body, signal, on) } finally { flying.n-- }
}
async function read(path: string, body: unknown, signal: AbortSignal, on: (e: Piece) => void): Promise<void> {
  const lost = () => new ApiError(0, signal.aborted ? 'aborted' : 'offline', signal.aborted ? '요청을 중단했어요' : '연결이 끊겼어요. 잠시 뒤에 다시 열어 보면 해석이 와 있을 수 있어요', true)
  let res: Response
  try { res = await fetch('/api' + path, { method: 'POST', signal, credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }) } catch { throw lost() }
  if (!res.ok || !res.body) {
    const j = await res.json().catch(() => null)
    if (res.status === 401) qc.setQueryData(['me'], null)
    throw new ApiError(res.status, j?.code ?? 'http', j?.message ?? '잠시 문제가 생겼어요. 다시 시도해 주세요', j?.retryable ?? true)
  }
  const rd = res.body.getReader(), dec = new TextDecoder(); let buf = '', ended = false
  try {
    for (;;) {
      const { done, value } = await rd.read(); if (done) break
      buf += dec.decode(value, { stream: true })
      for (let i; (i = buf.indexOf('\n')) >= 0;) {
        const line = buf.slice(0, i); buf = buf.slice(i + 1); if (!line) continue
        const e = JSON.parse(line)
        if (e.t === 'done') ended = true; else if (e.t === 'error') throw new ApiError(503, e.code, e.message, true); else on(e)
      }
    }
  } catch (e) { throw e instanceof ApiError ? e : lost() }
  if (!ended) throw lost()
}
/** 쓰다 만 JSON에서 지금까지 읽을 수 있는 부분만 꺼낸다 */
export function partial(text: string): any {
  const a = text.indexOf('{'); if (a < 0) return null
  const s = text.slice(a), cuts: [number, string][] = []; let stack = '', str = false, esc = false
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]
    if (str) { if (esc) esc = false; else if (ch === '\\') esc = true; else if (ch === '"') str = false; continue }
    if (ch === '"') str = true
    else if (ch === '{' || ch === '[') { stack = (ch === '{' ? '}' : ']') + stack; cuts.push([i + 1, stack]) }
    else if (ch === '}' || ch === ']') stack = stack.slice(1)
    else if (ch === ',') cuts.push([i, stack])
  }
  for (const t of [(str ? (esc ? s.slice(0, -1) : s) + '"' : s) + stack, ...cuts.slice(-6).reverse().map(([i, st]) => s.slice(0, i) + st)]) try { return JSON.parse(t) } catch { /* 더 앞에서 끊어 본다 */ }
  return null
}
/** 보내 둔 요청을 기억해 두는 곳. 화면을 나갔다 와도 같은 요청을 이어 받는다. */
export const kept = {
  get<T>(k: string): T | null { try { return JSON.parse(sessionStorage.getItem(k)!) } catch { return null } },
  set(k: string, v: unknown) { sessionStorage.setItem(k, JSON.stringify(v)) }, drop(k: string) { sessionStorage.removeItem(k) },
}
export const get = <T = any,>(path: string) => () => api<T>('GET', path)
export const messageOf = (e: unknown) => (e instanceof Error ? e.message : '잠시 문제가 생겼어요')
export const today = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10) }
export const day = (v: string) => new Date(v).toLocaleDateString('ko-KR', { month: 'long', day: 'numeric', ...(new Date(v).getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) })
