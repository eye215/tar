import { J, type Q } from './db.ts'
import { ApiError } from './errors.ts'

/** 자동 순서에서 같은 계열이 여러 회사에 있을 때 먼저 쓰는 순서. Mistral 직접 연결은 무료 호출이 안 되고 Groq는 가입 전이라 여기 없다. */
export const PROVIDERS = ['openrouter', 'gemini', 'cloudflare', 'nvidia'] as const
export type Provider = (typeof PROVIDERS)[number]
export const PROVIDER_LABEL: Record<string, string> = { openrouter: 'OpenRouter', gemini: 'Google Gemini', cloudflare: 'Cloudflare AI', nvidia: 'NVIDIA' }
type WorkersAi = { run(model: string, input: unknown): Promise<any>; models?(p: unknown): Promise<any[]> }
export type AiEnv = {
  keys: Partial<Record<string, string>>
  /** 소유자가 무료 전용 키라고 직접 확인한 제공자 목록 */
  freeConfirmed: string[]
  /** Cloudflare Workers AI 바인딩 (키 없이 쓴다) */ ai?: WorkersAi
  fetch?: typeof fetch
}
export const usable = (env: AiEnv, p: string) => (PROVIDERS as readonly string[]).includes(p) && env.freeConfirmed.includes(p) && !!(p === 'cloudflare' ? env.ai : env.keys[p])

/** neurons: Cloudflare 출력 100만 토큰당 소모량. dead: 호출해 보니 더는 무료로 쓸 수 없던 모델 */
export type Model = { key: string; provider: Provider; id: string; name: string; context: number | null; json: boolean; free: boolean; why: string; neurons?: number; dead?: string;
  /** 무료인지 문서로는 확인하지 못했지만, 결제가 연결되지 않은 키라 돈이 나갈 수 없어서 주인이 직접 켤 수 있는 모델 */ opt?: boolean }
export type Catalog = { models: Model[]; sync: Partial<Record<Provider, { at: string; ok: boolean; count: number; error: string | null }>> }

/** 모델 계열. 새 버전이 나와도 같은 계열이면 순서를 그대로 물려받는다. 위에서부터 먼저 맞는 것. */
const FAMILY: [string, string, RegExp][] = [
  ['nemotron-ultra', 'Nemotron Ultra', /nemotron.*ultra/], ['nemotron-super', 'Nemotron Super', /nemotron.*super|nemotron-3-120b/], ['nemotron-lightning', 'Nemotron Lightning', /nemotron.*lightning/], ['nemotron-nano', 'Nemotron Nano', /nemotron/],
  ['gemini-flash-lite', 'Gemini Flash-Lite', /gemini.*flash-lite/], ['gemini-flash', 'Gemini Flash', /gemini.*flash/], ['gemini-pro', 'Gemini 고성능', /gemini/],
  ['glm-flash', 'GLM Flash', /glm.*flash/], ['glm', 'GLM', /glm/], ['intellect', 'INTELLECT', /intellect/], ['gpt-oss-120b', 'GPT-OSS 120B', /gpt-oss-120b/], ['gpt-oss-20b', 'GPT-OSS 20B', /gpt-oss-20b/],
  ['deepseek', 'DeepSeek', /deepseek/], ['qwen', 'Qwen', /qwen|qwq/], ['gemma', 'Gemma', /gemma/], ['llama', 'Llama', /llama/], ['mistral', 'Mistral', /mistral|magistral|ministral|mixtral/], ['lfm', 'LFM', /lfm/],
]
export const family = (id: string) => FAMILY.find(([, , re]) => re.test(id.toLowerCase()))?.[0] ?? 'other'
/** 비교할 때 쓰는 큰 갈래. Nemotron Super와 Ultra는 같은 갈래로 본다. */
export const lineage = (id: string) => family(id).split('-')[0]!
export const FAMILY_LABEL: Record<string, string> = Object.fromEntries(FAMILY.map(([k, l]) => [k, l]))

