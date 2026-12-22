import { z } from 'zod'
import { isCard } from '../shared/cards.ts'
import { commitDeck, sha256Hex } from '../shared/commitment.ts'
import { zDetail, zInterpretation, zOrientation, zOutcomeStatus, zSettings, zSpread, zStyle } from '../shared/schema.ts'
import { seal, unseal } from './auth.ts'
import { J, type Db, type Q, type Row } from './db.ts'
import { ApiError } from './errors.ts'

export const BACKUP_VERSION = 1
const id = z.uuid(), at = z.iso.datetime({ offset: true }), card = z.string().refine(isCard, '알 수 없는 카드')
const zSlot = z.object({ slot: z.number().int().min(1).max(78), cardId: card, orientation: zOrientation })
const zDeck = z.object({
  id, scope: z.string().max(20), commitment: z.string().regex(/^[0-9a-f]{64}$/), reverse_enabled: z.boolean(),
  sealed_at: at.nullable(), integrity: z.enum(['ok', 'partial']), created_at: at,
  open: z.object({ nonce: z.string().max(200), slots: z.array(zSlot).max(78) }).nullable(),
  sealed: z.string().max(20_000).nullable(), revealed: z.array(zSlot).max(78),
})
const status = z.enum(['draft', 'planning', 'planned', 'shuffling', 'selecting', 'locked', 'revealed', 'interpreting', 'completed', 'abandoned', 'sealed'])
const zData = z.object({
  settings: zSettings.nullable(),
  topics: z.array(z.object({ id, title: z.string().max(200), status: z.enum(['open', 'resolved']), archived_at: at.nullable(), created_at: at })),
  conversations: z.array(z.object({ id, topic_id: id, title: z.string().max(200), summary: z.string(), favorite: z.boolean(), deleted_at: at.nullable(), updated_at: at, created_at: at })),
  decks: z.array(zDeck),
  readings: z.array(z.object({
    id, conversation_id: id, parent_id: id.nullable(), question: z.string().max(5000), reason: z.string().max(2000), spread: zSpread,
    source: z.enum(['digital', 'physical']), deck_name: z.string().max(80).nullable(), planned_by: z.string().max(80), status, prev_status: status.nullable(),
    deck_id: id.nullable(), version: z.number().int(), created_at: at,
  })),
  messages: z.array(z.object({ id, conversation_id: id, role: z.enum(['user', 'assistant']), kind: z.string().max(20), content: z.string().max(8000), reading_id: id.nullable(), created_at: at })),
  reading_cards: z.array(z.object({ reading_id: id, deck_id: id, slot: z.number().int().min(1).max(78), position_id: z.string().max(24), selection_order: z.number().int(), revealed_at: at.nullable() })),
  physical_cards: z.array(z.object({ reading_id: id, position_id: z.string().max(24), selection_order: z.number().int(), card_id: card, orientation: zOrientation })),
  interpretations: z.array(z.object({
    id, reading_id: id, version: z.number().int(), provider: z.string().max(20), model: z.string().max(80), style: zStyle, detail: zDetail,
    focus: z.string().max(2000).nullable(), result: zInterpretation, source: z.enum(['ai', 'local']), status: z.string().max(20), notice: z.string().max(300).nullable(), created_at: at,
    latency_ms: z.number().int().nullable().default(null), fallback: z.boolean().default(false), task: z.string().max(20).nullable().default(null),   // 예전 백업에는 없다
  })),
  outcomes: z.array(z.object({ id, topic_id: id, reading_id: id.nullable(), occurred_at: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), status: zOutcomeStatus, note: z.string().max(4000), created_at: at })),
})
type Data = z.infer<typeof zData>
export const zBackup = z.object({ app: z.literal('byeolnyang'), schemaVersion: z.literal(BACKUP_VERSION), exportedAt: at, checksum: z.string(), data: zData })

/** 키 순서에 흔들리지 않는 체크섬 */
const stable = (v: any): any => Array.isArray(v) ? v.map(stable) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(k => [k, stable(v[k])])) : v
export const checksum = (data: unknown) => sha256Hex(JSON.stringify(stable(data)))

