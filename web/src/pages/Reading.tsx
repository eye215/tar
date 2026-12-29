import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent, type RefObject } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, ArrowRight, ChevronFirst, ChevronLast, Copy, MessageCircle, RotateCcw, ShieldCheck, Shuffle, Sparkles, Square, X } from 'lucide-react'
import { motion } from 'motion/react'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router'
import { cardOf, ORIENTATION_KO, PRESETS } from '../../../shared/cards.ts'
import { AI_PROVIDERS, AI_TASKS, DETAILS, STYLES } from '../../../shared/labels.ts'
import type { Interpretation, Detail, Position, Reading, Spread, Style } from '../../../shared/schema.ts'
import { ApiError, api, day, get, kept, messageOf, newKey, partial, patient, qc, stream } from '../api.ts'
import { Cat } from '../Cat.tsx'
import { CardBack, CardFace } from '../CardFace.tsx'
import { SpreadLayout } from '../SpreadLayout.tsx'
import { Choices, Confirm, Dialog, Failed, Header, Loading, Wait, useToast } from '../ui.tsx'

const put = (r: Reading) => { qc.setQueryData(['reading', r.id], r); void qc.invalidateQueries({ queryKey: ['conversation', r.conversation_id] }) }

export function ReadingPage() {
  const { id = '' } = useParams()
  const q = useQuery<Reading>({ queryKey: ['reading', id], queryFn: get(`/readings/${id}`), staleTime: 0 })
  if (q.error && !q.data) return <><Header title="리딩" back /><Failed error={q.error} retry={() => q.refetch()} /></>
  if (!q.data) return <><Header title="리딩" back /><Loading /></>
  const r = q.data, chat = `/chat/${r.conversation_id}`
  return <>
    <Header title={r.spread.name} back={chat}><Link to={chat} className="icon-btn" aria-label="상담으로"><MessageCircle size={21} /></Link></Header>
    {r.status === 'planned' ? <Plan r={r} /> : r.status === 'selecting' ? <Deck key={r.id} r={r} /> : r.status === 'abandoned' ? <Abandoned r={r} /> : <Result key={r.id} r={r} />}
  </>
}
function useAction(r: Reading) {
  const [busy, setBusy] = useState(false), toast = useToast()
  const run = useCallback(async (f: () => Promise<Reading>) => {
    setBusy(true)
    try { put(await f()); return true } catch (e) { toast(messageOf(e)); if (e instanceof ApiError && e.status === 409) await qc.invalidateQueries({ queryKey: ['reading', r.id] }); return false } finally { setBusy(false) }
  }, [r.id, toast])
  return { busy, run }
}
function Abandoned({ r }: { r: Reading }) {
  const { busy, run } = useAction(r)
  return <div className="page flex flex-col items-center gap-3 text-center"><Cat mood="sleep" /><h2>잠시 멈춰둔 리딩이에요</h2><p className="text-soft">“{r.question}”</p>
    {r.deck?.sealed ? <p>이 덱은 전체를 펼쳐 확인해서 이어서 뽑을 수 없어요. 상담에서 새 질문으로 시작해 주세요.</p> : <button className="btn-main" disabled={busy} onClick={() => run(() => api('POST', `/readings/${r.id}/resume`))}>이어서 하기</button>}</div>
}

