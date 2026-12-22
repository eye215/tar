import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'

export function hashPassword(pw: string) { const salt = randomBytes(16); return `scrypt:${salt.toString('hex')}:${scryptSync(pw, salt, 32).toString('hex')}` }
export function verifyPassword(pw: string, stored: string) {
  const [, salt, hash] = stored.split(':')
  if (!salt || !hash) return false
  return timingSafeEqual(scryptSync(pw, Buffer.from(salt, 'hex'), 32), Buffer.from(hash, 'hex'))
}
