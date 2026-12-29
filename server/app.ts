import { Hono, type Context } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import { secureHeaders } from 'hono/secure-headers'
import { z } from 'zod'
import { isCard } from '../shared/cards.ts'
import { commitDeck } from '../shared/commitment.ts'
import { zDetail, zInterpretation, zOrientation, zOutcomeStatus, zQuestion, zSettings, zSpread, zStyle, type Conversation, type Reading, type SealedDeck, type Settings } from '../shared/schema.ts'
import { aiAdmin, chatWithAi, meaningsFor, gate, interpretWithAi, pickable, planWithAi, qualityTest, savePrefs, taskOf, testModel, zPrefs, type AiEnv } from './ai.ts'
import { family, lineage, syncCatalog, getState, setState } from './catalog.ts'
import { readSession, signSession, type Authenticate } from './auth.ts'
import { exportBackup, restoreBackup } from './backup.ts'
import { J, type Db, type Q } from './db.ts'
import { ApiError, badState, conflict, notFound } from './errors.ts'
import { chatLocal, compareLocal, interpretLocal, type ConfirmedCard, type Digest, type InterpretInput } from './interpreter.ts'
import { buildSpread, CRISIS_MESSAGE, isCrisis, planLocal } from './planner.ts'
import { loadReading, loadReadings, lockReading } from './readings.ts'
import { dealDeck, newNonce, shuffle } from './rng.ts'
import { clip } from './text.ts'
import { cardOf } from '../shared/cards.ts'

export type Deps = { db: Db; ownerEmail: string; secret: string; authenticate: Authenticate; ai: AiEnv; production: boolean; clientIp?: (c: Context) => string }
type Vars = { Variables: { owner: string; deps: Deps } }
type C = Context<Vars>

const COOKIE = 'bn_session', DAYS = 30
const DEFAULTS: Settings = { reverse_enabled: true, style: 'warm', detail: 'normal', provider: 'auto', model: null, memory_scope: 'conversation', ai_consent: true }
const zId = z.uuid()
const uuid = (c: C, name = 'id') => { const r = zId.safeParse(c.req.param(name)); if (!r.success) throw notFound(); return r.data }
async function body<T extends z.ZodType>(c: C, schema: T): Promise<z.infer<T>> {
  let json: unknown
  try { json = await c.req.json() } catch { throw new ApiError(400, 'bad_request', '요청 형식이 올바르지 않아요') }
  const r = schema.safeParse(json)
  if (!r.success) throw new ApiError(400, 'validation', r.error.issues[0]!.message)
  return r.data
}
async function getSettings(q: Q, owner: string): Promise<Settings> {
  const [s] = await q.query('select reverse_enabled, style, detail, provider, model, memory_scope, ai_consent from user_settings where owner_id = $1', [owner])
  return (s as Settings | undefined) ?? DEFAULTS
}
const addMessage = async (q: Q, owner: string, conv: string, role: string, kind: string, content: string, reading: string | null = null) => {
  await q.query('insert into messages (owner_id, conversation_id, role, kind, content, reading_id) values ($1,$2,$3,$4,$5,$6)', [owner, conv, role, kind, content, reading])
  await q.query('update conversations set updated_at = now() where id = $1', [conv])
}
const isDone = (r: Reading) => ['revealed', 'interpreting', 'completed', 'sealed'].includes(r.status)
const confirmed = (r: Reading): ConfirmedCard[] => r.cards.filter(c => c.revealed).map(c => ({ positionId: c.positionId, cardId: c.cardId!, orientation: c.orientation! }))

async function digests(q: Q, owner: string, rs: Reading[]): Promise<Digest[]> {
  if (!rs.length) return []
  const outs = await q.query('select reading_id, occurred_at, note, status from outcomes where owner_id = $1 and reading_id is not null', [owner])
  return rs.map(r => ({
    question: r.question, date: new Date(r.created_at).toISOString().slice(0, 10),
    cards: confirmed(r).map(c => ({ label: r.spread.positions.find(p => p.id === c.positionId)?.label ?? '', cardId: c.cardId, orientation: c.orientation })),
    outcomes: outs.filter(o => o.reading_id === r.id).map(o => clip(`${o.occurred_at} ${o.note || { happened: '일어남', partial: '일부 일어남', not_happened: '일어나지 않음', ongoing: '진행 중' }[o.status as 'happened']}`, 120)),
  }))
}

/** 외부로 보내는 맥락은 설정의 기억 범위 안에서 최소한으로 만든다. */
async function historyFor(q: Q, owner: string, s: Settings, conv: string | null, skip?: string) {
  if (!conv || s.memory_scope === 'none') return []
  const [c] = await q.query('select topic_id from conversations where id = $1 and owner_id = $2', [conv, owner])
  let rs = await loadReadings(q, owner, { conversation: conv })
  if (s.memory_scope === 'topic' && c) {
    const others = await q.query('select r.id from readings r join conversations c on c.id = r.conversation_id where c.topic_id = $1 and c.id <> $2 and c.deleted_at is null order by r.created_at desc limit 3', [c.topic_id, conv])
    if (others.length) rs = [...await loadReadings(q, owner, { ids: others.map(o => o.id) }), ...rs]
  }
  const msgs = await q.query(`select role, content from messages where conversation_id = $1 and kind in ('text','clarify','chat','compare') order by seq desc limit 10`, [conv])
  const [open] = await q.query(`select content from messages where conversation_id = $1 and role = 'user' order by seq limit 1`, [conv])
  const used = rs.filter(r => isDone(r) && r.id !== skip).slice(-5), ds = await digests(q, owner, used)
  // 앞에서 해 준 풀이도 함께 보내야 이어서 답할 수 있다. 바로 앞 풀이는 자세히, 그 전은 짧게
  const readings = used.map((r, i) => {
    const it = r.interpretations.findLast(x => !x.focus) ?? r.interpretations.at(-1), last = i === used.length - 1, d = ds[i]!
    return { ...d, cards: d.cards.map(k => ({ ...k, name: cardOf(k.cardId).name_ko })), answer: it ? { summary: clip(it.result.summary, last ? 600 : 300), overall: clip(it.result.overall, last ? 600 : 200), ...(last ? { cards: it.result.cards.map(k => ({ card: cardOf(k.cardId).name_ko, said: clip(k.contextual, 180) })), advice: it.result.advice.slice(0, 3).map(a => clip(a, 150)) } : {}) } : null }
  })
  return { opening: clip(open?.content ?? '', 2000), readings, messages: msgs.reverse().map(m => ({ role: m.role, content: clip(m.content, m.role === 'user' ? 2000 : 400) })) }
}

