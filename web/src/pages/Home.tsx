import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Send } from 'lucide-react'
import { Link, useNavigate } from 'react-router'
import { Choices } from '../ui.tsx'
import { api, day, get, kept, messageOf, newKey, qc } from '../api.ts'
import { Cat } from '../Cat.tsx'

export function Login() {
  const [email, setEmail] = useState(''), [password, setPassword] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center px-5 py-8">
      <div className="mb-5 flex flex-col items-center text-center"><Cat mood="sleep" size={132} /><h1 className="mt-3">별냥이 점술소</h1><p className="text-soft">주인만 들어올 수 있는 작은 가게예요.</p></div>
      <form className="panel flex flex-col gap-4" onSubmit={async e => {
        e.preventDefault(); setBusy(true); setErr('')
        try { await api('POST', '/auth/login', { email, password }); await qc.invalidateQueries({ queryKey: ['me'] }) } catch (x) { setErr(messageOf(x)) } finally { setBusy(false) }
      }}>
        <label>이메일<input className="field mt-1" type="email" autoComplete="username" required value={email} onChange={e => setEmail(e.target.value)} /></label>
        <label>비밀번호<input className="field mt-1" type="password" autoComplete="current-password" required value={password} onChange={e => setPassword(e.target.value)} /></label>
        {err && <p role="alert" className="text-bad">{err}</p>}
        <button className="btn-main" disabled={busy}>{busy ? '여는 중…' : '들어가기'}</button>
      </form>
    </main>
  )
}
export const STATUS: Record<string, string> = { planned: '섞기 전', selecting: '카드 고르는 중', locked: '공개 전', revealed: '해석 전', interpreting: '해석 중', completed: '해석 완료', sealed: '덱 확인 완료', abandoned: '멈춤' }
export type ConvItem = { id: string; title: string; summary: string; favorite: boolean; updated_at: string; topic_id: string; topic_title: string; status: string | null }
/** 답을 기다리다 나간 질문이 있으면 돌아갈 길을 보여준다 */
export function Waiting() {
  const p = kept.get<{ question: string }>('pending:new')
  return p ? <Link to="/chat/new" className="panel mb-4 block !bg-berry"><b className="font-title">답을 기다리는 질문이 있어요</b><span className="mt-1 line-clamp-2 block text-[14px]">{p.question}</span><span className="mt-1 block text-[14px] underline">눌러서 이어 보기</span></Link> : null
}
export function ConvRow({ c }: { c: ConvItem }) {
  return <Link to={`/chat/${c.id}`} className="block rounded-card px-3 py-3 hover:bg-lav/40"><span className="flex items-baseline gap-2"><b className="min-w-0 flex-1 truncate font-title text-[17px] font-normal">{c.title}</b><span className="shrink-0 text-[13px] text-soft">{day(c.updated_at)}</span></span><span className="block truncate text-[14px] text-soft">{c.status ? `${STATUS[c.status]}${c.summary ? ' · ' : ''}` : ''}{c.summary}</span></Link>
}
export const DEPTHS = { normal: '일반 분석', deep: '심층 분석' } as const
const EXAMPLES = ['오늘 하루는 어떤 마음으로 보낼까?', '이직할지 남을지 고민이에요', '친구와 멀어진 것 같아요']
export function Home() {
  const nav = useNavigate(), [q, setQ] = useState(() => sessionStorage.getItem('draft:new') ?? ''), [depth, setDepth] = useState<'normal' | 'deep'>(() => localStorage.getItem('depth') === 'deep' ? 'deep' : 'normal')
  const recent = useQuery<ConvItem[]>({ queryKey: ['conversations'], queryFn: get('/conversations?limit=4') })
  const go = (question: string) => { if (!question.trim()) return; sessionStorage.removeItem('draft:new'); localStorage.setItem('depth', depth); nav('/chat/new', { state: { question: question.trim(), key: newKey(), depth } }) }
  return (
    <>
      <div className="bg-lav pt-[env(safe-area-inset-top)]"><div className="awning" />
        <div className="mx-auto flex max-w-2xl items-end gap-2 px-4 pt-2">
          <Cat mood="hello" size={132} className="-mb-1 shrink-0" />
          <div className="mb-6 pb-1"><h1>별냥이 점술소</h1><p>어서 와요. 오늘은 어떤 일이 마음에 걸려요?</p></div>
        </div>
      </div>
      <div className="page !pt-0">
        <form className="panel relative -mt-3" onSubmit={e => { e.preventDefault(); go(q) }}>
          <label htmlFor="q" className="font-title text-[17px]">고민을 편하게 적어주세요</label>
          <textarea id="q" rows={3} maxLength={2000} className="field mt-2 resize-none" placeholder="상황과 알고 싶은 점을 함께 적으면 카드 자리를 더 잘 골라요" value={q}
            onChange={e => { setQ(e.target.value); sessionStorage.setItem('draft:new', e.target.value) }} onKeyDown={e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) go(q) }} />
          <div className="mt-3"><Choices label="분석 깊이" value={depth} options={DEPTHS} onChange={setDepth} /><p className="mt-1.5 text-[13px] text-soft">{depth === 'deep' ? '카드를 더 여러 장 펼치고 카드 사이의 관계까지 깊게 읽어요. 더 오래 걸려요.' : '꼭 필요한 카드만 펼쳐 핵심 위주로 빠르게 읽어요.'}</p></div>
          <button className="btn-main mt-3 w-full" disabled={!q.trim()}><Send size={18} aria-hidden />물어보기</button>
        </form>
        <div className="mt-3"><Waiting /></div>
        <div className="mt-3 flex flex-wrap gap-2">{EXAMPLES.map(x => <button key={x} className="toggle !text-[14px]" onClick={() => { setQ(x); document.getElementById('q')!.focus() }}>{x}</button>)}</div>
        <section className="mt-8"><h2 className="mb-1">최근 상담</h2>
          {recent.error ? <p className="text-soft">{messageOf(recent.error)} <button className="min-h-11 underline" onClick={() => recent.refetch()}>다시 불러오기</button></p>
            : !recent.data ? <p className="text-soft">불러오는 중…</p>
              : recent.data.length ? <div className="-mx-3">{recent.data.map(c => <ConvRow key={c.id} c={c} />)}</div> : <p className="text-soft">아직 상담이 없어요. 첫 고민을 적으면 여기에 모여요.</p>}
        </section>
        <Link to="/physical" className="btn-line mt-6">집에 있는 실물 카드로 뽑았어요</Link>
        <p className="mt-6 text-[13px] text-soft">타로는 마음을 비춰보는 상징이에요. 미래나 다른 사람의 마음을 알려주지는 않아요.</p>
      </div>
    </>
  )
}
