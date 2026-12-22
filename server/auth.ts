import { ApiError } from './errors.ts'
const enc = new TextEncoder()
const b64 = (b: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(b as ArrayBuffer))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const unb64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0))
const hmacKey = (secret: string) => crypto.subtle.importKey('raw', enc.encode(`session:${secret}`), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify'])

export type Session = { sub: string; email: string; exp: number }
export async function signSession(s: Session, secret: string) {
  const body = b64(enc.encode(JSON.stringify(s)))
  return `${body}.${b64(await crypto.subtle.sign('HMAC', await hmacKey(secret), enc.encode(body)))}`
}
export async function readSession(token: string | undefined, secret: string): Promise<Session | null> {
  const [body, sig] = token?.split('.') ?? []
  if (!body || !sig) return null
  try {
    if (!(await crypto.subtle.verify('HMAC', await hmacKey(secret), unb64(sig), enc.encode(body)))) return null
    const s = JSON.parse(new TextDecoder().decode(unb64(body))) as Session
    return s.exp > Date.now() / 1000 ? s : null
  } catch { return null }
}

/** 백업 파일 안의 미공개 덱 순서를 브라우저가 읽지 못하도록 서버 키로 암호화한다. */
const boxKey = async (secret: string) => crypto.subtle.importKey('raw', await crypto.subtle.digest('SHA-256', enc.encode(`backup:${secret}`)), 'AES-GCM', false, ['encrypt', 'decrypt'])
export async function seal(text: string, secret: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  return `${b64(iv)}.${b64(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await boxKey(secret), enc.encode(text)))}`
}
export async function unseal(box: string, secret: string): Promise<string | null> {
  try {
    const [iv, data] = box.split('.') as [string, string]
    return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) }, await boxKey(secret), unb64(data)))
  } catch { return null }
}

/** 로그인 제공자: 성공하면 사용자 id, 비밀번호가 틀리면 null */
export type Authenticate = (email: string, password: string) => Promise<{ id: string; email: string } | null>
export function supabaseAuth(url: string, anonKey: string): Authenticate {
  return async (email, password) => {
    const res = await fetch(`${new URL(url).origin}/auth/v1/token?grant_type=password`, {
      method: 'POST', headers: { apikey: anonKey, 'content-type': 'application/json' }, body: JSON.stringify({ email, password }), signal: AbortSignal.timeout(10_000),
    })
    if (res.status === 400 || res.status === 422) {
      const e = await res.json().catch(() => null) as { error_code?: string } | null
      if (e?.error_code === 'email_not_confirmed') throw new ApiError(503, 'auth_unavailable', 'Supabase에서 아직 확인되지 않은 계정이에요')
      return null
    }
    if (res.status === 401 || res.status === 403) throw new ApiError(503, 'auth_unavailable', '로그인 서버 키(SUPABASE_ANON_KEY)가 맞지 않아요')
    if (!res.ok) throw new ApiError(503, 'auth_unavailable', '로그인 서버에 연결하지 못했어요', true)
    const { user } = await res.json() as { user: { id: string; email: string } }
    return { id: user.id, email: user.email }
  }
}
