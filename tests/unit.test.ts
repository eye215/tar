import { describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { CARDS, PRESETS } from '../shared/cards.ts'
import { commitDeck } from '../shared/commitment.ts'
import { zInterpretation, zPlan, zSpread } from '../shared/schema.ts'
import { interpretLocal } from '../server/interpreter.ts'
import { planLocal } from '../server/planner.ts'
import { dealDeck, newNonce, randomInt } from '../server/rng.ts'
import { sslFor } from '../server/db-postgres.ts'
import { supabaseAuth } from '../server/auth.ts'
import { josa } from '../server/text.ts'

const plan = (question: string, o: Partial<Parameters<typeof planLocal>[0]> = {}) => {
  const p = planLocal({ question, hasReading: false, pendingQuestion: null, ...o })
  expect(zPlan.safeParse(p).error).toBeUndefined()
  return p
}
describe('seed', () => {
  it('카드 78장, 배열 27종이 계약을 만족한다', () => {
    expect(new Set(CARDS.map(c => c.id)).size).toBe(78)
    expect(PRESETS).toHaveLength(27)
    for (const p of PRESETS) expect(zSpread.safeParse(p).error).toBeUndefined()
  })
})
describe('Q03/Q04 셔플', () => {
  it('10,000회 모두 78장이 고유하고 위치 분포가 균일하다', () => {
    const N = 10_000, idx = new Map(CARDS.map((c, i) => [c.id, i])), at = Array.from({ length: 78 }, () => new Uint32Array(78))
    let reversed = 0
    for (let n = 0; n < N; n++) {
      const d = dealDeck(true), seen = new Set<string>()
      for (const s of d) { seen.add(s.cardId); at[s.slot - 1]![idx.get(s.cardId)!]!++; if (s.orientation === 'reversed') reversed++ }
      if (seen.size !== 78 || d.length !== 78) throw new Error('중복')
    }
    const e = N / 78
    const chi = at.reduce((t, row) => t + row.reduce((u, o) => u + (o - e) ** 2 / e, 0), 0), df = 77 * 77
    expect(Math.abs(chi - df) / Math.sqrt(2 * df)).toBeLessThan(6)      // 6 시그마
    expect(Math.abs(reversed / (N * 78) - 0.5)).toBeLessThan(0.005)
  })
  it('역방향 OFF는 전부 정방향', () => { for (let i = 0; i < 200; i++) expect(dealDeck(false).every(s => s.orientation === 'upright')).toBe(true) })
  it('편향 구간의 난수는 버리고 다시 뽑는다', () => {
    const feed = [2 ** 32 - 1, 2 ** 32 - 2, 79]; let i = 0
    expect(randomInt(78, b => { b[0] = feed[i++]! })).toBe(1)
    expect(i).toBe(3)
  })
})
describe('Q13 해시', () => {
  it('원본은 일치하고 변조하면 달라진다', async () => {
    const d = { deckId: crypto.randomUUID(), nonce: newNonce(), reverseEnabled: true, slots: dealDeck(true) }, h = await commitDeck(d)
    expect(d.nonce).toHaveLength(64)
    expect(await commitDeck({ ...d, slots: [...d.slots].reverse() })).toBe(h)
    const swapped = d.slots.map(s => ({ ...s })); [swapped[0]!.cardId, swapped[1]!.cardId] = [swapped[1]!.cardId, swapped[0]!.cardId]
    expect(await commitDeck({ ...d, slots: swapped })).not.toBe(h)
    expect(await commitDeck({ ...d, nonce: newNonce() })).not.toBe(h)
    expect(await commitDeck({ ...d, slots: d.slots.map((s, i) => i ? s : { ...s, orientation: s.orientation === 'upright' ? 'reversed' as const : 'upright' as const }) })).not.toBe(h)
  })
})
describe('Q01/Q02 계획', () => {
  it('질문에 따라 장수와 역할이 다르다', () => {
    const n = (q: string) => plan(q).spread!.positions.length
    expect(n('오늘 하루 어떨까?')).toBe(1)
    expect(n('오늘 하루는 어떤 마음으로 보낼까?')).toBe(1)
    expect(n('이직하는 게 좋을지 면접 준비는 어떻게 할까')).toBe(6)
    expect(n('올해 전체 운세가 궁금해')).toBe(13)
    expect(n('켈틱 크로스로 내 상황 봐줘')).toBe(10)
    expect(n('이 프로젝트 7장으로 봐줘')).toBe(7)
    expect(n('연애 고민인데 30장 뽑아줘')).toBe(15)
    expect(n('회사 동료와 싸웠는데 화해하고 싶어. 그런데 먼저 말 걸기가 무서워. 그리고 팀 분위기도 걱정돼. 어떻게 하면 좋을까? 내가 잘못한 걸까?')).toBeGreaterThan(5)
  })
  it('선택지를 자리 이름에 넣는다', () => {
    const l = (q: string) => plan(q).spread!.positions.map(p => p.label)
    expect(l('서울 vs 부산 어디가 좋을까')).toEqual(expect.arrayContaining(['서울: 기회', '부산: 위험']))
    expect(l('대학원이랑 취업 중에 고민이야')).toEqual(expect.arrayContaining(['대학원: 전망', '취업: 전망']))
    expect(l('퇴사할지 계속 다닐지 모르겠어')).toHaveLength(7)
  })
  it('모호하면 한 번만 되묻는다', () => {
    for (const q of ['고민이 있어', '타로 봐줘', '어떡하지?']) expect(plan(q).action).toBe('clarify')
    expect(plan('그냥 답답해', { pendingQuestion: '고민이 있어' }).action).toBe('new')
  })
  it('후속 질문을 분류한다', () => {
    const f = (q: string) => plan(q, { hasReading: true }).action
    expect(f('다시 해석해줘')).toBe('reinterpret')
    expect(f('조언 카드 한 장 더 뽑아줘')).toBe('supplement')
    expect(plan('카드 세 장 더 뽑아줘', { hasReading: true }).spread!.positions).toHaveLength(3)
    expect(f('지난 리딩이랑 비교해줘')).toBe('compare')
    expect(f('고마워!')).toBe('chat')
    expect(f('새 질문인데 이번 달 돈 흐름은 어때?')).toBe('new')
    for (const q of ['카드 더 뽑지 말고 설명해줘', '새로 뽑지 마. 이직은 어때?', '재추출 금지, 연애도 봐줘']) expect(['reinterpret', 'chat', 'compare']).toContain(f(q))
  })
})
describe('기본 해석', () => {
  it('모든 카드·방향·배열·스타일이 계약을 통과하고 문장이 깨지지 않는다', () => {
    for (const spread of PRESETS) for (const style of ['warm', 'balanced', 'cool', 'expert'] as const) for (const detail of ['brief', 'normal', 'deep'] as const) {
      const cards = dealDeck(true).slice(0, spread.positions.length).map((s, i) => ({ positionId: spread.positions[i]!.id, cardId: s.cardId, orientation: s.orientation }))
      const r = interpretLocal({ question: '이직해도 될까?', focus: null, spread, cards, style, detail })
      expect(zInterpretation.safeParse(r).error).toBeUndefined()
      expect(r.cards.map(({ cardId, positionId, orientation }) => ({ cardId, positionId, orientation }))).toEqual(cards.map(({ cardId, positionId, orientation }) => ({ cardId, positionId, orientation })))
      expect(JSON.stringify(r)).not.toMatch(/undefined|null|NaN|\(를\)|\(가\)/)
    }
  })
  it('조사', () => {
    expect(josa('바보', '이/가')).toBe('바보가'); expect(josa('별', '으로/로')).toBe('별로'); expect(josa('완드 6', '이/가')).toBe('완드 6이')
    expect(josa('완드 2', '이/가')).toBe('완드 2가'); expect(josa('힘', '으로/로')).toBe('힘으로'); expect(josa('완드 10', '은/는')).toBe('완드 10은')
  })
})
describe('기본 재해석', () => {
  const spread = PRESETS.find(p => p.id === 'spread_11')!, ids = ['major_17', 'cups_02', 'wands_01', 'swords_04', 'pentacles_08', 'major_00']
  const cards = spread.positions.map((p, i) => ({ positionId: p.id, cardId: ids[i]!, orientation: 'upright' as const }))
  const read = (focus: string | null) => interpretLocal({ question: '이직해도 될까? (보충: 한 장 더)', focus, spread, cards, style: 'warm', detail: 'normal' })
  it('다른 관점을 청하면 내용이 달라지고, 자리를 짚으면 그 자리를 다룬다', () => {
    const a = read(null), b = read('다른 관점으로 다시 해석해줘'), c = read("'준비' 카드를 더 자세히 설명해줘")
    expect(a.summary).toContain('“이직해도 될까?”')
    expect(b.summary).not.toBe(a.summary); expect(b.cards.map(x => x.contextual)).not.toEqual(a.cards.map(x => x.contextual))
    expect(b.cards.map(x => x.cardId)).toEqual(ids); expect(c.title).toContain('펜타클 8')
  })
})
describe('DB 접속', () => {
  it('원격 DB는 주소에 옵션이 없어도 TLS를 강제한다', () => {
    expect(sslFor('postgres://u:p@aws-0-x.pooler.supabase.com:6543/postgres')).toBe('require')
    expect(sslFor('postgres://u:p@localhost.evil.test/db')).toBe('require'); expect(sslFor('postgres://u@127.0.0.1:5544/t')).toBe(false)
  })
})
it('카드 78장 모두 서로 다른 그림이 있다', () => {
  const art = CARDS.map(c => readFileSync(new URL(`../web/public/cards/${c.id}.svg`, import.meta.url), 'utf8'))
  expect(new Set(art).size).toBe(78); expect(art.every(s => s.startsWith('<svg') && !/<script|NaN|undefined/.test(s))).toBe(true)
})
describe('Supabase 로그인 오류 구분', () => {
  const run = async (status: number, json: unknown) => {
    vi.stubGlobal('fetch', async () => Response.json(json, { status }))
    try { return await supabaseAuth('https://x.supabase.co/rest/v1/', 'k')('a@b.c', 'p') } catch (e) { return (e as Error).message } finally { vi.unstubAllGlobals() }
  }
  it('틀린 비밀번호, 틀린 키, 미확인 계정을 다르게 알린다', async () => {
    expect(await run(400, { error_code: 'invalid_credentials' })).toBeNull()
    expect(await run(401, { message: 'Invalid API key' })).toContain('SUPABASE_ANON_KEY')
    expect(await run(400, { error_code: 'email_not_confirmed' })).toContain('확인되지 않은')
    expect(await run(200, { user: { id: 'u', email: 'a@b.c' } })).toEqual({ id: 'u', email: 'a@b.c' })
  })
})

describe('긴 질문의 주제', () => {
  const long = `현재 나는 본업으로 회사 일을 하면서 지인과 개인 프로젝트를 진행하고 있다. 고객사의 서비스를 개발하는 프로젝트이고, 커리어와 개인 사업, 포트폴리오로 이어지기를 기대한다.
다만 본업과 병행해야 한다는 점, 개발 난이도, 고객사의 추가 요구사항, 수익성, 지인과의 협업 관계, 일정 내 완성 가능성 등이 걱정된다.
앞으로 이 프로젝트가 어떤 흐름으로 전개될지 종합적으로 타로 리딩을 받고 싶다. 긍정적인 가능성뿐 아니라 예상되는 어려움, 내가 취해야 할 태도와 전략까지 균형 있게 해석해 줘.`
  it('협업 관계를 언급해도 프로젝트 배열을 고르고, 말한 걱정을 자리로 만든다', () => {
    for (const hasReading of [false, true]) {
      const p = planLocal({ question: long, hasReading, pendingQuestion: null }), labels = p.spread!.positions.map(x => x.label)
      expect(p.action).toBe('new'); expect(p.spread!.name).not.toContain('관계'); expect(labels.join()).not.toContain('상대')
      for (const l of ['본업과의 균형', '함께하는 사람과의 협업', '고객과의 조율', '수익과 보상', '일정과 완성도']) expect(labels).toContain(l)
    }
  })
  it('짧은 관계 질문은 그대로 관계 배열', () => { expect(planLocal({ question: '회사 동료랑 사이가 나빠졌어 어떡하지', hasReading: false, pendingQuestion: null }).spread!.name).toContain('관계') })
})

describe('쓰다 만 해석 읽기', () => {
  it('글자가 어디서 끊겨도 그때까지 온 내용을 꺼낸다', async () => {
    const { partial } = await import('../web/src/api.ts')
    const full = JSON.stringify({ title: '천천히 "한 걸음"', summary: '줄\n바꿈', keywords: ['가', '나'], cards: [{ positionId: 'p1', cardId: 'major_0', contextual: '지금은 {준비}할 때' }, { positionId: 'p2', cardId: 'cups_3', contextual: '둘째' }], overall: '끝' })
    let last: any = null, grew = 0
    for (let i = 1; i <= full.length; i++) { const v = partial('<x>' + full.slice(0, i)); expect(v).not.toBeNull(); if (JSON.stringify(v) !== JSON.stringify(last)) grew++; last = v }
    expect(last).toEqual(JSON.parse(full)); expect(grew).toBeGreaterThan(40)
    expect(partial('{"title":"가나')).toEqual({ title: '가나' }); expect(partial('{"title":"가","cards":[{"positionId":"p1","car')).toEqual({ title: '가', cards: [{ positionId: 'p1' }] }); expect(partial('아직')).toBeNull()
  })
})
