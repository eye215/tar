import { CARDS } from '../shared/cards.ts'
import type { Orientation } from '../shared/schema.ts'

type Source = (buf: Uint32Array<ArrayBuffer>) => unknown
const webCrypto: Source = b => crypto.getRandomValues(b)

/** 거절 표본추출로 모듈로 편향이 없는 [0, n) 정수 */
export function randomInt(n: number, source: Source = webCrypto): number {
  if (!Number.isInteger(n) || n < 1 || n > 2 ** 32) throw new RangeError('n')
  const limit = Math.floor(2 ** 32 / n) * n
  const buf = new Uint32Array(1)
  for (;;) {
    source(buf)
    if (buf[0]! < limit) return buf[0]! % n
  }
}
export function shuffle<T>(items: readonly T[]): T[] {
  const a = [...items]
  for (let i = a.length - 1; i > 0; i--) {
    const j = randomInt(i + 1)
    ;[a[i], a[j]] = [a[j]!, a[i]!]
  }
  return a
}
export function dealDeck(reverseEnabled: boolean) {
  return shuffle(CARDS).map((c, i) => ({
    slot: i + 1, cardId: c.id,
    orientation: (reverseEnabled && randomInt(2) === 1 ? 'reversed' : 'upright') as Orientation,
  }))
}
export function newNonce(): string {
  return [...crypto.getRandomValues(new Uint8Array(32))].map(b => b.toString(16).padStart(2, '0')).join('')
}
