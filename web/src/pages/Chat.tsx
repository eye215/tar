import { useCallback, useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ChevronRight, Heart, MoreVertical, Plus, RotateCcw, Send, Square } from 'lucide-react'
import { Link, useLocation, useNavigate, useParams } from 'react-router'
import type { Conversation, Message, Reading } from '../../../shared/schema.ts'
import { ApiError, api, get, kept, messageOf, newKey, patient, qc } from '../api.ts'
import { Cat } from '../Cat.tsx'
import { CardBack, CardFace } from '../CardFace.tsx'
import { Confirm, Dialog, Failed, Header, Loading, State, Wait, useToast } from '../ui.tsx'
import { ConvRow, Waiting, STATUS, type ConvItem } from './Home.tsx'

export function ChatList() {
  const list = useQuery<ConvItem[]>({ queryKey: ['conversations', 'all'], queryFn: get('/conversations?limit=50') })
  return <><Header title="상담"><Link to="/" className="btn-soft mr-2"><Plus size={18} aria-hidden />새 상담</Link></Header>
    <div className="page"><Waiting />{list.error ? <Failed error={list.error} retry={() => list.refetch()} /> : !list.data ? <Loading /> : list.data.length ? <div className="-mx-3">{list.data.map(c => <ConvRow key={c.id} c={c} />)}</div>
      : <State mood="listen" title="아직 나눈 이야기가 없어요"><Link to="/" className="btn-main mt-2">첫 상담 시작하기</Link></State>}</div></>
}

