import { createInterface } from 'node:readline/promises'
import { hashPassword } from '../server/password.ts'
const rl = createInterface({ input: process.stdin, output: process.stderr })
const pw = await rl.question('사용할 비밀번호(10자 이상): ')
rl.close()
if (pw.length < 10) { console.error('10자 이상으로 정해주세요'); process.exit(1) }
console.log(`OWNER_PASSWORD_HASH=${hashPassword(pw)}`)
