// 카드 그림 78장을 web/public/cards/*.svg 로 만든다: npm run cards
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { frame } from './kit.mjs'
import { SCENES } from './scenes.mjs'
const root = new URL('../../', import.meta.url), out = new URL('web/public/cards/', root)
const { cards } = JSON.parse(readFileSync(new URL('seed/tarot.json', root), 'utf8'))
mkdirSync(out, { recursive: true })
let bytes = 0
for (const c of cards) {
  if (!SCENES[c.id]) throw new Error(`장면 없음: ${c.id}`)
  const svg = frame(c, SCENES[c.id]())
  if (/NaN|undefined/.test(svg)) throw new Error(`좌표 오류: ${c.id}`)
  writeFileSync(new URL(`${c.id}.svg`, out), svg); bytes += svg.length
}
console.log(`${cards.length}장, 평균 ${(bytes / cards.length / 1024).toFixed(1)}KB`)
