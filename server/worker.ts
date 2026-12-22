// Cloudflare Workers 진입점. 정적 파일은 Workers Assets가, /api/* 는 이 코드가 처리한다.
import { createApp } from './app.ts'
import { supabaseAuth } from './auth.ts'
import { openPostgres } from './db-postgres.ts'

type Env = { DATABASE_URL: string; OWNER_EMAIL: string; SESSION_SECRET: string; SUPABASE_URL: string; SUPABASE_ANON_KEY: string; GEMINI_API_KEY?: string; AI_FREE_TIER_CONFIRMED?: string }
const app = createApp(c => (c.env as any).deps)

export default {
  async fetch(req: Request, env: Env, ctx: { waitUntil(p: Promise<unknown>): void }) {
    for (const k of ['DATABASE_URL', 'OWNER_EMAIL', 'SESSION_SECRET', 'SUPABASE_URL', 'SUPABASE_ANON_KEY'] as const)
      if (!env[k]) return Response.json({ code: 'not_configured', message: '서버 설정이 아직 끝나지 않았어요', retryable: false }, { status: 503 })
    const db = openPostgres(env.DATABASE_URL)   // Workers의 소켓은 요청 사이에 공유할 수 없다
    try {
      return await app.fetch(req, { deps: {
        db, ownerEmail: env.OWNER_EMAIL, secret: env.SESSION_SECRET, production: true, authenticate: supabaseAuth(env.SUPABASE_URL, env.SUPABASE_ANON_KEY),
        ai: { geminiKey: env.GEMINI_API_KEY, freeConfirmed: (env.AI_FREE_TIER_CONFIRMED ?? '').split(',').map(s => s.trim()).filter(Boolean) },
        clientIp: () => req.headers.get('cf-connecting-ip') ?? '',
      } } as any)
    } finally { ctx.waitUntil(db.close()) }
  },
}
