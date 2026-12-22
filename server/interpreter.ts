import { cardOf, CARDS, ORIENTATION_KO, SUITS } from '../shared/cards.ts'
import type { Detail, Interpretation, Orientation, Spread, Style } from '../shared/schema.ts'
import { domainOf } from './planner.ts'
import { clip, josa, pick } from './text.ts'

export type ConfirmedCard = { positionId: string; cardId: string; orientation: Orientation }
export type InterpretInput = { question: string; focus: string | null; spread: Spread; cards: ConfirmedCard[]; style: Style; detail: Detail }

/** 그 자체로 권하거나 '힘'이라고 부르면 어색한 키워드 */
const HARD = new Set(CARDS.flatMap(c => [...c.upright, ...c.reversed]).filter(k => !['해방', '속박 인식', '혼란 완화', '긴장 완화', '부담 완화', '회복', '화해', '고백', '지원', '성장', '수용', '새 관심', '현실 점검', '관습 거부'].includes(k)
  && /무모|부족|기만|낭비|혼란|무시|과잉|의존|통제|경직|독단|불일치|갈등|상실|충돌|저하|충동|고립|회피|저항|불안|불공정|정체|희생|종결|미련|불균형|집착|속박|유혹|급변|붕괴|충격|낙담|불확실|두려움|지연|과신|의심|미완성|망설|제한|자만|압도|포기|혼선|소진|방어|부담|과부하|산만|미숙|성급|질투|억압|공허|불화|소외|권태|후회|떠남|가치 충돌|공상|변덕|이상화|조종|교착|우유부단|상처|슬픔|대가|원한|실패|제약|무력|걱정|고통|소문|무모함|공격|냉담|편견|남용|품질|결핍|조건부|조급|불만|완벽주의|과소비|미루|완고|경쟁|의견|오류|어려움|경계|고독/.test(k)))
