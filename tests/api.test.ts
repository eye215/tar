import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { commitDeck } from '../shared/commitment.ts'
import tarot from '../seed/tarot.json' with { type: 'json' }
import { CARDS } from '../shared/cards.ts'
import { SYMBOLS } from '../shared/symbols.ts'
import { elementsOf, FIELDS, fieldsFor } from '../server/elements.ts'
import { TOPICS, topicsOf } from '../shared/topics.ts'
import { readAiEnv, type AiEnv } from '../server/ai.ts'
import { signSession } from '../server/auth.ts'
import { checksum } from '../server/backup.ts'
import type { Db } from '../server/db.ts'
import { interpretLocal } from '../server/interpreter.ts'
import { client, openTestDb, OWNER } from './helpers.ts'

let db: Db & { close(): Promise<void> }, u: Awaited<ReturnType<typeof client>>
beforeAll(async () => { db = await openTestDb(); u = await client(db) })
afterAll(() => db.close())
const CARD_ID = /(major|wands|cups|swords|pentacles)_\d\d/
const slotsOf = (deck: string) => db.query('select slot, card_id, orientation from deck_slots where deck_id = $1 order by slot', [deck])

it('DB의 카드 78장이 seed와 같다', async () => {
  const rows = await db.query('select id, name_ko, meanings from cards order by id')
  expect(rows).toEqual([...tarot.cards].sort((a, b) => (a.id < b.id ? -1 : 1)).map(c => ({ id: c.id, name_ko: c.name_ko, meanings: { upright: c.upright, reversed: c.reversed, symbol: c.symbol } })))
})
it('78장 모두 그림 속 상징과 뜻이 있다', () => {
  expect(Object.keys(SYMBOLS).sort()).toEqual(tarot.cards.map(c => c.id).sort())
  for (const c of CARDS) { expect(c.symbol).toBe(SYMBOLS[c.id]); expect(c.symbol).toMatch(/^[^()]+\([^()]+\)(, [^()]+\([^()]+\))+$/) }
})
it('78장 모두 열 분야의 풀이가 정·역방향으로 있다', () => {
  for (const c of CARDS) for (const side of ['upright', 'reversed'] as const) { const t = topicsOf(c.id, side); expect(Object.keys(t)).toEqual([...TOPICS]); for (const v of Object.values(t)) expect(v?.trim(), c.id).toBeTruthy() }
})
it('78장 모두 요소별 상징이 일곱 분야로 있고, 질문에서 분야를 짚는다', () => {
  for (const c of CARDS) { const e = Object.values(elementsOf(c.id)); expect(e.length, c.id).toBeGreaterThanOrEqual(3); for (const v of e) { expect(Object.keys(v)).toEqual([...FIELDS]); for (const x of Object.values(v)) expect(x?.trim(), c.id).toBeTruthy() } }
  expect(fieldsFor('썸 타는 사람이 저를 어떻게 볼까요?')).toEqual(['연애', '관계·마음']); expect(fieldsFor('직장 동료가 저를 좋아하는 걸까요')).toEqual(['연애', '직장·이직', '관계·마음']); expect(fieldsFor('다음 주 운세')).toEqual([...FIELDS])
})
describe('Q21 인증', () => {
  it('미인증 401, 다른 사용자 403, 변조 쿠키 401', async () => {
    const a = await client(db, {}, false)
    for (const p of ['/me', '/topics', '/backup', '/stats', '/conversations']) expect((await a.raw('GET', p)).status).toBe(401)
    expect((await a.raw('POST', '/auth/login', { email: 'me@test.dev', password: 'nope' })).status).toBe(401)
    expect((await a.raw('POST', '/auth/login', { email: 'other@test.dev', password: 'correct' })).status).toBe(401)
    const exp = Date.now() / 1000 + 99
    a.setCookie('bn_session=' + await signSession({ sub: OWNER, email: 'other@test.dev', exp }, 'test-secret'))
    expect((await a.raw('GET', '/me')).status).toBe(403)
    a.setCookie('bn_session=' + await signSession({ sub: OWNER, email: 'me@test.dev', exp }, 'wrong'))
    expect((await a.raw('GET', '/me')).status).toBe(401)
    a.setCookie('bn_session=' + await signSession({ sub: OWNER, email: 'me@test.dev', exp: 1 }, 'test-secret'))
    expect((await a.raw('GET', '/me')).status).toBe(401)
  })
  it('다른 소유자의 데이터는 보이지 않는다', async () => {
    const r = await u.draw('오늘 하루 어떨까?')
    const b = await client(db, {}, false)
    b.setCookie('bn_session=' + await signSession({ sub: '00000000-0000-4000-8000-0000000000ff', email: 'me@test.dev', exp: Date.now() / 1000 + 99 }, 'test-secret'))
    for (const [m, p, d] of [['GET', `/readings/${r.id}`], ['GET', `/conversations/${r.conversation_id}`], ['POST', `/readings/${r.id}/interpret`, {}], ['POST', `/decks/${r.deck.id}/seal`, { confirm: true }], ['PATCH', `/conversations/${r.conversation_id}`, { deleted: true }]] as const) expect((await b.raw(m, p, d)).status).toBe(404)
    expect((await b.raw('GET', '/topics')).json.items).toHaveLength(0)
  })
  it('교차 출처 쓰기 차단, 큰 요청 거부, 로그인 시도 제한', async () => {
    expect((await u.raw('POST', '/plan', { question: '이직할까' }, { origin: 'https://evil.test' })).status).toBe(403)
    expect((await u.raw('POST', '/plan', { question: 'ㄱ'.repeat(70_000) })).status).toBe(413)
    const a = await client(db, { clientIp: () => '9.9.9.9' }, false)
    for (let i = 0; i < 5; i++) await a.raw('POST', '/auth/login', { email: 'me@test.dev', password: 'x' })
    expect((await a.raw('POST', '/auth/login', { email: 'me@test.dev', password: 'correct' })).status).toBe(429)
  })
})