async function interpret(c: C, id: string, o: { style?: Settings['style']; detail?: Settings['detail']; focus?: string | null; other?: boolean; model?: string | null; local?: boolean }, onText?: (text: string, model: string) => void) {
  // 글자를 흘려보내는 요청은 화면을 떠나도 끝까지 써서 저장한다
  const { db, ai } = c.get('deps'), owner = c.get('owner'), halt = new AbortController(), signal = onText ? halt.signal : c.req.raw.signal
  // 한 리딩에는 가장 나중에 시작한 풀이만 남긴다. 중단했거나 새 요청이 들어오면 앞선 풀이는 AI 부르기를 멈추고 저장하지 않는다
  const run = crypto.randomUUID(), runKey = `run:${id}`
  const mine = async () => { const s = await getState<{ run: string }>(db, owner, runKey); return !s || s.run === run }
  const s = await getSettings(db, owner)
  const r = await db.tx(async q => {
    const row = await lockReading(q, owner, id)
    if (!['revealed', 'interpreting', 'completed', 'sealed'].includes(row.status)) throw badState('카드를 모두 공개한 뒤에 해석할 수 있어요')
    if (row.status === 'revealed') await q.query(`update readings set status = 'interpreting' where id = $1`, [id])
    return loadReading(q, owner, id)
  })
  await setState(db, owner, runKey, { run })
  // 쓰는 동안 몇 초마다 살아 있다는 표시를 남긴다. 표시가 끊기면 화면은 기다리지 않고 바로 다시 시작할 수 있다
  const beat = () => db.query(`update ai_state set updated_at = now() where owner_id = $1 and key = $2 and value->>'run' = $3`, [owner, runKey, run]).catch(() => {})
  const watch = onText ? setInterval(() => { void beat(); void mine().then(ok => { if (!ok) halt.abort() }, () => {}) }, 4000) : null
  try {
    const input: InterpretInput = { question: r.question, focus: o.focus ?? null, spread: r.spread, cards: confirmed(r), style: o.style ?? s.style, detail: o.detail ?? s.detail }
    const ais = r.interpretations.filter(i => i.source === 'ai')
    const g = gate(ai), useAi = g.ok && !o.local
    const res = useAi ? await interpretWithAi({ q: db, owner, env: ai, signal }, input, await historyFor(db, owner, s, r.conversation_id, o.focus ? undefined : id),
      { onText, ...(o.model ? { only: o.model } : o.other ? { avoid: ais.map(i => lineage(i.model)) } : input.focus && ais.length ? { first: family(ais.at(-1)!.model) } : {}) }) : null
    if (signal.aborted) throw new ApiError(499, 'aborted', '요청을 중단했어요', true)
    // AI가 답하지 못하면 기본 해석으로 몰래 바꾸지 않는다. 다시 시도할지, 다른 모델을 쓸지, 기본 해석을 볼지는 주인이 고른다
    if (res && !res.value) throw new ApiError(503, 'ai_failed', res.reason, true)
    if (!(await mine())) throw new ApiError(409, 'superseded', '다른 풀이 요청으로 바뀌었어요', false)
    const result = zInterpretation.parse(res?.value ?? interpretLocal(input))
    const notice = res?.value && res.cut ? '글이 끝에서 끊겨 뒤쪽 몇 가지가 빠졌어요. 카드 풀이는 모두 있어요. 아래의 다시 해석을 누르면 새로 받을 수 있어요.' : res || o.local || g.ok || g.reason === 'local' ? null : g.reason
    // 새 칸이 아직 만들어지지 않은 짧은 순간에도 해석은 저장되게 한다
    const [extra] = await db.query(`select 1 as ok from information_schema.columns where table_name = 'interpretations' and column_name = 'task' and now() is not null`)
    return await db.tx(async q => {
      await lockReading(q, owner, id)
      const [row] = await q.query(
        `insert into interpretations (owner_id, reading_id, version, provider, model, style, detail, focus, result, source, notice${extra ? ', latency_ms, fallback, task' : ''})
         values ($1, $2, (select coalesce(max(version), 0) + 1 from interpretations where reading_id = $2), $3, $4, $5, $6, $7, $8::text::jsonb, $9, $10${extra ? ', $11, $12, $13' : ''}) returning id`,
        [owner, id, res?.value ? res.provider : 'local', res?.value ? res.model : 'card-db', input.style, input.detail, input.focus, J(result), res?.value ? 'ai' : 'local', notice, ...(extra ? [res?.value ? res.ms : null, !!res?.value && res.fallback, taskOf(input)] : [])])
      await q.query(`update readings set status = case when status = 'interpreting' then 'completed' else status end, error_code = null where id = $1`, [id])
      await q.query('update conversations set updated_at = now(), summary = $2 where id = $1', [r.conversation_id, clip(result.summary, 300)])
      return { interpretationId: row!.id as string, result, source: res?.value ? 'ai' : 'local', notice }
    })
  } catch (e) {
    // 뒤이어 시작한 풀이가 있으면 그쪽이 상태를 정한다
    if (await mine().catch(() => true)) await db.query(`update readings set status = case when status = 'interpreting' then 'revealed' else status end, error_code = $2 where id = $1 and owner_id = $3`, [id, e instanceof ApiError ? e.code : 'interpret_failed', owner])
    throw e
  } finally { if (watch) clearInterval(watch); if (await mine().catch(() => false)) await setState(db, owner, runKey, { run: 'done' }).catch(() => {}) }
}

