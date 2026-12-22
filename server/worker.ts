// Cloudflare Workers 진입점. 정적 파일은 Workers Assets가, /api/* 는 이 코드가 처리한다.
import { createApp } from './app.ts'
import { supabaseAuth } from './auth.ts'
import { openPostgres, sslFor } from './db-postgres.ts'

// Workers는 사설 인증서를 쓰는 DB(Supabase 포함)에 직접 TLS로 접속하지 못한다. Hyperdrive가 암호화 접속을 대신한다.
type Env = { HYPERDRIVE?: { connectionString: string }; DATABASE_URL?: string; OWNER_EMAIL: string; SESSION_SECRET: string; SUPABASE_URL: string; SUPABASE_ANON_KEY: string; GEMINI_API_KEY?: string; AI_FREE_TIER_CONFIRMED?: string }
const notReady = (message: string) => Response.json({ code: 'not_configured', message, retryable: false }, { status: 503 })
const app = createApp(c => (c.env as any).deps)

export default {
  async fetch(req: Request, env: Env, ctx: { waitUntil(p: Promise<unknown>): void }) {
    for (const k of ['OWNER_EMAIL', 'SESSION_SECRET', 'SUPABASE_URL', 'SUPABASE_ANON_KEY'] as const)
      if (!env[k]?.trim()) return notReady(`서버 설정에 ${k} 값이 없어요`)
    if (!URL.canParse(env.SUPABASE_URL.trim())) return notReady('SUPABASE_URL 값이 https:// 로 시작하는 주소가 아니에요')
    const local = env.DATABASE_URL && !sslFor(env.DATABASE_URL) ? env.DATABASE_URL : undefined
    if (!env.HYPERDRIVE && !local) return notReady('데이터베이스 연결(Hyperdrive) 설정이 아직 끝나지 않았어요')
    const db = env.HYPERDRIVE ? openPostgres(env.HYPERDRIVE.connectionString, { hyperdrive: true }) : openPostgres(local!)   // Workers의 소켓은 요청 사이에 공유할 수 없다
    try {
      return await app.fetch(req, { deps: {
        db, ownerEmail: env.OWNER_EMAIL.trim(), secret: env.SESSION_SECRET, production: true, authenticate: supabaseAuth(env.SUPABASE_URL.trim(), env.SUPABASE_ANON_KEY.trim()),
        ai: { geminiKey: env.GEMINI_API_KEY, freeConfirmed: (env.AI_FREE_TIER_CONFIRMED ?? '').split(',').map(s => s.trim()).filter(Boolean) },
        clientIp: () => req.headers.get('cf-connecting-ip') ?? '',
      } } as any)
    } finally { ctx.waitUntil(db.close()) }
  },
}
