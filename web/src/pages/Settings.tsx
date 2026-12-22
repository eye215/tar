import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Download, KeyRound, LogOut, Upload } from 'lucide-react'
import { DETAILS, STYLES } from '../../../shared/labels.ts'
import type { Settings } from '../../../shared/schema.ts'
import { api, get, messageOf, qc } from '../api.ts'
import { Cat } from '../Cat.tsx'
import { Choices, Confirm, Failed, Header, Loading, useToast } from '../ui.tsx'

type Check = { provider: string; label: string; status: 'ok' | 'fail' | 'missing'; message: string }
type AiStatus = { provider: string; label: string; ready: boolean; ok: number; fail: number; ms: number | null; error: string | null }
const WHY: Record<string, string> = { rate_limited: '무료 사용량이 가득 찼어요', timeout: '응답이 늦었어요', network: '연결하지 못했어요', http_401: '키가 맞지 않아요', http_403: '키에 권한이 없어요', http_402: '결제가 필요하다고 해요' }
type Me = { settings: Settings; aiActive: boolean; aiReason: string | null }
const MEMORY = { none: '이번 질문만', conversation: '이 상담 안에서', topic: '같은 고민 전체' }
export function SettingsPage() {
  const me = useQuery<Me>({ queryKey: ['me'], queryFn: get('/me'), staleTime: 60_000 }), ais = useQuery<AiStatus[]>({ queryKey: ['ai-status'], queryFn: get('/ai/status') }), toast = useToast(), [file, setFile] = useState<File | null>(null), [busy, setBusy] = useState(false), [checks, setChecks] = useState<Check[] | null>(null)
  if (me.error) return <Failed error={me.error} retry={() => me.refetch()} />
  if (!me.data) return <Loading />
  const s = me.data.settings
  const save = async (p: Partial<Settings>) => { try { await api('PUT', '/settings', { ...s, ...p }); await qc.invalidateQueries({ queryKey: ['me'] }); toast('저장했어요. 다음 리딩부터 적용돼요') } catch (e) { toast(messageOf(e)) } }
  const check = async () => { setBusy(true); try { setChecks(await api('POST', '/ai/check', {})); void ais.refetch() } catch (e) { toast(messageOf(e)) } finally { setBusy(false) } }
  const backup = async () => {
    setBusy(true)
    try { const b = await api('GET', '/backup'), a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(b)], { type: 'application/json' })); a.download = `byeolnyang-${b.exportedAt.slice(0, 10)}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10_000) } catch (e) { toast(messageOf(e)) } finally { setBusy(false) }
  }
  const restore = async () => { setBusy(true); try { const r = await api('POST', '/restore', await file!.text()); await qc.invalidateQueries(); toast(`상담 ${r.added.conversations}개, 리딩 ${r.added.readings}개를 되살렸어요`) } catch (e) { toast(messageOf(e)) } finally { setBusy(false); setFile(null) } }
  return <><Header title="설정" /><div className="page space-y-8">
    <section><h2>카드와 해석</h2>
      <label className="mt-2 flex min-h-11 items-center justify-between gap-3">역방향 카드 쓰기<input type="checkbox" role="switch" className="size-6 accent-up" checked={s.reverse_enabled} onChange={e => void save({ reverse_enabled: e.target.checked })} /></label>
      <p className="mt-3 mb-2">말투</p><Choices label="말투" value={s.style} options={STYLES} onChange={style => void save({ style })} />
      <p className="mt-4 mb-2">해석 길이</p><Choices label="해석 길이" value={s.detail} options={DETAILS} onChange={detail => void save({ detail })} />
      <p className="mt-4 mb-2">이전 기록 참고 범위</p><Choices label="이전 기록 참고 범위" value={s.memory_scope} options={MEMORY} onChange={memory_scope => void save({ memory_scope })} /></section>
    <section><h2>AI 해석</h2><p className="mt-1 text-soft">{me.data.aiActive ? '질문에 맞는 무료 AI를 알아서 골라요. 다 쓰거나 막히면 다음 AI로 넘어가고, 모두 막히면 앱에 담긴 기본 해석으로 읽어요. 카드는 바뀌지 않아요.' : me.data.aiReason ?? '연결된 AI가 없어서 앱에 담긴 기본 해석으로 읽고 있어요.'}</p>
      {me.data.aiActive && <p className="mt-2 text-[14px] text-soft">질문, 고른 카드, 참고 범위 안의 이전 상담 요약이 NVIDIA, OpenRouter(와 그곳에서 고른 회사), Google, Cloudflare 중 한 곳으로 전송돼요. 기록되거나 제품 개선에 쓰일 수 있으니 이름이나 연락처는 적지 마세요.</p>}
      {ais.data && <ul aria-label="오늘 AI 사용" className="mt-3 divide-y divide-line">{ais.data.map(a => <li key={a.provider} className="flex items-baseline justify-between gap-3 py-2"><b className="shrink-0 font-title">{a.label}</b><span className="text-right text-[14px] text-soft">{!a.ready ? '연결 안 됨' : a.ok + a.fail === 0 ? '오늘 아직 안 썼어요' : <>오늘 {a.ok}번 답함{a.ms != null && `, 평균 ${Math.max(1, Math.round(a.ms / 1000))}초`}{a.fail > 0 && <span className="block">실패 {a.fail}번 (최근: {WHY[a.error ?? ''] ?? '답변을 쓸 수 없었어요'})</span>}</>}</span></li>)}</ul>}
      <button className="btn-soft mt-3" disabled={busy} onClick={check}><KeyRound size={18} aria-hidden />{busy ? '확인하고 있어요' : 'AI 키 점검하기'}</button>
      <p className="mt-2 text-[14px] text-soft">회사마다 한 번씩만 확인해요. 상담 내용은 보내지 않아요.</p>
      {checks && <ul className="mt-3 space-y-2" aria-live="polite">{checks.map(k => <li key={k.provider}><b className="font-title">{k.status === 'ok' ? '✅' : k.status === 'fail' ? '❌' : '➖'} {k.label}</b><span className="block text-[14px] text-soft">{k.message}</span></li>)}</ul>}</section>
    <section><h2>백업</h2><p className="mt-1 text-soft">고민과 상담 내용이 그대로 담긴 파일이에요. 다른 사람이 볼 수 없는 곳에 보관해 주세요. 아직 공개하지 않은 카드는 암호화돼 있어요.</p>
      <div className="mt-3 flex flex-wrap gap-2"><button className="btn-soft" disabled={busy} onClick={backup}><Download size={18} aria-hidden />내려받기</button><label className="btn-line cursor-pointer focus-within:outline-3 focus-within:outline-up"><Upload size={18} aria-hidden />파일에서 되살리기<input type="file" accept="application/json,.json" className="sr-only" onChange={e => { setFile(e.target.files?.[0] ?? null); e.target.value = '' }} /></label></div></section>
    <section className="flex items-end justify-between border-t border-line pt-5"><button className="btn-line" onClick={async () => { try { await api('POST', '/auth/logout'); sessionStorage.clear(); qc.clear(); location.assign('/') } catch (e) { toast(messageOf(e)) } }}><LogOut size={18} aria-hidden />로그아웃</button><Cat mood="sleep" size={84} /></section>
    <Confirm open={!!file} onClose={() => setFile(null)} title="이 파일을 되살릴까요?" body={`${file?.name ?? ''}의 기록을 더해요. 지금 있는 기록은 지우거나 덮어쓰지 않아요.`} action="되살리기" busy={busy} onYes={restore} />
  </div></>
}