export const TASKS = { analyze: '질문 분석', spread: '배열 만들기', read: '일반 해석', deep: '심층 해석', chat: '이어서 묻기', review: '지난 상담 종합', summary: '요약' } as const
export type Task = keyof typeof TASKS
export type Routes = Record<Task, string[]>
export const ROUTES: Routes = {
  // 배열을 정하는 일은 기다리는 시간이 길면 안 된다. 실제 점검에서 1~3초 만에 답한 계열을 앞에 둔다
  analyze: ['gemini-flash-lite', 'gpt-oss-120b', 'gemini-flash', 'llama', 'nemotron-super'],
  spread: ['gemini-flash-lite', 'gpt-oss-120b', 'gemini-flash', 'llama', 'nemotron-super'],
  // 풀이도 실제 점검에서 빨리 답한 계열부터 부른다. 생각이 길어 느린 계열(Nemotron, Qwen)은 뒤에 둔다
  read: ['gpt-oss-120b', 'gemini-flash', 'gemini-flash-lite', 'llama', 'nemotron-super'],
  deep: ['gpt-oss-120b', 'gemini-flash', 'gemini-flash-lite', 'nemotron-ultra', 'glm', 'nemotron-super'],
  chat: ['gpt-oss-120b', 'gemini-flash', 'gemini-flash-lite', 'llama', 'nemotron-super'],
  review: ['nemotron-ultra', 'gemini-pro', 'glm', 'gpt-oss-120b', 'nemotron-super'],
  summary: ['gemini-flash-lite', 'gpt-oss-20b', 'nemotron-lightning', 'nemotron-nano', 'gemma'],
}
/** on·off는 주인이 직접 켜고 끈 모델 */
export type Prefs = { routes: Partial<Routes>; on: string[]; off: string[] }

// 대화용이 아니거나(임베딩·안전 검사·코드 전용 등) 가격이 바뀔 수 있는 별칭(latest)
const NOT_CHAT = /embed|rerank|reward|guard|safety|retriev|parse|content|coder|code|math|ocr|translat|tts|image|audio|live|robotics|computer|lyria|toolcall|draft|vision|whisper|fuyu|kosmos|neva|vila|deplot|paligemma|recurrentgemma|starcoder|bge|clip|latest|deep-research|lora|awq|-base/
/** Google 공식 가격표의 Free Tier에서 입력·출력이 모두 무료인 것을 확인한 모델 (2026-12-22). Gemma는 유료 요금 자체가 없다. */
const GEMINI_FREE = /^(gemini-3\.6-flash|gemini-3\.5-flash-lite|gemini-3\.1-flash-lite|gemma-.+)$/
/** Cloudflare 공식 가격 문서에서 결제 수단이 필요하다고 적힌 계열 */
const CF_PAID = /kimi|glm-5|deepseek-v4|inkling/
/** 공식 가격표의 출력 소모량. 목록 조회에 가격이 없을 때만 쓴다. */
const CF_NEURONS: Record<string, number> = { '@cf/openai/gpt-oss-120b': 68_182, '@cf/openai/gpt-oss-20b': 27_273, '@cf/nvidia/nemotron-3-120b-a12b': 136_364, '@cf/qwen/qwen3.8-27b': 290_909, '@cf/qwen/qwen3-30b-a3b-fp8': 30_475, '@cf/google/gemma-4-26b-a4b-it': 27_273 }
const USD_PER_NEURON = 0.011 / 1000

const model = (provider: Provider, id: string, o: Partial<Model> = {}): Model => ({ key: `${provider}:${id}`, provider, id, name: id.split('/').at(-1)!.replace(/:free$/, ''), context: null, json: false, free: true, why: '', ...o })
const cfModel = (id: string, o: Partial<Model> = {}): Model => {
  const neurons = o.neurons ?? CF_NEURONS[id], paid = CF_PAID.test(id)
  return model('cloudflare', id, { json: true, ...o, neurons, free: !paid && !!neurons, why: paid ? '결제 수단이 있어야 쓸 수 있어요' : neurons ? '하루 무료분 안에서만 써요' : '공식 가격을 확인하지 못해 꺼 뒀어요' })
}

