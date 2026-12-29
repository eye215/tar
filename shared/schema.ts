import { z } from 'zod'


export const zStyle = z.enum(['warm', 'balanced', 'cool', 'expert'])
export const zDetail = z.enum(['brief', 'normal', 'deep'])
export const zOrientation = z.enum(['upright', 'reversed'])
export const zOutcomeStatus = z.enum(['happened', 'partial', 'not_happened', 'ongoing'])
export const zQuestion = z.string().trim().min(1, '질문을 입력해 주세요').max(2000, '질문은 2,000자까지 쓸 수 있어요')

export const zPosition = z.object({
  id: z.string().regex(/^[a-zA-Z0-9_-]{1,24}$/),
  label: z.string().trim().min(1).max(40),
  purpose: z.string().trim().min(1).max(200),
  x: z.number().int().min(0).max(14),
  y: z.number().int().min(0).max(14),
})
export const zSpread = z.object({
  name: z.string().trim().min(1).max(60),
  layout: z.string().max(20).default('grid'),
  positions: z.array(zPosition).min(1).max(15),
}).superRefine((s, ctx) => {
  if (new Set(s.positions.map(p => p.id)).size !== s.positions.length) ctx.addIssue({ code: 'custom', message: '포지션 id 중복' })
  if (new Set(s.positions.map(p => `${p.x},${p.y}`)).size !== s.positions.length) ctx.addIssue({ code: 'custom', message: '좌표 중복' })
})
export const ACTIONS = ['new', 'clarify', 'reinterpret', 'supplement', 'compare', 'chat'] as const
export const zPlan = z.object({
  action: z.enum(ACTIONS),
  reason: z.string().max(600),
  spread: zSpread.nullable(),
  clarification: z.string().max(400).nullable(),
}).superRefine((p, ctx) => {
  const draws = p.action === 'new' || p.action === 'supplement'
  if (draws !== (p.spread !== null)) ctx.addIssue({ code: 'custom', message: 'action과 spread 불일치' })
  if (p.action === 'clarify' && !p.clarification) ctx.addIssue({ code: 'custom', message: 'clarification 필요' })
})

const text = z.string().trim().min(1).max(3000)
const list = z.array(z.string().trim().min(1).max(600)).max(10)
export const zInterpretation = z.object({
  title: z.string().trim().min(1).max(120),
  summary: text,
  /** 현재 상황 종합과 앞으로의 흐름. AI 해석에만 있다 */ situation: text.optional(), flow: text.optional(),
  keywords: z.array(z.string().min(1).max(40)).max(12),
  cards: z.array(z.object({
    cardId: z.string(), positionId: z.string(), orientation: zOrientation,
    traditional: text, contextual: text, shadow: text,
  })).min(1).max(15),
  /** 뒤쪽 항목은 글이 끊겨 빠질 수 있다. 비어 있으면 화면에서 그 칸을 뺀다 */ relationships: z.string().trim().max(3000), opportunities: list, obstacles: list, overall: z.string().trim().max(3000),
  advice: list, alternatives: list, followups: list, limitations: text,
})

export const zSettings = z.object({
  reverse_enabled: z.boolean(), style: zStyle, detail: zDetail,
  provider: z.string().max(20), model: z.string().max(80).nullable(),
  memory_scope: z.enum(['none', 'conversation', 'topic']), ai_consent: z.boolean(),
})

export type Style = z.infer<typeof zStyle>
export type Detail = z.infer<typeof zDetail>
export type Orientation = z.infer<typeof zOrientation>
export type Position = z.infer<typeof zPosition>
export type Spread = z.infer<typeof zSpread>
export type Plan = z.infer<typeof zPlan>
export type Interpretation = z.infer<typeof zInterpretation>
export type Settings = z.infer<typeof zSettings>
export type OutcomeStatus = z.infer<typeof zOutcomeStatus>

export type ReadingStatus = 'draft' | 'planning' | 'planned' | 'shuffling' | 'selecting' | 'locked' | 'revealed' | 'interpreting' | 'completed' | 'abandoned' | 'sealed'
export type PickedCard = {
  positionId: string; order: number; slot: number | null; revealed: boolean
  cardId?: string; orientation?: Orientation   // 공개된 카드에만 존재
}
export type InterpretationRow = {
  id: string; version: number; provider: string; model: string; style: Style; detail: Detail; focus: string | null
  result: Interpretation; source: 'ai' | 'local'; notice: string | null; created_at: string
  /** 응답에 걸린 시간, 1순위가 아닌 모델이 대신 답했는지, 상담 종류 */ ms: number | null; fallback: boolean; task: string | null
}
export type Reading = {
  id: string; conversation_id: string; parent_id: string | null; question: string; reason: string; spread: Spread
  source: 'digital' | 'physical'; deck_name: string | null; planned_by: string; status: ReadingStatus; version: number; created_at: string
  deck: { id: string; commitment: string; reverse_enabled: boolean; sealed: boolean; integrity: 'ok' | 'partial' } | null
  cards: PickedCard[]; usedSlots: number[]; interpretations: InterpretationRow[]
}
export type Message = { id: string; role: 'user' | 'assistant'; kind: string; content: string; reading_id: string | null; created_at: string }
export type Conversation = {
  id: string; topic_id: string; topic_title: string; title: string; favorite: boolean; deleted_at: string | null
  messages: Message[]; readings: Reading[]
}
export type SealedDeck = {
  deckId: string; commitment: string; nonce: string; reverseEnabled: boolean; integrity: 'ok' | 'partial'
  slots: { slot: number; cardId: string; orientation: Orientation }[]
}
export type Outcome = { id: string; topic_id: string; reading_id: string | null; occurred_at: string; status: OutcomeStatus; note: string; created_at: string }