type Role = 'past' | 'now' | 'block' | 'chance' | 'other' | 'advice' | 'flow' | 'any'
function roleOf(label: string): Role {
  if (/상대/.test(label)) return 'other'
  if (/조언|대안|행동|준비|수용|통합|한 걸음|내려놓/.test(label)) return 'advice'
  if (/장애|위험|약점|갈등|변수|방어|놓친/.test(label)) return 'block'
  if (/기회|강점|자원|역량|공통점|목표|바람/.test(label)) return 'chance'
  if (/과거|기반|원인/.test(label)) return 'past'
  if (/전개|전망|미래|결과|흐름|주$|월$|종합/.test(label)) return 'flow'
  if (/현재|상황|문제|^나$|자신|자아|의식|표면|감정|메시지/.test(label)) return 'now'
  return 'any'
}
const SAY: Record<Role, ((k: string, k2: string) => string)[]> = {
  past: [(k, b) => `지금에 이르기까지 ${josa(k, '이/가')} 바탕에 깔려 있었다고 읽을 수 있어요. ${josa(b, '이/가')} 그때 어떤 역할을 했는지 떠올려 보세요.`, (k, b) => `지나온 시간의 열쇳말은 ${josa(k, '이에요/예요')}. ${josa(b, '과/와')} 맞닿는 기억이 있다면 거기서 실마리를 찾아보세요.`],
  now: [(k, b) => `지금의 중심에는 ${josa(k, '이/가')} 놓여 있어요. ${josa(b, '이/가')} 요즘 어디에서 느껴지는지 살펴보세요.`, (k, b) => `현재를 비추는 단어는 ${josa(k, '과/와')} ${josa(b, '이에요/예요')}. 둘 중 더 와닿는 쪽이 지금 마음이 머무는 곳일 수 있어요.`],
  block: [(k, b) => `속도를 늦추는 지점으로 ${josa(k, '을/를')} 떠올려 볼 수 있어요. ${josa(b, '이/가')} 지나치거나 모자라지는 않은지 점검해 보세요.`, (k, b) => `여기서는 ${josa(k, '이/가')} 걸림돌로 작용할 수 있어요. ${josa(b, '을/를')} 피하기보다 크기를 재어보는 편이 도움이 돼요.`],
  chance: [(k, b) => `기댈 수 있는 힘은 ${josa(k, '이에요/예요')}. ${josa(b, '을/를')} 이미 조금이라도 쓰고 있는 곳이 있다면 그쪽을 넓혀 보세요.`, (k, b) => `${josa(k, '이/가')} 열리는 문처럼 놓였어요. ${josa(b, '으로/로')} 이어질 작은 시도를 하나 정해보면 좋아요.`],
  other: [(k, b) => `상대의 실제 마음을 알려주는 자리는 아니에요. 다만 상대 입장에서 ${josa(k, '과/와')} ${josa(b, '이/가')} 중요할 수 있다고 상상해 보면 대화의 단서가 생겨요.`],
  advice: [(k, b) => `카드가 건네는 태도는 ${josa(k, '이에요/예요')}. ${josa(b, '을/를')} 염두에 두고 이번 주에 할 수 있는 가장 작은 행동부터 골라보세요.`, (k, b) => `${josa(k, '을/를')} 의식적으로 선택해 보라는 상징이에요. ${josa(b, '이/가')} 함께 움직일 때 균형이 잡혀요.`],
  flow: [(k, b) => `지금의 흐름이 이어진다면 ${josa(k, '이/가')} 주제로 떠오를 수 있어요. 정해진 결말이 아니니, ${josa(b, '을/를')} 어떻게 다룰지는 바꿀 수 있어요.`, (k, b) => `앞으로의 분위기는 ${josa(k, '과/와')} 닿아 있어요. ${josa(b, '이/가')} 보이기 시작하면 방향을 다시 점검할 때예요.`],
  any: [(k, b) => `이 자리에서는 ${josa(k, '이/가')} 두드러져요. ${josa(b, '과/와')} 연결되는 장면이 있는지 떠올려 보세요.`, (k, b) => `‘${k}’라는 말 앞에서 어떤 장면이 떠오르나요? ${josa(b, '을/를')} 함께 두고 보면 의미가 또렷해져요.`],
}

