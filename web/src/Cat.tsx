export type Mood = 'hello' | 'listen' | 'think' | 'shuffle' | 'read' | 'happy' | 'error' | 'sleep' | 'write'
const INK = '#49365C', STAR = 'M0-9 2.4-2.8 9 0 2.4 2.8 0 9-2.4 2.8-9 0-2.4-2.8Z'

/** 별냥이. 크림색 통통한 고양이 + 라벤더 모자 + 리본. 장식이라 스크린리더에는 숨긴다. */
export function Cat({ mood = 'hello', size = 120, className = '' }: { mood?: Mood; size?: number; className?: string }) {
  const eyes = {
    hello: <Dots />, listen: <Dots r={6} />, think: <Dots dy={-3} dx={3} />, shuffle: <Dots dy={4} />, read: <Dots dy={4} />, write: <Dots dy={4} dx={-2} />,
    happy: <path d="M58 92q6-8 12 0M90 92q6-8 12 0" />, sleep: <path d="M57 90q7 6 14 0M89 90q7 6 14 0" />, error: <path d="m58 85 10 5-10 5M102 85l-10 5 10 5" />,
  }[mood]
  const mouth = mood === 'error' ? <path d="M74 106q6-5 12 0" /> : mood === 'think' ? <path d="M76 104h8" /> : <path d="M72 101q4 5 8 0 4 5 8 0" />
  return (
    <svg viewBox="0 0 160 168" width={size} height={size * 1.05} className={className} aria-hidden="true" fill="none" stroke={INK} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M126 140q24 2 21-20-2-13-12-9" stroke="#EBCB97" strokeWidth="11" />
      <path d="M36 164q-6-46 44-46t44 46Z" fill="#FFEFD0" />
      <path d="M38 78 33 45q17 3 29 15M122 78l5-33q-17 3-29 15" fill="#FFEFD0" />
      <path d="M41 62 39 52q7 2 12 7M119 62l2-10q-7 2-12 7" fill="#FCE1EF" stroke="none" />
      <ellipse cx="80" cy="90" rx="49" ry="39" fill="#FFF4DD" />
      <path d="M40 60q40-19 80 0-8 11-40 11T40 60Z" fill="#CDB6EE" />
      <path d="M53 55Q60 22 88 6q8 0 12 7-9 2-9 11 9 13 15 31-26 8-53 0Z" fill="#E2D2FA" />
      <path d="M52 55q27 9 55 0l-2-8q-26 7-50 0Z" fill="#F6B9D4" />
      <path transform="translate(80 33) scale(1.05)" d={STAR} fill="#FFDf8A" strokeWidth="1.5" />
      <g fill="#F9C3DA" stroke="none"><ellipse cx="50" cy="101" rx="8" ry="5" /><ellipse cx="110" cy="101" rx="8" ry="5" /></g>
      {eyes}{mouth}
      <path d="M77 97h6l-3 3Z" fill="#E58FB2" strokeWidth="1.5" />
      <path d="M38 92 24 89M38 99l-14 3M122 92l14-3M122 99l14 3" strokeWidth="1.8" />
      <path d="M80 131q-19-12-21 0t21 0q19-12 21 0t-21 0Z" fill="#F6B9D4" /><circle cx="80" cy="131" r="4.5" fill="#FFDF8A" />
      {mood === 'hello' && <path d="M122 142q18-9 17-27-9-7-14 2-2 12-13 15" fill="#FFF4DD" />}
      {mood === 'listen' && <path d="M50 150q6-9 14-3M110 150q-6-9-14-3" />}
      {mood === 'think' && <g><path d="M64 152q3-13 15-13 5 0 4 6l-6 8" fill="#FFF4DD" /><circle cx="134" cy="46" r="4" fill="#fff" /><circle cx="144" cy="30" r="7" fill="#fff" /></g>}
      {mood === 'shuffle' && <g fill="#A48ACD"><rect x="50" y="140" width="19" height="27" rx="3" transform="rotate(-16 59 153)" /><rect x="70" y="137" width="19" height="27" rx="3" /><rect x="91" y="140" width="19" height="27" rx="3" transform="rotate(16 100 153)" /></g>}
      {mood === 'read' && <g><path d="M61 166q19-9 38 0Z" fill="#CDB6EE" /><circle cx="80" cy="149" r="15" fill="#D8EAFB" /><path className="glow" transform="translate(80 149) scale(.8)" d={STAR} fill="#FFDF8A" strokeWidth="1.5" /></g>}
      {mood === 'happy' && <g fill="#FFDF8A" strokeWidth="1.5"><path transform="translate(20 52) scale(.8)" d={STAR} /><path transform="translate(144 62)" d={STAR} /></g>}
      {mood === 'error' && <path d="M126 70q9 11 0 14-9-3 0-14Z" fill="#D8EAFB" />}
      {mood === 'sleep' && <path d="M126 48h9l-9 11h9M142 28h7l-7 9h7" />}
      {mood === 'write' && <g><path d="M54 146h26v20H54zM80 146h26v20H80z" fill="#fff" /><path d="M60 153h14M60 159h10" strokeWidth="1.8" /><path d="m92 160 20-26 5 4-20 25-7 2Z" fill="#CDB6EE" /></g>}
    </svg>
  )
}
function Dots({ r = 5, dx = 0, dy = 0 }) {
  return <g stroke="none">{[64, 96].map(x => <g key={x}><ellipse cx={x + dx} cy={88 + dy} rx={r} ry={r + 1.5} fill={INK} /><circle cx={x + dx + 1.8} cy={85.5 + dy} r="1.8" fill="#fff" /></g>)}</g>
}