type Depth = 'normal' | 'deep'
type Pending = { question: string; key: string; topicId?: string; local?: boolean; depth?: Depth }
export function Chat() {
  const { id } = useParams(), nav = useNavigate(), loc = useLocation(), toast = useToast()
  const conv = useQuery<Conversation>({ queryKey: ['conversation', id], queryFn: get(`/conversations/${id}`), enabled: !!id })
  const [pending, setPending] = useState<Pending | null>(null), [error, setError] = useState<string | null>(null), [aiDown, setAiDown] = useState(false), [busy, setBusy] = useState<'plan' | 'read' | null>(null)
  const draftKey = `draft:${id ?? 'new'}`, [text, setText] = useState(() => sessionStorage.getItem(draftKey) ?? '')
  const abort = useRef<AbortController | null>(null), end = useRef<HTMLDivElement>(null), alive = useRef(true), [hide, setHide] = useState(false), keep = `pending:${id ?? 'new'}`
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
  const [depth, setDepth] = useState<Depth>(() => localStorage.getItem(`depth:${id}`) === 'deep' ? 'deep' : 'normal')
  const edit = (v: string) => { setText(v); v ? sessionStorage.setItem(draftKey, v) : sessionStorage.removeItem(draftKey) }

  const reread = useCallback(async (readingId: string, focus: string, convId: string) => {
    const ac = abort.current = new AbortController(); setBusy('read'); setError(null)
    setHide(false)
    try { await patient(`/readings/${readingId}/interpret`, { focus }, { key: newKey(), signal: ac.signal, max: 130 }) }
    catch (e) { toast(e instanceof ApiError && e.code === 'ai_failed' ? `${e.message} 카드 화면에서 다른 AI나 기본 해석을 고를 수 있어요.` : messageOf(e)) } finally { setBusy(null); await qc.invalidateQueries({ queryKey: ['conversation', convId] }) }
  }, [toast])
  const send = useCallback(async (p: Pending) => {
    const ac = new AbortController(); abort.current = ac
    setPending(p); setError(null); setAiDown(false); setBusy('plan'); setHide(false); kept.set(keep, p)
    try {
      const r = await patient('/plan', { question: p.question, conversationId: id ?? null, topicId: p.topicId ?? null, depth: p.depth ?? 'normal', ...(p.local ? { local: true } : {}) }, { key: p.key, signal: ac.signal, max: 150 })
      localStorage.setItem(`depth:${r.conversationId ?? id}`, p.depth ?? 'normal')   // 이 상담의 풀이 깊이. 카드를 뒤집으면 이 깊이로 바로 풀이한다
      kept.drop(keep); void qc.invalidateQueries({ queryKey: ['conversations'] }); void qc.invalidateQueries({ queryKey: ['topics'] })
      if (!alive.current) { if (id) void qc.invalidateQueries({ queryKey: ['conversation', id] }); return }   // 다른 화면에 가 있으면 끌고 오지 않는다
      if (!id) nav(`/chat/${r.conversationId}`, { replace: true })
      if (r.spread && r.readingId) { nav(`/reading/${r.readingId}`, { state: { auto: true } }); return }   // 배열이 정해지면 곧바로 섞어서 고르는 화면으로 간다
      if (!id) return
      await qc.invalidateQueries({ queryKey: ['conversation', id] })
      setPending(null); setBusy(null)
      if (r.action === 'reinterpret') await reread(r.readingId, p.question, id)
    } catch (e) {
      kept.drop(keep); if (abort.current !== ac) return
      setAiDown(e instanceof ApiError && e.code === 'ai_failed'); setBusy(null); setError(e instanceof ApiError && e.code === 'aborted' ? '보내기를 멈췄어요. 적은 내용은 그대로 있어요.' : messageOf(e))
    }
  }, [id, nav, reread, keep])

  // 홈에서 넘어온 첫 질문. 같은 키를 쓰므로 두 번 실행돼도 상담은 하나만 만들어진다.
  // 보내 놓고 나갔다 온 질문도 같은 키로 이어 받는다
  const [first] = useState<Pending | null>(() => (!id ? loc.state as Pending | null : null) ?? kept.get<Pending>(keep))
  useEffect(() => { if (first) void send(first) }, [first, send])
  const count = conv.data?.messages.length
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }) }, [count, pending, busy])

  if (!id && !first && !pending) return <><Header title="새 상담" back="/chat" /><State mood="listen" title="어떤 이야기를 해볼까요?"><Link to="/" className="btn-main mt-2">고민 적으러 가기</Link></State></>
  if (id && conv.error) return <><Header title="상담" back="/chat" /><Failed error={conv.error} retry={() => conv.refetch()} /></>
  if (id && !conv.data) return <><Header title="상담" back="/chat" /><Loading /></>
  const c = conv.data
  const submit = () => { const q = text.trim(); if (!q || busy) return; edit(''); void send({ question: q, key: newKey(), depth }) }
  return (
    <div className="flex min-h-[calc(100dvh-68px-env(safe-area-inset-bottom))] flex-col md:min-h-dvh">
      <Header title={c?.title ?? '새 상담'} back="/chat">{c && <ConvMenu c={c} />}</Header>
      <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-4 px-4 py-5">
        {c?.deleted_at && <p className="panel">휴지통에 있는 상담이에요. 일지의 휴지통에서 되살리면 이어서 이야기할 수 있어요.</p>}
        {c?.messages.map((m, i) => <Bubble key={m.id} m={m} prev={c.messages[i - 1]} c={c} busy={!!busy} reread={reread} ask={q => void send({ question: q, key: newKey(), depth })} />)}
        {pending && <><Mine>{pending.question}</Mine>
          {error && <div role="alert" className="flex items-end gap-2"><Cat mood="error" size={52} className="shrink-0" /><div className="panel !p-4"><p>{error}</p><div className="mt-3 flex flex-wrap gap-2"><button className="btn-main" onClick={() => void send(pending)}><RotateCcw size={17} aria-hidden />다시 보내기</button>{aiDown && <button className="btn-soft" onClick={() => void send({ ...pending, local: true, key: newKey() })}>AI 없이 기본 규칙으로</button>}<button className="btn-line" onClick={() => { edit(pending.question); setPending(null); setError(null); if (!id) { sessionStorage.setItem('draft:new', pending.question); nav('/', { replace: true }) } }}>고쳐 쓰기</button></div></div></div>}</>}
        <Wait open={!!busy && !hide} mood={busy === 'read' ? 'read' : 'think'} text={busy === 'read' ? '같은 카드를 다시 들여다보고 있어요…' : '어떤 자리를 펼칠지 고르고 있어요…'} onStop={() => abort.current?.abort()} onHide={() => setHide(true)} />
        {busy && hide && <div role="status" className="flex items-end gap-2"><Cat mood={busy === 'plan' ? 'think' : 'read'} size={52} className="shrink-0" /><p className="rounded-panel rounded-bl-md bg-berry px-4 py-3">{busy === 'plan' ? '어떤 자리를 펼칠지 고르고 있어요… 길어도 1분 안에 끝나요' : '같은 카드를 다시 들여다보고 있어요…'}</p></div>}
        <div ref={end} className="scroll-mb-40" />
      </div>
      {!c?.deleted_at && <form className="sticky bottom-[calc(60px+env(safe-area-inset-bottom))] border-t border-line bg-[#FFF9EE] md:bottom-0" onSubmit={e => { e.preventDefault(); submit() }}>
        <div className="mx-auto flex max-w-2xl items-end gap-2 px-4 py-2.5">
          <button type="button" className="toggle shrink-0 !px-3 !text-[14px]" aria-label={`분석 깊이: ${depth === 'deep' ? '심층' : '일반'}. 눌러서 바꾸기`} onClick={() => setDepth(depth === 'deep' ? 'normal' : 'deep')}>{depth === 'deep' ? '심층' : '일반'}</button>
          <textarea aria-label="이어서 물어보기" rows={1} maxLength={2000} placeholder="이어서 물어보기" className="field field-sizing-content max-h-36 resize-none" value={text} onChange={e => edit(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && matchMedia('(pointer: fine)').matches) { e.preventDefault(); submit() } }} />
          {busy ? <button type="button" className="icon-btn bg-berry" aria-label="중단" onClick={() => abort.current?.abort()}><Square size={18} fill="currentColor" /></button>
            : <button className="icon-btn bg-point hover:bg-[#b094d3]" aria-label="보내기" disabled={!text.trim() || !id}><Send size={19} /></button>}
        </div>
      </form>}
    </div>
  )
}
const Mine = ({ children }: { children: string }) => <p className="ml-10 self-end rounded-panel rounded-br-md bg-lav px-4 py-3 whitespace-pre-wrap">{children}</p>