function Plan({ r }: { r: Reading }) {
  const { busy, run } = useAction(r), [shuffling, setShuffling] = useState(false), [err, setErr] = useState<string | null>(null), [edit, setEdit] = useState(false), [quit, setQuit] = useState(false)
  const key = useRef(newKey())
  const shuffle = async () => {
    setShuffling(true); setErr(null)
    try {
      // 애니메이션은 보여주기용. 다음 단계는 서버가 덱을 저장했다는 응답을 받아야만 열린다.
      const calm = matchMedia('(prefers-reduced-motion: reduce)').matches
      const [d] = await Promise.all([api('POST', '/decks', { readingId: r.id }, { key: key.current }), new Promise(f => setTimeout(f, calm || r.deck ? 0 : 900))])
      put(d.reading)
    } catch (e) { setErr(messageOf(e)); setShuffling(false) }
  }
  // 질문에서 바로 넘어왔으면 묻지 않고 섞는다
  const auto = !!(useLocation().state as any)?.auto, once = useRef(false)
  useEffect(() => { if (auto && !once.current) { once.current = true; void shuffle() } }, []) // eslint-disable-line
  if (shuffling) return <div role="status" className="page flex flex-col items-center gap-6 pt-16 text-center"><div className="relative h-32 w-20">{[-1, 1, -1, 1, -1].map((d, i) => <div key={i} className="riffle absolute inset-0" style={{ '--d': d, animationDelay: `${i * 70}ms` } as any}><CardBack /></div>)}</div><Cat mood="shuffle" size={110} /><h2>{r.deck ? '남은 카드를 펼치고 있어요' : '78장을 섞어 순서를 정하고 있어요'}</h2></div>
  return (
    <div className="page">
      <div className="flex items-end gap-2"><Cat mood="think" size={72} className="shrink-0" /><p className="rounded-panel rounded-bl-md bg-berry px-4 py-3">{r.reason}</p></div>
      <p className="mt-4 text-soft">“{r.question}”</p>
      <div className="panel mt-4"><SpreadLayout spread={r.spread}>{(p, i) => <div className="text-center"><div className="mx-auto flex aspect-[2/3] max-w-20 items-center justify-center rounded-card border-2 border-dashed border-point font-title text-[20px] text-soft">{i + 1}</div><span className="mt-1 block text-[13px] leading-snug">{p.label}</span></div>}</SpreadLayout></div>
      <details className="mt-3"><summary className="flex min-h-11 cursor-pointer items-center underline">자리마다 무엇을 보나요?</summary><ol className="list-decimal space-y-1 pl-6">{r.spread.positions.map(p => <li key={p.id}><b className="font-title font-normal">{p.label}</b> <span className="text-soft">{p.purpose}</span></li>)}</ol></details>
      {err && <p role="alert" className="mt-4 text-bad">{err}</p>}
      <button className="btn-main mt-5 w-full" onClick={shuffle} disabled={busy}><Shuffle size={18} aria-hidden />{err ? '다시 섞기' : r.deck ? '남은 카드 펼치기' : '카드 섞기'}</button>
      <div className="mt-2 flex justify-center gap-2"><button className="btn-line" onClick={() => setEdit(true)}>배열 바꾸기</button><button className="btn-line" onClick={() => setQuit(true)}>그만두기</button></div>
      <p className="mt-3 text-center text-[13px] text-soft">{r.deck ? '앞서 섞은 덱 그대로, 뽑지 않은 카드만 써요.' : '섞는 순간 78장의 위치와 방향이 모두 정해지고, 그 뒤에는 바뀌지 않아요.'}</p>
      <Dialog open={edit} onClose={() => setEdit(false)} title="배열 바꾸기"><SpreadEditor r={r} busy={busy} save={async s => { if (await run(() => api('PUT', `/readings/${r.id}/spread`, { spread: s, version: r.version }))) setEdit(false) }} /></Dialog>
      <Confirm open={quit} onClose={() => setQuit(false)} title="이 리딩을 멈출까요?" body="상담에는 남아 있어서 나중에 이어서 할 수 있어요." action="멈추기" busy={busy} onYes={() => run(() => api('POST', `/readings/${r.id}/abandon`))} />
    </div>
  )
}
function SpreadEditor({ r, save, busy }: { r: Reading; save: (s: Spread) => void; busy: boolean }) {
  const [name, setName] = useState(r.spread.name), [layout, setLayout] = useState(r.spread.layout), [ps, setPs] = useState<Position[]>(r.spread.positions)
  const flow = (list: Position[]) => { const n = list.length, cols = n <= 3 ? n : n === 4 ? 2 : n <= 9 ? 3 : 4; setLayout('grid'); setPs(list.map((p, i) => ({ ...p, x: i % cols, y: Math.floor(i / cols) }))) }
  return (
    <form onSubmit={e => { e.preventDefault(); save({ name, layout, positions: ps }) }}>
      <label>배열 고르기<select className="field mt-1" value="" onChange={e => { const p = PRESETS.find(x => x.id === e.target.value); if (p) { setName(p.name); setLayout(p.layout); setPs(p.positions) } }}><option value="">지금 배열</option>{PRESETS.map(p => <option key={p.id} value={p.id}>{p.name} ({p.positions.length}장)</option>)}</select></label>
      <label className="mt-3 block">이름<input className="field mt-1" required maxLength={60} value={name} onChange={e => setName(e.target.value)} /></label>
      <p className="mt-4">자리 {ps.length}개</p>
      <ol className="mt-1 space-y-2">{ps.map((p, i) => <li key={p.id} className="flex items-center gap-1"><span className="w-6 text-soft">{i + 1}</span><input aria-label={`${i + 1}번 자리 이름`} className="field" required maxLength={40} value={p.label} onChange={e => setPs(ps.map(x => x.id === p.id ? { ...x, label: e.target.value, purpose: `${e.target.value || '이 자리'}에 대해 카드가 건네는 상징` } : x))} /><button type="button" className="icon-btn" aria-label={`${p.label} 자리 빼기`} disabled={ps.length === 1} onClick={() => flow(ps.filter(x => x.id !== p.id))}><X size={18} /></button></li>)}</ol>
      <div className="mt-4 flex flex-wrap justify-between gap-2"><button type="button" className="btn-line" disabled={ps.length >= 15} onClick={() => { let n = 1; while (ps.some(p => p.id === `p${n}`)) n++; flow([...ps, { id: `p${n}`, label: '새 자리', purpose: '새 자리에 대해 카드가 건네는 상징', x: 0, y: 0 }]) }}>자리 더하기</button><button className="btn-main" disabled={busy}>이대로 쓰기</button></div>
    </form>
  )
}