const LIST: Record<Provider, (env: AiEnv, get: (url: string, headers?: Record<string, string>) => Promise<any>) => Promise<Model[]>> = {
  // 가격 0인 모델만 달라고 묻고, 요청당 요금처럼 따로 붙는 항목까지 모두 0인지 다시 확인한다
  openrouter: async (_, get) => ((await get('https://openrouter.ai/api/v1/models?max_price=0')).data as any[])
    .filter(m => Object.values(m.pricing ?? { x: 1 }).every(v => Number(v) === 0) && m.architecture?.output_modalities?.join() === 'text' && (m.id === 'openrouter/free' || m.id.endsWith(':free')) && !m.id.startsWith('~') && !NOT_CHAT.test(m.id) && !(m.expiration_date && new Date(m.expiration_date) < new Date()))
    .map(m => model('openrouter', m.id, { name: String(m.name).replace(/^.*?: | \(free\)$/g, ''), context: m.context_length ?? null, json: !!m.supported_parameters?.includes('structured_outputs'), why: '입력·출력 가격 0원' })),
  gemini: async (env, get) => ((await get('https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000', { 'x-goog-api-key': env.keys.gemini! })).models as any[])
    .map(m => ({ ...m, id: String(m.name).replace('models/', '') })).filter(m => m.supportedGenerationMethods?.includes('generateContent') && /^(gemini|gemma)-/.test(m.id) && !NOT_CHAT.test(m.id))
    .map(m => { const free = GEMINI_FREE.test(m.id); return model('gemini', m.id, { name: m.displayName ?? m.id, context: m.inputTokenLimit ?? null, json: m.id.startsWith('gemini'), free, opt: !free, why: free ? '공식 가격표의 무료 등급' : '무료 한도가 있는지 확인하지 못해 꺼 뒀어요. 테스트가 되면 켤 수 있어요' }) }),
  cloudflare: async env => (await env.ai!.models!({ task: 'Text Generation', per_page: 100, hide_experimental: false })).filter(m => !NOT_CHAT.test(m.name)).map(m => {
    const prop = (id: string) => (m.properties ?? []).find((p: any) => p.property_id === id)?.value
    let price: any = prop('price'); if (typeof price === 'string') try { price = JSON.parse(price) } catch { price = null }
    const out = Array.isArray(price) ? price.filter((p: any) => /token/i.test(p.unit)).map((p: any) => Number(p.price)).filter((n: number) => n > 0) : []
    return cfModel(m.name, { context: Number(prop('context_window')) || null, ...(out.length ? { neurons: Math.max(...out) / USD_PER_NEURON } : {}) })
  }),
  nvidia: async (env, get) => ((await get('https://integrate.api.nvidia.com/v1/models', { authorization: `Bearer ${env.keys.nvidia}` })).data as any[])
    .map(m => String(m.id)).filter(id => !NOT_CHAT.test(id)).map(id => model('nvidia', id, { why: '개발자 회원 무료 시험용' })),
}
/** 아직 한 번도 목록을 받지 못했을 때 쓰는, 공식 목록에서 직접 확인한 모델 */
const SEED: Model[] = [
  ...['nvidia/nemotron-3-ultra-550b-a55b:free', 'nvidia/nemotron-3.5-super-vl:free', 'z-ai/glm-5.3:free', 'prime-intellect/intellect-4:free', 'google/gemma-4-31b-it:free', 'openrouter/free'].map(id => model('openrouter', id, { json: /super-vl|glm|intellect|free$/.test(id) && !/ultra|gemma/.test(id), why: '입력·출력 가격 0원' })),
  ...['gemini-3.6-flash', 'gemini-3.5-flash-lite'].map(id => model('gemini', id, { json: true, why: '공식 가격표의 무료 등급' })),
  ...Object.keys(CF_NEURONS).map(id => cfModel(id)),
]

// 새 테이블이 아직 만들어지지 않은 짧은 순간에도 상담은 되게 한다
const missing = (e: unknown) => (e as any)?.code === '42P01'
export async function getState<T>(q: Q, owner: string, key: string): Promise<T | null> {
  try { return ((await q.query('select value from ai_state where owner_id = $1 and key = $2 and now() is not null', [owner, key]))[0]?.value as T | undefined) ?? null } catch (e) { if (missing(e)) return null; throw e }
}
export async function setState(q: Q, owner: string, key: string, value: unknown, must = false) {
  try { await q.query('insert into ai_state (owner_id, key, value) values ($1, $2, $3::text::jsonb) on conflict (owner_id, key) do update set value = excluded.value, updated_at = now()', [owner, key, J(value)]) }
  catch (e) { if (!missing(e)) throw e; if (must) throw new ApiError(503, 'not_ready', '저장할 자리를 만드는 중이에요. 잠시 뒤에 다시 해 주세요', true) }
}

