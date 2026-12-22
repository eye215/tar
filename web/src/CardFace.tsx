import { cardOf, ORIENTATION_KO } from '../../shared/cards.ts'
import type { Orientation } from '../../shared/schema.ts'

/** 별냥이 타로 카드. 그림은 scripts/cards 에서 만든다. */
export function CardFace({ id, orientation = 'upright', className = '', lazy = false }: { id: string; orientation?: Orientation; className?: string; lazy?: boolean }) {
  return <img src={`/cards/${id}.svg`} alt={`${cardOf(id).name_ko} ${ORIENTATION_KO[orientation]}`} width={240} height={360} loading={lazy ? 'lazy' : undefined} draggable={false}
    className={`aspect-[2/3] h-auto w-full select-none rounded-[8%/5.3%] bg-paper ${orientation === 'reversed' ? 'rotate-180' : ''} ${className}`} />
}
export const CardBack = ({ className = '' }: { className?: string }) => <img src="/card-back.svg" alt="" draggable={false} className={`aspect-[2/3] w-full select-none ${className}`} />