function Bubble({ m, prev, c, busy, reread, ask }: { m: Message; prev?: Message; c: Conversation; busy: boolean; reread: (id: string, focus: string, conv: string) => void; ask: (q: string) => void }) {
  if (m.role === 'user') return <Mine>{m.content}</Mine>
  const r = m.reading_id ? c.readings.find(x => x.id === m.reading_id) : undefined
  if (m.kind === 'reading' && r) return <ReadingCard r={r} last={c.messages.at(-1)?.id === m.id} busy={busy} ask={ask} />
  if (m.kind === 'reinterpret' && r) {
    const it = [...r.interpretations].reverse().find(i => i.focus === prev?.content)
    return <div className="flex items-end gap-2"><Cat mood="read" size={52} className="shrink-0" /><div className="panel min-w-0 !rounded-bl-md"><p className="text-[14px] text-soft">{m.content}</p>
      {it ? <><h3 className="mt-2">{it.result.title}</h3><p className="mt-1">{it.result.summary}</p><p className="mt-2">{it.result.overall}</p><Link to={`/reading/${r.id}?v=${it.version}`} className="btn-soft mt-3">카드별로 자세히 보기<ChevronRight size={17} aria-hidden /></Link></>
        : !busy && <button className="btn-soft mt-3" onClick={() => reread(r.id, prev?.content ?? '', c.id)}>해석 이어서 받기</button>}</div></div>
  }
  return <div className="flex items-end gap-2"><Cat mood={m.kind === 'clarify' ? 'listen' : m.kind === 'care' ? 'listen' : 'happy'} size={52} className="shrink-0" /><p className="min-w-0 rounded-panel rounded-bl-md bg-berry px-4 py-3 whitespace-pre-wrap">{m.content}</p></div>
}
function ReadingCard({ r, last, busy, ask }: { r: Reading; last: boolean; busy: boolean; ask: (q: string) => void }) {
  const it = r.interpretations.at(-1), cta = { planned: '카드 고르러 가기', selecting: '카드 이어서 고르기', locked: '카드 공개하기', revealed: '해석 보기', interpreting: '해석 보기', abandoned: '멈춘 리딩 열기' }[r.status as string] ?? '해석 전체 보기'
  return (
    <div className="flex items-end gap-2"><Cat mood={it ? 'happy' : 'think'} size={52} className="shrink-0" />
      <div className="min-w-0 flex-1"><div className="panel !rounded-bl-md">
        <p>{r.reason}</p>
        <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1"><h3>{r.spread.name}</h3><span className="chip">{r.spread.positions.length}장</span>{r.parent_id && <span className="chip">보충</span>}{r.source === 'physical' && <span className="chip">실물 카드{r.deck_name ? ` · ${r.deck_name}` : ''}</span>}<span className="text-[13px] text-soft">{STATUS[r.status]}</span></div>
        {r.cards.length > 0 && r.status !== 'selecting' && <div className="mt-3 flex flex-wrap gap-1.5">{r.cards.map(k => <div key={k.positionId} className="w-11">{k.cardId ? <CardFace id={k.cardId} orientation={k.orientation} /> : <CardBack />}</div>)}</div>}
        {it && <p className="mt-3">{it.result.summary}</p>}
        <Link to={`/reading/${r.id}`} state={r.status === 'planned' ? { auto: true } : undefined} className={`${it ? 'btn-soft' : 'btn-main'} mt-4 w-full sm:w-auto`}>{cta}<ChevronRight size={17} aria-hidden /></Link>
      </div>
        {last && it && !busy && <div className="mt-2 flex flex-wrap gap-2">{it.result.followups.slice(0, 3).map(f => <button key={f} className="toggle !py-2 text-left !text-[14px]" onClick={() => ask(f)}>{f}</button>)}</div>}
      </div>
    </div>
  )
}
function ConvMenu({ c }: { c: Conversation }) {
  const [open, setOpen] = useState(false), [del, setDel] = useState(false), [title, setTitle] = useState(c.title), nav = useNavigate(), toast = useToast()
  const topics = useQuery<{ items: { id: string; title: string }[] }>({ queryKey: ['topics', 'pick'], queryFn: get('/topics'), enabled: open })
  const patch = async (b: object, done?: string) => {
    try { await api('PATCH', `/conversations/${c.id}`, b); await qc.invalidateQueries(); if (done) toast(done); return true } catch (e) { toast(messageOf(e)); return false }
  }
  return <>
    <button className="icon-btn" aria-label={c.favorite ? '즐겨찾기 해제' : '즐겨찾기'} aria-pressed={c.favorite} onClick={() => void patch({ favorite: !c.favorite })}><Heart size={21} fill={c.favorite ? '#E58FB2' : 'none'} /></button>
    <button className="icon-btn" aria-label="상담 관리" onClick={() => { setTitle(c.title); setOpen(true) }}><MoreVertical size={21} /></button>
    <Dialog open={open} onClose={() => setOpen(false)} title="상담 관리">
      <form onSubmit={async e => { e.preventDefault(); if (await patch({ title }, '이름을 바꿨어요')) setOpen(false) }}><label>상담 이름<input className="field mt-1" maxLength={80} required value={title} onChange={e => setTitle(e.target.value)} /></label><button className="btn-soft mt-2">이름 저장</button></form>
      <label className="mt-5 block">묶어둘 고민<select className="field mt-1" value={c.topic_id} onChange={e => void patch({ topicId: e.target.value }, '고민을 옮겼어요')}>
        {!topics.data?.items.some(t => t.id === c.topic_id) && <option value={c.topic_id}>{c.topic_title}</option>}{topics.data?.items.map(t => <option key={t.id} value={t.id}>{t.title}</option>)}</select></label>
      <div className="mt-5 flex flex-wrap gap-2"><Link className="btn-line" to={`/topic/${c.topic_id}`}>고민 기록 보기</Link><button className="btn-line text-bad" onClick={() => { setOpen(false); setDel(true) }}>휴지통으로 옮기기</button></div>
    </Dialog>
    <Confirm open={del} onClose={() => setDel(false)} title="휴지통으로 옮길까요?" body="상담과 카드 기록이 목록과 통계에서 빠져요. 일지의 휴지통에서 되살릴 수 있어요." action="옮기기" onYes={async () => { if (await patch({ deleted: true }, '휴지통으로 옮겼어요')) nav('/chat') }} />
  </>
}