/** 회사별 공식 목록을 받아 새로 저장한다. 목록에서 빠지거나 유료가 된 모델은 그대로 사라진다. 조회에 실패한 회사는 지난 목록을 유지한다. */
export async function syncCatalog(q: Q, owner: string, env: AiEnv): Promise<Catalog> {
  const old = await getState<Catalog>(q, owner, 'catalog'), next: Catalog = { models: [], sync: { ...old?.sync } }
  const get = async (url: string, headers: Record<string, string> = {}) => {
    const res = await (env.fetch ?? fetch)(url, { headers, signal: AbortSignal.timeout(12_000) })
    if (!res.ok) throw new Error(`http_${res.status}`)
    return res.json()
  }
  await Promise.all(PROVIDERS.filter(p => usable(env, p)).map(async p => {
    try {
      const list = await LIST[p](env, get)
      if (!list.length) throw new Error('empty')
      next.models.push(...list); next.sync[p] = { at: new Date().toISOString(), ok: true, count: list.length, error: null }
    } catch (e) {
      const error = /^(http_\d+|empty)$/.test((e as Error).message) ? (e as Error).message : (e as Error).name === 'TimeoutError' ? 'timeout' : 'network'
      const kept = (old?.models ?? SEED).filter(m => m.provider === p)
      next.models.push(...(kept.length ? kept : SEED.filter(m => m.provider === p))); next.sync[p] = { at: new Date().toISOString(), ok: false, count: kept.length, error }
    }
  }))
  next.models.sort((a, b) => a.key.localeCompare(b.key))
  await setState(q, owner, 'catalog', next)
  return next
}
const DAY = 86_400_000, HOUR = 3_600_000
/** 하루에 한 번(실패했으면 한 시간 뒤) 자동으로 다시 받는다. */
export async function loadCatalog(q: Q, owner: string, env: AiEnv): Promise<Catalog> {
  const c = await getState<Catalog>(q, owner, 'catalog')
  const stale = PROVIDERS.some(p => { const s = c?.sync[p]; return usable(env, p) && (!s || Date.now() - Date.parse(s.at) > (s.ok ? DAY : HOUR)) })
  return c && !stale ? c : syncCatalog(q, owner, env)
}
export const loadPrefs = async (q: Q, owner: string): Promise<Prefs> => ({ routes: {}, on: [], off: [], ...await getState<Prefs>(q, owner, 'prefs') })
/** 무료가 아니거나 사라진 것으로 드러난 모델은 바로 끈다. 다음 목록 조회 때 다시 확인된다. */
export async function markDead(q: Q, owner: string, key: string, reason: string) {
  const c = await getState<Catalog>(q, owner, 'catalog'), m = c?.models.find(m => m.key === key)
  if (m) { m.dead = reason; await setState(q, owner, 'catalog', c) }
}

export const enabled = (m: Model, p: Prefs) => !m.dead && !p.off.includes(m.key) && (m.free ? p.on.includes(m.key) || family(m.id) !== 'other' || m.id === 'openrouter/free' : !!m.opt && p.on.includes(m.key))
const newest = (a: Model, b: Model) => Number(b.id.includes('-vl')) - Number(a.id.includes('-vl')) || b.id.localeCompare(a.id, 'en', { numeric: true })
/** 정해 둔 계열 순서대로, 같은 계열 안에서는 회사 순서대로 늘어놓는다. 그래도 안 되면 켜져 있는 나머지를 쓴다. */
export function lineup(env: AiEnv, c: Catalog, p: Prefs, task: Task, first?: string): Model[] {
  const on = c.models.filter(m => usable(env, m.provider) && enabled(m, p)), out: Model[] = []
  const add = (list: Model[]) => { for (const pr of PROVIDERS) { const m = list.filter(m => m.provider === pr).sort(newest)[0]; if (m && !out.includes(m)) out.push(m) } }
  const order = p.routes[task] ?? ROUTES[task]
  for (const f of [...(first ? [first] : []), ...order]) add(on.filter(m => family(m.id) === f))
  for (const [f] of FAMILY) if (!order.includes(f) && f !== 'lfm') add(on.filter(m => family(m.id) === f))
  return [...out, ...on.filter(m => !out.includes(m)).sort((a, b) => Number(b.id === 'openrouter/free') - Number(a.id === 'openrouter/free'))]
}
