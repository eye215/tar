import { useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Heart, Pencil, Search, Trash2 } from 'lucide-react'
import { Link, useParams } from 'react-router'
import { cardOf, ORIENTATION_KO } from '../../../shared/cards.ts'
import { OUTCOMES } from '../../../shared/labels.ts'
import type { Outcome, OutcomeStatus, Reading } from '../../../shared/schema.ts'
import { api, day, get, messageOf, newKey, qc, today } from '../api.ts'
import { Cat } from '../Cat.tsx'
import { CardFace } from '../CardFace.tsx'
import { Choices, Confirm, Dialog, Failed, Header, Loading, State, useToast } from '../ui.tsx'
import type { ConvItem } from './Home.tsx'

type TopicItem = { id: string; title: string; status: string; updated_at: string; conversations: number; readings: number; outcomes: number; favorite: boolean; summary: string }
export function Journal() {
  const [q, setQ] = useState(''), [fav, setFav] = useState(false), [status, setStatus] = useState(''), [from, setFrom] = useState(''), [to, setTo] = useState(''), [page, setPage] = useState(1), [trash, setTrash] = useState(false)
  const url = '/topics?' + new URLSearchParams({ q, favorite: fav ? '1' : '', status, from, to, page: String(page) })
  const list = useQuery<{ items: TopicItem[]; total: number; pageSize: number }>({ queryKey: ['topics', url], queryFn: get(url), placeholderData: keepPreviousData })
  const set = <T,>(f: (v: T) => void) => (v: T) => { f(v); setPage(1) }, filtered = !!(q || fav || status || from || to), pages = list.data ? Math.ceil(list.data.total / list.data.pageSize) : 1
  return <><Header title="비밀 일지"><button className="icon-btn" aria-label="휴지통" onClick={() => setTrash(true)}><Trash2 size={20} /></button></Header><div className="page">
    <label className="relative block"><span className="sr-only">일지 검색</span><Search size={19} className="absolute top-3 left-3 text-soft" aria-hidden /><input type="search" className="field !pl-10" placeholder="고민, 대화, 실제 결과에서 찾기" value={q} onChange={e => set(setQ)(e.target.value)} /></label>
    <div className="mt-3 flex flex-wrap items-center gap-2"><button className="toggle" aria-pressed={fav} onClick={() => set(setFav)(!fav)}>즐겨찾기</button>{([['open', '진행 중'], ['resolved', '마무리됨']] as const).map(([k, l]) => <button key={k} className="toggle" aria-pressed={status === k} onClick={() => set(setStatus)(status === k ? '' : k)}>{l}</button>)}</div>
    <div className="mt-2 flex items-center gap-2"><input type="date" aria-label="시작 날짜" className="field" max={to || undefined} value={from} onChange={e => set(setFrom)(e.target.value)} /><span>~</span><input type="date" aria-label="끝 날짜" className="field" min={from || undefined} value={to} onChange={e => set(setTo)(e.target.value)} /></div>
    <div className="mt-5">{list.error ? <Failed error={list.error} retry={() => list.refetch()} /> : !list.data ? <Loading /> : !list.data.items.length ? <State mood={filtered ? 'think' : 'write'} title={filtered ? '맞는 기록이 없어요' : '아직 빈 일지예요'}>{filtered ? <p className="text-soft">검색어나 날짜를 바꿔보세요.</p> : <Link to="/" className="btn-main mt-2">첫 상담 시작하기</Link>}</State>
      : <ul className="space-y-3">{list.data.items.map(t => <li key={t.id}><Link to={`/topic/${t.id}`} className="panel block hover:bg-berry/40"><span className="flex items-baseline gap-2"><b className="min-w-0 flex-1 truncate font-title text-[18px] font-normal">{t.title}</b>{t.favorite && <Heart size={15} fill="#E58FB2" aria-label="즐겨찾기" className="shrink-0 self-center" />}<span className="shrink-0 text-[13px] text-soft">{day(t.updated_at)}</span></span>{t.summary && <span className="mt-1 line-clamp-2 text-[15px] text-soft">{t.summary}</span>}<span className="mt-2 flex flex-wrap gap-1.5"><span className="chip">리딩 {t.readings}</span>{t.outcomes > 0 && <span className="chip !bg-sky">실제 결과 {t.outcomes}</span>}{t.status === 'resolved' && <span className="chip !bg-cream">마무리됨</span>}</span></Link></li>)}</ul>}
      {pages > 1 && <div className="mt-5 flex items-center justify-center gap-3"><button className="btn-line" disabled={page <= 1} onClick={() => setPage(page - 1)}>이전</button><span>{page} / {pages}</span><button className="btn-line" disabled={page >= pages} onClick={() => setPage(page + 1)}>다음</button></div>}
    </div>
    <Dialog open={trash} onClose={() => setTrash(false)} title="휴지통"><Trash /></Dialog>
  </div></>
}
function Trash() {
  const list = useQuery<ConvItem[]>({ queryKey: ['conversations', 'trash'], queryFn: get('/conversations?trash=1&limit=50'), staleTime: 0 }), toast = useToast(), [ask, setAsk] = useState<string | null>(null)
  const act = async (f: () => Promise<unknown>, m: string) => { try { await f(); setAsk(null); await qc.invalidateQueries(); toast(m) } catch (e) { toast(messageOf(e)) } }
  if (list.error) return <p>{messageOf(list.error)}</p>
  if (!list.data) return <p>불러오는 중…</p>
  return list.data.length ? <ul className="divide-y divide-line">{list.data.map(c => <li key={c.id} className="py-3"><p className="font-title">{c.title}</p>{ask === c.id ? <><p className="text-[15px] text-bad">카드와 해석까지 모두 지워지고 되돌릴 수 없어요.</p><div className="mt-2 flex gap-2"><button className="btn-line" onClick={() => setAsk(null)}>그만두기</button><button className="btn-main" onClick={() => act(() => api('DELETE', `/conversations/${c.id}`), '완전히 지웠어요')}>완전히 지우기</button></div></>
    : <div className="mt-2 flex gap-2"><button className="btn-soft" onClick={() => act(() => api('PATCH', `/conversations/${c.id}`, { deleted: false }), '되살렸어요')}>되살리기</button><button className="btn-line" onClick={() => setAsk(c.id)}>완전히 지우기</button></div>}</li>)}</ul> : <p className="text-soft">휴지통이 비어 있어요.</p>
}