describe('덱과 선택', () => {
  it('Q02 모호한 질문은 덱도 리딩도 만들지 않는다', async () => {
    const p = await u.ok('POST', '/plan', { question: '고민이 있어' })
    expect(p.action).toBe('clarify')
    expect((await u.ok('GET', `/conversations/${p.conversationId}`)).readings).toHaveLength(0)
    const next = await u.ok('POST', '/plan', { question: '친구랑 멀어진 것 같아', conversationId: p.conversationId })
    expect(next.action).toBe('new')
  })
  it('Q05 Q07 Q08 Q09 Q22 사전 배정 덱에서 고른 순서대로 공개되고, 공개 전 카드 정보는 나가지 않는다', async () => {
    const p = await u.ok('POST', '/plan', { question: '앞으로 어떻게 될까 궁금해' })
    expect(p.spread.positions).toHaveLength(3)
    const seen: string[] = []
    const call = async (m: string, path: string, b?: unknown) => { const r = await u.raw(m, path, b); seen.push(r.text); expect(r.status).toBe(200); return r.json }
    const d = await call('POST', '/decks', { readingId: p.readingId })
    const before = await slotsOf(d.deckId)
    expect(before).toHaveLength(78); expect(d.commitment).toMatch(/^[0-9a-f]{64}$/)
    let r = d.reading
    r = await call('PUT', `/readings/${r.id}/selection`, { slots: [3, 9], version: r.version })
    r = await call('PUT', `/readings/${r.id}/selection`, { slots: [3, 5, 2], version: r.version })
    expect((await u.raw('POST', `/readings/${r.id}/reveal`, { positionIds: ['p1'] })).status).toBe(409)
    r = await call('POST', `/readings/${r.id}/lock`, { version: r.version })
    const again = await call('GET', `/conversations/${p.conversationId}`)
    expect(again.readings[0].cards.map((c: any) => c.slot)).toEqual([3, 5, 2])
    const [row] = await db.query('select nonce from deck_sessions where id = $1', [d.deckId])
    for (const t of seen) { expect(t).not.toMatch(CARD_ID); expect(t).not.toContain(row!.nonce) }
    expect((await u.raw('PUT', `/readings/${r.id}/selection`, { slots: [1, 5, 2], version: r.version })).status).toBe(409)
    const one = await call('POST', `/readings/${r.id}/reveal`, { positionIds: ['p2'] })
    expect(JSON.stringify(one).match(new RegExp(CARD_ID, 'g'))).toEqual(['', ''].slice(0, 1).map(() => before[4]!.card_id.split('_')[0] + '_' + before[4]!.card_id.split('_')[1]))
    r = await call('POST', `/readings/${r.id}/reveal`, { positionIds: ['p1', 'p3'] })
    expect(r.status).toBe('revealed')
    expect(r.cards.map((c: any) => [c.cardId, c.orientation])).toEqual([3, 5, 2].map(s => [before[s - 1]!.card_id, before[s - 1]!.orientation]))
    expect(await slotsOf(d.deckId)).toEqual(before)
  })
  it('Q04 역방향 설정을 덱에 적용한다', async () => {
    const p = await u.ok('POST', '/plan', { question: '이번 달 운세는 어때?' })
    const d = await u.ok('POST', '/decks', { readingId: p.readingId, reverse: false })
    expect((await slotsOf(d.deckId)).every(s => s.orientation === 'upright')).toBe(true)
  })
  it('Q10 동시 요청과 중복 선택을 막는다', async () => {
    const p = await u.ok('POST', '/plan', { question: '돈 흐름이 궁금해요' })
    const decks = await Promise.all([1, 2, 3].map(() => u.raw('POST', '/decks', { readingId: p.readingId })))
    expect(new Set(decks.map(d => d.json.deckId)).size).toBe(1)
    const r = decks[0]!.json.reading
    expect((await u.raw('PUT', `/readings/${r.id}/selection`, { slots: [4, 4], version: r.version })).status).toBe(400)
    expect((await u.raw('PUT', `/readings/${r.id}/selection`, { slots: [79], version: r.version })).status).toBe(400)
    const race = await Promise.all([[1, 2], [3, 4], [5, 6]].map(slots => u.raw('PUT', `/readings/${r.id}/selection`, { slots, version: r.version })))
    expect(race.map(x => x.status).sort()).toEqual([200, 409, 409])
    expect((await db.query('select 1 from reading_cards where reading_id = $1', [r.id]))).toHaveLength(2)
    const key = { 'idempotency-key': 'plan-key-0001' }
    const a = await u.raw('POST', '/plan', { question: '이사 가도 괜찮을까?' }, key), b = await u.raw('POST', '/plan', { question: '이사 가도 괜찮을까?' }, key)
    expect(b.json).toEqual(a.json)
    expect((await u.raw('POST', '/decks', { readingId: a.json.readingId }, key)).status).toBe(422)
  })
  it('Q11 Q12 자동 선택과 보충은 남은 자리만 쓴다', async () => {
    const r = await u.draw('이직 준비를 어떻게 할까?')
    const p = await u.ok('POST', `/readings/${r.id}/followup`, { question: '카드 세 장 더 뽑아줘' })
    expect(p.action).toBe('supplement')
    const d = await u.ok('POST', '/decks', { readingId: p.readingId })
    expect(d.deckId).toBe(r.deck.id); expect(d.commitment).toBe(r.deck.commitment)
    const used = r.cards.map((c: any) => c.slot)
    expect(d.reading.usedSlots.sort()).toEqual([...used].sort())
    expect((await u.raw('PUT', `/readings/${p.readingId}/selection`, { slots: [used[0]], version: d.reading.version })).status).toBe(409)
    const mine = Array.from({ length: 78 }, (_, i) => i + 1).find(s => !used.includes(s))!
    let c = await u.ok('PUT', `/readings/${p.readingId}/selection`, { slots: [mine], version: d.reading.version })
    c = await u.ok('POST', `/readings/${p.readingId}/auto-select`, { version: c.version })
    expect(c.cards[0].slot).toBe(mine); expect(c.cards).toHaveLength(3)
    expect(c.cards.some((x: any) => used.includes(x.slot))).toBe(false)
  })
  it('Q12 남은 카드가 모자라면 안내하고 리딩을 만들지 않는다', async () => {
    let r = await u.draw('프로젝트 15장으로 봐줘')
    const conv = r.conversation_id
    for (let i = 0; i < 4; i++) {
      const p = await u.ok('POST', '/plan', { question: '카드 15장 더 뽑아줘', conversationId: conv })
      expect(p.action).toBe('supplement')
      let x = (await u.ok('POST', '/decks', { readingId: p.readingId })).reading
      x = await u.ok('POST', `/readings/${x.id}/auto-select`, { version: x.version }); x = await u.ok('POST', `/readings/${x.id}/lock`, { version: x.version })
      await u.ok('POST', `/readings/${x.id}/reveal`, { positionIds: x.spread.positions.map((q: any) => q.id) })
    }
    const p = await u.ok('POST', '/plan', { question: '카드 다섯 장 더 뽑아줘', conversationId: conv })
    expect(p.readingId).toBeNull(); expect(p.message).toContain('3장')
  })
  it('Q13 Q14 덱을 닫으면 해시가 맞고 더 뽑을 수 없다', async () => {
    const r = await u.draw('새로운 인연이 궁금해')
    expect((await u.raw('GET', `/decks/${r.deck.id}/sealed`)).status).toBe(403)
    expect((await u.raw('POST', `/decks/${r.deck.id}/seal`, {})).status).toBe(400)
    const p0 = await u.ok('POST', `/readings/${r.id}/followup`, { question: '한 장 더 뽑아줘' })
    const s = await u.ok('POST', `/decks/${r.deck.id}/seal`, { confirm: true })
    expect(await commitDeck(s)).toBe(r.deck.commitment)
    expect((await u.raw('POST', '/decks', { readingId: p0.readingId })).status).toBe(409)
    expect((await u.raw('POST', `/readings/${p0.readingId}/resume`)).status).toBe(409)
    const p = await u.ok('POST', `/readings/${r.id}/followup`, { question: '한 장 더 뽑아줘' })
    expect(p.action).toBe('chat'); expect(p.readingId).toBeNull()
    expect((await u.raw('POST', `/readings/${r.id}/interpret`, {})).status).toBe(200)
    expect((await u.ok('GET', `/readings/${r.id}`)).status).toBe('sealed')
  })
  it('배열 수정은 셔플 전에만, 중단한 리딩은 이어서', async () => {
    const p = await u.ok('POST', '/plan', { question: '요즘 마음이 복잡해요' })
    let r = await u.ok('GET', `/readings/${p.readingId}`)
    const spread = { ...r.spread, positions: r.spread.positions.slice(0, 2) }
    r = await u.ok('PUT', `/readings/${r.id}/spread`, { spread, version: r.version })
    const d = await u.ok('POST', '/decks', { readingId: r.id })
    expect((await u.raw('PUT', `/readings/${r.id}/spread`, { spread, version: d.reading.version })).status).toBe(409)
    r = await u.ok('PUT', `/readings/${r.id}/selection`, { slots: [7], version: d.reading.version })
    expect((await u.raw('POST', `/readings/${r.id}/lock`, { version: r.version })).status).toBe(409)
    expect((await u.ok('POST', `/readings/${r.id}/abandon`)).status).toBe('abandoned')
    r = await u.ok('POST', `/readings/${r.id}/resume`)
    expect(r.status).toBe('selecting'); expect(r.cards[0].slot).toBe(7)
  })
})