async function planTurn(c: C, a: { question: string; conversationId?: string | null; topicId?: string | null; local?: boolean; depth?: 'normal' | 'deep' }) {
  const { db, ai } = c.get('deps'), owner = c.get('owner'), signal = c.req.raw.signal, { question } = a
  const s = await getSettings(db, owner)
  const existing = a.conversationId ?? null
  let readings: Reading[] = [], pendingQuestion: string | null = null
  if (existing) {
    const [conv] = await db.query('select id from conversations where id = $1 and owner_id = $2 and deleted_at is null', [existing, owner])
    if (!conv) throw notFound()
    readings = await loadReadings(db, owner, { conversation: existing })
    const last = await db.query('select role, kind, content from messages where conversation_id = $1 order by seq desc limit 2', [existing])
    if (last[0]?.kind === 'clarify' && last[1]?.role === 'user') pendingQuestion = last[1].content
  }
  const done = readings.filter(isDone)
  const latest = done.at(-1)
  const base = [...done].reverse().find(r => r.deck && !r.deck.sealed)
  const remaining = base ? 78 - base.usedSlots.length - base.cards.length : 0
  const aiBase = { q: db, owner, env: ai, signal }

  const crisis = isCrisis(question)
  const useAi = !crisis && gate(ai).ok && !a.local
  const history = useAi ? await historyFor(db, owner, s, existing) : []
  let plan = crisis ? { action: 'chat' as const, reason: '', spread: null, clarification: null } : planLocal({ question, hasReading: done.length > 0, pendingQuestion })
  let plannedBy = 'local'
  const noDraw = !crisis && /뽑지\s*(마|말|않)|재추출|카드\s*없이/.test(question)
  if (useAi) {
    const p = await planWithAi(aiBase, { question: pendingQuestion ? `${pendingQuestion}\n(추가 설명) ${question}` : question, canReuse: done.length > 0, remaining, history, depth: a.depth ?? 'normal' })
    if (!p.value) throw new ApiError(503, 'ai_failed', p.reason, true)   // 아직 아무것도 저장하지 않았으므로 질문은 그대로 다시 보낼 수 있다
    // 재추출 금지 요청과 명확화 1회 제한은 모델 판단보다 우선한다
    if (!(noDraw && p.value.spread) && !(pendingQuestion && p.value.action === 'clarify')) { plan = p.value; plannedBy = 'ai' }
  }

  let reply: string | null = crisis ? CRISIS_MESSAGE : null
  if (!crisis && plan.action === 'supplement') {
    const need = plan.spread!.positions.length
    if (!base) { reply = latest?.source === 'physical' ? '실물 카드 리딩은 앱의 덱이 없어서 보충 카드를 뽑을 수 없어요. 직접 한 장 더 뽑으셨다면 실물 카드 입력으로 남겨주세요.' : '이 덱은 전체를 펼쳐 확인했기 때문에 더 뽑을 수 없어요. 새 질문으로 새 덱을 섞어볼까요?'; plan = { action: 'chat', reason: '', spread: null, clarification: null } }
    else if (need > remaining) { reply = `남은 카드가 ${remaining}장뿐이라 ${need}장을 더 뽑을 수 없어요. 장수를 줄여 다시 말해주세요.`; plan = { action: 'chat', reason: '', spread: null, clarification: null } }
  }
  if (!reply && plan.action === 'clarify') reply = plan.clarification
  if (!reply && (plan.action === 'chat' || plan.action === 'compare')) {
    let set = done
    if (plan.action === 'compare' && existing && s.memory_scope === 'topic') {
      const more = await db.query(`select r.id from readings r join conversations c on c.id = r.conversation_id where c.topic_id = (select topic_id from conversations where id = $1) and c.id <> $1 and c.deleted_at is null and r.owner_id = $2 order by r.created_at desc limit 4`, [existing, owner])
      if (more.length) set = [...(await loadReadings(db, owner, { ids: more.map(m => m.id) })).filter(isDone), ...done]
    }
    const ds = await digests(db, owner, set.slice(-6))
    if (useAi) {
      const c = await chatWithAi(aiBase, { task: plan.action, question, readings: ds, meanings: latest ? meaningsFor(confirmed(latest), `${question} ${'opening' in history ? history.opening : ''}`) : [], history }, latest?.interpretations.findLast(i => i.source === 'ai') ? family(latest.interpretations.findLast(i => i.source === 'ai')!.model) : undefined)
      if (!c.value) throw new ApiError(503, 'ai_failed', c.reason, true)
      reply = c.value.message
    } else reply = plan.action === 'compare' ? compareLocal(ds) : chatLocal(question, done.length > 0)
  }
  if (signal.aborted) throw new ApiError(499, 'aborted', '요청을 중단했어요', true)

  const out = await db.tx(async q => {
    let conv = existing
    if (!conv) {
      let topic = a.topicId ?? null
      if (topic) { const [t] = await q.query('select id from topics where id = $1 and owner_id = $2', [topic, owner]); if (!t) throw notFound() }
      else topic = (await q.query('insert into topics (owner_id, title) values ($1, $2) returning id', [owner, clip(question.replace(/\s+/g, ' '), 40)]))[0]!.id
      conv = (await q.query('insert into conversations (owner_id, topic_id, title) values ($1,$2,$3) returning id', [owner, topic, clip(question.replace(/\s+/g, ' '), 40)]))[0]!.id
    }
    await addMessage(q, owner, conv!, 'user', 'text', question)
    let readingId: string | null = null
    if (plan.spread) {
      const sup = plan.action === 'supplement'
      const [r] = await q.query(
        `insert into readings (owner_id, conversation_id, parent_id, question, reason, spread, status, deck_id, planned_by) values ($1,$2,$3,$4,$5,$6::text::jsonb,'planned',$7,$8) returning id`,
        [owner, conv, sup ? base!.id : null, sup ? `${base!.question.replace(/ \(보충: .*$/s, '')} (보충: ${question})` : pendingQuestion ? `${pendingQuestion} (${question})` : question, plan.reason, J(plan.spread), sup ? base!.deck!.id : null, plannedBy])
      readingId = r!.id
      await addMessage(q, owner, conv!, 'assistant', 'reading', plan.reason, readingId)
    } else if (plan.action === 'reinterpret') {
      readingId = latest!.id
      await addMessage(q, owner, conv!, 'assistant', 'reinterpret', '같은 카드를 그대로 두고 다시 읽어볼게요.', readingId)
    } else await addMessage(q, owner, conv!, 'assistant', crisis ? 'care' : plan.action, reply!)
    return { conversationId: conv!, readingId }
  })
  return { action: plan.action, reason: plan.reason, spread: plan.spread, clarification: plan.clarification, message: reply, ...out }
}

