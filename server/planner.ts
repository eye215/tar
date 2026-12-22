import { presetById } from '../shared/cards.ts'
import type { Plan, Position, Spread } from '../shared/schema.ts'
import { clip, josa } from './text.ts'

export type PlanContext = {
  question: string
  /** 공개까지 끝난 리딩이 있는가 */ hasReading: boolean
  /** 직전 답이 명확화 질문이었다면 그 전 원래 질문 */ pendingQuestion: string | null
}

const PURPOSE: Record<string, string> = {
  현재: '지금 상황을 상징하는 흐름', 상황: '지금 놓인 상황의 핵심', 과거: '여기까지 오게 한 배경', 미래: '지금의 흐름이 이어질 때 떠오르는 모습',
  원인: '문제의 뿌리에 놓인 것', 문제: '가장 먼저 바라볼 문제', 장애: '속도를 늦추는 요소', 장애물: '속도를 늦추는 요소', 위험: '미리 살필 위험',
  기회: '활용할 수 있는 가능성', 조언: '지금 시도할 수 있는 태도나 행동', 대안: '다르게 접근할 방법', 준비: '미리 갖추면 좋은 것',
  전망: '지금의 흐름이 이어질 때 떠오르는 모습', 전개: '다음 국면의 분위기', '상대 관점의 상징': '상대의 실제 마음이 아니라, 상대 입장을 상상해 보는 상징',
  '숨은 변수': '아직 드러나지 않은 요소', '내가 놓친 점': '시야에서 빠져 있던 부분', '주변 환경': '나를 둘러싼 조건과 사람들',
  '활용할 강점': '이미 가지고 있는 힘', '다음 한 걸음': '가장 작게 시작할 수 있는 행동', '마음의 바람': '속으로 바라는 것', '내려놓을 것': '덜어내면 가벼워지는 것',
}
const purpose = (label: string) => PURPOSE[label] ?? `${label}에 대해 카드가 건네는 상징`
const EXTRA = ['숨은 변수', '활용할 강점', '주변 환경', '내가 놓친 점', '다음 한 걸음', '마음의 바람', '내려놓을 것', '원인', '기회', '위험', '전개', '과거', '준비', '대안', '전망']

export function buildSpread(name: string, labels: string[]): Spread {
  const n = Math.min(15, labels.length)
  const cols = n <= 3 ? n : n === 4 ? 2 : n <= 9 ? 3 : 4
  const positions: Position[] = labels.slice(0, 15).map((label, i) => ({
    id: `p${i + 1}`, label: clip(label, 40), purpose: clip(purpose(label), 200), x: i % cols, y: Math.floor(i / cols),
  }))
  return { name: clip(name, 60), layout: 'grid', positions }
}
const fromPreset = (id: string): Spread => {
  const p = presetById(id)
  if (p.layout !== 'grid') return { name: p.name, layout: p.layout, positions: p.positions.map(x => ({ ...x, purpose: purpose(x.label) })) }
  return buildSpread(p.name, p.positions.map(x => x.label))
}
function resize(s: Spread, n: number, first: string[] = []): Spread {
  const labels = s.positions.map(p => p.label)
  if (n < labels.length) {
    // 줄일 때는 '조언'처럼 마무리 역할인 마지막 자리를 남긴다
    const last = labels.at(-1)!
    return buildSpread(`${s.name} (${n}장)`, n === 1 ? [labels[0]!] : [...labels.slice(0, n - 1), last])
  }
  for (const e of [...first, ...EXTRA]) { if (labels.length >= n) break; if (!labels.includes(e)) labels.splice(-1, 0, e) }
  return buildSpread(`${s.name} (${n}장)`, labels)
}

const NUM: Record<string, number> = { 한: 1, 두: 2, 세: 3, 네: 4, 다섯: 5, 여섯: 6, 일곱: 7, 여덟: 8, 아홉: 9, 열: 10 }
export function requestedCount(q: string): number | null {
  const m = q.match(/(\d{1,2})\s*(?:장|카드)/) ?? q.match(/(한|두|세|네|다섯|여섯|일곱|여덟|아홉|열)\s*장/)
  if (!m) return null
  const n = NUM[m[1]!] ?? Number(m[1])
  return n >= 1 ? Math.min(15, n) : null
}

