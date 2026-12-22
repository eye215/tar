import { Anchor, Castle, CircleDollarSign, CloudMoon, Compass, Crown, Droplets, Flower2, Footprints, Globe, Heart, KeyRound, Lamp, Link2, Megaphone, Moon, Orbit, Scale, Shield, Star, Sun, Sword, Wand, WandSparkles, Wine, Zap, type LucideIcon } from 'lucide-react'
import { cardOf, ORIENTATION_KO } from '../../shared/cards.ts'
import type { Orientation } from '../../shared/schema.ts'

const MAJOR: LucideIcon[] = [Footprints, WandSparkles, Moon, Crown, Castle, KeyRound, Heart, Compass, Shield, Lamp, Orbit, Scale, Anchor, Flower2, Droplets, Link2, Zap, Star, CloudMoon, Sun, Megaphone, Globe]
export const SUIT: Record<string, { Icon: LucideIcon; bg: string }> = { wands: { Icon: Wand, bg: '#FFE6D2' }, cups: { Icon: Wine, bg: '#D8EAFB' }, swords: { Icon: Sword, bg: '#E4E3F1' }, pentacles: { Icon: CircleDollarSign, bg: '#E3F0DA' } }
const COURT: Record<number, string> = { 11: '시종', 12: '기사', 13: '여왕', 14: '왕' }
const ROMAN = ['0', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII', 'XIII', 'XIV', 'XV', 'XVI', 'XVII', 'XVIII', 'XIX', 'XX', 'XXI']

/** 정식 일러스트가 나오기 전까지 쓰는 임시 카드. '임시' 표시를 항상 보여준다. */
export function CardFace({ id, orientation = 'upright', className = '' }: { id: string; orientation?: Orientation; className?: string }) {
  const c = cardOf(id), major = c.arcana === 'major'
  const { Icon, bg } = major ? { Icon: MAJOR[c.number]!, bg: '#FCE1EF' } : SUIT[c.suit!]!
  const pips = major || c.number > 10 ? 1 : c.number
  return (
    <div role="img" aria-label={`${c.name_ko} ${ORIENTATION_KO[orientation]} (임시 그림)`} className={`@container relative aspect-[2/3] w-full overflow-hidden rounded-[10%/6.7%] border border-point bg-paper ${className}`}>
      <div className="absolute inset-[5%] flex flex-col items-center justify-center rounded-[8%/5%]" style={{ background: bg, transform: orientation === 'reversed' ? 'rotate(180deg)' : undefined }}>
        <span className="absolute top-[4%] font-title text-[14cqw] leading-none">{major ? ROMAN[c.number] : COURT[c.number] ?? c.number}</span>
        <div className="flex w-[76%] flex-wrap items-center justify-center gap-[3%]">
          {Array.from({ length: pips }, (_, i) => <Icon key={i} strokeWidth={1.6} className="h-auto" style={{ width: pips === 1 ? '62%' : pips <= 4 ? '40%' : '27%' }} />)}
        </div>
      </div>
      <span className="absolute bottom-[6%] left-[9%] text-[10cqw] leading-none text-soft">임시</span>
    </div>
  )
}
export const CardBack = ({ className = '' }: { className?: string }) => <img src="/card-back.svg" alt="" draggable={false} className={`aspect-[2/3] w-full select-none ${className}`} />