export function createApp(makeDeps: (c: Context) => Deps | Promise<Deps>) {
  const app = new Hono<Vars>().basePath('/api')
  app.use('*', secureHeaders())
  app.use('*', async (c, next) => { c.set('deps', await makeDeps(c)); await next(); c.header('Cache-Control', 'no-store') })
  app.onError((e, c) => {
    if (e instanceof ApiError) return c.json({ code: e.code, message: e.message, retryable: e.retryable }, e.status as 400)
    const code = (e as any).code, tag = String(code ?? e.name).replace(/[^\w-]/g, '').slice(0, 40)   // 오류 종류만 보여준다. 내용(e.message)은 내보내지 않는다
    if (code === '23505' || code === '40001' || code === '40P01') { const k = conflict(); return c.json({ code: k.code, message: k.message, retryable: true }, 409) }
    if (/^(CONNECT|QUERY_TIMEOUT|CANCEL|TLS_|ECONN|ENOTFOUND|ETIMEDOUT|28|3D|08|53|57P|58)/.test(String(code ?? '')) || /TLS|Hyperdrive|connection attempt failed|acquire a connection|Network connection lost/i.test(e.message)) {
      console.error('db_unavailable', code ?? e.name)
      return c.json({ code: 'db_unavailable', message: `데이터베이스에 연결하지 못했어요 (오류 코드: ${tag})`, retryable: true }, 503)
    }
    if (code === '42P01' || code === '42501') return c.json({ code: 'db_not_ready', message: `데이터베이스 테이블 준비가 끝나지 않았어요 (오류 코드: ${tag})`, retryable: false }, 503)
    console.error('internal_error', c.req.method, c.req.path.replace(/[0-9a-f-]{36}/g, ':id'), e.name, code ?? '')   // 원문 질문이나 파라미터는 남기지 않는다
    return c.json({ code: 'internal', message: `잠시 문제가 생겼어요. 다시 시도해 주세요 (오류 코드: ${tag})`, retryable: true }, 500)
  })
  app.notFound(c => c.json({ code: 'not_found', message: '찾을 수 없어요', retryable: false }, 404))
  const tooBig = (c: Context) => c.json({ code: 'too_large', message: '보낸 내용이 너무 커요', retryable: false }, 413)
  app.use('*', (c, next) => bodyLimit({ maxSize: c.req.path === '/api/restore' ? 8 * 1024 * 1024 : 64 * 1024, onError: tooBig })(c, next))
  // 교차 출처 쓰기 차단 (CORS 허용 헤더는 아예 내보내지 않는다)
  app.use('*', async (c, next) => {
    if (c.req.method !== 'GET') {
      const origin = c.req.header('origin'), site = c.req.header('sec-fetch-site')
      if ((origin && new URL(origin).host !== (c.req.header('host') ?? new URL(c.req.url).host)) || (site && site !== 'same-origin' && site !== 'none')) throw new ApiError(403, 'cross_origin', '허용되지 않은 출처예요')
    }
    await next()
  })

  app.post('/auth/login', async c => {
    const d = c.get('deps')
    const { email, password } = await body(c, z.object({ email: z.string().trim().toLowerCase().max(200), password: z.string().min(1).max(200) }))
    const bucket = 'ip:' + [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(d.secret + (d.clientIp?.(c) ?? ''))))].slice(0, 8).join('.')
    await d.db.query(`delete from login_attempts where created_at < now() - interval '1 day'`)
    const [n] = await d.db.query(`select (count(*) filter (where bucket = $1))::int as mine, count(*)::int as total from login_attempts where created_at > now() - interval '15 minutes'`, [bucket])
    if (n!.mine >= 5 || n!.total >= 50) throw new ApiError(429, 'rate_limited', '로그인을 여러 번 실패했어요. 15분 뒤에 다시 시도해 주세요', true)
    const user = email === d.ownerEmail.toLowerCase() ? await d.authenticate(email, password) : null
    if (!user || user.email.toLowerCase() !== d.ownerEmail.toLowerCase()) {
      await d.db.query('insert into login_attempts (bucket) values ($1)', [bucket])
      throw new ApiError(401, 'bad_credentials', '이메일이나 비밀번호가 맞지 않아요')
    }
    const token = await signSession({ sub: user.id, email: user.email, exp: Math.floor(Date.now() / 1000) + DAYS * 86400 }, d.secret)
    setCookie(c, COOKIE, token, { httpOnly: true, sameSite: 'Strict', secure: d.production, path: '/', maxAge: DAYS * 86400 })
    return c.json({ ok: true })
  })
  app.post('/auth/logout', c => { deleteCookie(c, COOKIE, { path: '/' }); return c.json({ ok: true }) })

  app.use('*', async (c, next) => {
    const d = c.get('deps')
    const s = await readSession(getCookie(c, COOKIE), d.secret)
    if (!s) throw new ApiError(401, 'unauthorized', '로그인이 필요해요')
    if (s.email.toLowerCase() !== d.ownerEmail.toLowerCase()) throw new ApiError(403, 'forbidden', '이 앱의 주인이 아니에요')
    c.set('owner', s.sub)
    await next()
  })
  // 같은 키의 POST는 한 번만 실행하고, 이후에는 저장된 응답을 돌려준다
  app.use('*', async (c, next) => {
    const key = c.req.header('idempotency-key')
    if (c.req.method !== 'POST' || !key) return next()
    if (!/^[\w-]{8,64}$/.test(key)) throw new ApiError(400, 'validation', '잘못된 요청 키예요')
    const { db } = c.get('deps'), owner = c.get('owner'), route = c.req.path
    await db.query(`delete from idempotency_keys where owner_id = $1 and (created_at < now() - interval '1 day' or (status is null and created_at < now() - interval '20 seconds'))`, [owner])
    const got = await db.query('insert into idempotency_keys (owner_id, key, route) values ($1,$2,$3) on conflict do nothing returning 1 as ok', [owner, key, route])
    if (!got.length) {
      const [old] = await db.query('select * from idempotency_keys where owner_id = $1 and key = $2', [owner, key])
      if (old && old.route !== route) throw new ApiError(422, 'key_reused', '이미 다른 요청에 쓴 키예요')
      if (old?.status) return c.json(old.response, old.status)
      throw new ApiError(409, 'in_progress', '같은 요청을 처리하고 있어요', true)
    }
    // 처리하는 동안 몇 초마다 표시를 새로 남긴다. 요청이 도중에 끊겨 표시가 멈추면 20초 뒤에는 같은 키로 다시 보낼 수 있다
    const beat = setInterval(() => { void db.query('update idempotency_keys set created_at = now() where owner_id = $1 and key = $2 and status is null', [owner, key]).catch(() => {}) }, 5000)
    try { await next() } finally { clearInterval(beat) }
    if (c.res.ok) await db.query('update idempotency_keys set status = $3, response = $4::text::jsonb where owner_id = $1 and key = $2', [owner, key, c.res.status, await c.res.clone().text()])
    else await db.query('delete from idempotency_keys where owner_id = $1 and key = $2', [owner, key])
  })

  app.get('/me', async c => {
    const { db, ai } = c.get('deps')
    const s = await getSettings(db, c.get('owner'))
    const g = gate(ai)
    return c.json({ settings: s, aiActive: g.ok, aiReason: g.ok || g.reason === 'local' ? null : g.reason })
  })
  const zKey = z.object({ key: z.string().min(3).max(200) })
  app.get('/ai/admin', async c => { const { db, ai } = c.get('deps'); return c.json(await aiAdmin(db, c.get('owner'), ai)) })
  app.post('/ai/sync', async c => { const { db, ai } = c.get('deps'); await syncCatalog(db, c.get('owner'), ai); return c.json(await aiAdmin(db, c.get('owner'), ai)) })
  app.put('/ai/prefs', async c => { const { db, ai } = c.get('deps'); await savePrefs(db, c.get('owner'), ai, await body(c, zPrefs)); return c.json(await aiAdmin(db, c.get('owner'), ai)) })
  app.post('/ai/test', async c => { const { db, ai } = c.get('deps'); return c.json(await testModel(db, c.get('owner'), ai, (await body(c, zKey)).key)) })
  app.post('/ai/quality', async c => { const { db, ai } = c.get('deps'); return c.json(await qualityTest(db, c.get('owner'), ai, (await body(c, zKey)).key)) })
  app.get('/ai/models', async c => { const { db, ai } = c.get('deps'); return c.json(await pickable(db, c.get('owner'), ai)) })
  app.put('/settings', async c => {
    const s = await body(c, zSettings)
    Object.assign(s, { provider: 'auto', model: null, ai_consent: true })   // AI는 고르지 않고 늘 자동으로 정한다
    await c.get('deps').db.query(
      `insert into user_settings (owner_id, reverse_enabled, style, detail, provider, model, memory_scope, ai_consent) values ($1,$2,$3,$4,$5,$6,$7,$8)
       on conflict (owner_id) do update set reverse_enabled = $2, style = $3, detail = $4, provider = $5, model = $6, memory_scope = $7, ai_consent = $8`,
      [c.get('owner'), s.reverse_enabled, s.style, s.detail, s.provider, s.model, s.memory_scope, s.ai_consent])
    return c.json(s)
  })

  app.post('/plan', async c => c.json(await planTurn(c, await body(c, z.object({ question: zQuestion, conversationId: zId.nullish(), topicId: zId.nullish(), local: z.boolean().optional(), depth: z.enum(['normal', 'deep']).optional() })))))
  app.post('/readings/:id/followup', async c => {
    const r = await loadReading(c.get('deps').db, c.get('owner'), uuid(c))
    const { question } = await body(c, z.object({ question: zQuestion }))
    return c.json(await planTurn(c, { question, conversationId: r.conversation_id }))
  })
  app.get('/readings/:id', async c => c.json(await loadReading(c.get('deps').db, c.get('owner'), uuid(c))))
  app.put('/readings/:id/spread', async c => {
    const { db } = c.get('deps'), owner = c.get('owner'), id = uuid(c)
    const b = await body(c, z.object({ spread: zSpread, version: z.number().int() }))
    await db.tx(async q => {
      const r = await lockReading(q, owner, id)
      if (r.status !== 'planned') throw badState('카드를 섞은 뒤에는 배열을 바꿀 수 없어요')
      if (r.version !== b.version) throw conflict()
      if (r.deck_id) {
        const [n] = await q.query('select count(*)::int as n from reading_cards where deck_id = $1', [r.deck_id])
        if (b.spread.positions.length > 78 - n!.n) throw new ApiError(409, 'not_enough_cards', `남은 카드가 ${78 - n!.n}장이에요`)
      }
      await q.query('update readings set spread = $2::text::jsonb, version = version + 1 where id = $1', [id, J(b.spread)])
    })
    return c.json(await loadReading(db, owner, id))
  })

  app.post('/decks', async c => {
    const { db } = c.get('deps'), owner = c.get('owner')
    const b = await body(c, z.object({ readingId: zId, scope: z.string().max(20).default('reading'), reverse: z.boolean().optional() }))
    const reverse = b.reverse ?? (await getSettings(db, owner)).reverse_enabled
    await db.tx(async q => {
      const r = await lockReading(q, owner, b.readingId)
      if (r.status === 'selecting') return            // 이미 확정된 덱은 다시 섞지 않는다
      if (r.status !== 'planned') throw badState('지금은 카드를 섞을 수 없어요')
      let deckId = r.deck_id as string | null
      if (deckId) {
        const [d] = await q.query('select sealed_at from deck_sessions where id = $1 for update', [deckId])
        if (d!.sealed_at) throw new ApiError(409, 'sealed', '전체를 공개한 덱에서는 더 뽑을 수 없어요')
        const [n] = await q.query('select count(*)::int as n from reading_cards where deck_id = $1', [deckId])
        if (r.spread.positions.length > 78 - n!.n) throw new ApiError(409, 'not_enough_cards', `남은 카드가 ${78 - n!.n}장이에요`)
      } else {
        deckId = crypto.randomUUID()
        const nonce = newNonce(), slots = dealDeck(reverse)
        const commitment = await commitDeck({ deckId, nonce, reverseEnabled: reverse, slots })
        await q.query('insert into deck_sessions (id, owner_id, scope, commitment, nonce, reverse_enabled) values ($1,$2,$3,$4,$5,$6)', [deckId, owner, b.scope, commitment, nonce, reverse])
        await q.query(`insert into deck_slots (deck_id, slot, card_id, orientation) select $1::uuid, x.slot, x."cardId", x.orientation from jsonb_to_recordset($2::text::jsonb) as x(slot int, "cardId" text, orientation text)`, [deckId, J(slots)])
      }
      await q.query(`update readings set deck_id = $2, status = 'selecting', version = version + 1 where id = $1`, [r.id, deckId])
    })
    const reading = await loadReading(db, owner, b.readingId)
    return c.json({ deckId: reading.deck!.id, slotCount: 78, commitment: reading.deck!.commitment, reading })
  })

  const taken = async (q: Q, deck: string, reading: string) => new Set((await q.query('select slot from reading_cards where deck_id = $1 and reading_id <> $2', [deck, reading])).map(r => r.slot as number))
  const saveSelection = async (q: Q, r: any, slots: number[]) => {
    await q.query('delete from reading_cards where reading_id = $1', [r.id])
    if (slots.length) await q.query(
      `insert into reading_cards (reading_id, deck_id, slot, position_id, selection_order) select $1::uuid, $2::uuid, x.slot, x.pos, x.ord from jsonb_to_recordset($3::text::jsonb) as x(slot int, pos text, ord int)`,
      [r.id, r.deck_id, J(slots.map((slot, i) => ({ slot, pos: r.spread.positions[i].id, ord: i + 1 })))])
    await q.query('update readings set version = version + 1 where id = $1', [r.id])
  }
  const selectable = async (q: Q, owner: string, id: string, version: number) => {
    const r = await lockReading(q, owner, id)
    if (r.status !== 'selecting') throw badState('선택을 바꿀 수 있는 단계가 아니에요')
    if (r.version !== version) throw conflict()
    // 같은 덱을 쓰는 다른 리딩과 순서대로 처리되도록 덱 행을 잠근다
    const [d] = await q.query('select sealed_at from deck_sessions where id = $1 for update', [r.deck_id])
    if (d!.sealed_at) throw new ApiError(409, 'sealed', '전체를 공개한 덱에서는 더 뽑을 수 없어요')
    return r
  }
  app.put('/readings/:id/selection', async c => {
    const { db } = c.get('deps'), owner = c.get('owner'), id = uuid(c)
    const b = await body(c, z.object({ slots: z.array(z.number().int().min(1).max(78)).max(15), version: z.number().int() }))
    if (new Set(b.slots).size !== b.slots.length) throw new ApiError(400, 'duplicate_slot', '같은 카드를 두 번 고를 수 없어요')
    await db.tx(async q => {
      const r = await selectable(q, owner, id, b.version)
      if (b.slots.length > r.spread.positions.length) throw new ApiError(400, 'too_many', `${r.spread.positions.length}장까지 고를 수 있어요`)
      const used = await taken(q, r.deck_id, id)
      if (b.slots.some(s => used.has(s))) throw new ApiError(409, 'slot_taken', '이미 다른 리딩에서 쓴 카드예요')
      await saveSelection(q, r, b.slots)
    })
    return c.json(await loadReading(db, owner, id))
  })
  app.post('/readings/:id/auto-select', async c => {
    const { db } = c.get('deps'), owner = c.get('owner'), id = uuid(c)
    const b = await body(c, z.object({ version: z.number().int() }))
    await db.tx(async q => {
      const r = await selectable(q, owner, id, b.version)
      const mine = (await q.query('select slot from reading_cards where reading_id = $1 order by selection_order', [id])).map(x => x.slot as number)
      const used = await taken(q, r.deck_id, id)
      const free = Array.from({ length: 78 }, (_, i) => i + 1).filter(s => !used.has(s) && !mine.includes(s))
      await saveSelection(q, r, [...mine, ...shuffle(free).slice(0, r.spread.positions.length - mine.length)])
    })
    return c.json(await loadReading(db, owner, id))
  })
  app.post('/readings/:id/lock', async c => {
    const { db } = c.get('deps'), owner = c.get('owner'), id = uuid(c)
    const b = await body(c, z.object({ version: z.number().int() }))
    await db.tx(async q => {
      const r = await selectable(q, owner, id, b.version)
      const [n] = await q.query('select count(*)::int as n from reading_cards where reading_id = $1', [id])
      if (n!.n !== r.spread.positions.length) throw new ApiError(409, 'incomplete', `${r.spread.positions.length}장을 모두 골라주세요`)
      await q.query(`update readings set status = 'locked', version = version + 1 where id = $1`, [id])
    })
    return c.json(await loadReading(db, owner, id))
  })
  app.post('/readings/:id/reveal', async c => {
    const { db } = c.get('deps'), owner = c.get('owner'), id = uuid(c)
    const b = await body(c, z.object({ positionIds: z.array(z.string().max(24)).min(1).max(15) }))
    await db.tx(async q => {
      const r = await lockReading(q, owner, id)
      if (r.source !== 'digital' || !['locked', 'revealed', 'completed', 'sealed', 'interpreting'].includes(r.status)) throw badState('선택을 확정한 뒤에 공개할 수 있어요')
      if (b.positionIds.some(p => !r.spread.positions.some((x: any) => x.id === p))) throw new ApiError(400, 'validation', '없는 자리예요')
      // 뒤집기와 '모두 공개됨' 표시를 한 번에 보낸다. 남은 장수는 이번에 뒤집는 자리를 빼고 센다
      await q.query(`with up as (update reading_cards set revealed_at = now() where reading_id = $1 and revealed_at is null and position_id = any(string_to_array($2, ',')) returning 1)
        update readings set status = 'revealed', version = version + 1 where id = $1 and status = 'locked' and (select count(*) from up) >= 0
          and not exists (select 1 from reading_cards where reading_id = $1 and revealed_at is null and not (position_id = any(string_to_array($2, ','))))`, [id, b.positionIds.join(',')])
    })
    return c.json(await loadReading(db, owner, id))
  })
  app.post('/readings/:id/interpret', async c => {
    const id = uuid(c)
    const b = await body(c, z.object({ style: zStyle.optional(), detail: zDetail.optional(), focus: zQuestion.nullish(), other: z.boolean().optional(), model: z.string().max(200).nullish(), local: z.boolean().optional(), stream: z.boolean().optional() }))
    if (!b.stream) return c.json(await interpret(c, id, b))
    // 한 줄에 사건 하나: reset(다른 AI로 넘어감), d(이어지는 글자), done, error
    const enc = new TextEncoder(); let ctl!: ReadableStreamDefaultController<Uint8Array>, open = true, sent = '', cur = ''
    const rs = new ReadableStream<Uint8Array>({ start(x) { ctl = x }, cancel() { open = false } })
    const send = (o: object) => { if (open) try { ctl.enqueue(enc.encode(JSON.stringify(o) + '\n')) } catch { open = false } }
    const work = interpret(c, id, b, (text, model) => {
      if (model !== cur || !text.startsWith(sent)) { cur = model; sent = ''; send({ t: 'reset', model }) }
      if (text.length > sent.length) { send({ t: 'd', s: text.slice(sent.length) }); sent = text }
    }).then(() => send({ t: 'done' }), e => send({ t: 'error', code: e instanceof ApiError ? e.code : 'internal', message: e instanceof ApiError ? e.message : '잠시 문제가 생겼어요. 다시 시도해 주세요' }))
      .finally(() => { try { ctl.close() } catch { /* 이미 닫힘 */ } })
    try { c.executionCtx.waitUntil(work) } catch { /* Workers 밖에서는 필요 없다 */ }
    return new Response(rs, { headers: { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-store, no-transform' } })
  })
  /** 이 리딩의 풀이를 서버가 지금 쓰고 있는지. 나갔다 온 화면이 기다릴지 새로 시작할지 정할 때 쓴다 */
  app.get('/readings/:id/interpret/state', async c => {
    const { db } = c.get('deps'), owner = c.get('owner'), id = uuid(c)
    const [row] = await db.query<{ run: string; fresh: boolean }>(`select value->>'run' as run, updated_at > now() - interval '12 seconds' as fresh from ai_state where owner_id = $1 and key = $2 and now() is not null`, [owner, `run:${id}`]).catch(() => [])
    return c.json({ running: !!row && row.fresh && row.run !== 'done' && row.run !== 'stopped' })
  })
  app.post('/readings/:id/interpret/stop', async c => {
    const { db } = c.get('deps'), owner = c.get('owner'), id = uuid(c)
    await setState(db, owner, `run:${id}`, { run: 'stopped' })
    await db.query(`update readings set status = 'revealed' where id = $1 and owner_id = $2 and status = 'interpreting'`, [id, owner])
    return c.json({ ok: true })
  })
  app.post('/readings/:id/abandon', async c => {
    const { db } = c.get('deps'), owner = c.get('owner'), id = uuid(c)
    await db.tx(async q => {
      const r = await lockReading(q, owner, id)
      if (!['planned', 'selecting', 'locked'].includes(r.status)) throw badState('이미 끝난 리딩이에요')
      const [n] = await q.query('select count(*)::int as n from reading_cards where reading_id = $1 and revealed_at is not null', [id])
      if (n!.n) throw badState('공개를 시작한 리딩은 멈출 수 없어요. 나머지 카드도 공개해 주세요')
      await q.query(`update readings set status = 'abandoned', prev_status = status, version = version + 1 where id = $1`, [id])
    })
    return c.json(await loadReading(db, owner, id))
  })
  app.post('/readings/:id/resume', async c => {
    const { db } = c.get('deps'), owner = c.get('owner'), id = uuid(c)
    await db.tx(async q => {
      const r = await lockReading(q, owner, id)
      if (r.status !== 'abandoned' || !r.prev_status) throw badState('다시 열 수 없는 리딩이에요')
      if (r.deck_id) { const [d] = await q.query('select sealed_at from deck_sessions where id = $1', [r.deck_id]); if (d!.sealed_at) throw new ApiError(409, 'sealed', '전체를 공개한 덱이라 이어서 뽑을 수 없어요') }
      await q.query('update readings set status = prev_status, prev_status = null, version = version + 1 where id = $1', [id])
    })
    return c.json(await loadReading(db, owner, id))
  })
  app.post('/readings/physical', async c => {
    const { db } = c.get('deps'), owner = c.get('owner')
    const b = await body(c, z.object({
      question: zQuestion, deckName: z.string().trim().max(80).default(''), conversationId: zId.nullish(),
      cards: z.array(z.object({ label: z.string().trim().min(1).max(40), cardId: z.string().refine(isCard, '알 수 없는 카드예요'), orientation: zOrientation })).min(1).max(15),
    }))
    if (new Set(b.cards.map(x => x.cardId)).size !== b.cards.length) throw new ApiError(400, 'duplicate_card', '같은 카드가 두 번 들어 있어요')
    return c.json(await db.tx(async q => {
      let conv = b.conversationId ?? null
      if (conv) { const [x] = await q.query('select id from conversations where id = $1 and owner_id = $2 and deleted_at is null', [conv, owner]); if (!x) throw notFound() }
      else {
        const [t] = await q.query('insert into topics (owner_id, title) values ($1,$2) returning id', [owner, clip(b.question, 40)])
        conv = (await q.query('insert into conversations (owner_id, topic_id, title) values ($1,$2,$3) returning id', [owner, t!.id, clip(b.question, 40)]))[0]!.id
      }
      const spread = buildSpread('실물 카드', b.cards.map(x => x.label))
      const [r] = await q.query(`insert into readings (owner_id, conversation_id, question, reason, spread, source, deck_name, status) values ($1,$2,$3,'직접 뽑은 실물 카드를 기록했어요.',$4::text::jsonb,'physical',$5,'revealed') returning id`, [owner, conv, b.question, J(spread), b.deckName || null])
      await q.query(`insert into physical_cards (reading_id, position_id, selection_order, card_id, orientation) select $1::uuid, x.pos, x.ord, x.card, x.o from jsonb_to_recordset($2::text::jsonb) as x(pos text, ord int, card text, o text)`,
        [r!.id, J(b.cards.map((x, i) => ({ pos: `p${i + 1}`, ord: i + 1, card: x.cardId, o: x.orientation })))])
      await addMessage(q, owner, conv!, 'user', 'text', b.question)
      await addMessage(q, owner, conv!, 'assistant', 'reading', '직접 뽑은 실물 카드를 기록했어요.', r!.id)
      return { conversationId: conv, readingId: r!.id }
    }))
  })

  const sealedDeck = async (q: Q, owner: string, id: string): Promise<SealedDeck> => {
    const [d] = await q.query('select * from deck_sessions where id = $1 and owner_id = $2', [id, owner])
    if (!d) throw notFound()
    if (!d.sealed_at) throw new ApiError(403, 'not_sealed', '덱을 닫은 뒤에만 전체를 볼 수 있어요')
    const slots = await q.query('select slot, card_id as "cardId", orientation from deck_slots where deck_id = $1 order by slot', [id])
    return { deckId: id, commitment: d.commitment, nonce: d.nonce, reverseEnabled: d.reverse_enabled, integrity: d.integrity, slots: slots as SealedDeck['slots'] }
  }
  app.post('/decks/:id/seal', async c => {
    const { db } = c.get('deps'), owner = c.get('owner'), id = uuid(c)
    await body(c, z.object({ confirm: z.literal(true, '확인이 필요해요') }))
    return c.json(await db.tx(async q => {
      const [d] = await q.query('select id, sealed_at from deck_sessions where id = $1 and owner_id = $2 for update', [id, owner])
      if (!d) throw notFound()
      if (!d.sealed_at) {
        const [open] = await q.query(`select count(*)::int as n from readings where deck_id = $1 and status in ('selecting','locked')`, [id])
        if (open!.n) throw badState('아직 고르거나 공개하는 중인 카드가 있어요. 먼저 마무리해 주세요')
        await q.query('update deck_sessions set sealed_at = now() where id = $1', [id])
        await q.query(`update readings set status = 'sealed' where deck_id = $1 and status in ('revealed','completed','interpreting')`, [id])
        await q.query(`update readings set status = 'abandoned' where deck_id = $1 and status = 'planned'`, [id])
      }
      return sealedDeck(q, owner, id)
    }))
  })
  app.get('/decks/:id/sealed', async c => c.json(await sealedDeck(c.get('deps').db, c.get('owner'), uuid(c))))

  app.get('/conversations', async c => {
    const trash = c.req.query('trash') === '1', limit = Math.min(50, Number(c.req.query('limit')) || 20)
    return c.json(await c.get('deps').db.query(
      `select c.id, c.title, c.summary, c.favorite, c.updated_at, c.deleted_at, c.topic_id, t.title as topic_title,
        (select status from readings r where r.conversation_id = c.id order by created_at desc limit 1) as status
       from conversations c join topics t on t.id = c.topic_id where c.owner_id = $1 and (c.deleted_at is not null) = $2 order by c.updated_at desc limit $3`, [c.get('owner'), trash, limit]))
  })
  app.get('/conversations/:id', async c => {
    const { db } = c.get('deps'), owner = c.get('owner'), id = uuid(c)
    const [conv] = await db.query('select c.id, c.topic_id, t.title as topic_title, c.title, c.favorite, c.deleted_at from conversations c join topics t on t.id = c.topic_id where c.id = $1 and c.owner_id = $2', [id, owner])
    if (!conv) throw notFound()
    const messages = await db.query('select id, role, kind, content, reading_id, created_at from messages where conversation_id = $1 order by seq', [id])
    return c.json({ ...conv, messages, readings: await loadReadings(db, owner, { conversation: id }) } as Conversation)
  })
  app.patch('/conversations/:id', async c => {
    const { db } = c.get('deps'), owner = c.get('owner'), id = uuid(c)
    const b = await body(c, z.object({ title: z.string().trim().min(1).max(80).optional(), favorite: z.boolean().optional(), topicId: zId.optional(), deleted: z.boolean().optional() }))
    await db.tx(async q => {
      const [x] = await q.query('select topic_id from conversations where id = $1 and owner_id = $2 for update', [id, owner])
      if (!x) throw notFound()
      if (b.topicId && b.topicId !== x.topic_id) {
        const [t] = await q.query('select id from topics where id = $1 and owner_id = $2', [b.topicId, owner])
        if (!t) throw notFound()
        await q.query('update conversations set topic_id = $2 where id = $1', [id, b.topicId])
        await q.query('update outcomes set topic_id = $2 where reading_id in (select id from readings where conversation_id = $1)', [id, b.topicId])
        await q.query('delete from topics t where t.id = $1 and not exists (select 1 from conversations where topic_id = t.id) and not exists (select 1 from outcomes where topic_id = t.id)', [x.topic_id])
      }
      await q.query(`update conversations set title = coalesce($2, title), favorite = coalesce($3, favorite), deleted_at = case when $4::boolean is null then deleted_at when $4 then now() else null end where id = $1`, [id, b.title ?? null, b.favorite ?? null, b.deleted ?? null])
    })
    return c.json({ ok: true })
  })
  app.delete('/conversations/:id', async c => {
    const { db } = c.get('deps'), owner = c.get('owner'), id = uuid(c)
    await db.tx(async q => {
      const [x] = await q.query('select topic_id, deleted_at from conversations where id = $1 and owner_id = $2 for update', [id, owner])
      if (!x) throw notFound()
      if (!x.deleted_at) throw badState('휴지통에 있는 상담만 완전히 지울 수 있어요')
      const decks = await q.query('select distinct deck_id from readings where conversation_id = $1 and deck_id is not null', [id])
      await q.query('delete from conversations where id = $1', [id])
      for (const d of decks) await q.query('delete from deck_sessions where id = $1', [d.deck_id])
      await q.query('delete from topics t where t.id = $1 and not exists (select 1 from conversations where topic_id = t.id) and not exists (select 1 from outcomes where topic_id = t.id)', [x.topic_id])
    })
    return c.json({ ok: true })
  })

  app.get('/topics', async c => {
    const { db } = c.get('deps'), page = Math.max(1, Number(c.req.query('page')) || 1), size = 20
    const text = (c.req.query('q') ?? '').trim().slice(0, 100), date = (k: string) => { const v = c.req.query(k); return v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null }
    const like = text ? `%${text.replace(/[\\%_]/g, m => '\\' + m)}%` : null
    const rows = await db.query(
      `select t.id, t.title, t.status, count(*) over()::int as total, max(x.updated_at) as updated_at, count(x.id)::int as conversations, bool_or(x.favorite) as favorite,
         (select count(*)::int from outcomes o where o.topic_id = t.id) as outcomes,
         (select count(*)::int from readings r join conversations c2 on c2.id = r.conversation_id where c2.topic_id = t.id and c2.deleted_at is null and r.status in ('revealed','completed','sealed','interpreting')) as readings,
         (array_agg(x.summary order by x.updated_at desc))[1] as summary
       from topics t join conversations x on x.topic_id = t.id and x.deleted_at is null
       where t.owner_id = $1 and ($2::text is null or t.title ilike $2 or x.title ilike $2 or exists (select 1 from messages m where m.conversation_id = x.id and m.content ilike $2)
           or exists (select 1 from outcomes o where o.topic_id = t.id and o.note ilike $2))
         and ($3::boolean = false or x.favorite) and ($4::text is null or t.status = $4)
         and ($5::text is null or x.updated_at >= $5::timestamptz) and ($6::text is null or x.updated_at < $6::timestamptz + interval '1 day')
       group by t.id order by max(x.updated_at) desc limit ${size} offset $7`,
      [c.get('owner'), like, c.req.query('favorite') === '1', ['open', 'resolved'].includes(c.req.query('status') ?? '') ? c.req.query('status') : null, date('from'), date('to'), (page - 1) * size])
    return c.json({ items: rows, total: rows[0]?.total ?? 0, page, pageSize: size })
  })
  app.get('/topics/:id', async c => {
    const { db } = c.get('deps'), owner = c.get('owner'), id = uuid(c)
    const [t] = await db.query('select id, title, status, created_at from topics where id = $1 and owner_id = $2', [id, owner])
    if (!t) throw notFound()
    const conversations = await db.query('select id, title, favorite, updated_at from conversations where topic_id = $1 and deleted_at is null order by created_at', [id])
    const rids = await db.query('select r.id from readings r join conversations c on c.id = r.conversation_id where c.topic_id = $1 and c.deleted_at is null', [id])
    return c.json({ ...t, conversations, readings: rids.length ? await loadReadings(db, owner, { ids: rids.map(r => r.id) }) : [], outcomes: await db.query('select id, topic_id, reading_id, occurred_at, status, note, created_at from outcomes where topic_id = $1 order by occurred_at, created_at', [id]) })
  })
  app.patch('/topics/:id', async c => {
    const b = await body(c, z.object({ title: z.string().trim().min(1).max(80).optional(), status: z.enum(['open', 'resolved']).optional() }))
    const r = await c.get('deps').db.query(`update topics set title = coalesce($3, title), status = coalesce($4, status) where id = $1 and owner_id = $2 returning id`, [uuid(c), c.get('owner'), b.title ?? null, b.status ?? null])
    if (!r.length) throw notFound()
    return c.json({ ok: true })
  })

  const zOutcome = z.object({ topicId: zId, readingId: zId.nullish(), status: zOutcomeStatus, note: z.string().trim().max(2000).default(''), occurredAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, '날짜를 골라주세요') })
  const saveOutcome = (c: C, id: string | null) => body(c, zOutcome).then(b => c.get('deps').db.tx(async q => {
    const owner = c.get('owner')
    const [t] = await q.query('select id from topics where id = $1 and owner_id = $2', [b.topicId, owner])
    if (!t) throw notFound()
    if (b.readingId) { const [r] = await q.query('select r.id from readings r join conversations c on c.id = r.conversation_id where r.id = $1 and r.owner_id = $2 and c.topic_id = $3', [b.readingId, owner, b.topicId]); if (!r) throw notFound() }
    const args = [owner, b.topicId, b.readingId ?? null, b.occurredAt, b.status, b.note]
    const [o] = id
      ? await q.query('update outcomes set reading_id = $3, occurred_at = $4, status = $5, note = $6 where id = $7 and owner_id = $1 and topic_id = $2 returning *', [...args, id])
      : await q.query('insert into outcomes (owner_id, topic_id, reading_id, occurred_at, status, note) values ($1,$2,$3,$4,$5,$6) returning *', args)
    if (!o) throw notFound()
    const { owner_id: _, ...rest } = o
    return rest
  }))
  app.post('/outcomes', async c => c.json(await saveOutcome(c, null)))
  app.put('/outcomes/:id', async c => c.json(await saveOutcome(c, uuid(c))))
  app.delete('/outcomes/:id', async c => {
    const r = await c.get('deps').db.query('delete from outcomes where id = $1 and owner_id = $2 returning id', [uuid(c), c.get('owner')])
    if (!r.length) throw notFound()
    return c.json({ ok: true })
  })

  app.get('/stats', async c => {
    const from = c.req.query('from'), to = c.req.query('to'), ok = (v?: string) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null)
    const physical = c.req.query('source') === 'physical'
    const rows = await c.get('deps').db.query(
      `select x.reading_id, x.card_id, x.orientation from (
         ${physical ? 'select reading_id, card_id, orientation, created_at as at from physical_cards'
          : 'select rc.reading_id, s.card_id, s.orientation, rc.revealed_at as at from reading_cards rc join deck_slots s on s.deck_id = rc.deck_id and s.slot = rc.slot where rc.revealed_at is not null'}
       ) x join readings r on r.id = x.reading_id join conversations c on c.id = r.conversation_id and c.deleted_at is null
       where r.owner_id = $1 and ($2::text is null or x.at >= $2::timestamptz) and ($3::text is null or x.at < $3::timestamptz + interval '1 day')`, [c.get('owner'), ok(from), ok(to)])
    const cards = new Map<string, { upright: number; reversed: number }>(), groups = new Map<string, string[]>(), pairs = new Map<string, number>()
    for (const r of rows) {
      const e = cards.get(r.card_id) ?? { upright: 0, reversed: 0 }
      e[r.orientation as 'upright']++; cards.set(r.card_id, e)
      groups.set(r.reading_id, [...(groups.get(r.reading_id) ?? []), r.card_id])
    }
    for (const g of groups.values()) { g.sort(); for (let i = 0; i < g.length; i++) for (let j = i + 1; j < g.length; j++) pairs.set(`${g[i]}|${g[j]}`, (pairs.get(`${g[i]}|${g[j]}`) ?? 0) + 1) }
    return c.json({
      total: rows.length, readings: groups.size,
      cards: [...cards].map(([cardId, v]) => ({ cardId, ...v, count: v.upright + v.reversed })).sort((a, b) => b.count - a.count),
      pairs: [...pairs].filter(([, n]) => n > 1).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([k, count]) => ({ cards: k.split('|'), count })),
    })
  })
  app.get('/backup', async c => {
    c.header('Content-Disposition', `attachment; filename="byeolnyang-${new Date().toISOString().slice(0, 10)}.json"`)
    return c.json(await exportBackup(c.get('deps').db, c.get('owner'), c.get('deps').secret))
  })
  app.post('/restore', async c => {
    let raw: unknown
    try { raw = await c.req.json() } catch { throw new ApiError(400, 'invalid_backup', '파일을 읽을 수 없어요. 손상된 파일일 수 있어요') }
    return c.json(await restoreBackup(c.get('deps').db, c.get('owner'), c.get('deps').secret, raw))
  })
  return app
}