const RE = {
  noDraw: /(다시|새로|또|추가로|더)?\s*(뽑지\s*(마|말|않)|안\s*뽑|재추출\s*(금지|하지|없이|말)|카드\s*없이|기존\s*카드(로|만))/,
  thanks: /^(고마워|고맙|감사|안녕|하이|ㅎㅇ|응|네|넵|그래|오케이|ㅋ+|ㅎ+|좋아|알겠)[요습니다어!~.\sㅎㅋ]*$/,
  reinterpret: /재해석|다시\s*(해석|설명|풀어)|(더|좀)\s*(자세히|쉽게|깊이|구체적)|무슨\s*(뜻|의미)|어떤\s*(뜻|의미)|다른\s*(관점|시각)|풀이|이해가?\s*(안|어려)/,
  supplement: /보충|추가\s*(카드|로)|(한|두|세|네|\d+)\s*장\s*(만\s*)?더|더\s*뽑|카드\s*더|조언\s*카드/,
  compare: /비교|종합해|종합적|지난\s*(리딩|번)|이전\s*리딩|통틀어|전체적으로\s*정리|총정리/,
  fresh: /새\s*(로운)?\s*(질문|고민|덱|리딩)|새로\s*(뽑|봐)|다시\s*(뽑|섞)|처음부터/,
}
const DOMAIN: [string, RegExp][] = [
  ['reunion', /재회|헤어진|전\s?(남친|여친|애인|남자친구|여자친구)|다시\s*만날/],
  ['newlove', /새로운\s*(인연|사람|연애)|소개팅|솔로|언제\s*연애|인연/],
  ['love', /연애|사랑|남친|여친|남자\s?친구|여자\s?친구|애인|썸|짝사랑|고백|결혼|남편|아내|배우자|속마음|호감|좋아하는/],
  ['relation', /친구|가족|부모|엄마|아빠|동료|상사|팀장|시어머니|관계|사이|싸웠|다퉜/],
  ['partner', /동업|파트너십|공동\s*창업/], ['deal', /계약|협상|입찰|거래처/], ['compete', /경쟁|라이벌/],
  ['job', /이직|취업|면접|퇴사|입사|직장|회사|커리어|진로|승진/],
  ['money', /돈|금전|재정|투자|주식|코인|대출|빚|재물|월급|저축|부동산/],
  ['project', /프로젝트|사업|창업|시험|공부|합격|논문|작업|준비\s*중|개발|출시|런칭|외주|납품|고객사|클라이언트|포트폴리오/],
  ['health', /건강|병원|아프|수술|치료|검사\s*결과/], ['shadow', /그림자|숨은\s*감정|트라우마/],
  ['inner', /마음|불안|우울|외로|자존감|지쳤|무기력|나는\s*누구|내면|감정/],
]
/** 질문 전체에서 가장 많이 말한 주제를 고른다. 실제로 묻는 문장은 세 배로 치고, 비기면 위의 순서를 따른다. */
export function domainOf(q: string) {
  const asks = q.split(/[.?!\n]+/).filter(s => /앞으로|어떻게|어떨|될까|할까|궁금|알고\s*싶|봐\s*줘|해석|리딩|타로|전개/.test(s)).join('\n')
  const count = (s: string, re: RegExp) => s.match(new RegExp(re.source, 'g'))?.length ?? 0
  let best: string | null = null, top = 0
  for (const [name, re] of DOMAIN) { const n = count(q, re) + count(asks, re) * 2; if (n > top) { best = name; top = n } }
  return best
}
/** 일에 대한 긴 질문은 직접 언급한 걱정을 자리로 만든다. */
const WORK: [string, RegExp][] = [['본업과의 균형', /본업|병행/], ['함께하는 사람과의 협업', /협업|동업|팀원|파트너|같이\s*(일|하)/], ['고객과의 조율', /고객|클라이언트|요구\s*사항/], ['수익과 보상', /수익|매출|보수|돈/], ['일정과 완성도', /일정|기한|마감|완성/]]

