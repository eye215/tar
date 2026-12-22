import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ChartNoAxesColumn, Plus, X } from 'lucide-react'
import { Link, useNavigate } from 'react-router'
import { cardOf, CARDS, SUITS, type Card } from '../../../shared/cards.ts'
import type { Orientation } from '../../../shared/schema.ts'
import { api, get, messageOf, newKey, qc } from '../api.ts'
import { CardFace } from '../CardFace.tsx'
import { Choices, Dialog, Failed, Header, Loading, State } from '../ui.tsx'

type StatsData = { total: number; readings: number; cards: { cardId: string; upright: number; reversed: number; count: number }[]; pairs: { cards: string[]; count: number }[] }
const FILTER = { all: '전체', major: '메이저', wands: '완드', cups: '컵', swords: '소드', pentacles: '펜타클' }
export function Cards() {
  const [f, setF] = useState<keyof typeof FILTER>('all'), [q, setQ] = useState(''), [open, setOpen] = useState<Card | null>(null)
  const stats = useQuery<StatsData>({ queryKey: ['stats', '', '', 'digital'], queryFn: get('/stats?source=digital') })
  const list = CARDS.filter(c => (f === 'all' || c.arcana === f || c.suit === f) && (!q.trim() || [c.name_ko, c.name_en, ...c.upright, ...c.reversed].join(' ').toLowerCase().includes(q.trim().toLowerCase())))
  const n = open && stats.data?.cards.find(x => x.cardId === open.id)
  return <><Header title="카드 도감"><Link to="/stats" className="btn-soft mr-2"><ChartNoAxesColumn size={18} aria-hidden />통계</Link></Header><div className="page">
    <p className="mb-3 text-[14px] text-soft">그림은 정식 일러스트가 나오기 전까지 쓰는 임시 카드예요.</p>
    <input type="search" className="field" aria-label="카드 검색" placeholder="이름이나 뜻으로 찾기" value={q} onChange={e => setQ(e.target.value)} />
    <div className="my-3"><Choices label="카드 종류" value={f} options={FILTER} onChange={setF} /></div>
    {list.length ? <ul className="grid grid-cols-3 gap-3 sm:grid-cols-5">{list.map(c => <li key={c.id} className="[content-visibility:auto] [contain-intrinsic-size:auto_190px]"><button className="w-full rounded-card" onClick={() => setOpen(c)}><CardFace id={c.id} /><span className="mt-1 block text-[14px] leading-tight">{c.name_ko}</span></button></li>)}</ul> : <State mood="think" title="맞는 카드가 없어요" />}
    <Dialog open={!!open} onClose={() => setOpen(null)} title={open?.name_ko ?? ''}>{open && <><div className="flex gap-4"><div className="w-28 shrink-0"><CardFace id={open.id} /></div><div><p className="text-soft">{open.name_en}</p><p>{open.suit ? `${SUITS[open.suit]!.ko}: ${SUITS[open.suit]!.theme}` : '메이저 아르카나'}</p><p>전통 상징: {open.symbol}</p><p className="mt-2 text-[15px]">{stats.data ? n ? `지금까지 ${n.count}번 나왔어요 (정방향 ${n.upright}, 역방향 ${n.reversed})` : '아직 나온 적이 없어요' : ''}</p></div></div>
      <h3 className="mt-5">정방향</h3><p>{open.upright.join(', ')}</p><h3 className="mt-3">역방향</h3><p>{open.reversed.join(', ')}</p><p className="mt-4 text-[14px] text-soft">전통 의미를 짧게 줄인 말이에요. 질문과 자리에 따라 다르게 읽어요.</p></>}</Dialog>
  </div></>
}
const RANGES = { all: '전체 기간', d30: '최근 30일', d90: '최근 90일', d365: '최근 1년' }
export function Stats() {
  const [range, setRange] = useState<keyof typeof RANGES>('all'), [source, setSource] = useState<'digital' | 'physical'>('digital'), [more, setMore] = useState(false)
  const from = range === 'all' ? '' : new Date(Date.now() - Number(range.slice(1)) * 864e5).toISOString().slice(0, 10)
  const q = useQuery<StatsData>({ queryKey: ['stats', from, '', source], queryFn: get(`/stats?source=${source}&from=${from}`) }), d = q.data
  const up = d?.cards.reduce((s, c) => s + c.upright, 0) ?? 0, max = d?.cards[0]?.count ?? 1
  const groups = d && [{ id: 'major', ko: '메이저' }, ...Object.entries(SUITS).map(([id, s]) => ({ id, ko: s.ko }))].map(g => ({ ...g, n: d.cards.filter(c => (cardOf(c.cardId).suit ?? 'major') === g.id).reduce((s, c) => s + c.count, 0) }))
  return <><Header title="통계" back="/cards" /><div className="page">
    <Choices label="기간" value={range} options={RANGES} onChange={setRange} /><div className="mt-2"><Choices label="카드 출처" value={source} options={{ digital: '앱에서 뽑은 카드', physical: '실물 카드' }} onChange={setSource} /></div>
    {q.error ? <Failed error={q.error} retry={() => q.refetch()} /> : !d ? <Loading /> : !d.total ? <State mood="sleep" title="아직 셀 카드가 없어요"><p className="text-soft">카드를 공개하면 여기에 모여요.</p></State> : <>
      <p className="mt-6 text-[17px]">리딩 {d.readings}번에서 카드 {d.total}장을 공개했어요. 정방향 {up}장({Math.round(up / d.total * 100)}%), 역방향 {d.total - up}장({100 - Math.round(up / d.total * 100)}%)이에요.</p>
      <h2 className="mt-7">자주 나온 카드</h2>
      <p className="mt-1 flex gap-4 text-[14px]" aria-hidden><span className="flex items-center gap-1.5"><i className="size-3 rounded-sm bg-up" />정방향</span><span className="flex items-center gap-1.5"><i className="size-3 rounded-sm bg-rev" />역방향</span></p>
      <table className="mt-2 w-full border-collapse"><thead className="sr-only"><tr><th>카드</th><th>정방향과 역방향</th><th>합계</th></tr></thead><tbody>{d.cards.slice(0, more ? 78 : 10).map(c => <tr key={c.cardId} title={`${cardOf(c.cardId).name_ko}: 정방향 ${c.upright}, 역방향 ${c.reversed}`} className="hover:bg-lav/30"><th scope="row" className="w-32 py-1.5 pr-2 text-left text-[15px] font-normal">{cardOf(c.cardId).name_ko}</th><td><span className="sr-only">정방향 {c.upright}, 역방향 {c.reversed}</span><span className="flex h-3.5 gap-0.5" aria-hidden>{c.upright > 0 && <i className="rounded-r-[4px] bg-up" style={{ width: `${c.upright / max * 100}%` }} />}{c.reversed > 0 && <i className="rounded-r-[4px] bg-rev" style={{ width: `${c.reversed / max * 100}%` }} />}</span></td><td className="w-10 text-right tabular-nums">{c.count}</td></tr>)}</tbody></table>
      {d.cards.length > 10 && <button className="btn-line mt-3" onClick={() => setMore(!more)}>{more ? '줄이기' : `나온 카드 ${d.cards.length}종 모두 보기`}</button>}
      <h2 className="mt-7">종류별</h2><dl className="mt-2 grid grid-cols-3 gap-y-3 sm:grid-cols-5">{groups!.map(g => <div key={g.id}><dt className="text-[14px] text-soft">{g.ko}</dt><dd className="font-title text-[20px]">{g.n}장</dd></div>)}</dl>
      <h2 className="mt-7">함께 나온 조합</h2>{d.pairs.length ? <ul className="mt-1">{d.pairs.map(p => <li key={p.cards.join()} className="flex justify-between border-b border-line py-2"><span>{p.cards.map(c => cardOf(c).name_ko).join(' + ')}</span><span className="tabular-nums">{p.count}번</span></li>)}</ul> : <p className="mt-1 text-soft">같은 리딩에 두 번 이상 함께 나온 카드는 아직 없어요.</p>}
      <p className="mt-6 text-[14px] text-soft">공개한 카드만 세고, 휴지통에 있는 상담은 빼요. 자주 나왔다고 특별한 뜻이 있는 건 아니에요.</p>
    </>}
  </div></>
}