describe('해석과 상담', () => {
  it('Q18 재해석은 버전만 늘고 덱은 그대로', async () => {
    const r = await u.draw('이직해도 괜찮을까요?')
    await u.ok('POST', `/readings/${r.id}/interpret`, {})
    const before = (await db.query('select count(*)::int as n from deck_sessions'))[0]!.n
    const p = await u.ok('POST', `/readings/${r.id}/followup`, { question: '다른 관점으로 다시 해석해줘' })
    expect(p).toMatchObject({ action: 'reinterpret', readingId: r.id })
    await u.ok('POST', `/readings/${r.id}/interpret`, { style: 'cool', detail: 'deep', focus: '다른 관점으로 다시 해석해줘' })
    const after = await u.ok('GET', `/readings/${r.id}`)
    expect(after.interpretations.map((i: any) => [i.version, i.source])).toEqual([[1, 'local'], [2, 'local']])
    expect(after.cards).toEqual(r.cards); expect(after.status).toBe('completed')
    expect((await db.query('select count(*)::int as n from deck_sessions'))[0]!.n).toBe(before)
  })
  it('위기 신호에는 카드를 꺼내지 않는다', async () => {
    const p = await u.ok('POST', '/plan', { question: '요즘 죽고 싶다는 생각이 들어' })
    expect(p.readingId).toBeNull(); expect(p.message).toContain('109')
  })
  it('Q19 Q20 실제 결과, 검색, 휴지통', async () => {
    const r = await u.draw('고양이 입양 프로젝트 잘 될까 궁금해'), conv = await u.ok('GET', `/conversations/${r.conversation_id}`)
    const o = await u.ok('POST', '/outcomes', { topicId: conv.topic_id, readingId: r.id, status: 'happened', note: '치즈가 가족이 됨', occurredAt: '2026-12-20' })
    const t = await u.ok('GET', `/topics/${conv.topic_id}`)
    expect(t.outcomes[0]).toMatchObject({ note: '치즈가 가족이 됨', occurred_at: '2026-12-20' })
    expect(JSON.stringify(t.readings[0].interpretations)).not.toContain('치즈')
    await u.ok('PUT', `/outcomes/${o.id}`, { topicId: conv.topic_id, readingId: r.id, status: 'partial', note: '치즈가 가족이 됨 100%', occurredAt: '2026-12-21' })
    const find = async (q: string) => (await u.ok('GET', '/topics?q=' + encodeURIComponent(q))).items.map((x: any) => x.id)
    expect(await find('입양')).toEqual([conv.topic_id]); expect(await find('100%')).toEqual([conv.topic_id]); expect(await find('%%%')).toEqual([])
    expect((await u.raw('DELETE', `/conversations/${conv.id}`)).status).toBe(409)
    await u.ok('PATCH', `/conversations/${conv.id}`, { deleted: true })
    expect(await find('입양')).toEqual([])
    expect((await u.raw('POST', '/plan', { question: '이어서', conversationId: conv.id })).status).toBe(404)
    await u.ok('PATCH', `/conversations/${conv.id}`, { deleted: false, favorite: true })
    expect((await u.ok('GET', '/topics?favorite=1')).items.map((x: any) => x.id)).toEqual([conv.topic_id])
    await u.ok('PATCH', `/conversations/${conv.id}`, { deleted: true }); await u.ok('DELETE', `/conversations/${conv.id}`)
    expect((await u.raw('GET', `/conversations/${conv.id}`)).status).toBe(404)
    expect(await slotsOf(r.deck.id)).toHaveLength(0)
  })
  it('비교는 실제 결과를 따로 표시한다', async () => {
    const r = await u.draw('이직 면접을 잘 볼 수 있을까?'), c = await u.ok('GET', `/conversations/${r.conversation_id}`)
    await u.draw('새 질문인데 돈 흐름은 어때?', undefined, c.id)
    await u.ok('POST', '/outcomes', { topicId: c.topic_id, readingId: r.id, status: 'happened', note: '합격했다', occurredAt: '2026-12-01' })
    const p = await u.ok('POST', '/plan', { question: '지난 리딩이랑 비교해줘', conversationId: c.id })
    expect(p.action).toBe('compare'); expect(p.message).toContain('실제 기록: 2026-12-01 합격했다')
  })
  it('Q28 공개한 카드만 집계하고 실물은 따로 센다', async () => {
    const base = await u.ok('GET', '/stats')
    const p = await u.ok('POST', '/plan', { question: '앞으로 공부가 잘 될까' })
    let r = (await u.ok('POST', '/decks', { readingId: p.readingId })).reading
    r = await u.ok('POST', `/readings/${r.id}/auto-select`, { version: r.version }); r = await u.ok('POST', `/readings/${r.id}/lock`, { version: r.version })
    expect((await u.ok('GET', '/stats')).total).toBe(base.total)
    await u.ok('POST', `/readings/${r.id}/reveal`, { positionIds: ['p1'] })
    expect((await u.ok('GET', '/stats')).total).toBe(base.total + 1)
    const cards = [{ label: '현재', cardId: 'major_17', orientation: 'upright' }, { label: '조언', cardId: 'major_00', orientation: 'reversed' }]
    expect((await u.raw('POST', '/readings/physical', { question: '실물', cards: [cards[0], cards[0]] })).status).toBe(400)
    const ph = await u.ok('POST', '/readings/physical', { question: '실물 카드로 본 이사 고민', deckName: '라이더', cards })
    expect((await u.ok('POST', `/readings/${ph.readingId}/interpret`, {})).result.cards[0].cardId).toBe('major_17')
    expect((await u.ok('GET', '/stats')).total).toBe(base.total + 1); expect((await u.ok('GET', '/stats?source=physical')).total).toBe(2)
    expect((await u.ok('GET', '/stats?to=2020-01-01')).total).toBe(0)
  })
})

