// 운영 DB 마이그레이션: DATABASE_URL=... npm run migrate
import { readdirSync, readFileSync } from 'node:fs'
import postgres from 'postgres'
import { sslFor } from '../server/db-postgres.ts'

const url = process.env.DATABASE_URL
if (!url) throw new Error('DATABASE_URL 환경변수가 필요합니다')
const sql = postgres(url, { ssl: sslFor(url), prepare: false, max: 1, onnotice: () => {} })
const root = new URL('../supabase/migrations/', import.meta.url)
for (const f of readdirSync(root).filter(f => f.endsWith('.sql')).sort()) {
  await sql.unsafe(readFileSync(new URL(f, root), 'utf8'))
  console.log('적용:', f)
}
await sql.end()
