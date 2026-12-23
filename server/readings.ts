import type { InterpretationRow, PickedCard, Reading } from '../shared/schema.ts'
import type { Q, Row } from './db.ts'
import { notFound } from './errors.ts'

/**
 * 클라이언트로 나가는 리딩은 모두 이 함수를 거친다.
 * deck_slots 는 revealed_at 이 있는 행에만 조인하므로 미공개 카드의 ID·방향은 쿼리 결과에도 없다.
 */
export async function loadReadings(q: Q, owner: string, by: { conversation: string } | { ids: string[] }): Promise<Reading[]> {
  const [cond, arg] = 'conversation' in by ? ['r.conversation_id = $2', by.conversation] : ['r.id = any(string_to_array($2, \',\')::uuid[])', by.ids.join(',')]
  const rows = await q.query(
    `select r.*, d.commitment, d.reverse_enabled, d.sealed_at, d.integrity from readings r
     join conversations c on c.id = r.conversation_id
     left join deck_sessions d on d.id = r.deck_id
     where r.owner_id = $1 and ${cond} order by r.created_at, r.id`, [owner, arg])
  if (!rows.length) return []
  const ids = rows.map(r => r.id).join(',')
  // 세 가지를 한꺼번에 물어 DB를 오가는 횟수를 줄인다
  const [cards, interps, used] = await Promise.all([q.query(
    `select rc.reading_id, rc.position_id, rc.selection_order, rc.slot, rc.revealed_at is not null as revealed, s.card_id, s.orientation
       from reading_cards rc left join deck_slots s on s.deck_id = rc.deck_id and s.slot = rc.slot and rc.revealed_at is not null
      where rc.reading_id = any(string_to_array($1, ',')::uuid[])
     union all
     select reading_id, position_id, selection_order, null, true, card_id, orientation from physical_cards
      where reading_id = any(string_to_array($1, ',')::uuid[])
     order by selection_order`, [ids]),
    q.query(`select * from interpretations where reading_id = any(string_to_array($1, ',')::uuid[]) order by version`, [ids]),
    q.query(
    `select rc.deck_id, rc.slot, rc.reading_id from reading_cards rc
     where rc.deck_id in (select deck_id from readings where id = any(string_to_array($1, ',')::uuid[]))`, [ids])])
  return rows.map(r => ({
    id: r.id, conversation_id: r.conversation_id, parent_id: r.parent_id, question: r.question, reason: r.reason, spread: r.spread,
    source: r.source, deck_name: r.deck_name, planned_by: r.planned_by, status: r.status, version: r.version, created_at: r.created_at,
    deck: r.deck_id ? { id: r.deck_id, commitment: r.commitment, reverse_enabled: r.reverse_enabled, sealed: !!r.sealed_at, integrity: r.integrity } : null,
    cards: cards.filter(c => c.reading_id === r.id).map((c): PickedCard => ({
      positionId: c.position_id, order: c.selection_order, slot: c.slot, revealed: c.revealed,
      ...(c.revealed ? { cardId: c.card_id, orientation: c.orientation } : {}),
    })),
    usedSlots: used.filter(u => u.deck_id === r.deck_id && u.reading_id !== r.id).map(u => u.slot),
    interpretations: interps.filter(i => i.reading_id === r.id).map((i): InterpretationRow => ({
      id: i.id, version: i.version, provider: i.provider, model: i.model, style: i.style, detail: i.detail, focus: i.focus,
      result: i.result, source: i.source, notice: i.notice, created_at: i.created_at, ms: i.latency_ms ?? null, fallback: !!i.fallback, task: i.task ?? null,
    })),
  }))
}
export async function loadReading(q: Q, owner: string, id: string): Promise<Reading> {
  const [r] = await loadReadings(q, owner, { ids: [id] })
  if (!r) throw notFound()
  return r
}
/** 트랜잭션 안에서 리딩 행을 잠그고 소유권을 확인한다. */
export async function lockReading(q: Q, owner: string, id: string): Promise<Row> {
  const [r] = await q.query('select * from readings where id = $1 and owner_id = $2 for update', [id, owner])
  if (!r) throw notFound()
  return r
}