type Topic = { id: string; title: string; status: 'open' | 'resolved'; conversations: { id: string; title: string }[]; readings: Reading[]; outcomes: Outcome[] }
const doneStatus = ['revealed', 'interpreting', 'completed', 'sealed']
export function TopicPage() {
  const { id } = useParams(), toast = useToast(), t = useQuery<Topic>({ queryKey: ['topics', 'one', id], queryFn: get(`/topics/${id}`) })
  const [form, setForm] = useState<Partial<Outcome> | null>(null), [pick, setPick] = useState<string[] | null>(null), [compare, setCompare] = useState(false), [del, setDel] = useState<string | null>(null), [name, setName] = useState<string | null>(null)
  if (t.error) return <><Header title="고민 기록" back="/journal" /><Failed error={t.error} retry={() => t.refetch()} /></>
  if (!t.data) return <><Header title="고민 기록" back="/journal" /><Loading /></>
  const d = t.data, act = async (f: () => Promise<unknown>, m: string) => { try { await f(); await qc.invalidateQueries({ queryKey: ['topics'] }); toast(m); return true } catch (e) { toast(messageOf(e)); return false } }
  const events = [...d.readings.map(r => ({ at: new Date(r.created_at).getTime(), r, o: null })), ...d.outcomes.map(o => ({ at: new Date(o.occurred_at + 'T23:59:59').getTime(), r: null, o }))].sort((a, b) => a.at - b.at)
  const latest = d.conversations.at(-1)
  return <><Header title={d.title} back="/journal"><button className="icon-btn" aria-label="고민 이름 바꾸기" onClick={() => setName(d.title)}><Pencil size={19} /></button></Header><div className="page">
    <div className="flex flex-wrap gap-2"><button className="btn-main" onClick={() => setForm({ status: 'happened', occurred_at: today(), note: '' })}>실제 결과 적기</button>{latest && <Link className="btn-soft" to={`/chat/${latest.id}`}>상담 이어가기</Link>}
      <button className="btn-line" onClick={() => act(() => api('PATCH', `/topics/${id}`, { status: d.status === 'open' ? 'resolved' : 'open' }), d.status === 'open' ? '고민을 마무리했어요' : '다시 진행 중으로 바꿨어요')}>{d.status === 'open' ? '마무리하기' : '다시 열기'}</button>
      {d.readings.filter(r => doneStatus.includes(r.status)).length > 1 && <button className="toggle" aria-pressed={!!pick} onClick={() => setPick(pick ? null : [])}>리딩 비교</button>}</div>
    {pick && <div className="sticky top-16 z-10 mt-3 flex items-center gap-3 rounded-panel bg-lav px-4 py-2"><p className="flex-1 text-[15px]">비교할 리딩을 2~3개 골라주세요 ({pick.length})</p><button className="btn-main" disabled={pick.length < 2} onClick={() => setCompare(true)}>비교</button></div>}
    {!events.length && <State mood="write" title="아직 남은 기록이 없어요" />}
    <ol className="mt-6 space-y-4 border-l-2 border-lav pl-5">{events.map(({ r, o }) => r ? <li key={r.id} className="relative"><span className="absolute top-2 -left-[27px] size-3 rounded-full bg-point" aria-hidden /><p className="text-[13px] text-soft">{day(r.created_at)} 리딩{r.source === 'physical' ? ' (실물 카드)' : ''}</p>
      <div className="panel mt-1"><Link to={`/reading/${r.id}`} className="font-title text-[17px] underline decoration-point underline-offset-4">{r.question}</Link><div className="mt-2 flex flex-wrap gap-1.5">{r.cards.filter(c => c.cardId).map(c => <div key={c.positionId} className="w-10"><CardFace id={c.cardId!} orientation={c.orientation} /></div>)}</div>{r.interpretations.at(-1) && <p className="mt-2 text-[15px] text-soft">{r.interpretations.at(-1)!.result.summary}</p>}
        {doneStatus.includes(r.status) && <div className="mt-2 flex flex-wrap gap-2">{pick ? <label className="flex min-h-11 items-center gap-2"><input type="checkbox" className="size-5 accent-up" checked={pick.includes(r.id)} disabled={!pick.includes(r.id) && pick.length >= 3} onChange={e => setPick(e.target.checked ? [...pick, r.id] : pick.filter(x => x !== r.id))} />비교에 넣기</label> : <button className="min-h-11 text-[15px] underline" onClick={() => setForm({ status: 'happened', occurred_at: today(), note: '', reading_id: r.id })}>이 리딩의 실제 결과 적기</button>}</div>}</div></li>
      : <li key={o!.id} className="relative"><span className="absolute top-2 -left-[27px] size-3 rounded-full bg-[#7FB0DE]" aria-hidden /><p className="text-[13px] text-soft">{day(o!.occurred_at)} 실제로 있었던 일</p><div className="mt-1 rounded-panel bg-sky p-4"><p className="font-title">{OUTCOMES[o!.status]}</p>{o!.note && <p className="mt-1 whitespace-pre-wrap">{o!.note}</p>}{o!.reading_id && <p className="mt-1 text-[14px] text-soft">연결한 리딩: {d.readings.find(r => r.id === o!.reading_id)?.question}</p>}<div className="mt-1 flex gap-4"><button className="min-h-11 underline" onClick={() => setForm(o!)}>고치기</button><button className="min-h-11 underline" onClick={() => setDel(o!.id)}>지우기</button></div></div></li>)}</ol>
    <Dialog open={!!form} onClose={() => setForm(null)} title="실제로 어떻게 됐나요?">{form && <OutcomeForm o={form} topic={d} done={() => setForm(null)} />}</Dialog>
    <Dialog open={compare} onClose={() => setCompare(false)} title="리딩 비교"><Compare rs={d.readings.filter(r => pick?.includes(r.id))} outcomes={d.outcomes} /></Dialog>
    <Dialog open={name !== null} onClose={() => setName(null)} title="고민 이름"><form onSubmit={async e => { e.preventDefault(); if (await act(() => api('PATCH', `/topics/${id}`, { title: name }), '이름을 바꿨어요')) setName(null) }}><input aria-label="고민 이름" className="field" required maxLength={80} value={name ?? ''} onChange={e => setName(e.target.value)} /><button className="btn-main mt-3 w-full">저장</button></form></Dialog>
    <Confirm open={!!del} onClose={() => setDel(null)} title="이 기록을 지울까요?" body="실제 결과 기록만 지워지고 리딩은 남아요. 되돌릴 수 없어요." action="지우기" onYes={async () => { if (await act(() => api('DELETE', `/outcomes/${del}`), '지웠어요')) setDel(null) }} />
  </div></>
}
function OutcomeForm({ o, topic, done }: { o: Partial<Outcome>; topic: Topic; done: () => void }) {
  const [status, setStatus] = useState<OutcomeStatus>(o.status!), [at, setAt] = useState(o.occurred_at!), [note, setNote] = useState(o.note ?? ''), [rid, setRid] = useState(o.reading_id ?? ''), [busy, setBusy] = useState(false), [err, setErr] = useState(''), [key] = useState(newKey)
  return <form onSubmit={async e => {
    e.preventDefault(); setBusy(true); setErr('')
    try { await api(o.id ? 'PUT' : 'POST', o.id ? `/outcomes/${o.id}` : '/outcomes', { topicId: topic.id, readingId: rid || null, status, note, occurredAt: at }, { key: o.id ? undefined : key }); await qc.invalidateQueries({ queryKey: ['topics'] }); done() } catch (x) { setErr(messageOf(x)) } finally { setBusy(false) }
  }}>
    <Choices label="결과" value={status} options={OUTCOMES} onChange={setStatus} />
    <label className="mt-4 block">날짜<input type="date" className="field mt-1" required value={at} onChange={e => setAt(e.target.value)} /></label>
    <label className="mt-3 block">있었던 일<textarea rows={4} maxLength={2000} className="field mt-1" placeholder="해석이 아니라 실제로 일어난 일을 적어요" value={note} onChange={e => setNote(e.target.value)} /></label>
    <label className="mt-3 block">연결할 리딩<select className="field mt-1" value={rid} onChange={e => setRid(e.target.value)}><option value="">연결하지 않음</option>{topic.readings.filter(r => doneStatus.includes(r.status)).map(r => <option key={r.id} value={r.id}>{day(r.created_at)} {r.question.slice(0, 30)}</option>)}</select></label>
    {err && <p role="alert" className="mt-2 text-bad">{err}</p>}<div className="mt-4 flex items-end justify-between"><Cat mood="write" size={64} /><button className="btn-main" disabled={busy}>일지에 남기기</button></div>
  </form>
}
function Compare({ rs, outcomes }: { rs: Reading[]; outcomes: Outcome[] }) {
  const n = new Map<string, number>(); rs.forEach(r => r.cards.forEach(c => c.cardId && n.set(c.cardId, (n.get(c.cardId) ?? 0) + 1)))
  const shared = [...n].filter(([, v]) => v > 1).map(([k]) => cardOf(k).name_ko)
  return <div><p>{shared.length ? `겹친 카드: ${shared.join(', ')}` : '겹친 카드는 없어요.'}</p><div className="mt-3 space-y-5">{rs.map(r => { const os = outcomes.filter(o => o.reading_id === r.id); return <section key={r.id} className="border-t border-line pt-4"><p className="text-[13px] text-soft">{day(r.created_at)}</p><h3>{r.question}</h3><ul className="mt-1">{r.cards.map(c => <li key={c.positionId} className={n.get(c.cardId!)! > 1 ? 'font-title' : ''}><span className="text-soft">{r.spread.positions.find(p => p.id === c.positionId)?.label}</span> {cardOf(c.cardId!).name_ko} {ORIENTATION_KO[c.orientation!]}</li>)}</ul>{r.interpretations.at(-1) && <p className="mt-2 text-[15px]">{r.interpretations.at(-1)!.result.overall}</p>}<div className="mt-2 rounded-card bg-sky px-3 py-2 text-[15px]">{os.length ? os.map(o => <p key={o.id}>실제 결과 ({day(o.occurred_at)}): {OUTCOMES[o.status]} {o.note}</p>) : '실제 결과 기록 없음'}</div></section> })}</div></div>
}
