import { useEffect, StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClientProvider, useQuery } from '@tanstack/react-query'
import { BookHeart, House, Layers, MessageCircle, Settings as Gear } from 'lucide-react'
import { MotionConfig } from 'motion/react'
import { BrowserRouter, NavLink, Route, Routes, useLocation } from 'react-router'
import './app.css'
import { flying, kept, ApiError, get, qc } from './api.ts'
import { Failed, Loading, State, ToastProvider, useOnline } from './ui.tsx'
import { Home, Login } from './pages/Home.tsx'
import { Chat, ChatList } from './pages/Chat.tsx'
import { ReadingPage } from './pages/Reading.tsx'
import { Journal, TopicPage } from './pages/Journal.tsx'
import { Cards, Physical, Stats } from './pages/Cards.tsx'
import { Verify } from './pages/Verify.tsx'
import { AiPage } from './pages/Ai.tsx'
import { SettingsPage } from './pages/Settings.tsx'

const TABS = [['/', '홈', House], ['/chat', '상담', MessageCircle], ['/journal', '일지', BookHeart], ['/cards', '도감', Layers], ['/settings', '설정', Gear]] as const

// 새 버전이 올라왔으면 화면을 옮기거나 앱으로 돌아올 때 알아서 새로 연다. 답을 기다리는 중에는 건드리지 않는다
let checked = Date.now()
async function refresh() {
  if (!import.meta.env.PROD || Date.now() - checked < 60_000 || flying.n || document.querySelector('dialog[open]') || /^\/(ai|physical)/.test(location.pathname) || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName ?? '')) return
  checked = Date.now()
  const mine = document.querySelector<HTMLScriptElement>('script[src*="/assets/index-"]')?.src.split('/').pop()
  const html = await fetch('/', { cache: 'no-store' }).then(r => r.ok ? r.text() : '').catch(() => '')
  const now = /assets\/(index-[^"]+\.js)/.exec(html)?.[1]
  if (mine && now && mine !== now && !Object.keys(sessionStorage).some(k => /^pending:/.test(k) || /^interp:/.test(k) && Date.now() - (kept.get<{ at: number }>(k)?.at ?? 0) < 150_000)) location.reload()
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void refresh() })
function App() {
  const online = useOnline(), { pathname } = useLocation()
  useEffect(() => { void refresh() }, [pathname])
  const me = useQuery({ queryKey: ['me'], queryFn: () => get('/me')().catch(e => { if (e instanceof ApiError && e.status === 401) return null; throw e }), staleTime: 60_000 })
  if (me.isPending) return <main className="page"><Loading label="점술소 문을 여는 중이에요" /></main>
  if (me.error && !me.data) return <main className="page">{online && !(me.error instanceof ApiError && me.error.code === 'offline') ? <Failed error={me.error} retry={() => me.refetch()} /> : <State mood="sleep" title="점술소에 연결되지 않았어요"><p className="text-soft">상담 기록은 보호를 위해 기기에 저장하지 않아요. 연결되면 이어서 볼 수 있어요.</p><button className="btn-soft mt-2" onClick={() => me.refetch()}>다시 연결</button></State>}</main>
  if (!me.data) return <Login />
  const immersive = /^\/reading\//.test(pathname)
  return (
    <div className="min-h-dvh md:pl-24">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:z-50 focus:bg-paper focus:p-3">본문으로 건너뛰기</a>
      {!online && <p role="status" className="bg-ink px-4 py-2 text-center text-[14px] text-white">인터넷이 끊겼어요. 지금까지의 기록은 안전하고, 연결되면 이어서 할 수 있어요.</p>}
      <main id="main" className={immersive ? 'pb-[env(safe-area-inset-bottom)]' : 'pb-[calc(68px+env(safe-area-inset-bottom))] md:pb-0'}>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/chat" element={<ChatList />} /><Route path="/chat/new" element={<Chat key="new" />} /><Route path="/chat/:id" element={<Chat />} />
          <Route path="/reading/:id" element={<ReadingPage />} />
          <Route path="/journal" element={<Journal />} /><Route path="/topic/:id" element={<TopicPage />} />
          <Route path="/cards" element={<Cards />} /><Route path="/stats" element={<Stats />} /><Route path="/physical" element={<Physical />} />
          <Route path="/verify/:id" element={<Verify />} /><Route path="/settings" element={<SettingsPage />} /><Route path="/ai" element={<AiPage />} />
          <Route path="*" element={<State mood="error" title="없는 페이지예요" />} />
        </Routes>
      </main>
      <nav aria-label="주요 메뉴" className={`${immersive ? 'hidden md:flex' : 'flex'} fixed inset-x-0 bottom-0 z-30 justify-around border-t border-line bg-paper pb-[env(safe-area-inset-bottom)] md:inset-y-0 md:right-auto md:w-24 md:flex-col md:justify-center md:gap-3 md:border-t-0 md:border-r`}>
        {TABS.map(([to, label, Icon]) => <NavLink key={to} to={to} end={to === '/'} className={({ isActive }) => `flex min-h-[60px] min-w-14 flex-1 flex-col items-center justify-center gap-0.5 text-[13px] md:flex-none ${isActive ? 'font-title text-ink' : 'text-soft'}`}>
          {({ isActive }) => <><span className={`rounded-full px-4 py-1 ${isActive ? 'bg-lav' : ''}`}><Icon size={21} strokeWidth={isActive ? 2.3 : 1.8} aria-hidden /></span>{label}</>}
        </NavLink>)}
      </nav>
    </div>
  )
}
createRoot(document.getElementById('root')!).render(<StrictMode><QueryClientProvider client={qc}><MotionConfig reducedMotion="user"><ToastProvider><BrowserRouter><App /></BrowserRouter></ToastProvider></MotionConfig></QueryClientProvider></StrictMode>)
if (import.meta.env.PROD && 'serviceWorker' in navigator) void navigator.serviceWorker.register('/sw.js')