describe('외부 AI', () => {
  // 가짜 AI 서버: 회사별 모델 목록과 답변을 흉내 낸다
  const LISTS: Record<string, unknown> = {
    gemini: { models: ['gemini-3.6-flash', 'gemini-3.5-flash-lite', 'gemini-4-hydrogen', 'gemini-embedding-2'].map(id => ({ name: `models/${id}`, displayName: id, supportedGenerationMethods: ['generateContent'], inputTokenLimit: 1_000_000 })) },
    openrouter: { data: [{ id: 'nvidia/nemotron-3-ultra-550b-a55b:free' }, { id: 'nvidia/nemotron-3.5-super-vl:free' }, { id: 'z-ai/glm-5.3:free' }, { id: 'openrouter/free' }, { id: 'music/song:free', pricing: { prompt: '0', completion: '0', request: '0.1' } }]
      .map(m => ({ name: m.id, context_length: 1000, architecture: { output_modalities: ['text'] }, pricing: { prompt: '0', completion: '0' }, supported_parameters: ['structured_outputs'], ...m })) },
    nvidia: { data: ['meta/llama-4-scout', 'nvidia/nemotron-3-super-120b', 'nvidia/nemotron-3.5-super-vl', 'nvidia/nemotron-super-reward', 'nvidia/nemotron-3-ultra-550b'].map(id => ({ id })) },
  }
  type Ask = { p: string; model: string; system: string; user: string; plan: boolean; data: any; body: any; headers: Headers; n: number }
  const PLAN = { action: 'new', reason: '맞춤이에요', spread: { name: 'AI 배열', layout: 'grid', positions: [{ id: 'a', label: '시작', purpose: '출발점', x: 0, y: 0 }, { id: 'b', label: '끝', purpose: '도착점', x: 1, y: 0 }] }, clarification: null }
  const goodRead = (d: any) => ({ ...interpretLocal({ question: d.question, focus: null, spread: { name: 'x', layout: 'grid', positions: d.cards.map((c: any, i: number) => ({ id: c.positionId, label: c.position, purpose: 'x', x: i, y: 0 })) }, cards: d.cards.map((c: any) => ({ cardId: c.cardId, positionId: c.positionId, orientation: c.orientation })), style: 'warm', detail: 'normal' }), situation: '지금 상황이에요', flow: '앞으로의 흐름이에요' })
  const good = (a: Ask) => a.plan ? PLAN : a.system.includes('연결 확인') ? { ok: true } : a.system.includes('채점') ? { korean: 12, understanding: 15, cards: 10, relations: 10, depth: 10, context: 6, comment: '무난해요' } : a.system.includes('3~8문장') ? { message: '이야기해요' } : goodRead(a.data)
  const fake = (keys: Record<string, string>, reply: (a: Ask) => unknown = good, extra: Partial<AiEnv> = {}) => {
    const asks: Ask[] = [], lists: string[] = []
    const fetch = async (url: any, init: any = {}) => {
      url = String(url); init.signal?.throwIfAborted()
      const p = url.includes('googleapis') ? 'gemini' : url.includes('openrouter') ? 'openrouter' : 'nvidia'
      if (!init.body) { lists.push(url); return Response.json(LISTS[p]) }
      const b = JSON.parse(init.body), txt = (c: any) => typeof c === 'string' ? c : c.map((x: any) => x.text).join('')
      const system = p === 'gemini' ? b.systemInstruction.parts[0].text : txt(b.messages[0].content), user = p === 'gemini' ? b.contents[0].parts[0].text : txt(b.messages[1].content)
      const a: Ask = { p, model: p === 'gemini' ? /models\/(.+):/.exec(url)![1]! : b.model, system, user, plan: system.includes('계획 담당'), data: JSON.parse(user.split('\n')[1]!), body: b, headers: new Headers(init.headers), n: asks.length + 1 }
      asks.push(a)
      const out = await reply(a)
      if (out instanceof Response) return out
      const text = typeof out === 'string' ? out : JSON.stringify(out), half = Math.ceil(text.length / 2), parts = [text.slice(0, half), text.slice(half)]
      const sse = (l: unknown[]) => new Response(l.map(x => `data: ${typeof x === 'string' ? x : JSON.stringify(x)}\n\n`).join(''), { headers: { 'content-type': 'text/event-stream' } })
      if (url.includes('streamGenerateContent')) return sse(parts.map((t, i) => ({ candidates: [{ content: { parts: [{ text: t }] }, ...(i ? { finishReason: 'STOP' } : {}) }], ...(i ? { usageMetadata: { totalTokenCount: 10 } } : {}) })))
      if (b.stream) return sse([...parts.map((t, i) => ({ id: '1', model: a.model, choices: [{ index: 0, delta: { content: t }, ...(i ? { finish_reason: 'stop' } : {}) }], ...(i ? { usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 5, cost: 0 } } : {}) })), '[DONE]'])
      return p === 'gemini' ? Response.json({ candidates: [{ content: { parts: [{ text }] }, finishReason: 'STOP' }], usageMetadata: { totalTokenCount: 10 } })
        : Response.json({ id: '1', model: a.model, choices: [{ index: 0, message: { role: 'assistant', content: text }, finish_reason: 'stop' }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 5, cost: 0 } })
    }
    return { asks, lists, env: { keys, freeConfirmed: Object.keys(keys), fetch: fetch as any, ...extra } as AiEnv }
  }
  const setup = async (keys: Record<string, string>, reply?: (a: Ask) => unknown, extra?: Partial<AiEnv>) => {
    await db.query('delete from ai_usage_logs'); await db.query('delete from ai_state')
    const f = fake(keys, reply, extra)
    return { ...f, v: await client(db, { ai: f.env }) }
  }
  const G = { gemini: 'SECRET-KEY' }
  /** 문서에 적힌 처음 순서. 순서에 따라 달라지는 동작을 볼 때 쓴다 */
  const OLD = { routes: { read: ['gemini-flash', 'nemotron-super', 'qwen', 'gpt-oss-120b', 'gemma'], deep: ['nemotron-ultra', 'glm', 'gpt-oss-120b', 'intellect', 'deepseek'], chat: ['gemini-flash', 'nemotron-super', 'qwen', 'gpt-oss-120b', 'glm'] } }

  it('Q17 무료로 확인된 모델만 부르고, 무료 확인이 없으면 부르지 않는다', async () => {
    const { v, asks } = await setup({ gemini: 'G', openrouter: 'O', nvidia: 'N' })
    expect((await v.ok('PUT', '/settings', { reverse_enabled: true, style: 'warm', detail: 'normal', provider: 'gemini', model: 'gemini-pro-paid', memory_scope: 'conversation', ai_consent: false })).model).toBe(null)
    const r = await v.draw('이직해도 될까요?'); await v.ok('POST', `/readings/${r.id}/interpret`, {}); await v.ok('POST', `/readings/${r.id}/interpret`, { detail: 'deep' })
    expect(asks.length).toBe(3); for (const a of asks) expect(a.model).not.toMatch(/hydrogen|embedding|music/)
    const m = (await v.ok('GET', '/ai/admin')).models
    expect(m.some((x: any) => /music|embedding|reward/.test(x.id))).toBe(false)                      // 요청당 요금이 붙거나 대화용이 아닌 모델은 목록에도 없다
    expect(m.find((x: any) => x.id === 'gemini-4-hydrogen')).toMatchObject({ free: false, on: false })   // 무료인지 모르는 모델은 꺼져 있다
    expect((await v.raw('POST', `/readings/${r.id}/interpret`, { model: 'gemini:gemini-embedding-2' })).status).toBe(503)

    const un = await setup(G, good, { freeConfirmed: [] }), q = await un.v.draw('이직해도 될까요?'), i = await un.v.ok('POST', `/readings/${q.id}/interpret`, {})
    expect(i.source).toBe('local'); expect(i.notice).toContain('AI_FREE_TIER_CONFIRMED'); expect(un.asks.length + un.lists.length).toBe(0)
  })
  it('키 이름이 조금 달라도 읽고, Mistral과 Groq는 키가 있어도 쓰지 않는다', async () => {
    const env = readAiEnv({ GEMINI_AI_API_KEY: 'g', OPENR_AI_API_KEY: 'o', MISTRAL_AI_API_KEY: 'm', NVIDIA_AI_API_KEY: 'n', GROQ_API_KEY: 'q', Free: '1', AI: { run: async () => ({}) } })
    expect(Object.keys(env.keys).sort()).toEqual(['gemini', 'groq', 'mistral', 'nvidia', 'openrouter']); expect(env.freeConfirmed).toEqual(['openrouter', 'gemini', 'cloudflare', 'nvidia']); expect(env.ai).toBeTruthy()
    expect(readAiEnv({ GEMINI_API_KEY: 'g' }).freeConfirmed).toEqual([]); expect(readAiEnv({ AI_FREE_TIER_CONFIRMED: 'gemini' }).freeConfirmed).toEqual(['gemini'])
    const { v, asks } = await setup({ mistral: 'M', groq: 'Q' })
    const r = await v.draw('오늘 하루 어떨까?'); expect((await v.ok('POST', `/readings/${r.id}/interpret`, {})).source).toBe('local'); expect(asks.length).toBe(0)
    expect((await v.ok('GET', '/ai/admin')).off.map((x: any) => [x.label, x.key])).toEqual([['Mistral', true], ['Groq', true]])
  })
  it('외부로 보내기 전에 연락처를 가린다', async () => {
    const { v, asks } = await setup(G)
    await v.ok('POST', '/plan', { question: '010-1234-5678 a.b@test.com 으로 연락 온 회사로 이직할까 2026-12-22' })
    expect(asks[0]!.user).not.toMatch(/1234|a\.b@/); expect(asks[0]!.user).toContain('[전화번호]'); expect(asks[0]!.user).toContain('2026-12-22')
  })
  it('Cloudflare AI는 바인딩으로 부르고, 하루 무료분에 가까워지면 부르지 않는다', async () => {
    let n = 0; const used: string[] = []
    const run = async (m: string, i: any) => { n++; used.push(m); const system = i.messages[0].content; return { response: good({ plan: system.includes('계획 담당'), system, data: JSON.parse(i.messages[1].content.split('\n')[1]) } as Ask), usage: { total_tokens: 100 } } }
    const { v } = await setup({}, good, { ai: { run }, freeConfirmed: ['cloudflare'] })
    const r = await v.draw('오늘 하루 어떨까?'); expect((await v.ok('POST', `/readings/${r.id}/interpret`, {})).source).toBe('ai'); expect(used.every(m => m.startsWith('@cf/'))).toBe(true)
    await db.query(`insert into ai_usage_logs (owner_id, provider, model, tokens, status, latency_ms) values ($1, 'cloudflare', '@cf/openai/gpt-oss-120b', 130000, 'ok', 1)`, [OWNER]); n = 0
    const x = await v.raw('POST', `/readings/${r.id}/interpret`, {}); expect(x.status).toBe(503); expect(x.json.code).toBe('ai_failed'); expect(n).toBe(0)
    const a = await v.ok('GET', '/ai/admin'); expect(a.models.find((m: any) => m.id === '@cf/zai-org/glm-5.2')).toBeUndefined(); expect(a.providers.find((p: any) => p.provider === 'cloudflare').note).toContain('어림')
  })
  it('AI 계획과 해석을 검증해서 쓰고, 미선택 카드는 보내지 않는다', async () => {
    const { v, asks } = await setup(G)
    const long = '가'.repeat(1500) + ' 끝까지 읽었는지 확인'
    const r = await v.draw(long); expect(r.spread.name).toBe('AI 배열'); expect(r.planned_by).toBe('ai')
    const i = await v.ok('POST', `/readings/${r.id}/interpret`, {}); expect(i.source).toBe('ai'); expect(i.result.situation).toBeTruthy()
    expect(asks.at(-1)!.data.question).toBe(long)                         // 긴 질문을 자르지 않는다
    expect((await v.ok('GET', `/readings/${r.id}`)).interpretations[0]).toMatchObject({ provider: 'gemini', model: 'gemini-3.6-flash', fallback: false, task: 'read' })
    const picked = new Set(r.cards.map((c: any) => c.cardId))
    for (const c of CARDS) if (!picked.has(c.id)) expect(asks.map(a => a.user).join()).not.toContain(`"${c.id}"`)
    expect(JSON.stringify(asks.map(a => a.body))).not.toContain(r.deck.commitment)
    const logs = JSON.stringify(await db.query('select * from ai_usage_logs')) + JSON.stringify(await db.query('select * from ai_state'))
    expect(logs).not.toContain('SECRET-KEY'); expect(logs).not.toContain('끝까지 읽었는지')
  })
  it('Q15 카드 ID를 바꾼 응답은 버리고, 기본 해석으로 몰래 바꾸지 않는다', async () => {
    const { v, asks } = await setup(G, a => { if (a.plan) return PLAN; const g = goodRead(a.data); g.cards[0]!.cardId = g.cards[0]!.cardId === 'major_00' ? 'major_01' : 'major_00'; return g })
    const r = await v.draw('오늘 하루 어떨까?'), n = asks.length
    const x = await v.raw('POST', `/readings/${r.id}/interpret`, {}); expect(x.status).toBe(503); expect(x.json.code).toBe('ai_failed'); expect(x.json.message).toContain('카드를 다르게')
    expect(asks.length - n).toBe(4)                       // 모델 2개 × (첫 시도 + 수정 1회)
    const back = await v.ok('GET', `/readings/${r.id}`); expect(back.status).toBe('revealed'); expect(back.cards).toEqual(r.cards); expect(back.interpretations).toEqual([])
    const i = await v.ok('POST', `/readings/${r.id}/interpret`, { local: true }); expect(i.source).toBe('local'); expect(i.result.cards[0].cardId).toBe(r.cards[0].cardId)   // 기본 해석은 직접 골랐을 때만
  })
  it('Q16 429·타임아웃·깨진 JSON·잘린 답이면 다음 무료 모델로 넘어가고, 모두 실패하면 알린다', async () => {
    const cut = (a: Ask) => Response.json({ candidates: [{ content: { parts: [{ text: '{"title":"' }] }, finishReason: 'MAX_TOKENS' }], usageMetadata: { totalTokenCount: 10 } })
    for (const fail of [() => new Response('', { status: 429 }), () => { throw new DOMException('t', 'TimeoutError') }, () => 'not json', cut, () => new Response('', { status: 500 })]) {
      const { v, asks } = await setup(G, a => a.model === 'gemini-3.6-flash' && !a.plan ? fail(a) : good(a))
      const r = await v.draw('오늘 하루 어떨까?'), i = await v.ok('POST', `/readings/${r.id}/interpret`, {})
      expect(i.source).toBe('ai'); expect(asks.at(-1)!.model).toBe('gemini-3.5-flash-lite')
      expect((await v.ok('GET', `/readings/${r.id}`)).interpretations[0]).toMatchObject({ model: 'gemini-3.5-flash-lite', fallback: true })
      const all = await setup(G, a => fail(a))
      expect((await all.v.raw('POST', '/plan', { question: '새 질문이에요' })).json.code).toBe('ai_failed')                 // 배열도 몰래 기본 규칙으로 바꾸지 않는다
      expect((await all.v.ok('POST', '/plan', { question: '이직해도 될까요?', local: true })).spread).toBeTruthy()
      await db.query('delete from ai_usage_logs')
      const x = await all.v.raw('POST', `/readings/${r.id}/interpret`, { style: 'cool' }); expect(x.status).toBe(503)
      const back = await all.v.ok('GET', `/readings/${r.id}`); expect(back.cards).toEqual(r.cards); expect(back.interpretations.length).toBe(1)
    }
  })
  it('모델 목록을 자동으로 받아 오고, 사라지거나 유료가 된 모델은 바로 끈다', async () => {
    const { v, asks, lists } = await setup({ gemini: 'SECRET-G', openrouter: 'SECRET-O', nvidia: 'SECRET-N' }, a => a.model === 'z-ai/glm-5.3:free' && !a.system.includes('연결 확인') ? Response.json({ id: '1', model: a.model, choices: [{ index: 0, message: { role: 'assistant', content: '{}' }, finish_reason: 'stop' }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2, cost: 0.01 } }) : good(a))
    let a = await v.ok('GET', '/ai/admin'); expect(lists.length).toBe(3); expect(lists.find(u => u.includes('openrouter'))).toContain('max_price=0')
    expect(a.providers.map((p: any) => [p.provider, p.ready, p.sync?.ok])).toEqual([['openrouter', true, true], ['gemini', true, true], ['cloudflare', false, undefined], ['nvidia', true, true]])
    expect(a.models.filter((m: any) => m.on).map((m: any) => m.key).sort()).toEqual(['gemini:gemini-3.5-flash-lite', 'gemini:gemini-3.6-flash', 'nvidia:meta/llama-4-scout', 'nvidia:nvidia/nemotron-3-super-120b', 'nvidia:nvidia/nemotron-3-ultra-550b', 'nvidia:nvidia/nemotron-3.5-super-vl', 'openrouter:nvidia/nemotron-3-ultra-550b-a55b:free', 'openrouter:nvidia/nemotron-3.5-super-vl:free', 'openrouter:openrouter/free', 'openrouter:z-ai/glm-5.3:free'])
    await v.ok('GET', '/ai/admin'); expect(lists.length).toBe(3)                                          // 하루 안에는 다시 받지 않는다
    // 개별 점검: 짧은 확인 문장만 보낸다
    const t = await v.ok('POST', '/ai/test', { key: 'gemini:gemini-4-hydrogen' }); expect(t.ok).toBe(true); expect(asks.at(-1)!.user).not.toContain('question')
    expect((await v.raw('PUT', '/ai/prefs', { toggle: { key: 'nvidia:nope', on: true } })).status).toBe(404)
    a = await v.ok('PUT', '/ai/prefs', { toggle: { key: 'gemini:gemini-4-hydrogen', on: true } }); expect(a.models.find((m: any) => m.id === 'gemini-4-hydrogen')).toMatchObject({ on: true, test: { ok: true } })
    a = await v.ok('PUT', '/ai/prefs', { toggle: { key: 'gemini:gemini-3.6-flash', on: false } }); expect(a.models.find((m: any) => m.id === 'gemini-3.6-flash').on).toBe(false)
    // 순서를 바꾸면 그 계열부터 부른다. 불러 보니 돈이 드는 모델이면 버리고 끈다
    expect((await v.raw('PUT', '/ai/prefs', { routes: { read: ['없는계열'] } })).status).toBe(400)
    await v.ok('PUT', '/ai/prefs', { routes: { read: ['glm', 'nemotron-super'], spread: ['gemini-flash-lite'] } })
    const r = await v.draw('오늘 하루 어떨까?'); expect(asks.at(-1)!.model).toBe('gemini-3.5-flash-lite')
    const n = asks.length, i = await v.ok('POST', `/readings/${r.id}/interpret`, {}); expect(i.source).toBe('ai'); expect(asks.slice(n).map(x => x.model)).toEqual(['z-ai/glm-5.3:free', 'nvidia/nemotron-3.5-super-vl:free'])
    a = await v.ok('GET', '/ai/admin'); expect(a.models.find((m: any) => m.id === 'z-ai/glm-5.3:free')).toMatchObject({ on: false, dead: true, why: '무료가 아니게 됐어요' })
    // 목록에서 빠진 모델은 다음 새로고침 때 사라진다
    const or = LISTS.openrouter as any, keep = or.data; or.data = keep.filter((m: any) => !m.id.includes('ultra'))
    try { a = await v.ok('POST', '/ai/sync', {}); expect(a.models.some((m: any) => m.id === 'nvidia/nemotron-3-ultra-550b-a55b:free')).toBe(false); expect(a.models.find((m: any) => m.id === 'z-ai/glm-5.3:free').dead).toBe(false) } finally { or.data = keep }
    expect(JSON.stringify(a) + JSON.stringify(await db.query('select * from ai_usage_logs')) + JSON.stringify(await db.query('select * from ai_state'))).not.toContain('SECRET')
  })
  it('점검에 실패한 모델은 상담 때 건너뛰고, OpenRouter에서 한 모델만 붐비면 다른 모델은 그대로 부른다', async () => {
    const busy = () => new Response('{"error":{"message":"model is temporarily rate-limited upstream"}}', { status: 429 })
    const { v, asks } = await setup({ openrouter: 'O', gemini: 'G' }, a => a.model === 'gemini-3.6-flash' ? '' : a.model.includes('super-vl') ? busy() : good(a))
    await v.ok('PUT', '/ai/prefs', OLD)
    expect(await v.ok('POST', '/ai/test', { key: 'gemini:gemini-3.6-flash' })).toMatchObject({ ok: false, code: 'empty' })
    expect(await v.ok('POST', '/ai/test', { key: 'openrouter:nvidia/nemotron-3.5-super-vl:free' })).toMatchObject({ ok: false, code: 'busy' })
    expect((await v.ok('POST', '/ai/test', { key: 'openrouter:z-ai/glm-5.3:free' })).ok).toBe(true)          // 옆 모델이 붐벼도 이 모델은 불러 본다
    expect((await v.ok('GET', '/ai/admin')).models.find((m: any) => m.id === 'gemini-3.6-flash').skip).toBe(true)
    asks.length = 0; const r = await v.draw('오늘 하루 어떨까?'); await v.ok('POST', `/readings/${r.id}/interpret`, {})
    expect(asks.some(a => a.model === 'gemini-3.6-flash')).toBe(false); expect(asks.filter(a => a.p === 'openrouter').length).toBeGreaterThan(1)
    const full = await setup({ openrouter: 'O' }, () => new Response('{"error":{"message":"Rate limit exceeded: free-models-per-day"}}', { status: 429 }))
    expect((await full.v.raw('POST', '/plan', { question: '오늘 하루 어떨까?' })).status).toBe(503); expect(full.asks.length).toBe(1)   // 내 한도가 찬 것이면 한 번만 두드린다
  })
  it('해석을 글자가 오는 대로 흘려보내고, 막힌 AI에서 다음 AI로 넘어가면 처음부터 다시 쓴다', async () => {
    const { v, asks } = await setup({ gemini: 'G', nvidia: 'N' }, a => a.p === 'gemini' && !a.plan ? new Response('{}', { status: 500 }) : good(a))
    const r = await v.draw('오늘 하루 어떨까?'); asks.length = 0
    const res = await v.raw('POST', `/readings/${r.id}/interpret`, { detail: 'normal', stream: true }); expect(res.status).toBe(200)
    const lines = async (x: { text: string }): Promise<any[]> => x.text.trim().split('\n').map(l => JSON.parse(l))
    const ev = await lines(res)
    expect(ev.at(-1)).toEqual({ t: 'done' }); expect(ev.filter(e => e.t === 'reset').length).toBe(1); expect(ev.filter(e => e.t === 'd').length).toBeGreaterThan(0)
    const text = ev.filter(e => e.t === 'd').map(e => e.s).join(''), after = await v.ok('GET', `/readings/${r.id}`)
    expect(JSON.parse(text).summary).toBe(after.interpretations[0].result.summary); expect(after.interpretations[0]).toMatchObject({ source: 'ai', provider: 'nvidia', fallback: true }); expect(after.cards).toEqual(r.cards)
    const bad = await setup({ gemini: 'G' }, a => a.plan ? good(a) : new Response('{}', { status: 500 })), r2 = await bad.v.draw('오늘 하루 어떨까?')
    const ev2 = await lines(await bad.v.raw('POST', `/readings/${r2.id}/interpret`, { stream: true }))
    expect(ev2.at(-1)).toMatchObject({ t: 'error', code: 'ai_failed' }); expect((await bad.v.ok('GET', `/readings/${r2.id}`)).interpretations).toEqual([])
  })
  it('Cloudflare AI도 글자가 오는 대로 넘기고, 모르는 모양이면 한 번에 받는다', async () => {
    const calls: any[] = []
    const cf = (shape: 'chat' | 'old' | 'odd') => ({ run: async (_m: string, a: any) => {
      calls.push(a); const text = JSON.stringify(good({ plan: a.messages[0].content.includes('계획 담당'), system: a.messages[0].content, data: JSON.parse(a.messages[1].content.split('\n')[1]) } as any))
      if (!a.stream) return { response: text, usage: { total_tokens: 5 } }
      const half = Math.ceil(text.length / 2), parts = [text.slice(0, half), text.slice(half)]
      return new Response(parts.map(t => `data: ${JSON.stringify(shape === 'chat' ? { choices: [{ delta: { content: t } }] } : shape === 'old' ? { response: t } : { weird: t })}\n\n`).join('') + 'data: [DONE]\n\n').body
    } })
    for (const shape of ['chat', 'old', 'odd'] as const) {
      const { v } = await setup({}, undefined, { ai: cf(shape) as any, freeConfirmed: ['cloudflare'] }); const r = await v.draw('오늘 하루 어떨까?'); calls.length = 0
      const res = await v.raw('POST', `/readings/${r.id}/interpret`, { stream: true }), ev: any[] = res.text.trim().split('\n').map(l => JSON.parse(l))
      expect(ev.at(-1)).toEqual({ t: 'done' }); expect(ev.filter(e => e.t === 'd').length).toBe(shape === 'odd' ? 1 : 2); expect(calls.map(c => !!c.stream)).toEqual(shape === 'odd' ? [true, false] : [true])
      expect((await v.ok('GET', `/readings/${r.id}`)).interpretations[0]).toMatchObject({ source: 'ai', provider: 'cloudflare' })
    }
  })
  it('끝부분만 끊긴 풀이는 살려서 저장하고, 카드 풀이가 덜 된 글은 저장하지 않는다', async () => {
    let at = '"overall"'
    const run = async (_m: string, a: any) => {
      const plan = a.messages[0].content.includes('계획 담당'), text = JSON.stringify(good({ plan, system: a.messages[0].content, data: JSON.parse(a.messages[1].content.split('\n')[1]) } as any))
      if (plan || !a.stream) return { response: text }
      const k = at === '"overall"' ? text.indexOf(at) + 15 : text.indexOf('"cards"') + 60
      return new Response(`data: ${JSON.stringify({ choices: [{ delta: { content: text.slice(0, k) } }] })}\n\ndata: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'length' }] })}\n\n`).body
    }
    const { v } = await setup({}, undefined, { ai: { run } as any, freeConfirmed: ['cloudflare'] }), r = await v.draw('오늘 하루 어떨까?')
    const last = async (id: string) => JSON.parse((await v.raw('POST', `/readings/${id}/interpret`, { stream: true })).text.trim().split('\n').at(-1)!)
    expect(await last(r.id)).toEqual({ t: 'done' })
    const it = (await v.ok('GET', `/readings/${r.id}`)).interpretations[0]; expect(it.result.cards.length).toBe(r.cards.length); expect(it.result.overall).toBe(''); expect(it.notice).toContain('끊겨')
    at = 'cards'; const r2 = await v.draw('내일 하루 어떨까?')
    expect(await last(r2.id)).toMatchObject({ t: 'error', code: 'ai_failed' }); expect((await v.ok('GET', `/readings/${r2.id}`)).interpretations).toEqual([])
  })
  it('도중에 끊긴 요청의 키는 20초 뒤에 풀리고, 살아 있는 요청의 키는 막아 둔다', async () => {
    const { v } = await setup({})
    const put = (key: string, age: string) => db.query(`insert into idempotency_keys (owner_id, key, route, created_at) values ($1, $2, '/api/plan', now() - interval '${age}')`, [OWNER, key])
    await put('dead-key-00001', '30 seconds'); await put('live-key-00001', '3 seconds')
    expect((await v.raw('POST', '/plan', { question: '오늘 하루 어떨까?', local: true }, { 'idempotency-key': 'dead-key-00001' })).status).toBe(200)
    expect((await v.raw('POST', '/plan', { question: '오늘 하루 어떨까?', local: true }, { 'idempotency-key': 'live-key-00001' })).json.code).toBe('in_progress')
  })
  it('이어서 물으면 상담을 연 고민과 앞에서 해 준 풀이가 AI에 함께 간다', async () => {
    const { v, asks } = await setup({ gemini: 'G' })
    const r = await v.draw('썸 타는 사람이 저를 어떻게 볼까요?'); await v.ok('POST', `/readings/${r.id}/interpret`, {})
    const first = asks.at(-1)!.data; expect(Object.keys(Object.values(first.cards[0].elements as object)[0])).toEqual(['연애', '관계·마음'])
    const said = (await v.ok('GET', `/readings/${r.id}`)).interpretations[0].result
    asks.length = 0; await v.ok('POST', '/plan', { question: '그럼 언제쯤이야?', conversationId: r.conversation_id })
    const h = asks[0]!.data.history; expect(h.opening).toBe('썸 타는 사람이 저를 어떻게 볼까요?'); expect(said.summary.startsWith(h.readings.at(-1).answer.summary.replace(/…$/, ''))).toBe(true); expect(h.readings.at(-1).answer.cards.length).toBe(r.cards.length)
    asks.length = 0; await v.ok('POST', `/readings/${r.id}/interpret`, { focus: '더 자세히' }); expect(asks.at(-1)!.data.history.readings.length).toBe(1); expect(Object.keys(Object.values(asks.at(-1)!.data.cards[0].elements as object)[0])).toEqual(['연애', '관계·마음'])
  })
  it('카드를 새로 뽑지 않고 대화로 답할 때도 상징 자료가 함께 간다', async () => {
    const { v, asks } = await setup({ gemini: 'G' }, a => a.plan && a.data.canReuse ? { action: 'chat', reason: '이어서 이야기해요', spread: null, clarification: null } : good(a))
    const r = await v.draw('썸 타는 사람이 저를 어떻게 볼까요?'); await v.ok('POST', `/readings/${r.id}/interpret`, {}); asks.length = 0
    expect((await v.ok('POST', '/plan', { question: '그럼 언제쯤이야?', conversationId: r.conversation_id })).action).toBe('chat')
    const m = asks.at(-1)!.data.meanings; expect(m.length).toBe(r.cards.length); expect(m[0].orientation).toBe(r.cards[0].orientation); expect(Object.keys(Object.values(m[0].elements as object)[0])).toEqual(['연애', '관계·마음'])
  })
  it('중단하거나 새 풀이를 시작하면 앞서 쓰던 풀이는 저장하지 않는다', async () => {
    let release!: () => void; const gate = new Promise<void>(f => { release = f })
    const { v } = await setup({ gemini: 'G' }, async a => { if (!a.plan) await gate; return good(a) })
    const r = await v.draw('오늘 하루 어떨까?')
    const slow = v.raw('POST', `/readings/${r.id}/interpret`, { stream: true })
    await new Promise(f => setTimeout(f, 150)); expect((await v.ok('GET', `/readings/${r.id}/interpret/state`)).running).toBe(true)
    await v.ok('POST', `/readings/${r.id}/interpret/stop`); expect((await v.ok('GET', `/readings/${r.id}/interpret/state`)).running).toBe(false)
    expect((await v.ok('GET', `/readings/${r.id}`)).status).toBe('revealed')
    await v.ok('POST', `/readings/${r.id}/interpret`, { local: true }); release()
    const ev: any[] = (await slow).text.trim().split('\n').map(l => JSON.parse(l)); expect(ev.at(-1)).toMatchObject({ t: 'error', code: 'superseded' })
    const after = await v.ok('GET', `/readings/${r.id}`); expect(after.interpretations.map((i: any) => i.source)).toEqual(['local']); expect(after.status).toBe('completed'); expect((await v.ok('GET', `/readings/${r.id}/interpret/state`)).running).toBe(false)
  })
  it('품질 시험: 같은 질문과 카드로 해석을 받아 다른 계열 AI가 100점 만점으로 채점한다', async () => {
    const { v, asks } = await setup({ gemini: 'G', openrouter: 'O' })
    const q = await v.ok('POST', '/ai/quality', { key: 'gemini:gemini-3.6-flash' })
    expect(q.total).toBe(12 + 15 + 10 + 10 + 10 + 6 + 5 + 5); expect(q.parts).toMatchObject({ json: 5, speed: 5, understanding: 15 })
    expect(asks.map(a => a.model)).toEqual(['gemini-3.6-flash', 'nvidia/nemotron-3-ultra-550b-a55b:free']); expect(asks[1]!.data.answer.cards.length).toBe(3)
    expect((await v.ok('GET', '/ai/admin')).models.find((m: any) => m.id === 'gemini-3.6-flash').quality.total).toBe(q.total)
  })
  it('다른 AI로 해석: 계열이 다른 AI나 직접 고른 모델에게 같은 카드를 묻는다', async () => {
    const { v } = await setup({ nvidia: 'N', openrouter: 'O' })
    await v.ok('PUT', '/ai/prefs', OLD)
    const r = await v.draw('오늘 하루 어떨까?'), one = await v.ok('POST', `/readings/${r.id}/interpret`, {}); expect(one.source).toBe('ai')
    await v.ok('POST', `/readings/${r.id}/interpret`, { other: true })
    expect((await v.ok('GET', '/ai/models')).map((m: any) => m.key)).toContain('nvidia:meta/llama-4-scout')
    await v.ok('POST', `/readings/${r.id}/interpret`, { model: 'nvidia:meta/llama-4-scout' })
    const after = await v.ok('GET', `/readings/${r.id}`); expect(after.interpretations.map((i: any) => i.model)).toEqual(['nvidia/nemotron-3.5-super-vl:free', 'z-ai/glm-5.3:free', 'meta/llama-4-scout']); expect(after.cards).toEqual(r.cards)
    await v.ok('PUT', '/ai/prefs', { toggle: { key: 'openrouter:openrouter/free', on: false } })
    expect((await v.raw('POST', `/readings/${r.id}/interpret`, { other: true })).status).toBe(503)
    const last = await v.ok('GET', `/readings/${r.id}`); expect(last.interpretations.length).toBe(3); expect(last.status).toBe(after.status)
  })
  it('자동: 다 쓴 곳은 건너뛰고 다음 회사로 넘어가며 카드는 그대로다', async () => {
    const { v, asks } = await setup({ nvidia: 'N', openrouter: 'O', gemini: 'G' }, a => a.p === 'gemini' ? good(a) : new Response('{"error":{"message":"Rate limit exceeded: free-models-per-min"}}', { status: 429 }))
    await v.ok('PUT', '/ai/prefs', { routes: { spread: ['nemotron-super'], deep: OLD.routes.deep } })
    const r = await v.draw('오늘 하루 어떨까?'); expect(asks.map(a => a.p)).toEqual(['openrouter', 'nvidia', 'gemini'])
    asks.length = 0
    await v.ok('POST', `/readings/${r.id}/interpret`, { detail: 'deep' }); expect(asks.map(a => a.p)).toEqual(['gemini'])    // 방금 가득 찬 두 곳은 다시 두드리지 않는다
    const after = await v.ok('GET', `/readings/${r.id}`); expect(after.cards).toEqual(r.cards); expect(after.interpretations[0]).toMatchObject({ provider: 'gemini', fallback: true, task: 'deep' })
  })
  it('NVIDIA에 직접 연결해 최신 Nemotron으로 해석한다', async () => {
    const { v, asks } = await setup({ nvidia: 'SECRET-N' }, a => { expect(a.headers.get('authorization')).toBe('Bearer SECRET-N'); return '<think>{음}</think>' + JSON.stringify(good(a)) })
    await v.ok('PUT', '/ai/prefs', OLD)
    const r = await v.draw('오늘 하루 어떨까?'), i = await v.ok('POST', `/readings/${r.id}/interpret`, {}); expect(i.source).toBe('ai')
    expect((await v.ok('GET', `/readings/${r.id}`)).interpretations[0].model).toBe('nvidia/nemotron-3.5-super-vl'); expect(asks.at(-1)!.model).toBe('nvidia/nemotron-3.5-super-vl')
    await v.ok('POST', `/readings/${r.id}/interpret`, { detail: 'deep' }); expect(asks.at(-1)!.model).toBe('nvidia/nemotron-3-ultra-550b')
  })
  it('OpenRouter는 가격 0인 모델과 최고 가격 0으로만 부르고, 실제로 답한 모델 이름을 남긴다', async () => {
    const { v, asks } = await setup({ openrouter: 'SECRET-O' }, a => a.plan ? PLAN : Response.json({ id: '1', model: 'some/real-model', choices: [{ index: 0, message: { role: 'assistant', content: '네!\n```json\n' + JSON.stringify(good(a)) + '\n```' }, finish_reason: 'stop' }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 5, cost: 0 } }))
    await v.ok('PUT', '/ai/prefs', { routes: { read: ['lfm'] } }); for (const k of ['nvidia/nemotron-3-ultra-550b-a55b:free', 'nvidia/nemotron-3.5-super-vl:free', 'z-ai/glm-5.3:free']) await v.ok('PUT', '/ai/prefs', { toggle: { key: `openrouter:${k}`, on: false } })
    const r = await v.draw('오늘 하루 어떨까?'); expect((await v.ok('POST', `/readings/${r.id}/interpret`, {})).source).toBe('ai')
    for (const a of asks) { expect(a.model).toMatch(/^openrouter\/free$|:free$/); expect(a.body.provider.max_price).toEqual({ prompt: 0, completion: 0 }) }
    expect((await v.ok('GET', `/readings/${r.id}`)).interpretations[0].model).toBe('some/real-model')
  })
  it('중단하면 카드는 그대로고 다시 해석할 수 있다', async () => {
    const r = await u.draw('오늘 하루 어떨까?'), stop = new AbortController()
    const { v } = await setup(G, async () => { stop.abort(); throw new DOMException('a', 'AbortError') })
    const x = await v.raw('POST', `/readings/${r.id}/interpret`, {}, {}, stop.signal); expect(x.status).toBe(499)
    const back = await u.ok('GET', `/readings/${r.id}`); expect(back.status).toBe('revealed'); expect(back.cards).toEqual(r.cards)
    expect((await u.ok('POST', `/readings/${r.id}/interpret`, {})).source).toBe('local')
  })
  it('재추출 금지는 모델 판단보다 우선하고, 이어 묻는 해석은 같은 계열 AI가 먼저 받는다', async () => {
    const { v, asks } = await setup({ gemini: 'G', openrouter: 'O' })
    await v.ok('PUT', '/ai/prefs', { routes: { read: ['glm'] } })
    const r = await v.draw('이직해도 될까요?'); await v.ok('POST', `/readings/${r.id}/interpret`, {}); expect(asks.at(-1)!.model).toBe('z-ai/glm-5.3:free')
    expect((await v.ok('POST', `/readings/${r.id}/followup`, { question: '다시 뽑지 말고 설명해줘' })).action).toBe('reinterpret')
    await v.ok('POST', `/readings/${r.id}/interpret`, { focus: '조언을 더 자세히' }); expect(asks.at(-1)!.model).toBe('z-ai/glm-5.3:free')
    expect((await v.ok('GET', `/readings/${r.id}`)).interpretations.at(-1).task).toBe('chat')
  })
})

