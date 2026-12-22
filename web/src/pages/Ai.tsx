import { useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ListRestart, PlugZap, Square } from 'lucide-react'
import { api, get, messageOf, qc } from '../api.ts'
import { Dialog, Failed, Header, Loading, useToast } from '../ui.tsx'

type Test = { at: string; ok: boolean; ms: number | null; message: string; actual?: string }
type Quality = { at: string; total: number | null; parts: Record<string, number>; comment: string; judge: string | null }
type Model = { key: string; provider: string; id: string; name: string; family: string; context: number | null; json: boolean; free: boolean; opt: boolean; why: string; dead: boolean; on: boolean; skip: boolean; roles: string[]; ok: number; fail: number; ms: number | null; test: Test | null; quality: Quality | null }
type Provider = { provider: string; label: string; key: boolean; confirmed: boolean; ready: boolean; sync: { at: string; ok: boolean; count: number; error: string | null } | null; todayOk: number; todayFail: number; error: string | null; lastTest: string | null; note: string | null }
type Admin = { tasks: Record<string, string>; routes: Record<string, string[]>; defaults: Record<string, string[]>; families: Record<string, string>; providers: Provider[]; off: { label: string; key: boolean; why: string }[]; models: Model[] }
const when = (v: string) => new Date(v).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' })
const secs = (ms: number) => `${Math.max(1, Math.round(ms / 1000))}초`
const PARTS: [string, string, number][] = [['korean', '한국어', 15], ['understanding', '상황 이해', 20], ['cards', '카드 해석', 15], ['relations', '카드 관계', 15], ['depth', '깊이', 15], ['context', '맥락 유지', 10], ['json', '형식', 5], ['speed', '속도', 5]]