const CARD_W = 72, STEP = 54
/** 배열 전체에서 지금 고르는 자리가 어디인지 보여주는 작은 지도 */
function MiniSpread({ spread, now, solo }: { spread: Spread; now: number; solo?: boolean }) {
  const cols = Math.max(...spread.positions.map(p => p.x)) + 1, rows = Math.max(...spread.positions.map(p => p.y)) + 1
  // 풀이에서는 배열 모양이 다 보이게 크게 그리고, 지금 읽는 자리에 네모 테두리를 두른다
  const h = solo ? (rows > 4 ? 12 : rows > 2 ? 16 : 20) : rows > 4 ? 7 : rows > 2 ? 11 : 15, gap = solo ? 5 : 3
  return <div aria-hidden className={`grid shrink-0 ${solo ? 'rounded-lg bg-cream p-2' : ''}`} style={{ gap, gridTemplateColumns: `repeat(${cols}, ${Math.round(h * .7)}px)`, gridAutoRows: h }}>
    {spread.positions.map((p, i) => <span key={p.id} data-mini={i} style={{ gridColumn: p.x + 1, gridRow: p.y + 1 }} className={`rounded-[2px] ${solo ? (i === now ? 'bg-up outline-2 outline-offset-2 outline-ink' : 'bg-point/60') : i === now ? 'bg-up outline-2 outline-offset-1 outline-up' : i < now ? 'bg-point' : 'border border-point'}`} />)}
  </div>
}
/** 78장 중 화면에 보이는 구간. 누르거나 끌면 그 위치로 옮긴다. */
function DeckBar({ deck, slots, used }: { deck: RefObject<HTMLDivElement | null>; slots: number[]; used: Set<number> }) {
  const win = useRef<HTMLSpanElement>(null), text = useRef<HTMLParagraphElement>(null)
  useEffect(() => {
    const el = deck.current!, draw = () => {
      const at = (x: number) => Math.min(78, Math.max(1, Math.round((x - 16) / STEP) + 1)), a = at(el.scrollLeft), b = Math.max(a, at(el.scrollLeft + el.clientWidth - STEP))
      win.current!.style.left = `${(a - 1) / 78 * 100}%`; win.current!.style.width = `${(b - a + 1) / 78 * 100}%`; text.current!.textContent = `78장 중 ${a}~${b}번째`
    }
    draw(); el.addEventListener('scroll', draw, { passive: true }); addEventListener('resize', draw)
    return () => { el.removeEventListener('scroll', draw); removeEventListener('resize', draw) }
  }, [deck])
  const go = (e: PointerEvent<HTMLDivElement>) => { const r = e.currentTarget.getBoundingClientRect(), el = deck.current!; el.scrollLeft = (e.clientX - r.left) / r.width * (STEP * 78 + 32) - el.clientWidth / 2 }
  // 78장을 펼친 모양 그대로 작게 그리고, 지금 화면에 보이는 구간에 네모 테두리를 두른다. 누르거나 끌면 그 자리로 간다
  return <div className="min-w-0 flex-1 px-1">
    <p ref={text} className="text-center text-[14px] tabular-nums" />
    <div aria-hidden data-deckbar className="flex h-11 touch-none items-center" onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); go(e) }} onPointerMove={e => { if (e.buttons || e.pointerType === 'touch') go(e) }}>
      <div className="relative flex h-7 w-full items-stretch gap-px">
        {Array.from({ length: 78 }, (_, k) => <span key={k} className={`min-w-0 flex-1 rounded-[1px] ${slots.includes(k + 1) ? 'bg-up' : used.has(k + 1) ? 'bg-line' : 'bg-point'}`} />)}
        <span ref={win} className="pointer-events-none absolute -inset-y-1 rounded-[4px] border-2 border-ink bg-white/30" />
      </div>
    </div>
  </div>
}
function Deck({ r }: { r: Reading }) {
  const need = r.spread.positions.length, toast = useToast(), { busy, run } = useAction(r)
  const saved = useMemo(() => r.cards.map(c => c.slot!), [r.cards])
  const [slots, setSlots] = useState<number[]>(() => { try { return JSON.parse(sessionStorage.getItem(`sel:${r.id}`)!) ?? saved } catch { return saved } })
  const [active, setActive] = useState<number | null>(null), [failed, setFailed] = useState<string | null>(null), [focus, setFocus] = useState(1), [quit, setQuit] = useState(false)
  const used = useMemo(() => new Set(r.usedSlots), [r.usedSlots])
  const seats = useRef<HTMLOListElement>(null), deck = useRef<HTMLDivElement>(null), version = useRef(r.version), want = useRef<number[] | null>(null), flying = useRef(false)
  version.current = Math.max(version.current, r.version)

  // 고르는 동안에는 이 기기에만 적어 두고, 확정(또는 자동 고르기·그만두기)을 누를 때 서버에 한 번 저장한다.
  const saving = useRef<Promise<void>>(Promise.resolve())
  const flush = useCallback(() => saving.current = saving.current.then(async () => {
    if (flying.current) return
    flying.current = true
    while (want.current) {
      const s: number[] = want.current; want.current = null
      try {
        const n = await api<Reading>('PUT', `/readings/${r.id}/selection`, { slots: s, version: version.current })
        version.current = n.version; setFailed(null)
        if (!want.current) { sessionStorage.removeItem(`sel:${r.id}`); put(n) }
      } catch (e) {
        if (e instanceof ApiError && e.status === 409) {   // 다른 화면에서 바뀜: 서버 상태를 따른다
          const n = await api<Reading>('GET', `/readings/${r.id}`).catch(() => null)
          sessionStorage.removeItem(`sel:${r.id}`); want.current = null; toast(messageOf(e))
          if (n) { version.current = n.version; setSlots(n.cards.map(c => c.slot!)); put(n) }
        } else { want.current ??= s; setFailed(messageOf(e)); break }
      }
    }
    flying.current = false
  }), [r.id, toast])
  const change = useCallback((s: number[]) => { setSlots(s); setActive(null); sessionStorage.setItem(`sel:${r.id}`, JSON.stringify(s)); want.current = s; setFailed(null) }, [r.id])
  useEffect(() => { if (sessionStorage.getItem(`sel:${r.id}`)) want.current = slots }, []) // eslint-disable-line

  useLayoutEffect(() => { deck.current!.scrollLeft = Number(sessionStorage.getItem(`scroll:${r.id}`) ?? 0) }, [r.id])
  useEffect(() => {   // 마우스 휠로도 가로로 넘긴다 (트랙패드의 가로 스크롤은 그대로)
    const el = deck.current!, f = (e: WheelEvent) => { if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) { el.scrollLeft += e.deltaY; e.preventDefault() } }
    el.addEventListener('wheel', f, { passive: false }); return () => el.removeEventListener('wheel', f)
  }, [])
  useEffect(() => { const ol = seats.current!, li = ol.children[Math.min(slots.length, need - 1)] as HTMLElement; ol.scrollTo({ left: li.offsetLeft - ol.clientWidth / 2 + li.clientWidth / 2, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }) }, [slots.length, need])   // 지금 고를 자리가 늘 보이게
  const tap = (n: number) => { if (slots.includes(n)) change(slots.filter(s => s !== n)); else if (slots.length < need) change([...slots, n]); else toast(`${need}장을 모두 골랐어요. 바꾸려면 고른 카드를 먼저 빼주세요`) }
  const move = (n: number) => { const t = Math.min(78, Math.max(1, n)); setFocus(t); deck.current!.querySelector<HTMLElement>(`[data-slot="${t}"]`)?.focus() }
  const swap = (d: number) => { const i = active!, j = i + d, s = [...slots]; [s[i], s[j]] = [s[j]!, s[i]!]; change(s); setActive(j) }
  // 버튼은 바로 켜 두고, 누르면 고른 카드를 저장한 뒤에 진행한다
  const synced = async () => { await flush(); if (want.current) throw new Error('고른 카드를 아직 저장하지 못했어요. 잠시 뒤에 다시 눌러 주세요') }
  const jump = (left: number) => deck.current!.scrollTo({ left, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  const next = r.spread.positions[slots.length]

  return (
    <div className="pt-4 pb-6">
      <div className="mx-auto max-w-2xl px-4">
        <div className="flex items-baseline justify-between gap-3"><h2>{next ? `${next.label} 카드를 골라주세요` : '모두 골랐어요'}</h2><div className="flex shrink-0 items-center gap-3 self-start pt-1">{need > 1 && <MiniSpread spread={r.spread} now={slots.length} />}<p aria-live="polite" className="font-title text-[20px] leading-none tabular-nums">{slots.length}/{need}</p></div></div>
        <p className="text-[14px] text-soft">{next ? next.purpose : '순서를 바꾸거나 빼려면 고른 카드를 눌러주세요.'}</p>
        <ol ref={seats} className="deck relative -mx-1 mt-2 flex gap-2 overflow-x-auto overflow-y-hidden px-1 pt-1 pb-2">
          {r.spread.positions.map((p, i) => <li key={p.id} className="w-[60px] shrink-0 text-center">
            {slots[i] ? <button className={`block w-full rounded-[9px] ${active === i ? 'ring-3 ring-up' : ''}`} aria-pressed={active === i} aria-label={`${i + 1}번째 ${p.label}, ${slots[i]}번 위치 카드. 누르면 순서를 바꾸거나 뺄 수 있어요`} onClick={() => setActive(active === i ? null : i)}><motion.span className="block" key={slots[i]} initial={{ y: 26, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ duration: .18 }}><CardBack /></motion.span></button>
              : <div className={`flex aspect-[2/3] items-center justify-center rounded-[9px] border-2 border-dashed font-title ${i === slots.length ? 'border-up' : 'border-point text-soft'}`}>{i + 1}</div>}
            <span className="mt-1 block text-[12px] leading-tight">{p.label}</span></li>)}
        </ol>
        <div className="flex min-h-12 flex-wrap items-center gap-2">
          {active !== null && slots[active] ? <><button className="btn-line !px-4" disabled={active === 0} onClick={() => swap(-1)}><ArrowLeft size={17} aria-hidden />앞으로</button><button className="btn-line !px-4" disabled={active >= slots.length - 1} onClick={() => swap(1)}>뒤로<ArrowRight size={17} aria-hidden /></button><button className="btn-line !px-4" onClick={() => change(slots.filter((_, i) => i !== active))}>빼기</button></>
            : failed ? <p role="alert" className="text-bad">{failed} <button className="min-h-11 underline" onClick={() => void flush()}>다시 저장</button></p> : null}
        </div>
      </div>
      <div className="mt-1 bg-lav/70 py-3">
        <div className="mx-auto flex max-w-2xl items-center justify-between px-4"><button className="icon-btn" aria-label="덱 처음으로" onClick={() => jump(0)}><ChevronFirst /></button><DeckBar deck={deck} slots={slots} used={used} /><button className="icon-btn" aria-label="덱 끝으로" onClick={() => jump(1e6)}><ChevronLast /></button></div>
        <div ref={deck} role="group" aria-label="카드 덱 78장. 화살표 키로 옮기고 엔터로 고를 수 있어요" className="deck overflow-x-auto overflow-y-hidden pt-7 pb-3" onScroll={e => sessionStorage.setItem(`scroll:${r.id}`, String(e.currentTarget.scrollLeft))}
          onKeyDown={e => { const d = { ArrowRight: focus + 1, ArrowLeft: focus - 1, Home: 1, End: 78, PageDown: focus + 10, PageUp: focus - 10 }[e.key]; if (d !== undefined) { e.preventDefault(); move(d) } }}>
          <div className="relative mx-4" style={{ width: STEP * 77 + CARD_W, height: CARD_W * 1.5 + 22 }}>
            {Array.from({ length: 78 }, (_, i) => i + 1).map(n => {
              const at = slots.indexOf(n), gone = used.has(n)
              return <button key={n} data-slot={n} tabIndex={n === focus ? 0 : -1} disabled={gone} aria-pressed={at >= 0} onFocus={() => setFocus(n)} onClick={() => tap(n)}
                aria-label={gone ? `${n}번 카드, 이미 뽑은 자리` : at >= 0 ? `${n}번 카드, ${at + 1}번째로 고름` : `${n}번 카드`}
                className="absolute top-0 block rounded-[9px] text-left focus-visible:z-10" style={{ left: (n - 1) * STEP, width: CARD_W }}>
                {at >= 0 || gone ? <span className={`relative flex aspect-[2/3] items-center rounded-[9px] border-2 border-dashed bg-paper pl-[17px] font-title ${gone ? 'border-point text-soft' : 'border-up text-[20px]'}`}>{gone ? <X size={18} aria-hidden /> : at + 1}</span>
                  : <span className="block rounded-[9px] shadow-[-3px_0_5px_#49365c33] transition-transform duration-[180ms] hover:-translate-y-2"><CardBack /></span>}
                <span className="block pt-0.5 pl-4 text-[12px] leading-none text-soft tabular-nums" aria-hidden>{n}</span>
              </button>
            })}
          </div>
        </div>
      </div>
      <div className="mx-auto max-w-2xl px-4 pt-4">
        <div className="flex gap-2">
          <button className="btn-soft flex-1 !px-3" disabled={busy || slots.length >= need} onClick={() => run(async () => { await synced(); const n = await api<Reading>('POST', `/readings/${r.id}/auto-select`, { version: version.current }); version.current = n.version; setSlots(n.cards.map(c => c.slot!)); return n })}><Sparkles size={18} aria-hidden />{slots.length ? '나머지 자동' : '자동으로 고르기'}</button>
          <button className="btn-main flex-1 !px-3" disabled={busy || slots.length !== need} onClick={() => run(async () => { await synced(); await api('POST', `/readings/${r.id}/lock`, { version: version.current }); return api('POST', `/readings/${r.id}/reveal`, { positionIds: r.spread.positions.map(p => p.id) }) })}>이대로 확정</button>
        </div>
        <div className="mt-3 flex items-center justify-between gap-3"><p className="min-w-0 text-[13px] text-soft">덱 확인 번호 <code className="break-all">{r.deck!.commitment.slice(0, 16)}…</code><br />카드를 고르기 전에 저장됐어요. 나중에 덱을 펼쳐 바뀌지 않았는지 확인할 수 있어요.</p><button className="min-h-11 shrink-0 text-[14px] underline" onClick={() => setQuit(true)}>그만두기</button></div>
      </div>
      <Confirm open={quit} onClose={() => setQuit(false)} title="카드 고르기를 멈출까요?" body="덱과 고른 카드는 그대로 보관돼서 나중에 이어서 할 수 있어요." action="멈추기" busy={busy} onYes={() => run(async () => { await flush(); return api('POST', `/readings/${r.id}/abandon`) })} />
    </div>
  )
}

function Result({ r }: { r: Reading }) {
  const { busy, run } = useAction(r), toast = useToast(), nav = useNavigate(), [params, setParams] = useSearchParams()
  const [loading, setLoading] = useState(false), [err, setErr] = useState<{ message: string; ai: boolean } | null>(null), [pick, setPick] = useState(false), [again, setAgain] = useState(false), [style, setStyle] = useState<Style>('warm'), [detail, setDetail] = useState<Detail>('normal'), [ask, setAsk] = useState('')
  const ac = useRef<AbortController | null>(null), last = useRef<object>({}), alive = useRef(true), [hide, setHide] = useState(false), keep = `interp:${r.id}`
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
  const all = r.cards.every(c => c.revealed), started = r.cards.some(c => c.revealed)
  const it = r.interpretations.find(i => i.version === Number(params.get('v'))) ?? r.interpretations.at(-1)
  const [live, setLive] = useState<{ model: string; text: string } | null>(null)
  const had = useRef(false); had.current = r.interpretations.length > 0
  const interpret = useCallback(async (body: object, _key?: string) => {
    const me = ac.current = new AbortController(); last.current = body; setLoading(true); setErr(null); setHide(false); setLive(null); kept.set(keep, { at: Date.now() })
    let text = '', model = '', shown = 0, best = '', failed = false
    // 다음 AI로 넘어가도 읽던 글은, 새 글이 그만큼 쓰일 때까지 그대로 둔다
    const view = () => ({ model, text: text.length < best.length ? best : text })
    try {
      // 얼마 전에 글자를 받다가 끊긴 적이 있으면 한 번에 받는다
      if (Date.now() - Number(localStorage.getItem('nostream') ?? 0) < 3600_000) await patient(`/readings/${r.id}/interpret`, body, { key: newKey(), signal: me.signal, max: 170 })
      else await stream(`/readings/${r.id}/interpret`, { ...body, stream: true }, me.signal, e => {
        if (e.t === 'reset') { if (text.length > best.length) best = text; text = ''; model = e.model } else text += e.s
        if (e.t === 'reset' || Date.now() - shown > 120) { shown = Date.now(); setLive(view()) }
      })
      if (alive.current) setParams({}, { replace: true }); put(await api<Reading>('GET', `/readings/${r.id}`))
    } catch (e) {
      // 연결만 끊긴 것이면 서버는 계속 쓰고 있다. 읽던 글은 그대로 두고 저장되기를 기다려 받아 온다
      if (e instanceof ApiError && e.code === 'offline') for (let i = 0; i < 40 && alive.current && !me.signal.aborted; i++) {
        await new Promise(f => setTimeout(f, 3000))
        const n = await api<Reading>('GET', `/readings/${r.id}`).catch(() => null)
        if (n?.interpretations.length) { put(n); return }
        const st = await api<{ running: boolean }>('GET', `/readings/${r.id}/interpret/state`).catch(() => null)
        if (st && !st.running && i > 0) break
      }
      if (e instanceof ApiError && e.code === 'offline' && alive.current && !me.signal.aborted) try {   // 서버 쪽 작업도 끊겼으면 한 번에 받는 방식으로 다시 받는다
        localStorage.setItem('nostream', String(Date.now())); setLive(null)
        await patient(`/readings/${r.id}/interpret`, body, { key: newKey(), signal: me.signal, max: 170 }); put(await api<Reading>('GET', `/readings/${r.id}`)); return
      } catch (x) { e = x }
      failed = true
      if (alive.current) setErr({ message: messageOf(e), ai: e instanceof ApiError && e.code === 'ai_failed' })
    } finally { if (alive.current) kept.drop(keep); setLoading(false); setLive(failed && !had.current && view().text ? view() : null) }   // 실패해도 읽던 글은 지우지 않는다. 화면을 떠난 것이면 표시를 남겨, 돌아왔을 때 새로 시작하지 않고 이어 받는다
  }, [r.id, setParams, keep])
  // 카드를 다 뒤집으면 처음에 고른 깊이로 바로 풀이를 시작한다. 방금 나갔다 온 것이면 쓰던 풀이가 저장되기를 먼저 기다린다
  const begun = useRef(false)
  useEffect(() => {
    if (r.interpretations.length && !loading) kept.drop(keep)
    if (!all || r.interpretations.length || begun.current) return
    begun.current = true
    const detail = localStorage.getItem(`depth:${r.conversation_id}`) === 'deep' ? 'deep' : 'normal', k = kept.get<{ at: number }>(keep)
    if (!k?.at || Date.now() - k.at > 160_000) { void interpret({ detail }); return }   // 서버는 길어야 140초쯤 쓴다. 그동안은 새로 시작하지 않는다
    setLoading(true)
    void (async () => {
      while (alive.current && Date.now() - k.at < 160_000) {
        await new Promise(f => setTimeout(f, 3000))
        const n = await api<Reading>('GET', `/readings/${r.id}`).catch(() => null)
        if (n?.interpretations.length) { kept.drop(keep); setLoading(false); put(n); return }
        const st = await api<{ running: boolean }>('GET', `/readings/${r.id}/interpret/state`).catch(() => null)
        if (st && !st.running) {   // 서버가 쓰다 멈췄으면 기다리지 않고 바로 다시 시작한다. 그 사이에 막 저장됐을 수 있어 한 번 더 본다
          const m = await api<Reading>('GET', `/readings/${r.id}`).catch(() => null)
          if (m?.interpretations.length) { kept.drop(keep); setLoading(false); put(m); return }
          break
        }
      }
      if (alive.current) void interpret({ detail })
    })()
  }, [all, r.interpretations.length, r.conversation_id, r.id, keep, interpret, loading])
  const stop = () => { ac.current?.abort(); void api('POST', `/readings/${r.id}/interpret/stop`).catch(() => {}) }   // 서버에서 쓰던 풀이도 멈추고 저장하지 않게 한다
  // 쓰는 중인 글에서 읽을 수 있는 데까지만 보여준다
  const draft = useMemo(() => {
    const p = live && partial(live.text); if (!p || typeof p !== 'object') return null
    const t = (v: unknown) => typeof v === 'string' ? v : '', l = (v: unknown) => Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && !!x) : []
    return { title: t(p.title), summary: t(p.summary), keywords: l(p.keywords), situation: t(p.situation), relationships: t(p.relationships), flow: t(p.flow), opportunities: l(p.opportunities), obstacles: l(p.obstacles), overall: t(p.overall), advice: l(p.advice), alternatives: l(p.alternatives), limitations: t(p.limitations), followups: [] as string[],
      cards: (Array.isArray(p.cards) ? p.cards : []).flatMap((c: any) => { const k = c && r.cards.find(k => k.positionId === c.positionId && k.cardId === c.cardId); return k ? [{ positionId: k.positionId, cardId: k.cardId!, orientation: k.orientation!, contextual: t(c.contextual), traditional: t(c.traditional), shadow: t(c.shadow) }] : [] }) }
  }, [live, r.cards])
  const x: Interpretation | null | undefined = draft && (draft.title || draft.summary) ? draft as Interpretation : loading ? null : it?.result, done = !loading && it ? it : null
  const byAi = r.interpretations.filter(i => i.source === 'ai').filter((i, n, l) => l.findLastIndex(x => x.model === i.model) === n)   // AI마다 가장 최근 해석 하나씩
  const reveal = (ids: string[]) => run(() => api('POST', `/readings/${r.id}/reveal`, { positionIds: ids }))
  // 누르면 상담 화면으로 가면서 바로 보낸다. 보내기를 한 번 더 누르게 하지 않는다
  const go = (question: string) => { kept.set(`pending:${r.conversation_id}`, { question, key: newKey(), depth: localStorage.getItem(`depth:${r.conversation_id}`) === 'deep' ? 'deep' : 'normal' }); nav(`/chat/${r.conversation_id}`) }
  const copy = async () => {
    const x = it!.result, t = [x.title, `질문: ${r.question}`, x.summary, ...x.cards.map(c => `[${r.spread.positions.find(p => p.id === c.positionId)?.label}] ${cardOf(c.cardId).name_ko} ${ORIENTATION_KO[c.orientation]}\n${c.contextual}`), x.relationships, x.overall, ...x.advice.map(a => `- ${a}`), x.limitations].join('\n\n')
    try { await navigator.clipboard.writeText(t); toast('해석을 복사했어요') } catch { toast('복사하지 못했어요') }
  }
  return (
    <div className="page">
      <p className="text-soft">“{r.question}”</p>
      <div className="mt-4"><SpreadLayout spread={r.spread}>{(p, i) => {
        const c = r.cards.find(c => c.positionId === p.id)
        return <div className="text-center"><div className="flip mx-auto max-w-[104px]"><motion.div className="relative" initial={false} animate={{ rotateY: c?.revealed ? 180 : 0 }} transition={{ duration: .35 }}>
          <button className="block w-full" disabled={busy || c?.revealed} tabIndex={c?.revealed ? -1 : 0} aria-hidden={c?.revealed} aria-label={`${i + 1}번째 ${p.label} 카드 공개하기`} onClick={() => void reveal([p.id])}><CardBack /></button>
          <div className="absolute inset-0 [transform:rotateY(180deg)]">{c?.cardId && <CardFace id={c.cardId} orientation={c.orientation} />}</div>
        </motion.div></div><span className="mt-1.5 block text-[13px] leading-snug text-soft">{p.label}</span>{c?.cardId && <span className="block font-title leading-snug">{cardOf(c.cardId).name_ko}{c.orientation === 'reversed' && <span className="block font-sans text-[12px]">역방향</span>}</span>}</div>
      }}</SpreadLayout></div>
      {!all && <div className="mt-6 text-center"><p>{started ? '남은 카드도 눌러서 뒤집어 주세요.' : '선택이 확정됐어요. 한 장씩 눌러 뒤집어 보세요.'}</p><button className="btn-main mt-3" disabled={busy} onClick={() => void reveal(r.spread.positions.map(p => p.id))}>한꺼번에 공개</button></div>}
      <Wait open={loading && !hide && !x} mood="read" text={live?.model ? `${live.model}에게 물어보고 있어요…` : '수정구슬을 들여다보고 있어요…'} onStop={stop} onHide={() => setHide(true)} />
      {loading && (hide || x) && <div role="status" className="mt-6 flex flex-wrap items-center justify-center gap-3 text-center">{!x && <Cat mood="read" size={72} />}<p className="text-soft">{x ? `${live?.model ?? 'AI'}가 쓰고 있어요…` : '수정구슬을 들여다보고 있어요…'}</p><button className="btn-line !min-h-9 !py-1" onClick={stop}><Square size={14} fill="currentColor" aria-hidden />중단</button></div>}
      {err && !loading && <div role="alert" className="mt-6 flex flex-col items-center gap-2 text-center"><Cat mood="error" /><p>{err.message}</p><p className="text-soft">{x && !done ? '여기까지 쓴 글은 아래에 남겨 뒀어요. 저장되지는 않았어요. ' : ''}카드는 그대로 있어요.{err.ai && ' 어떻게 할지 골라 주세요.'}</p>
        <div className="flex flex-wrap justify-center gap-2"><button className="btn-main" onClick={() => void interpret(last.current, newKey())}><RotateCcw size={17} aria-hidden />다시 시도</button>
          {err.ai && <><button className="btn-soft" onClick={() => setPick(true)}>다른 AI 고르기</button><button className="btn-line" onClick={() => void interpret({ ...last.current, other: undefined, model: undefined, local: true }, newKey())}>기본 해석 보기</button></>}
          {it && <button className="btn-line" onClick={() => setErr(null)}>닫기</button>}</div></div>}
      {x && <article className="mt-8 space-y-7">
        <header>
          {done && r.interpretations.length > 1 && <label className="mb-3 block text-[14px] text-soft">해석 버전<select className="field mt-1 !text-ink" value={done.version} onChange={e => setParams({ v: e.target.value }, { replace: true })}>{r.interpretations.map(i => <option key={i.id} value={i.version}>{i.version}번째, {STYLES[i.style]}, {DETAILS[i.detail]}{i.focus ? ` “${i.focus.slice(0, 20)}”` : ''}</option>)}</select></label>}
          <h2 className="!text-[24px]">{x.title}</h2><p className="mt-2 text-[17px]">{x.summary}</p>
          <p className="mt-3 flex flex-wrap gap-1.5">{x.keywords.map(k => <span key={k} className="chip">{k}</span>)}</p>
          {done && (it => <p className="mt-3 text-[13px] text-soft">{it.source === 'ai' ? `AI 해석 · ${AI_PROVIDERS[it.provider] ?? it.provider} · ${it.model}${it.task ? ` · ${AI_TASKS[it.task] ?? it.task}` : ''}${it.ms != null ? ` · ${Math.max(1, Math.round(it.ms / 1000))}초 걸림` : ''}${it.fallback ? ' · 먼저 물어본 AI가 답하지 못해 대신 답했어요' : ''} ·` : '기본 해석: 앱에 담긴 카드 의미로 만들었고 AI는 쓰지 않았어요.'} {new Date(it.created_at).toLocaleString('ko-KR', { month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' })}{it.notice && <span className="block">{it.notice}</span>}</p>)(done)}
        </header>
        {x.situation && <section><h3 className="!text-[20px]">지금 상황</h3><p className="mt-1">{x.situation}</p></section>}
        {x.cards.length > 0 && <section><h3 className="mb-2 !text-[20px]">카드별로 보기</h3><ol className="divide-y divide-line">{x.cards.map(c => <li key={c.positionId} className="flex gap-4 py-4"><div className="w-16 shrink-0"><CardFace id={c.cardId} orientation={c.orientation} /></div><div className="min-w-0 flex-1"><div className="flex items-start justify-between gap-3"><div className="min-w-0"><p className="text-[14px] text-soft">{r.spread.positions.find(p => p.id === c.positionId)?.label}</p><h4 className="font-title text-[17px]">{cardOf(c.cardId).name_ko} {ORIENTATION_KO[c.orientation]}</h4><p className="mt-1 flex flex-wrap gap-1.5">{cardOf(c.cardId)[c.orientation].map(k => <span key={k} className="chip">{k}</span>)}</p></div>{r.spread.positions.length > 1 && <MiniSpread solo spread={r.spread} now={r.spread.positions.findIndex(p => p.id === c.positionId)} />}</div><p className="mt-2">{c.contextual}</p><p className="mt-2 text-[15px] text-soft">{c.traditional}</p><p className="mt-1 text-[15px] text-soft">{c.shadow}</p></div></li>)}</ol></section>}
        {x.relationships && <section><h3 className="!text-[20px]">카드 사이의 이야기</h3><p className="mt-1">{x.relationships}</p></section>}
        {x.flow && <section><h3 className="!text-[20px]">앞으로의 흐름</h3><p className="mt-1">{x.flow}</p></section>}
        <div className="grid gap-5 sm:grid-cols-2"><Lines title="기회" items={x.opportunities} /><Lines title="살펴볼 점" items={x.obstacles} /></div>
        {x.overall && <section className="rounded-panel bg-cream p-5"><h3 className="!text-[20px]">종합</h3><p className="mt-1">{x.overall}</p><Lines title="해볼 만한 일" items={x.advice} /></section>}
        {done && byAi.length > 1 && <section><h3 className="!text-[20px]">AI마다 이렇게 봤어요</h3><p className="mt-1 text-[14px] text-soft">같은 카드를 읽은 결과예요. 눌러서 전체를 볼 수 있어요.</p>
          <ul className="mt-2 space-y-2">{byAi.map(i => <li key={i.id}><button aria-pressed={i.id === done.id} className={`w-full rounded-panel border p-4 text-left ${i.id === done.id ? 'border-up' : 'border-line'}`} onClick={() => { setParams({ v: String(i.version) }, { replace: true }); scrollTo({ top: 0 }) }}><b className="font-title">{aiName(i.model)}</b><span className="mt-1 block">{i.result.summary}</span></button></li>)}</ul></section>}
        <Lines title="다르게 읽는다면" items={x.alternatives} />
        <p className="text-[14px] text-soft">{x.limitations}</p>
        {done && (it => <section className="border-t border-line pt-5">
          <h3 className="!text-[20px]">더 물어보기</h3>
          <div className="mt-2 flex flex-wrap gap-2">{x.followups.map(f => <button key={f} className="toggle !py-2 text-left !text-[14px]" onClick={() => go(f)}>{f}</button>)}</div>
          <form className="mt-3 flex gap-2" onSubmit={e => { e.preventDefault(); if (ask.trim()) go(ask.trim()) }}><input className="field" aria-label="추가 질문" placeholder="이어서 물어보기" maxLength={2000} value={ask} onChange={e => setAsk(e.target.value)} /><button className="btn-main shrink-0" disabled={!ask.trim()}>물어보기</button></form>
          <div className="mt-5 flex flex-wrap gap-2"><button className="btn-soft" onClick={() => { setStyle(it.style); setDetail(it.detail); setAgain(true) }}><RotateCcw size={17} aria-hidden />다시 해석</button><button className="btn-soft" onClick={() => setPick(true)}><Sparkles size={17} aria-hidden />다른 AI로 해석</button><button className="btn-line" onClick={copy}><Copy size={17} aria-hidden />복사</button>{r.deck && <Link className="btn-line" to={`/verify/${r.deck.id}?r=${r.id}`}><ShieldCheck size={17} aria-hidden />덱 확인</Link>}</div>
        </section>)(done)}
      </article>}
      <Dialog open={pick} onClose={() => setPick(false)} title="어느 AI에게 물어볼까요?"><Models other={byAi.length > 0} go={b => { setPick(false); void interpret({ ...(it ? { style: it.style, detail: it.detail, focus: it.focus } : last.current), other: undefined, model: undefined, local: undefined, ...b }, newKey()) }} /></Dialog>
      <Dialog open={again} onClose={() => setAgain(false)} title="같은 카드로 다시 해석">
        <p className="mb-2">말투</p><Choices label="말투" value={style} options={STYLES} onChange={setStyle} /><p className="mt-4 mb-2">길이</p><Choices label="길이" value={detail} options={DETAILS} onChange={setDetail} />
        <p className="mt-4 text-[14px] text-soft">카드는 바뀌지 않고, 지금 해석도 그대로 남아요.</p><button className="btn-main mt-3 w-full" onClick={() => { setAgain(false); void interpret({ style, detail }, newKey()) }}>다시 해석하기</button>
      </Dialog>
    </div>
  )
}
/** 켜져 있는 무료 AI 목록. 카드는 그대로 두고 해석만 다시 받는다. */
function Models({ other, go }: { other: boolean; go: (body: object) => void }) {
  const list = useQuery<{ key: string; name: string; provider: string }[]>({ queryKey: ['ai-models'], queryFn: get('/ai/models') })
  if (list.error) return <p className="text-soft">{messageOf(list.error)}</p>
  if (!list.data) return <p className="text-soft">불러오는 중…</p>
  if (!list.data.length) return <p className="text-soft">지금 켜져 있는 AI가 없어요. 설정의 AI 관리에서 확인해 주세요.</p>
  return <ul className="space-y-2"><li className="text-[14px] text-soft">같은 카드를 그대로 읽어요. 지금 해석도 남아 있어요.</li>
    {other && <li><button className="btn-soft w-full" onClick={() => go({ other: true })}><Sparkles size={17} aria-hidden />알아서 다른 AI에게</button></li>}
    {list.data.map(m => <li key={m.key}><button className="w-full rounded-card border border-line px-4 py-2.5 text-left" onClick={() => go({ model: m.key })}><b className="font-title">{m.name}</b><span className="block text-[13px] text-soft">{m.provider}</span></button></li>)}</ul>
}
const aiName = (m: string) => { const n: [RegExp, string][] = [[/nemotron/, 'Nemotron'], [/glm/, 'GLM'], [/gemini/, 'Gemini'], [/gpt-oss/, 'GPT-OSS'], [/gemma/, 'Gemma']]; return n.find(([re]) => re.test(m))?.[1] ?? m }
const Lines = ({ title, items }: { title: string; items: string[] }) => items.length ? <section className="[section_&]:mt-4"><h3>{title}</h3><ul className="mt-1 list-disc space-y-1 pl-5 marker:text-point">{items.map(x => <li key={x}>{x}</li>)}</ul></section> : null