export async function exportBackup(db: Q, owner: string, secret: string) {
  const all = (t: string, cols: string, order = 'created_at') => db.query(`select ${cols} from ${t} where owner_id = $1 order by ${order}`, [owner])
  const inOwn = (t: string, cols: string) => db.query(`select ${cols} from ${t} where reading_id in (select id from readings where owner_id = $1) order by reading_id, selection_order`, [owner])
  const [settings] = await all('user_settings', 'reverse_enabled, style, detail, provider, model, memory_scope, ai_consent')
  const decks = await all('deck_sessions', '*')
  const slots = await db.query(
    `select s.deck_id, s.slot, s.card_id as "cardId", s.orientation, rc.revealed_at is not null as revealed
     from deck_slots s join deck_sessions d on d.id = s.deck_id left join reading_cards rc on rc.deck_id = s.deck_id and rc.slot = s.slot
     where d.owner_id = $1 order by s.slot`, [owner])
  const data = {
    settings: settings ?? null,
    topics: await all('topics', 'id, title, status, archived_at, created_at'),
    conversations: await all('conversations', 'id, topic_id, title, summary, favorite, deleted_at, updated_at, created_at'),
    decks: await Promise.all(decks.map(async d => {
      const mine = slots.filter(s => s.deck_id === d.id)
      const strip = (s: Row) => ({ slot: s.slot, cardId: s.cardId, orientation: s.orientation })
      const secretPart = { nonce: d.nonce, slots: mine.map(strip) }
      return {
        id: d.id, scope: d.scope, commitment: d.commitment, reverse_enabled: d.reverse_enabled, sealed_at: d.sealed_at, integrity: d.integrity, created_at: d.created_at,
        open: d.sealed_at ? secretPart : null, sealed: d.sealed_at ? null : await seal(JSON.stringify(secretPart), secret),
        revealed: mine.filter(s => s.revealed).map(strip),
      }
    })),
    readings: await all('readings', 'id, conversation_id, parent_id, question, reason, spread, source, deck_name, planned_by, status, prev_status, deck_id, version, created_at'),
    messages: await all('messages', 'id, conversation_id, role, kind, content, reading_id, created_at', 'seq'),
    reading_cards: await inOwn('reading_cards', 'reading_id, deck_id, slot, position_id, selection_order, revealed_at'),
    physical_cards: await inOwn('physical_cards', 'reading_id, position_id, selection_order, card_id, orientation'),
    interpretations: await all('interpretations', 'id, reading_id, version, provider, model, style, detail, focus, result, source, status, notice, created_at, latency_ms, fallback, task'),
    outcomes: await all('outcomes', 'id, topic_id, reading_id, occurred_at, status, note, created_at'),
  }
  const plain = JSON.parse(JSON.stringify(data))
  return { app: 'byeolnyang', schemaVersion: BACKUP_VERSION, exportedAt: new Date().toISOString(), checksum: await checksum(plain), data: plain }
}