describe('Q27 백업', () => {
  it('내보낸 파일에 미공개 카드가 없고, 빈 DB에 그대로 복원된다', async () => {
    const r = await u.draw('백업 테스트 이직 고민')
    await u.ok('POST', `/readings/${r.id}/interpret`, {})
    const b = await u.ok('GET', '/backup')
    const open = b.data.decks.find((d: any) => d.id === r.deck.id)
    expect(open.open).toBeNull(); expect(open.revealed).toHaveLength(r.cards.length); expect(open.sealed).not.toMatch(CARD_ID)
    const [n] = await db.query('select nonce from deck_sessions where id = $1', [r.deck.id]); expect(JSON.stringify(b)).not.toContain(n!.nonce)
    expect((await u.ok('POST', '/restore', b)).added.readings).toBe(0)     // 이미 있는 기록은 건드리지 않는다

    const { openPglite } = await import('../server/db-pglite.ts')
    const db2 = await openPglite(), w = await client(db2)
    const res = await w.ok('POST', '/restore', b)
    expect(res.closedDecks).toBe(0); expect(res.added.readings).toBe(b.data.readings.length)
    expect(await w.ok('GET', `/conversations/${r.conversation_id}`)).toEqual(await u.ok('GET', `/conversations/${r.conversation_id}`))
    const p = await w.ok('POST', `/readings/${r.id}/followup`, { question: '한 장 더 뽑아줘' }); expect(p.action).toBe('supplement')
    expect(await commitDeck(await (async () => { await w.ok('POST', `/readings/${p.readingId}/abandon`); return w.ok('POST', `/decks/${r.deck.id}/seal`, { confirm: true }) })())).toBe(r.deck.commitment)

    const db3 = await openPglite(), k = await client(db3, { secret: 'another' })
    const lost = await k.ok('POST', '/restore', b); expect(lost.closedDecks).toBeGreaterThan(0)
    const same = await k.ok('GET', `/readings/${r.id}`); expect(same.cards).toEqual(r.cards); expect(same.deck).toMatchObject({ sealed: true, integrity: 'partial' })

    const bad = structuredClone(b); bad.data.readings[0].question = '바꿈'
    expect((await k.raw('POST', '/restore', bad)).status).toBe(400)
    const forged = structuredClone(b), sealedDeck = forged.data.decks.find((d: any) => d.open)
    ;[sealedDeck.open.slots[0].cardId, sealedDeck.open.slots[1].cardId] = [sealedDeck.open.slots[1].cardId, sealedDeck.open.slots[0].cardId]
    forged.checksum = await checksum(forged.data)
    expect((await k.raw('POST', '/restore', forged)).json.message).toContain('검증값')
    const orphan = structuredClone(b); orphan.data.topics = []; orphan.checksum = await checksum(orphan.data)
    expect((await (await client(await openPglite())).raw('POST', '/restore', orphan)).status).toBe(400)
    for (const x of ['{oops', '{}', JSON.stringify({ ...b, schemaVersion: 9 })]) expect((await k.raw('POST', '/restore', x)).status).toBe(400)
  })
})