export function Physical() {
  const nav = useNavigate(), [question, setQ] = useState(''), [deck, setDeck] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false), [key] = useState(newKey)
  const [rows, setRows] = useState<{ k: number; label: string; cardId: string; orientation: Orientation }[]>([{ k: 0, label: '현재', cardId: '', orientation: 'upright' }])
  const upd = (k: number, v: object) => setRows(rows.map(r => r.k === k ? { ...r, ...v } : r)), chosen = rows.map(r => r.cardId)
  return <><Header title="실물 카드 기록" back="/" /><form className="page" onSubmit={async e => {
    e.preventDefault(); setErr(''); setBusy(true)
    try { const r = await api('POST', '/readings/physical', { question, deckName: deck, cards: rows.map(({ k: _, ...c }) => c) }, { key: `${key.slice(0, 30)}-${rows.length}` }); await qc.invalidateQueries(); nav(`/reading/${r.readingId}`) } catch (x) { setErr(messageOf(x)); setBusy(false) }
  }}>
    <p className="text-soft">직접 뽑은 카드를 적으면 해석해서 일지에 남겨요. 앱에서 뽑은 카드와는 따로 표시하고 통계도 따로 세요.</p>
    <label className="mt-4 block">질문<textarea rows={2} required maxLength={2000} className="field mt-1" value={question} onChange={e => setQ(e.target.value)} /></label>
    <label className="mt-3 block">덱 이름 (선택)<input className="field mt-1" maxLength={80} placeholder="예: 라이더 웨이트" value={deck} onChange={e => setDeck(e.target.value)} /></label>
    <h2 className="mt-6 mb-2">뽑은 카드</h2>
    <ol className="space-y-3">{rows.map((r, i) => <li key={r.k} className="panel"><div className="flex items-center gap-2"><span className="font-title">{i + 1}</span><input aria-label={`${i + 1}번 자리 이름`} className="field" required maxLength={40} value={r.label} onChange={e => upd(r.k, { label: e.target.value })} /><button type="button" className="icon-btn" aria-label={`${i + 1}번 카드 빼기`} disabled={rows.length === 1} onClick={() => setRows(rows.filter(x => x.k !== r.k))}><X size={18} /></button></div>
      <select aria-label={`${i + 1}번 카드`} className="field mt-2" required value={r.cardId} onChange={e => upd(r.k, { cardId: e.target.value })}><option value="">카드 고르기</option>{Object.entries(FILTER).slice(1).map(([g, l]) => <optgroup key={g} label={l}>{CARDS.filter(c => (c.suit ?? 'major') === g).map(c => <option key={c.id} value={c.id} disabled={chosen.includes(c.id) && c.id !== r.cardId}>{c.name_ko}</option>)}</optgroup>)}</select>
      <div className="mt-2"><Choices label="방향" value={r.orientation} options={{ upright: '정방향', reversed: '역방향' }} onChange={o => upd(r.k, { orientation: o })} /></div></li>)}</ol>
    <button type="button" className="btn-line mt-3" disabled={rows.length >= 15} onClick={() => setRows([...rows, { k: Math.max(...rows.map(r => r.k)) + 1, label: `자리 ${rows.length + 1}`, cardId: '', orientation: 'upright' }])}><Plus size={18} aria-hidden />카드 더하기</button>
    {err && <p role="alert" className="mt-3 text-bad">{err}</p>}<button className="btn-main mt-5 w-full" disabled={busy}>해석하기</button>
  </form></>
}