const bad = (m: string) => new ApiError(400, 'invalid_backup', m)
export async function restoreBackup(db: Db, owner: string, secret: string, raw: any) {
  if (raw?.app !== 'byeolnyang') throw bad('별냥이 백업 파일이 아니에요')
  if (raw.schemaVersion !== BACKUP_VERSION) throw bad(`지원하지 않는 백업 버전이에요 (${raw.schemaVersion})`)
  if ((await checksum(raw.data)) !== raw.checksum) throw bad('파일이 손상되었거나 내용이 바뀌었어요')
  const parsed = zBackup.safeParse(raw)
  if (!parsed.success) throw bad('백업 형식이 맞지 않아요: ' + parsed.error.issues[0]!.path.join('.'))
  const d: Data = parsed.data.data

  const slots: Row[] = [], decks: Row[] = [], lost = new Set<string>()
  for (const k of d.decks) {
    let part = k.open
    if (!part && k.sealed) { const t = await unseal(k.sealed, secret); if (t) part = zDeck.shape.open.parse(JSON.parse(t)) }
    let integrity = k.integrity, sealed_at = k.sealed_at
    if (part && integrity === 'ok') {
      const same = await commitDeck({ deckId: k.id, nonce: part.nonce, reverseEnabled: k.reverse_enabled, slots: part.slots })
      if (part.slots.length !== 78 || same !== k.commitment) throw bad('덱 검증값이 맞지 않아요. 카드 기록이 바뀐 파일이에요')
    } else if (!part) {
      // 다른 서버 키로 만든 백업: 공개된 카드만 되살리고 덱은 닫는다
      part = { nonce: '', slots: k.revealed }; integrity = 'partial'; sealed_at ??= new Date().toISOString(); lost.add(k.id)
    }
    decks.push({ id: k.id, scope: k.scope, commitment: k.commitment, nonce: part.nonce, reverse_enabled: k.reverse_enabled, integrity, sealed_at, created_at: k.created_at })
    slots.push(...part.slots.map(s => ({ deck_id: k.id, slot: s.slot, card_id: s.cardId, orientation: s.orientation })))
  }
  const deckIds = new Set(decks.map(x => x.id))
  if (d.reading_cards.some(c => !deckIds.has(c.deck_id))) throw bad('덱 없는 카드 기록이 있어요')
  const alive = (s: string) => ['planned', 'selecting', 'locked'].includes(s)
  const readings = d.readings.map(r => r.deck_id && lost.has(r.deck_id) && (alive(r.status) || r.status === 'abandoned') ? { ...r, status: 'abandoned', prev_status: null } : r)
  const cards = d.reading_cards.filter(c => !lost.has(c.deck_id) || c.revealed_at)

  const types: Record<string, string> = { spread: 'jsonb', result: 'jsonb', reverse_enabled: 'boolean', favorite: 'boolean', fallback: 'boolean', latency_ms: 'int', version: 'int', slot: 'int', selection_order: 'int' }
  const typeOf = (c: string) => types[c] ?? (c === 'occurred_at' ? 'text' : c.endsWith('_at') ? 'timestamptz' : c === 'id' || (c.endsWith('_id') && c !== 'card_id' && c !== 'position_id') ? 'uuid' : 'text')
  try {
    return await db.tx(async q => {
      const count: Record<string, number> = {}
      const put = async (table: string, rows: Row[], owned = true) => {
        count[table] = 0
        if (!rows.length) return
        const cols = Object.keys(rows[0]!)
        const res = await q.query(
          `insert into ${table} (${owned ? 'owner_id, ' : ''}${cols.join(', ')})
           select ${owned ? '$2::uuid, ' : ''}${cols.map(c => 'x.' + c).join(', ')} from jsonb_to_recordset($1::text::jsonb) as x(${cols.map(c => `${c} ${typeOf(c)}`).join(', ')})
           on conflict do nothing returning 1 as ok`, owned ? [J(rows), owner] : [J(rows)])
        count[table] = res.length
      }
      if (d.settings) await q.query(
        `insert into user_settings (owner_id, reverse_enabled, style, detail, provider, model, memory_scope, ai_consent) values ($1,$2,$3,$4,'local',null,$5,false)
         on conflict (owner_id) do nothing`, [owner, d.settings.reverse_enabled, d.settings.style, d.settings.detail, d.settings.memory_scope])
      await put('topics', d.topics); await put('conversations', d.conversations); await put('deck_sessions', decks); await put('deck_slots', slots, false)
      await put('readings', readings); await put('messages', d.messages); await put('reading_cards', cards, false); await put('physical_cards', d.physical_cards, false)
      await put('interpretations', d.interpretations); await put('outcomes', d.outcomes)
      return { added: count, closedDecks: lost.size }
    })
  } catch (e) {
    if (String((e as any)?.code ?? '').startsWith('23')) throw bad('서로 연결되지 않는 기록이 있어 복원하지 않았어요')
    throw e
  }
}
