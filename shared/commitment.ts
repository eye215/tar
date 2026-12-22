import type { Orientation } from './schema.ts'

export type DeckForHash = {
  deckId: string; nonce: string; reverseEnabled: boolean
  slots: { slot: number; cardId: string; orientation: Orientation }[]
}
/** 필드 순서가 고정된 canonical JSON. 서버와 브라우저가 같은 함수를 쓴다. */
export function canonicalDeck(d: DeckForHash): string {
  const slots = [...d.slots].sort((a, b) => a.slot - b.slot).map(s => [s.slot, s.cardId, s.orientation])
  return JSON.stringify({ v: 1, deckId: d.deckId, reverseEnabled: d.reverseEnabled, nonce: d.nonce, slots })
}
export async function sha256Hex(text: string): Promise<string> {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, '0')).join('')
}
export const commitDeck = (d: DeckForHash) => sha256Hex(canonicalDeck(d))
