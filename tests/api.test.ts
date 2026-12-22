import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { commitDeck } from '../shared/commitment.ts'
import { CARDS } from '../shared/cards.ts'
import { FREE_MODELS, pickNvidia, readAiEnv } from '../server/ai.ts'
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
  expect(rows).toEqual([...CARDS].sort((a, b) => (a.id < b.id ? -1 : 1)).map(c => ({ id: c.id, name_ko: c.name_ko, meanings: { upright: c.upright, reversed: c.reversed, symbol: c.symbol } })))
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
  const model = FREE_MODELS.find(m => m.provider === 'gemini')!.model
  const setup = async (reply: (body: any, n: number, url: string) => Response | Promise<Response>, confirmed = ['gemini']) => {
    let n = 0; const urls: string[] = []
    const v = await client(db, { ai: { keys: { gemini: 'SECRET-KEY' }, freeConfirmed: confirmed, fetch: (async (url: string, init: any) => { init.signal?.throwIfAborted(); urls.push(url); return reply(JSON.parse(init.body), ++n, url) }) as any } })
    await db.query('delete from ai_usage_logs')
    return { v, urls, calls: () => n }
  }
  const settings = { reverse_enabled: true, style: 'warm', detail: 'normal', provider: 'gemini', model, memory_scope: 'conversation', ai_consent: true }
  const gem = (o: unknown) => Response.json({ candidates: [{ content: { parts: [{ text: typeof o === 'string' ? o : JSON.stringify(o) }] } }], usageMetadata: { totalTokenCount: 10 } })
  const input = (b: any) => JSON.parse(b.contents[0].parts[0].text.split('\n')[1])
  const goodRead = (b: any) => { const d = input(b); const cards = d.cards.map((c: any) => ({ cardId: c.cardId, positionId: c.positionId, orientation: c.orientation })); return interpretLocal({ question: d.question, focus: null, spread: { name: 'x', layout: 'grid', positions: d.cards.map((c: any, i: number) => ({ id: c.positionId, label: c.position, purpose: 'x', x: i, y: 0 })) }, cards, style: 'warm', detail: 'normal' }) }
  const reset = () => db.query('delete from user_settings')

  it('Q17 설정을 어떻게 보내도 무료로 확인된 모델만 부르고, 무료 확인이 없으면 부르지 않는다', async () => {
    const { v, urls } = await setup(() => gem({}))
    expect((await v.ok('PUT', '/settings', { ...settings, provider: 'gemini', model: 'gemini-pro-paid' })).model).toBe(null)
    await db.query(`update user_settings set provider = 'gemini', model = 'gemini-pro-paid'`)
    const r = await v.draw('이직해도 될까요?'); await v.ok('POST', `/readings/${r.id}/interpret`, {})
    expect(urls.length).toBeGreaterThan(0); for (const x of urls) expect(FREE_MODELS.some(m => x.includes(`/models/${m.model}:`))).toBe(true)
    const un = await setup(() => gem({}), []), q = await un.v.draw('이직해도 될까요?'), i = await un.v.ok('POST', `/readings/${q.id}/interpret`, {})
    expect(i.source).toBe('local'); expect(i.notice).toContain('AI_FREE_TIER_CONFIRMED'); expect(un.calls()).toBe(0)
    await reset()
  })
  it('외부로 보내기 전에 연락처를 가린다', async () => {
    const sent: string[] = [], { v } = await setup(b => { sent.push(JSON.stringify(b.contents)); return gem({}) })
    await v.ok('POST', '/plan', { question: '010-1234-5678 a.b@test.com 으로 연락 온 회사로 이직할까 2026-12-22' })
    expect(sent.join()).not.toMatch(/1234|a\.b@/); expect(sent.join()).toContain('[전화번호]'); expect(sent.join()).toContain('2026-12-22')
  })
  it('Cloudflare AI는 하루 무료분에 가까워지면 부르지 않는다', async () => {
    await db.query('delete from ai_usage_logs'); let n = 0
    const v = await client(db, { ai: { keys: {}, ai: { run: async (_m: string, i: any) => { n++; return { response: i.messages[0].content.includes('계획 담당') ? {} : goodRead({ contents: [{ parts: [{ text: i.messages[1].content }] }] }), usage: { total_tokens: 100 } } } }, freeConfirmed: ['cloudflare'] } })
    const r = await v.draw('오늘 하루 어떨까?'); expect((await v.ok('POST', `/readings/${r.id}/interpret`, {})).source).toBe('ai')
    await db.query(`insert into ai_usage_logs (owner_id, provider, model, tokens, status, latency_ms) values ($1, 'cloudflare', '@cf/openai/gpt-oss-120b', 130000, 'ok', 1)`, [OWNER]); n = 0
    expect((await v.ok('POST', `/readings/${r.id}/interpret`, {})).source).toBe('local'); expect(n).toBe(0)
    await db.query('delete from ai_usage_logs')
  })
  it('AI 계획과 해석을 검증해서 쓰고, 미선택 카드는 보내지 않는다', async () => {
    const sent: any[] = []
    const { v } = await setup(b => { sent.push(b); return b.systemInstruction.parts[0].text.includes('계획 담당') ? gem({ action: 'new', reason: '맞춤이에요', spread: { name: 'AI 배열', layout: 'grid', positions: [{ id: 'a', label: '시작', purpose: '출발점', x: 0, y: 0 }, { id: 'b', label: '끝', purpose: '도착점', x: 1, y: 0 }] }, clarification: null }) : gem(goodRead(b)) })
    await v.ok('PUT', '/settings', settings)
    const r = await v.draw('나에게 필요한 게 뭘까'); expect(r.spread.name).toBe('AI 배열'); expect(r.planned_by).toBe('ai')
    const i = await v.ok('POST', `/readings/${r.id}/interpret`, {}); expect(i.source).toBe('ai')
    const picked = new Set(r.cards.map((c: any) => c.cardId))
    for (const c of CARDS) if (!picked.has(c.id)) expect(JSON.stringify(sent.map(s => s.contents))).not.toContain(`"${c.id}"`)
    expect(JSON.stringify(sent)).not.toContain(r.deck.commitment)
    const logs = JSON.stringify(await db.query('select * from ai_usage_logs'))
    expect(logs).not.toContain('SECRET-KEY'); expect(logs).not.toContain('필요한 게')
    await reset()
  })
  it('Q15 카드 ID를 바꾼 응답은 버리고 실제 카드를 유지한다', async () => {
    const { v, calls } = await setup(b => { if (b.systemInstruction.parts[0].text.includes('계획 담당')) return gem('{}'); const g = goodRead(b); g.cards[0]!.cardId = g.cards[0]!.cardId === 'major_00' ? 'major_01' : 'major_00'; return gem(g) })
    await v.ok('PUT', '/settings', settings)
    const r = await v.draw('오늘 하루 어떨까?'); const n = calls()
    const i = await v.ok('POST', `/readings/${r.id}/interpret`, {})
    expect(i.source).toBe('local'); expect(i.result.cards[0].cardId).toBe(r.cards[0].cardId)
    expect(calls() - n).toBe(4)                       // 모델 2개 × (첫 시도 + 수정 1회)
    await reset()
  })
  it('Q16 429·타임아웃·깨진 JSON이면 다른 무료 모델 또는 기본 해석으로 간다', async () => {
    for (const fail of [() => new Response('', { status: 429 }), () => { throw new DOMException('t', 'TimeoutError') }, () => gem('not json')]) {
      const { v, urls } = await setup((b, _n, url) => url.includes(model) ? fail() : gem(b.systemInstruction.parts[0].text.includes('계획 담당') ? '{}' : goodRead(b)))
      await v.ok('PUT', '/settings', settings)
      const r = await v.draw('오늘 하루 어떨까?'), i = await v.ok('POST', `/readings/${r.id}/interpret`, {})
      expect(i.source).toBe('ai'); expect(new Set(urls).size).toBe(2)
      const all = await setup(fail); await all.v.ok('PUT', '/settings', settings)
      const j = await all.v.ok('POST', `/readings/${r.id}/interpret`, {}); expect(j.source).toBe('local'); expect(j.notice).toBeTruthy()
      expect((await all.v.ok('GET', `/readings/${r.id}`)).cards).toEqual(r.cards)
    }
    await reset()
  })
  it('키 점검은 회사마다 한 번만 묻고, 상담 내용과 키를 남기지 않는다', async () => {
    await db.query('delete from ai_usage_logs')
    const sent: { url: string; body: string }[] = []
    const f = async (url: string, init: any) => {
      sent.push({ url, body: init.body ?? '' })
      if (url.includes('googleapis')) return gem({ ok: true })
      if (url.includes('openrouter')) return new Response('bad SECRET', { status: 401 })
      if (url.includes('mistral')) return new Response('', { status: 402 })
      return Response.json(url.endsWith('/models') ? { data: [{ id: 'nvidia/nemotron-3-super-120b' }] } : { choices: [{ message: { content: '{"ok":true}' } }] })
    }
    const env = readAiEnv({ GEMINI_AI_API_KEY: 'SECRET-G', OPENR_AI_API_KEY: 'SECRET-O', MISTRAL_API_KEY: 'SECRET-M', NVIDIA_API_KEY: 'SECRET-N', AI_FREE_TIER_CONFIRMED: '1' })
    expect(env.freeConfirmed).toEqual(['nvidia', 'gemini', 'openrouter', 'cloudflare'])
    const v = await client(db, { ai: { ...env, fetch: f as any } }), r = await v.ok('POST', '/ai/check', {})
    expect(r.map((x: any) => [x.provider, x.status])).toEqual([['gemini', 'ok'], ['openrouter', 'fail'], ['mistral', 'fail'], ['nvidia', 'ok']])
    expect(JSON.stringify(r) + JSON.stringify(await db.query('select * from ai_usage_logs'))).not.toContain('SECRET')
    expect(sent.filter(s => s.body).length).toBe(3); expect(sent.find(s => s.url.includes('mistral'))!.body).toBe('')
    expect((await v.raw('POST', '/ai/check', {})).status).toBe(429)
    await db.query('delete from ai_usage_logs')
  })
  it('다른 AI 의견: 계열이 다른 AI에게 같은 카드를 묻고, 더 없으면 해석을 만들지 않는다', async () => {
    await db.query('delete from ai_usage_logs')
    const v = await client(db, { ai: { keys: { nvidia: 'N', openrouter: 'O' }, freeConfirmed: ['nvidia', 'openrouter'], fetch: (async (url: string, i: any) => {
      if (url.endsWith('/models')) return Response.json({ data: [{ id: 'nvidia/nemotron-3-super-120b' }] })
      const m = JSON.parse(i.body).messages; return Response.json({ choices: [{ message: { content: m[0].content.includes('계획 담당') ? '{}' : JSON.stringify(goodRead({ contents: [{ parts: [{ text: m[1].content }] }] })) } }], usage: { cost: 0 } })
    }) as any } })
    const r = await v.draw('오늘 하루 어떨까?'), one = await v.ok('POST', `/readings/${r.id}/interpret`, {}); expect(one.source).toBe('ai')
    await v.ok('POST', `/readings/${r.id}/interpret`, { other: true })
    const after = await v.ok('GET', `/readings/${r.id}`); expect(after.interpretations.map((i: any) => i.model)).toEqual(['nvidia/nemotron-3-super-120b', 'z-ai/glm-5.3:free']); expect(after.cards).toEqual(r.cards)
    expect((await v.raw('POST', `/readings/${r.id}/interpret`, { other: true })).status).toBe(503)
    const last = await v.ok('GET', `/readings/${r.id}`); expect(last.interpretations.length).toBe(2); expect(last.status).toBe(after.status)
    const st = await v.ok('GET', '/ai/status'); expect(st.find((x: any) => x.provider === 'openrouter')).toMatchObject({ ready: true }); expect(st.find((x: any) => x.provider === 'openrouter').ok).toBeGreaterThan(0); expect(st.find((x: any) => x.provider === 'gemini').ready).toBe(false)
    await db.query('delete from ai_usage_logs')
  })
  it('자동: 다 쓴 곳은 건너뛰고 다음 회사로 넘어가며 카드는 그대로다', async () => {
    await db.query('delete from ai_usage_logs')
    const hit: string[] = []
    const v = await client(db, { ai: { keys: { nvidia: 'N', openrouter: 'O', gemini: 'G' }, freeConfirmed: ['nvidia', 'openrouter', 'gemini'], fetch: (async (url: string, i: any) => {
      const p = url.includes('nvidia.com') ? 'nvidia' : url.includes('openrouter') ? 'openrouter' : 'gemini'; hit.push(p)
      if (p !== 'gemini') return new Response('', { status: 429 })
      const b = JSON.parse(i.body); return b.systemInstruction.parts[0].text.includes('계획 담당') ? gem('{}') : gem(goodRead(b))
    }) as any } })
    await v.ok('PUT', '/settings', { ...settings, provider: 'auto', model: 'auto' })
    const r = await v.draw('오늘 하루 어떨까?'); expect(hit.slice(0, 3)).toEqual(['nvidia', 'openrouter', 'gemini'])
    hit.length = 0
    const i = await v.ok('POST', `/readings/${r.id}/interpret`, {}); expect(i.source).toBe('ai'); expect(new Set(hit)).toEqual(new Set(['gemini']))
    const after = await v.ok('GET', `/readings/${r.id}`); expect(after.cards).toEqual(r.cards); expect(after.interpretations[0].provider).toBe('gemini')
    await db.query('delete from ai_usage_logs'); await reset()
  })
  it('NVIDIA에 직접 연결해 최신 Nemotron으로 해석한다', async () => {
    const ids = ['meta/llama', 'nvidia/nemotron-3-super-120b', 'nvidia/nemotron-3.5-super-vl', 'nvidia/nemotron-super-reward', 'nvidia/nemotron-3-ultra-550b']
    expect(pickNvidia('nemotron-super', ids)).toBe('nvidia/nemotron-3.5-super-vl'); expect(pickNvidia('nemotron-ultra', ids)).toBe('nvidia/nemotron-3-ultra-550b')
    const used: string[] = []; await db.query('delete from ai_usage_logs')
    const v = await client(db, { ai: { keys: { nvidia: 'SECRET-N' }, freeConfirmed: ['nvidia'], fetch: (async (url: string, i: any) => {
      expect(url).toContain('https://integrate.api.nvidia.com/'); expect(i.headers.authorization).toBe('Bearer SECRET-N')
      if (url.endsWith('/models')) return Response.json({ data: ids.map(id => ({ id })) })
      const b = JSON.parse(i.body); used.push(b.model)
      return Response.json({ choices: [{ message: { content: '<think>{음}</think>' + (b.messages[0].content.includes('계획 담당') ? '{}' : JSON.stringify(goodRead({ contents: [{ parts: [{ text: b.messages[1].content }] }] }))) } }] })
    }) as any } })
    await v.ok('PUT', '/settings', { ...settings, provider: 'nvidia', model: 'nemotron-super' })
    const r = await v.draw('오늘 하루 어떨까?'), i = await v.ok('POST', `/readings/${r.id}/interpret`, {}); expect(i.source).toBe('ai')
    expect((await v.ok('GET', `/readings/${r.id}`)).interpretations[0].model).toBe(used.at(-1)); expect(used.at(-1)).toBe('nvidia/nemotron-3.5-super-vl')
    await v.ok('POST', `/readings/${r.id}/interpret`, { detail: 'deep' }); expect(used.at(-1)).toBe('nvidia/nemotron-3-ultra-550b')
    await reset()
  })
  it('OpenRouter는 무료 라우터와 최고 가격 0으로만 부른다', async () => {
    const bodies: any[] = []; await db.query('delete from ai_usage_logs')
    const v = await client(db, { ai: { keys: { openrouter: 'SECRET-O' }, freeConfirmed: ['openrouter'], fetch: (async (_: string, i: any) => {
      const b = JSON.parse(i.body); bodies.push(b)
      const plan = b.messages[0].content.includes('계획 담당')
      return Response.json({ choices: [{ message: { content: plan ? '{}' : '네!\n```json\n' + JSON.stringify(goodRead({ contents: [{ parts: [{ text: b.messages[1].content }] }] })) + '\n```' } }], usage: { total_tokens: 5, cost: 0 } })
    }) as any } })
    const r = await v.draw('오늘 하루 어떨까?'); expect((await v.ok('POST', `/readings/${r.id}/interpret`, {})).source).toBe('ai')
    for (const b of bodies) { expect(b.model).toMatch(/^openrouter\/free$|:free$/); expect(b.provider.max_price).toEqual({ prompt: 0, completion: 0 }) }
    await reset()
  })
  it('중단하면 카드는 그대로고 다시 해석할 수 있다', async () => {
    const r = await u.draw('오늘 하루 어떨까?'), stop = new AbortController()
    const { v } = await setup(async () => { stop.abort(); throw new DOMException('a', 'AbortError') })
    await v.ok('PUT', '/settings', settings)
    const x = await v.raw('POST', `/readings/${r.id}/interpret`, {}, {}, stop.signal); expect(x.status).toBe(499)
    await reset()
    const back = await u.ok('GET', `/readings/${r.id}`); expect(back.status).toBe('revealed'); expect(back.cards).toEqual(r.cards)
    expect((await u.ok('POST', `/readings/${r.id}/interpret`, {})).source).toBe('local')
  })
  it('재추출 금지는 모델 판단보다 우선한다', async () => {
    const r = await u.draw('이직해도 될까요?')
    const { v } = await setup(() => gem({ action: 'new', reason: 'x', spread: { name: 'x', layout: 'grid', positions: [{ id: 'a', label: 'a', purpose: 'a', x: 0, y: 0 }] }, clarification: null }))
    await v.ok('PUT', '/settings', settings)
    expect((await v.ok('POST', `/readings/${r.id}/followup`, { question: '다시 뽑지 말고 설명해줘' })).action).toBe('reinterpret')
    await reset()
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