/** AI 연결 상태, 무료 모델 목록, 순서를 보고 바꾸는 곳. 키 값은 서버에만 있고 여기에는 오지 않는다. */
export function AiPage() {
  const q = useQuery<Admin>({ queryKey: ['ai-admin'], queryFn: get('/ai/admin') }), toast = useToast()
  const [busy, setBusy] = useState<string | null>(null), [progress, setProgress] = useState(''), [task, setTask] = useState<string | null>(null), [order, setOrder] = useState<string[]>([]), stop = useRef(false)
  if (q.error) return <><Header title="AI 관리" back="/settings" /><Failed error={q.error} retry={() => q.refetch()} /></>
  if (!q.data) return <><Header title="AI 관리" back="/settings" /><Loading /></>
  const a = q.data, put = (n: Admin) => qc.setQueryData(['ai-admin'], n)
  const act = async (name: string, fn: () => Promise<unknown>) => { setBusy(name); try { await fn() } catch (e) { toast(messageOf(e)) } finally { setBusy(null); setProgress(''); void qc.invalidateQueries({ queryKey: ['ai-models'] }) } }
  const testable = (m: Model) => (m.free || m.opt) && a.providers.find(p => p.provider === m.provider)?.ready
  const one = (m: Model) => act(m.key, async () => { const t = await api<Test>('POST', '/ai/test', { key: m.key }); toast(`${m.name}: ${t.message}`); await q.refetch() })
  const all = () => act('all', async () => {
    const list = a.models.filter(testable); let done = 0; stop.current = false
    // 회사마다 한 줄로 차례차례 물어본다 (분당 제한을 넘지 않게 사이를 둔다)
    await Promise.all(a.providers.map(async p => { for (const m of list.filter(m => m.provider === p.provider)) { if (stop.current) return; await api('POST', '/ai/test', { key: m.key }).catch(() => {}); setProgress(`${++done}/${list.length}`); await new Promise(r => setTimeout(r, p.provider === 'openrouter' ? 3500 : 800)) } }))
    await q.refetch(); toast(stop.current ? '테스트를 멈췄어요' : '모든 모델을 한 번씩 불러봤어요')
  })
  const grade = (m: Model) => act(m.key, async () => { const r = await api<Quality & { error?: string }>('POST', '/ai/quality', { key: m.key }); toast(r.error ?? (r.total != null ? `${m.name}: ${r.total}점` : r.comment)); await q.refetch() })
  const toggle = (m: Model, on: boolean) => act(m.key, async () => put(await api('PUT', '/ai/prefs', { toggle: { key: m.key, on } })))
  const row = (m: Model) => <li key={m.key} className="py-3">
    <div className="flex items-start gap-3"><div className="min-w-0 flex-1"><b className="font-title">{m.name}</b>
      <span className="block text-[13px] break-all text-soft">{m.id}</span>
      <span className="block text-[13px] text-soft">{[m.dead ? `꺼짐: ${m.why}` : m.free ? `무료 (${m.why})` : m.why, m.json && 'JSON 형식 지원', m.context && `문맥 ${Math.round(m.context / 1000).toLocaleString()}천 토큰`, m.roles.length > 0 && `역할: ${m.roles.join(', ')}`].filter(Boolean).join(' · ')}</span>
      {m.ok + m.fail > 0 && <span className="block text-[13px] text-soft">상담 {m.ok + m.fail}번 중 {Math.round(m.ok / (m.ok + m.fail) * 100)}% 성공{m.ms != null && `, 평균 ${secs(m.ms)}`}</span>}
      {m.test && <span className="block text-[13px]">{m.test.ok ? '✅' : '❌'} {when(m.test.at)} 테스트: {m.test.message}{m.test.ms != null && ` (${secs(m.test.ms)})`}{m.test.actual && `, 실제 답한 모델 ${m.test.actual}`}</span>}
      {m.skip && m.on && <span className="block text-[13px] text-bad">테스트에 실패해서 상담 때는 건너뛰어요. 다시 테스트가 되면 써요.</span>}
      {m.quality && <span className="block text-[13px]">{m.quality.total != null ? <>품질 <b>{m.quality.total}점</b> ({PARTS.map(([k, l, max]) => `${l} ${Math.round(m.quality!.parts[k] ?? 0)}/${max}`).join(', ')}). 채점: {m.quality.judge}</> : m.quality.comment}</span>}</div>
      <input type="checkbox" role="switch" aria-label={`${m.name} 사용`} className="mt-1 size-6 shrink-0 accent-up" checked={m.on} disabled={!!busy || m.dead || !(m.free || m.opt)} onChange={e => void toggle(m, e.target.checked)} /></div>
    {testable(m) && <div className="mt-2 flex gap-2"><button className="toggle !py-1.5 !text-[13px]" disabled={!!busy} onClick={() => void one(m)}>{busy === m.key ? '기다리는 중…' : '연결 테스트'}</button><button className="toggle !py-1.5 !text-[13px]" disabled={!!busy} onClick={() => void grade(m)}>품질 시험</button></div>}
  </li>
  return <><Header title="AI 관리" back="/settings" /><div className="page space-y-8">
    <section><p className="text-soft">무료로 확인된 모델만 켜져요. 목록은 하루에 한 번 회사별 공식 목록에서 새로 받아 와요.</p>
      <div className="mt-3 flex flex-wrap gap-2"><button className="btn-soft" disabled={!!busy} onClick={() => void act('sync', async () => { put(await api('POST', '/ai/sync', {})); toast('목록을 새로 받았어요') })}><ListRestart size={18} aria-hidden />{busy === 'sync' ? '받는 중…' : '모델 목록 새로고침'}</button>
        {busy === 'all' ? <button className="btn-line" onClick={() => { stop.current = true }}><Square size={15} fill="currentColor" aria-hidden />멈추기 {progress}</button> : <button className="btn-main" disabled={!!busy} onClick={() => void all()}><PlugZap size={18} aria-hidden />전체 연결 테스트</button>}</div>
      <p className="mt-2 text-[14px] text-soft">전체 테스트는 모델마다 짧은 확인 문장을 한 번씩 보내요. 상담 내용은 보내지 않아요. OpenRouter는 하루 50번 중 모델 수만큼 써요.</p></section>
    {a.providers.map(p => { const ms = a.models.filter(m => m.provider === p.provider), on = ms.filter(m => m.on), off = ms.filter(m => !m.on); return <section key={p.provider}>
      <h2>{p.label} <span className="font-sans text-[14px] text-soft">{p.ready ? '연결됨' : !p.key ? (p.provider === 'cloudflare' ? '바인딩 없음' : '키 없음') : '무료 확인 값 없음'}</span></h2>
      <p className="mt-1 text-[14px] text-soft">{[p.sync && (p.sync.ok ? `목록 ${p.sync.count}개 (${when(p.sync.at)})` : `목록을 받지 못해 지난 목록을 써요 (${p.sync.error})`), `오늘 성공 ${p.todayOk}번, 실패 ${p.todayFail}번`, p.error && `최근 오류: ${p.error}`, p.lastTest && `마지막 테스트 ${when(p.lastTest)}`].filter(Boolean).join(' · ')}</p>
      {p.note && <p className="text-[14px] text-soft">{p.note}</p>}
      {on.length > 0 && <ul className="mt-1 divide-y divide-line">{on.map(row)}</ul>}
      {off.length > 0 && <details className="mt-2"><summary className="min-h-11 cursor-pointer py-2 text-soft">꺼져 있는 모델 {off.length}개</summary><ul className="divide-y divide-line">{off.map(row)}</ul></details>}
    </section> })}
    <section><h2>하는 일마다 부르는 순서</h2><p className="mt-1 text-[14px] text-soft">앞에서부터 물어보고, 막히면 다음으로 넘어가요. 다섯 번째까지 정할 수 있어요.</p>
      <ul className="mt-2 divide-y divide-line">{Object.entries(a.tasks).map(([t, label]) => <li key={t} className="flex items-center gap-3 py-2.5"><div className="min-w-0 flex-1"><b className="font-title">{label}</b><span className="block text-[14px] text-soft">{a.routes[t]!.map(f => a.families[f] ?? f).join(' → ')}</span></div><button className="toggle shrink-0 !py-1.5 !text-[14px]" onClick={() => { setOrder(a.routes[t]!); setTask(t) }}>바꾸기</button></li>)}</ul></section>
    <section><h2>쓰지 않는 곳</h2><ul className="mt-1 space-y-1 text-[14px] text-soft">{a.off.map(o => <li key={o.label}><b className="font-title text-ink">{o.label}</b> {o.why}{o.key && ' (키는 등록돼 있어요)'}</li>)}</ul></section>
    <Dialog open={!!task} onClose={() => setTask(null)} title={`${task ? a.tasks[task] : ''} 순서`}>
      {[0, 1, 2, 3, 4].map(i => <label key={i} className="mb-2 block">{i + 1}순위<select className="field mt-1" value={order[i] ?? ''} onChange={e => setOrder(o => { const n = [...o]; n[i] = e.target.value; return n })}><option value="">없음</option>{Object.entries(a.families).map(([f, l]) => <option key={f} value={f}>{l}</option>)}</select></label>)}
      <div className="mt-4 flex flex-wrap gap-2"><button className="btn-main" disabled={!!busy || !order.some(Boolean)} onClick={() => void act('routes', async () => { put(await api('PUT', '/ai/prefs', { routes: { [task!]: [...new Set(order.filter(Boolean))] } })); setTask(null); toast('순서를 바꿨어요') })}>저장</button><button className="btn-line" onClick={() => setOrder(a.defaults[task!]!)}>처음 순서로</button></div>
    </Dialog>
  </div></>
}