export function interpretLocal(input: InterpretInput): Interpretation {
  const { style, detail, spread } = input
  const q = input.focus ?? input.question, asked = input.question.replace(/ \(보충: .*$/s, '')
  // 재해석이면 같은 카드의 다른 키워드를 앞에 두어 관점을 바꾼다 (카드와 방향은 그대로)
  const turn = (k: string[]) => (input.focus && k.length > 1 ? [...k.slice(1), k[0]!] : k)
  const cards = input.cards.map(c => {
    const card = cardOf(c.cardId)
    const pos = spread.positions.find(p => p.id === c.positionId)!
    const keys = turn(card[c.orientation]), opposite = card[c.orientation === 'upright' ? 'reversed' : 'upright']
    const good = keys.find(k => !HARD.has(k)) ?? opposite.find(k => !HARD.has(k)) ?? null
    return { ...c, card, pos, keys, opposite, role: roleOf(pos.label), hard: HARD.has(keys[0]!), good }
  })
  const reversed = cards.filter(c => c.orientation === 'reversed').length
  const majors = cards.filter(c => c.card.arcana === 'major')
  const suitCount = Object.entries(SUITS).map(([id, s]) => ({ ...s, n: cards.filter(c => c.card.suit === id).length })).sort((a, b) => b.n - a.n)
  const lead = suitCount[0]!

  const result = cards.map(c => {
    const second = c.keys[1] ?? c.opposite[0]!
    let traditional = `${josa(c.card.name_ko, '은/는')} ${ORIENTATION_KO[c.orientation]}일 때 전통적으로 ${josa(c.keys.join(', '), '을/를')} 뜻해요.`
    if (detail !== 'brief' && c.card.arcana === 'major') traditional += ` 그림의 상징은 '${c.card.symbol}'이에요.`
    if (style === 'expert' || detail === 'deep') traditional += c.card.suit
      ? ` ${josa(SUITS[c.card.suit]!.ko, '은/는')} ${josa(SUITS[c.card.suit]!.theme, '을/를')} 다루는 슈트예요.`
      : ' 메이저 아르카나라서 일상적인 사건보다 큰 주제를 가리키는 카드로 봐요.'
    const wants = c.role === 'chance' || c.role === 'advice'
    let contextual = c.hard && wants ? c.good
      ? `이 자리에 ${josa(c.keys[0]!, '이/가')} 놓인 건, 먼저 그 무게를 알아주라는 신호로 읽을 수 있어요. 그다음 ${josa(c.good, '으로/로')} 한 걸음 옮겨보는 것이 이 카드가 남겨둔 길이에요.`
      : `이 자리에 ${josa(c.keys[0]!, '이/가')} 놓였어요. 억지로 좋게 보기보다, 무엇이 힘든지 이름을 붙여보는 것부터가 도움이 돼요.`
      : pick(SAY[c.role], c.cardId + c.positionId + (input.focus ? '다시' : ''))(c.keys[0]!, second)
    if (style === 'cool') contextual = contextual.split('. ')[0]!.replace(/\.?$/, '.') + ` 확인할 것은 하나, ${josa(c.keys[0]!, '이/가')} 실제로 있는지예요.`
    if (detail === 'deep') contextual += ` 이 자리가 묻는 것은 '${c.pos.purpose}'이고, 카드의 뜻도 그 범위 안에서만 읽었어요.`
    const shadow = c.hard ? c.good ? `${josa(c.keys[0]!, '은/는')} 이 카드의 전부가 아니에요. ${josa(c.good, '으로/로')} 이어질 여지도 함께 담겨 있어요.` : `${josa(c.keys[0]!, '을/를')} 부풀리지도 외면하지도 않는 게 중요해요.`
      : c.orientation === 'upright'
      ? `균형을 잃으면 ${josa(c.opposite.join(', '), '으로/로')} 기울 수 있어요.`
      : `${josa(c.keys[0]!, '을/를')} 알아차리면 ${josa(c.opposite[0]!, '으로/로')} 돌아올 여지가 있어요.`
    return { cardId: c.cardId, positionId: c.positionId, orientation: c.orientation, traditional, contextual, shadow }
  })

  const rel: string[] = []
  if (cards.length === 1) rel.push('한 장으로 본 리딩이라 카드 사이의 관계 대신 이 한 장의 뜻에 집중했어요.')
  else {
    if (majors.length * 2 >= cards.length) rel.push(`${cards.length}장 중 ${majors.length}장이 메이저 아르카나예요. 사소한 사건보다 큰 전환이나 태도에 관한 이야기로 읽혀요.`)
    if (lead.n >= 2) rel.push(`${josa(lead.ko, '이/가')} ${lead.n}장으로 가장 많아서 ${josa(lead.theme, '이/가')} 이 고민의 무게중심이에요.`)
    const missing = suitCount.filter(s => s.n === 0)
    if (cards.length >= 5 && missing.length === 1) rel.push(`반대로 ${josa(missing[0]!.ko, '이/가')} 한 장도 없으니 ${missing[0]!.theme} 쪽을 놓치고 있지 않은지 돌아보세요.`)
    const nums = new Map<number, string[]>()
    for (const c of cards.filter(c => c.card.suit)) nums.set(c.card.number, [...(nums.get(c.card.number) ?? []), c.card.name_ko])
    for (const names of nums.values()) if (names.length > 1) rel.push(`${josa(names.join(', '), '은/는')} 같은 수의 카드라 비슷한 단계의 주제가 반복되고 있어요.`)
    const a = cards[0]!, b = cards.at(-1)!
    rel.push(`첫 자리 '${a.pos.label}'의 ${a.keys[0]}에서 마지막 '${b.pos.label}'의 ${josa(b.keys[0]!, '으로/로')} 이어지는 흐름이에요.`)
    if (reversed) rel.push(`역방향은 ${reversed}장이에요. 나쁜 뜻이라기보다 안으로 향하거나 조율이 필요한 힘으로 봐요.`)
  }

  const good = cards.filter(c => c.good && c.role !== 'block' && (!c.hard || c.role === 'chance'))
  const hard = cards.filter(c => c.role === 'block' || c.hard)
  const advise = cards.filter(c => c.role === 'advice')
  const tip = advise[0] ?? cards.at(-1)!
  const first = cards[0]!, anchor = tip.good ?? '지금의 감정'
  const open = { warm: '천천히 같이 볼게요. ', balanced: '', cool: '핵심만 볼게요. ', expert: '구조부터 정리하면, ' }[style]
  // '준비 카드를 더 자세히'처럼 한 자리를 짚으면 그 자리를 앞세운다
  const spot = input.focus ? cards.find(c => input.focus!.includes(`'${c.pos.label}'`) || input.focus!.includes(c.card.name_ko)) ?? cards.find(c => c.pos.label.length > 1 && input.focus!.includes(c.pos.label)) : undefined
  const told = spot && result[cards.indexOf(spot)]!
  const topic = domainOf(input.question + ' ' + q)
  const caution = topic === 'health' ? ' 건강에 관한 판단은 꼭 의료진과 상의해 주세요.' : topic === 'money' || topic === 'deal' ? ' 돈이나 계약에 관한 결정은 실제 자료와 전문가 의견으로 확인해 주세요.' : ''
  const limit = { brief: 1, normal: 2, deep: 4 }[detail]
  return {
    title: clip(spot ? `${spot.pos.label}: ${spot.card.name_ko} 다시 보기` : cards.length === 1 || first.keys[0] === anchor ? `${first.pos.label}: ${first.card.name_ko}` : `${josa(first.keys[0]!, '과/와')} ${anchor} 사이에서`, 120),
    summary: told ? `'${spot!.pos.label}' 자리의 ${josa(spot!.card.name_ko, '을/를')} 자세히 볼게요. ${told.contextual} ${told.shadow}` : `${input.focus ? '같은 카드를 다른 쪽에서 보면, ' : open}“${clip(asked, 60)}”에 대해 카드는 ${josa(first.keys[0]!, '을/를')} 먼저 보여줘요. ${cards.length > 1 ? `그리고 '${tip.pos.label}' 자리에서 ${josa(anchor, '을/를')} 건네고 있어요.` : `${josa(first.keys[1] ?? first.keys[0]!, '을/를')} 하루의 거울로 삼아보세요.`}`,
    keywords: [...new Set(cards.map(c => c.keys[0]!))].slice(0, 6),
    cards: result,
    relationships: (detail === 'brief' ? rel.slice(0, 1) : rel).join(' '),
    opportunities: good.slice(0, limit).map(c => `${c.pos.label}: ${josa(c.good!, '을/를')} 살릴 여지가 있어요.`),
    obstacles: hard.slice(0, limit).map(c => `${c.pos.label}: ${josa(c.hard ? c.keys[0]! : c.opposite[0]!, '을/를')} 살펴보세요.`),
    overall: `${reversed * 2 > cards.length ? '바깥으로 밀어붙이기보다 안쪽을 먼저 정리하라는 분위기가 강해요.' : '이미 가진 힘을 바깥으로 써볼 만한 분위기예요.'} ${josa(tip.card.name_ko, '이/가')} 가리키는 ${josa(anchor, '을/를')} 기준점으로 두면 다음 선택이 조금 단순해질 거예요. 카드는 결과를 정하지 않아요. 어떤 뜻이 마음에 걸렸는지가 더 중요한 단서예요.`,
    advice: (advise.length ? advise : [tip]).slice(0, limit).map(c => `${c.good ? `‘${c.good}’에 가까워질 수 있는 일을` : '마음을 돌볼 수 있는 일을'} 하나만 정해, 날짜를 붙여 적어보세요.`)
      .concat(detail === 'brief' ? [] : ['며칠 뒤 이 리딩을 다시 열어 실제로 어땠는지 비밀 일지에 남겨보세요.']),
    alternatives: detail === 'brief' ? [] : [`${josa(first.card.name_ko, '을/를')} 상황이 아니라 나의 태도로 읽으면, ${josa(first.keys.at(-1)!, '이/가')} 지금 필요한 질문일 수 있어요.`],
    followups: [`'${tip.pos.label}' 카드를 더 자세히 설명해줘`, ...(cards.length < 15 ? ['조언 카드 한 장 더 뽑아줘'] : []), '다른 관점으로 다시 해석해줘'],
    limitations: `상징적 해석이며 사실 확인이 아니에요. 미래나 다른 사람의 마음을 알려주지 않아요.${caution}`,
  }
}

export type Digest = { question: string; date: string; cards: { label: string; cardId: string; orientation: Orientation }[]; outcomes: string[] }
export function compareLocal(ds: Digest[]): string {
  if (ds.length < 2) {
    const d = ds[0]!
    return `아직 이 상담에는 리딩이 하나뿐이에요. “${clip(d.question, 40)}”에서는 ${josa(d.cards.map(c => cardOf(c.cardId)[c.orientation][0]).slice(0, 4).join(', '), '이/가')} 눈에 띄었어요. 리딩이 하나 더 쌓이면 나란히 비교해 드릴게요.`
  }
  const seen = new Map<string, number>()
  for (const d of ds) for (const id of new Set(d.cards.map(c => c.cardId))) seen.set(id, (seen.get(id) ?? 0) + 1)
  const repeats = [...seen].filter(([, n]) => n > 1).map(([id]) => cardOf(id).name_ko)
  const lines = ds.map(d => {
    const rev = d.cards.filter(c => c.orientation === 'reversed').length
    const base = `· ${d.date} “${clip(d.question, 36)}”: ${d.cards.slice(0, 4).map(c => cardOf(c.cardId)[c.orientation][0]).join(', ')} (${d.cards.length}장 중 역방향 ${rev}장)`
    return d.outcomes.length ? `${base}\n  실제 기록: ${d.outcomes.join(' / ')}` : base
  })
  return `리딩 ${ds.length}개를 나란히 정리했어요.\n${lines.join('\n')}\n${repeats.length ? `${josa(repeats.join(', '), '이/가')} 반복해서 나왔어요. 우연이지만, 그 상징을 어떻게 받아들였는지 비교해 보면 마음의 변화가 보여요.` : '겹친 카드는 없어요. 질문이 어떻게 달라졌는지를 따라가 보는 편이 더 도움이 돼요.'}`
}
export function chatLocal(q: string, hasReading: boolean): string {
  if (/고마|감사/.test(q)) return '저도 이야기 나눠서 좋았어요. 나중에 실제로 어떻게 됐는지 비밀 일지에 남겨두면 다음 상담 때 함께 볼 수 있어요.'
  if (/안녕|하이|ㅎㅇ/.test(q)) return '어서 와요, 별냥이 점술소예요. 요즘 마음에 걸리는 일을 편하게 적어주세요.'
  return hasReading ? '네, 듣고 있어요. 지금 카드로 더 알고 싶은 자리가 있거나 새로 궁금한 일이 생기면 말해주세요.' : '네, 듣고 있어요. 카드로 살펴보고 싶은 일이 있으면 어떤 상황인지 적어주세요.'
}
