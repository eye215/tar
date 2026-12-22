// 내 컴퓨터에서 실행하는 서버: 외부 계정 없이 PGlite 파일 DB로 동작한다.
import { serve } from '@hono/node-server'
import { serveStatic } from '@hono/node-server/serve-static'
import { Hono } from 'hono'
import { secureHeaders } from 'hono/secure-headers'
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createApp, type Deps } from './app.ts'
import { openPglite } from './db-pglite.ts'
import { hashPassword, verifyPassword } from './password.ts'

const env = process.env
if (existsSync('.env')) process.loadEnvFile('.env')
const dir = env.DATA_DIR ?? '.data', port = Number(env.PORT ?? 8787), prod = env.NODE_ENV === 'production'
mkdirSync(dir, { recursive: true })

let { OWNER_EMAIL, OWNER_PASSWORD_HASH, SESSION_SECRET } = env
if (!OWNER_EMAIL || !OWNER_PASSWORD_HASH || !SESSION_SECRET) {
  if (prod) throw new Error('OWNER_EMAIL, OWNER_PASSWORD_HASH, SESSION_SECRET 환경변수가 필요합니다 (.env.example 참고)')
  // 개발용 임시 계정. .data 폴더는 git에 올라가지 않는다.
  const file = `${dir}/dev-login.json`
  if (!existsSync(file)) writeFileSync(file, JSON.stringify({ email: 'me@localhost', password: randomBytes(6).toString('hex'), secret: randomBytes(32).toString('hex') }, null, 2), { mode: 0o600 })
  const d = JSON.parse(readFileSync(file, 'utf8'))
  OWNER_EMAIL = d.email; OWNER_PASSWORD_HASH = hashPassword(d.password); SESSION_SECRET = d.secret
  console.log(`개발용 로그인  이메일 ${d.email}  비밀번호 ${d.password}`)
}
const db = await openPglite(`${dir}/pg`)
const deps: Deps = {
  db, ownerEmail: OWNER_EMAIL!, secret: SESSION_SECRET!, production: env.COOKIE_SECURE === '1',
  authenticate: async (email, pw) => verifyPassword(pw, OWNER_PASSWORD_HASH!) ? { id: '00000000-0000-4000-8000-000000000001', email } : null,
  ai: { geminiKey: env.GEMINI_API_KEY || undefined, freeConfirmed: (env.AI_FREE_TIER_CONFIRMED ?? '').split(',').map(s => s.trim()).filter(Boolean) },
  clientIp: c => (c.env as any)?.incoming?.socket?.remoteAddress ?? '',
}
const root = new Hono()
root.route('/', createApp(() => deps) as any)
if (existsSync('dist')) {
  root.use('*', secureHeaders({ contentSecurityPolicy: { defaultSrc: ["'self'"], styleSrc: ["'self'", "'unsafe-inline'"], imgSrc: ["'self'", 'data:'], fontSrc: ["'self'", 'data:'], objectSrc: ["'none'"], baseUri: ["'self'"], frameAncestors: ["'none'"] } }))
  root.use('*', serveStatic({ root: './dist' }))
  root.get('*', serveStatic({ path: './dist/index.html' }))
}
const server = serve({ fetch: root.fetch, port, hostname: env.HOST ?? '127.0.0.1' }, () => console.log(`별냥이 서버 http://localhost:${port}`))
const stop = () => { server.close(); void db.close().then(() => process.exit(0)) }
process.on('SIGINT', stop); process.on('SIGTERM', stop)
