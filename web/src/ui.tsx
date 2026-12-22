import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowLeft, X } from 'lucide-react'
import { useNavigate } from 'react-router'
import { messageOf } from './api.ts'
import { Cat, type Mood } from './Cat.tsx'

const Toast = createContext<(m: string) => void>(() => {})
export const useToast = () => useContext(Toast)
export function ToastProvider({ children }: { children: ReactNode }) {
  const [msg, set] = useState<{ t: string; n: number } | null>(null)
  const show = useCallback((t: string) => set({ t, n: Date.now() }), [])
  useEffect(() => { if (!msg) return; const h = setTimeout(() => set(null), 3500); return () => clearTimeout(h) }, [msg])
  return <Toast value={show}>{children}<div role="status" className="pointer-events-none fixed inset-x-0 bottom-[calc(88px+env(safe-area-inset-bottom))] z-50 flex justify-center px-4">{msg && <p className="rounded-full bg-ink px-5 py-2.5 text-[15px] text-white">{msg.t}</p>}</div></Toast>
}
export function State({ mood, title, children }: { mood: Mood; title: string; children?: ReactNode }) {
  return <div className="flex flex-col items-center gap-2 px-4 py-10 text-center"><Cat mood={mood} size={104} /><h2>{title}</h2>{children}</div>
}
export const Loading = ({ label = '불러오는 중이에요' }) => <div role="status"><State mood="read" title={label} /></div>
export function Failed({ error, retry }: { error: unknown; retry?: () => void }) {
  return <div role="alert"><State mood="error" title="앗, 잠깐 문제가 생겼어요"><p className="text-soft">{messageOf(error)}</p>{retry && <button className="btn-soft mt-2" onClick={retry}>다시 시도</button>}</State></div>
}
export function Header({ title, back, children }: { title: string; back?: string | true; children?: ReactNode }) {
  const nav = useNavigate()
  return (
    <header className="sticky top-0 z-20 border-b border-line bg-[#FFF9EE] pt-[env(safe-area-inset-top)]">
      <div className="mx-auto flex min-h-14 max-w-2xl items-center gap-1 px-2">
        {back ? <button className="icon-btn" aria-label="뒤로" onClick={() => back === true ? (history.state?.idx > 0 ? nav(-1) : nav('/')) : nav(back)}><ArrowLeft size={22} /></button> : <span className="w-2" />}
        <h1 className="min-w-0 flex-1 truncate !text-[20px]">{title}</h1>{children}
      </div>
    </header>
  )
}
export function Dialog({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { const d = ref.current!; if (open && !d.open) d.showModal(); if (!open && d.open) d.close() }, [open])
  return (
    <dialog ref={ref} onClose={onClose} onClick={e => { if (e.target === ref.current) onClose() }} aria-label={title} className="max-h-[88dvh] w-[min(92vw,480px)] rounded-panel bg-paper p-0">
      {open && <div className="p-5"><div className="mb-3 flex items-start gap-2"><h2 className="flex-1 pt-2">{title}</h2><button className="icon-btn -mt-0.5 -mr-2" aria-label="닫기" onClick={onClose}><X size={20} /></button></div>{children}</div>}
    </dialog>
  )
}
/** 오래 걸리는 일을 기다리는 동안 띄우는 창. 닫아도 일은 계속된다. */
export function Wait({ open, mood, text, onStop, onHide }: { open: boolean; mood: 'think' | 'read'; text: string; onStop: () => void; onHide: () => void }) {
  const ref = useRef<HTMLDialogElement>(null), [sec, setSec] = useState(0)
  useEffect(() => { const d = ref.current!; if (open && !d.open) d.showModal(); if (!open && d.open) d.close() }, [open])
  useEffect(() => { if (!open) return; setSec(0); const t = setInterval(() => setSec(s => s + 1), 1000); return () => clearInterval(t) }, [open])
  return (
    <dialog ref={ref} onCancel={e => { e.preventDefault(); onHide() }} aria-label="기다리는 중" className="w-[min(88vw,360px)] rounded-panel bg-paper p-0">
      {open && <div className="flex flex-col items-center gap-2 p-6 text-center"><Cat mood={mood} size={112} /><p role="status" className="font-title text-[18px]">{text}</p>
        <p className="text-[14px] text-soft tabular-nums">{sec}초째 · 길어도 1~2분 안에 끝나요</p><p className="text-[14px] text-soft">다른 화면에 다녀와도 이어서 받아요.</p>
        <div className="mt-2 flex gap-2"><button className="btn-line" onClick={onStop}>중단</button><button className="btn-soft" onClick={onHide}>창 닫고 기다리기</button></div></div>}
    </dialog>
  )
}
/** 되돌릴 수 없는 일을 하기 전에 묻는다 */
export function Confirm({ open, title, body, action, onYes, onClose, busy }: { open: boolean; title: string; body: string; action: string; onYes: () => void; onClose: () => void; busy?: boolean }) {
  return <Dialog open={open} onClose={onClose} title={title}><p>{body}</p><div className="mt-5 flex justify-end gap-2"><button className="btn-line" onClick={onClose}>그만두기</button><button className="btn-main" disabled={busy} onClick={onYes}>{action}</button></div></Dialog>
}
export function Choices<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: Record<T, string>; onChange: (v: T) => void }) {
  return <div role="group" aria-label={label} className="flex flex-wrap gap-2">{(Object.keys(options) as T[]).map(k => <button key={k} type="button" className="toggle" aria-pressed={value === k} onClick={() => onChange(k)}>{options[k]}</button>)}</div>
}
export const useOnline = () => {
  const [on, set] = useState(navigator.onLine)
  useEffect(() => { const f = () => set(navigator.onLine); addEventListener('online', f); addEventListener('offline', f); return () => { removeEventListener('online', f); removeEventListener('offline', f) } }, [])
  return on
}
