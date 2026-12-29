import tarot from '../seed/tarot.json' with { type: 'json' }
import presets from '../seed/spreads.json' with { type: 'json' }
import { SYMBOLS } from './symbols.ts'
import type { Orientation, Spread } from './schema.ts'

export type Card = {
  id: string; arcana: string; suit?: string; rank?: string; number: number; name_ko: string; name_en: string
  element?: string; domain?: string; upright: string[]; reversed: string[]; symbol: string
}
export const CARDS: Card[] = (tarot.cards as Card[]).map(c => ({ ...c, symbol: SYMBOLS[c.id] ?? c.symbol }))
const byId = new Map(CARDS.map(c => [c.id, c]))
export const cardOf = (id: string): Card => {
  const c = byId.get(id)
  if (!c) throw new Error(`unknown card ${id}`)
  return c
}
export const isCard = (id: string) => byId.has(id)
export const SUITS: Record<string, { ko: string; theme: string }> = {
  wands: { ko: '완드', theme: '의욕과 행동' }, cups: { ko: '컵', theme: '감정과 관계' },
  swords: { ko: '소드', theme: '생각과 판단' }, pentacles: { ko: '펜타클', theme: '현실과 자원' },
}
export const ORIENTATION_KO: Record<Orientation, string> = { upright: '정방향', reversed: '역방향' }
export const PRESETS = (presets.spreads as (Spread & { id: string })[]).filter(s => s.positions.length > 0)
export const presetById = (id: string) => PRESETS.find(p => p.id === id)!