const cleanOption = (s: string) => clip(s.trim().replace(/^(나는|저는|내가|제가|지금|혹시)\s+/, '').replace(/["'?]/g, '').split(/\s+/).slice(-3).join(' '), 14)
export function choicesOf(q: string): string[] | null {
  const vs = q.split(/\s+(?:vs\.?|VS\.?|아니면|또는|혹은)\s+/)
  if (vs.length >= 2 && vs.length <= 3) {
    return vs.map((s, i) => cleanOption(i === vs.length - 1 ? s.replace(/\s*(중에?|둘|셋|어느|어떤|뭐|무엇|뭘|어디).*$/, '') : s)).map((s, i) => s || 'ABC'[i]!)
  }
  const whether = [...q.matchAll(/([가-힣A-Za-z0-9 ]{1,24}?[가-힣]지)(?=[\s,?]|$)/g)].map(m => m[1]!).filter(s => (s.charCodeAt(s.length - 2) - 0xac00) % 28 === 8)   // '-ㄹ지'
  if (whether.length >= 2) return whether.slice(0, 3).map((s, i) => /말지$/.test(s) ? '하지 않기' : cleanOption(s) || 'ABC'[i]!)
  const m = q.match(/([가-힣A-Za-z0-9]{1,14}?)(?:이랑|랑|와|과|하고)\s*([가-힣A-Za-z0-9]{1,14})\s*중/)
  if (m) return [m[1]!, m[2]!]
  if (/세\s*가지\s*(선택|중)|셋\s*중/.test(q)) return ['A', 'B', 'C']
  if (/둘\s*중|두\s*가지\s*(선택|중)|양자택일/.test(q)) return ['A', 'B']
  return null
}

function isVague(q: string): boolean {
  const core = q.replace(/[?!.~\s]/g, '')
  if (/오늘|이번\s*(주|달)|올해|내일|운세|yes|no/i.test(q)) return false
  if (domainOf(q) || choicesOf(q) || requestedCount(q)) return core.length < 3
  return core.length < 8 || /^(타로|점|그냥|아무거나|뭐든|고민|좀)*(봐줘|봐주세요|보고싶어|있어|있어요|어떡하지|어떻게해|어떻게하지|모르겠어)*$/.test(core)
}

function newSpread(q: string): { spread: Spread; reason: string } {
  const n = requestedCount(q)
  const choices = choicesOf(q)
  const domain = domainOf(q)
  let spread: Spread, reason: string
  if (choices) {
    const labels = ['현재', ...choices.flatMap(c => [`${c}: 기회`, `${c}: 위험`, `${c}: 전망`])]
    spread = buildSpread(choices.length === 2 ? '두 갈래 길' : '세 갈래 길', labels)
    reason = `선택지가 ${choices.length === 2 ? '둘' : '셋'}이라, 같은 기준(기회·위험·전망)으로 나란히 놓고 볼 수 있게 골랐어요.`
  } else if (/켈틱/.test(q)) { spread = fromPreset('spread_21'); reason = '말씀하신 켈틱 크로스로 상황을 여러 겹으로 살펴볼게요.' }
  else if (/점성|하우스|인생\s*전반/.test(q)) { spread = fromPreset('spread_24'); reason = '삶의 여러 영역을 하나씩 짚어보기 좋은 배열이에요.' }
  else if (/올해|내년|연간|1년|일\s*년|신년/.test(q)) { spread = fromPreset('spread_26'); reason = '한 해를 달마다 나누어 보고, 전체 주제를 한 장으로 묶을게요.' }
  else if (/이번\s*달|다음\s*달|월간|한\s*달/.test(q)) { spread = fromPreset('spread_25'); reason = '한 달을 네 주로 나누어 흐름을 볼게요.' }
  else if (/오늘|내일|하루/.test(q) && (!domain || domain === 'inner')) { spread = fromPreset('spread_01'); reason = '하루를 비춰보는 질문이라 한 장이면 충분해요.' }
  else if (/yes|no\b|예스|될까\s*안|맞을까\s*아닐까/i.test(q) && q.length < 30) { spread = fromPreset('spread_02'); reason = '짧게 답을 구하는 질문이라 한 장으로 경향만 볼게요. 사실 여부를 판정하는 건 아니에요.' }
  else {
    const map: Record<string, [string, string]> = {
      reunion: ['spread_16', '지나온 관계와 지금의 나를 함께 봐야 하는 질문이에요.'],
      newlove: ['spread_17', '다가올 만남을 준비하는 관점으로 자리를 골랐어요.'],
      love: [/미래|앞으로|결혼|발전/.test(q) ? 'spread_18' : /속마음|마음|생각/.test(q) ? 'spread_15' : 'spread_14', '두 사람의 자리를 나누어 볼 수 있게 골랐어요. 상대 자리는 실제 속마음이 아니라 관점을 상상해 보는 상징이에요.'],
      relation: ['spread_15', '내 감정과 상대 관점을 나누어 볼 수 있게 골랐어요. 상대 자리는 실제 속마음이 아니라 상징이에요.'],
      partner: ['spread_13', '함께 일할 때의 공통점과 갈등 지점을 나누어 볼게요.'], deal: ['spread_09', '양쪽의 강약점과 변수를 함께 봐야 하는 질문이에요.'],
      compete: ['spread_10', '내 강약점과 경쟁 환경을 나누어 볼게요.'], job: ['spread_11', '역량, 기회, 준비할 점을 나누어 볼 수 있는 배열이에요.'],
      money: ['spread_12', '자원과 위험을 나누어 보는 배열이에요. 금전 결정은 실제 자료로 확인해 주세요.'], project: ['spread_08', '진행 중인 일의 강점과 위험, 다음 전개를 볼게요.'],
      health: ['spread_05', '몸 상태를 판단하는 대신, 이 상황을 대하는 마음을 살펴볼게요.'], shadow: ['spread_27', '숨은 감정을 차근차근 바라보는 배열이에요.'],
      inner: ['spread_05', '마음의 겉과 속을 나누어 보는 배열이에요.'],
    }
    const hit = domain ? map[domain] : undefined
    if (hit) { spread = fromPreset(hit[0]); reason = hit[1] }
    else if (/원인|왜|이유|해결|문제/.test(q)) { spread = fromPreset('spread_06'); reason = '원인과 대안을 나누어 보면 좋은 질문이에요.' }
    else if (/앞으로|미래|될까|언제/.test(q)) { spread = fromPreset('spread_03'); reason = '시간의 흐름을 따라 보는 게 어울리는 질문이에요.' }
    else { spread = fromPreset('spread_04'); reason = '상황과 걸림돌, 조언만 간결하게 볼게요.' }
    // 길거나 여러 갈래인 질문은 역할을 더한다
    const load = (q.match(/[?？]/g)?.length ?? 0) + (q.match(/그리고|하지만|그런데|근데|또한|게다가/g)?.length ?? 0) + Math.floor(q.length / 120)
    const said = domain === 'project' && q.length > 150 ? WORK.filter(([, re]) => re.test(q)).map(([l]) => l) : []
    if (!n && (load >= 2 || said.length)) {
      spread = { ...resize(spread, Math.min(15, spread.positions.length + Math.max(said.length, Math.min(3, load - 1))), said), name: `${spread.name} 확장` }
      reason += ' 이야기가 여러 갈래라 자리를 조금 더 넓혔어요.'
    }
  }
  if (n && n !== spread.positions.length) { spread = resize(spread, n); reason = `요청하신 ${n}장에 맞춰 자리를 정했어요.` }
  return { spread, reason }
}

const none = { spread: null, clarification: null }
export function planLocal(ctx: PlanContext): Plan {
  const q = ctx.question.trim()
  if (ctx.pendingQuestion) return { action: 'new', clarification: null, ...newSpread(`${ctx.pendingQuestion} ${q}`) }
  if (RE.thanks.test(q)) return { action: 'chat', reason: '가벼운 인사', ...none }
  const noDraw = RE.noDraw.test(q)
  // 상황을 새로 길게 적었으면 '종합적으로', '더 구체적' 같은 말이 섞여 있어도 새 질문으로 본다
  const story = q.length > 200 && !noDraw && !/지난\s*(리딩|번)|이전\s*리딩|같은\s*카드/.test(q)
  if (ctx.hasReading && !story) {
    if (RE.compare.test(q)) return { action: 'compare', reason: '지난 리딩을 함께 정리', ...none }
    if (noDraw) return { action: 'reinterpret', reason: '카드를 새로 뽑지 않고 같은 카드로 다시 읽기', ...none }
    if (RE.fresh.test(q)) return { action: 'new', clarification: null, ...newSpread(q) }
    if (RE.supplement.test(q)) {
      const n = Math.min(requestedCount(q) ?? 1, 15)
      const labels = /조언/.test(q) ? ['조언', ...EXTRA] : /변수|숨/.test(q) ? ['숨은 변수', ...EXTRA.slice(1)] : ['다음 한 걸음', ...EXTRA.filter(e => e !== '다음 한 걸음')]
      return { action: 'supplement', reason: `같은 덱에 남은 카드에서 ${josa(`${n}장`, '을/를')} 더 뽑아 보충할게요.`, spread: buildSpread('보충 카드', labels.slice(0, n)), clarification: null }
    }
    if (RE.reinterpret.test(q)) return { action: 'reinterpret', reason: '같은 카드를 질문에 맞춰 다시 읽기', ...none }
    if (isVague(q)) return { action: 'reinterpret', reason: '앞선 카드로 답할 수 있는 질문', ...none }
  } else if (!ctx.hasReading && noDraw) return { action: 'chat', reason: '카드 없이 대화', ...none }
  if (isVague(q)) return { action: 'clarify', reason: '질문의 주제를 알면 자리를 더 잘 고를 수 있음', spread: null, clarification: '어떤 일에 대한 고민인지 조금만 더 들려줄래요? 예를 들면 관계, 일, 돈, 마음 중 무엇에 가까운지, 가장 알고 싶은 한 가지는 무엇인지요.' }
  return { action: 'new', clarification: null, ...newSpread(q) }
}

/** 위기 신호는 카드로 다루지 않는다. */
export const isCrisis = (q: string) => /자살|자해|죽고\s*싶|죽어\s*버리|목숨을\s*끊|살기\s*싫|사라지고\s*싶/.test(q)
export const CRISIS_MESSAGE = '지금 많이 힘든 상태로 들려요. 이 이야기는 카드보다 사람과 먼저 나누면 좋겠어요. 자살예방상담전화 109(24시간), 정신건강상담 1577-0199로 바로 연결할 수 있고, 당장 위험하다면 119에 연락해 주세요. 가까이에 있는 믿을 만한 사람에게 곁에 있어 달라고 말해도 괜찮아요.'
