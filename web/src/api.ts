import { QueryClient } from '@tanstack/react-query'

export class ApiError extends Error {
  status: number; code: string; retryable: boolean
  constructor(status: number, code: string, message: string, retryable: boolean) { super(message); this.status = status; this.code = code; this.retryable = retryable }
}
export const qc = new QueryClient({ defaultOptions: { queries: { retry: (n, e) => n < 1 && !(e instanceof ApiError && !e.retryable), refetchOnWindowFocus: false, networkMode: 'always' }, mutations: { networkMode: 'always' } } })
export const newKey = () => crypto.randomUUID()

type Opts = { key?: string; signal?: AbortSignal; wait?: number }
export async function api<T = any>(method: string, path: string, body?: unknown, o: Opts = {}): Promise<T> {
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
export async function patient<T = any>(path: string, body: unknown, o: { key: string; signal?: AbortSignal }): Promise<T> {
  for (let n = 0; ; n++) {
    try { return await api<T>('POST', path, body, { ...o, wait: 200 }) }
    catch (e) {
      if (!(e instanceof ApiError) || e.code !== 'offline' || n >= 3) throw e
      if (document.visibilityState !== 'visible') await new Promise<void>(r => document.addEventListener('visibilitychange', function f() { if (document.visibilityState === 'visible') { document.removeEventListener('visibilitychange', f); r() } }))
      await new Promise(r => setTimeout(r, 1500))
    }
  }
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
