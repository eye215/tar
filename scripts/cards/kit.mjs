// 별냥이 타로 그림 부품. 모든 그림은 이 파일의 도형으로 직접 그린 원본이다.
import { readFileSync } from 'node:fs'
const GLYPHS = JSON.parse(readFileSync(new URL('./glyphs.json', import.meta.url), 'utf8'))
export const INK = '#3d2d50'
export const C = {
  cream: '#fff3da', orange: '#f7b765', grey: '#b9b6c9', black: '#5a4b70', white: '#ffffff', brown: '#c99a72', pink: '#f7b3cd', rose: '#ee7f9f', red: '#e4606b', wine: '#b04a6b',
  lav: '#cdb6ee', purple: '#9a7dcb', night: '#54477f', blue: '#8fc3ec', sea: '#6fa9dd', sky: '#cfe8fa', navy: '#4a5a96', mint: '#bfe5cf', green: '#8fc98a', leaf: '#5fa76d',
  gold: '#ffd66b', sun: '#ffe9a3', yellow: '#fff0b8', wood: '#b98052', dark: '#7d5638', stone: '#d5d0df', slate: '#a29bb5', sand: '#f3dcb0', steel: '#e3ecf5', peach: '#ffd9c2', skin: '#fbd3df',
}
const n = v => +v.toFixed(1)
/** 안쪽 그림을 키워도 선 굵기는 같게, 작은 그림은 살짝 가늘게. */
const line = s => 2.8 * Math.min(1, .5 + .5 * s)
export const T = (x, y, s, inner, rot = 0, flip = false) => `<g transform="translate(${n(x)} ${n(y)})${rot ? ` rotate(${rot})` : ''} scale(${flip ? -s : s} ${s})" stroke-width="${n(line(s) / s)}">${inner}</g>`
export const P = (d, fill = 'none', extra = '') => `<path d="${d}" fill="${fill}"${extra && ' ' + extra}/>`
export const O = (x, y, rx, ry = rx, fill = 'none', extra = '') => `<ellipse cx="${n(x)}" cy="${n(y)}" rx="${n(rx)}" ry="${n(ry)}" fill="${fill}"${extra && ' ' + extra}/>`
export const R = (x, y, w, h, fill = 'none', r = 3, extra = '') => `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" rx="${r}" fill="${fill}"${extra && ' ' + extra}/>`
const NS = 'stroke="none"'
export const each = (count, fn) => Array.from({ length: count }, (_, i) => fn(i)).join('')
export function text(str, x, y, size, fill = INK) {
  const k = size / 1000; let w = 0, out = ''
  for (const ch of str) { if (ch === ' ') { w += 260; continue } const [adv, d] = GLYPHS[ch]; out += `<path transform="translate(${w})" d="${d}"/>`; w += adv }
  return `<g transform="translate(${n(x - w * k / 2)} ${y}) scale(${k} ${-k})" fill="${fill}" stroke="none">${out}</g>`
}
export const starPath = (pts, r1, r2) => 'M' + each(pts * 2, i => { const a = Math.PI * i / pts - Math.PI / 2, r = i % 2 ? r2 : r1; return `${n(Math.cos(a) * r)} ${n(Math.sin(a) * r)}${i < pts * 2 - 1 ? 'L' : ''}` }) + 'Z'
export const star = (x, y, r = 8, fill = C.gold, pts = 5) => T(x, y, 1, P(starPath(pts, r, r * .48), fill), 0)
export const twinkle = (x, y, r = 5, fill = '#fff') => T(x, y, 1, P(`M0 ${-r}Q${r * .18} ${-r * .18} ${r} 0 ${r * .18} ${r * .18} 0 ${r} ${-r * .18} ${r * .18} ${-r} 0 ${-r * .18} ${-r * .18} 0 ${-r}Z`, fill, NS))
/** 팔·꼬리·다리: 두 겹 선으로 그려 테두리를 만든다. */
export const limb = (d, fill, w, s = 1) => P(d, 'none', `stroke-width="${n(w + 2 * line(s) / s)}"`) + P(d, 'none', `stroke="${fill}" stroke-width="${w}"`)

// ───────── 배경
export const bg = c => R(0, 0, 240, 360, c, 0, NS)
export const dots = (y = 0, h = 360, o = .35, x = 0, w = 240) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="url(#d)" opacity="${o}" stroke="none"/>`
export const ground = (y, c, bump = 10) => P(`M-5 ${y + bump}Q60 ${y - bump} 125 ${y + 2}T245 ${y}V365H-5Z`, c) + `<path d="M-5 ${y + bump}Q60 ${y - bump} 125 ${y + 2}T245 ${y}V365H-5Z" fill="url(#k)" stroke="none" opacity=".5"/>`
export const flat = (y, c) => P(`M-5 ${y}H245V365H-5Z`, c) + `<path d="M-5 ${y}H245V365H-5Z" fill="url(#k)" stroke="none" opacity=".45"/>`
export const mounts = (y, c = C.lav, h = 60) => P(`M-8 ${y}L42 ${y - h} 72 ${y - h * .45} 112 ${y - h * 1.05} 158 ${y - h * .4} 196 ${y - h * .85} 250 ${y}Z`, c) + P(`M42 ${y - h}l-11 ${h * .24} 9-2 7 6 7-10ZM112 ${y - h * 1.05}l-13 ${h * .28} 10-3 7 7 9-12Z`, '#fff')
export const water = (y, c = C.blue, y2 = 365) => P(`M-5 ${y}H245V${y2}H-5Z`, c) + each(9, i => { const x = (i * 83) % 215 + 5, yy = y + 12 + (i * 17) % Math.max(20, Math.min(110, y2 - y - 14)); return yy < y2 - 4 ? P(`M${x} ${yy}q6-5 12 0t12 0`, 'none', 'stroke="#fff" stroke-width="2.4"') : '' })
export const cloud = (x, y, s = 1, c = '#fff') => T(x, y, s, P('M-34 14Q-48 12-42-1-38-13-24-9-18-26-1-21 13-29 22-13 40-15 41 1 42 14 30 14Z', c) + P('M-22 0q4-7 11-3M8-6q7-5 12 2'))
export const tree = (x, y, s = 1, c = C.green) => T(x, y, s, P('M-5 2-4-34H5L6 2Z', C.wood) + P('M-24-30Q-36-44-22-56-20-78 0-76 22-78 23-56 36-44 23-31 12-22 0-29-12-22-24-30Z', c) + P('M-12-48q5-6 10 0M4-60q5-5 9 1'))
export const pine = (x, y, s = 1, c = C.leaf) => T(x, y, s, P('M-4 0V-14H4V0Z', C.wood) + P('M0-70 17-42H10L23-14H-23L-10-42H-17Z', c))
export const flower = (x, y, s = 1, c = C.pink, leaf = true) => T(x, y, s, (leaf ? P('M0 4V22M0 16q8-8 11-1-6 5-11 1') : '') + each(5, i => { const a = i * 1.257 - 1.57; return O(Math.cos(a) * 7, Math.sin(a) * 7, 5.4, 5.4, c, 'stroke-width="1.9"') }) + O(0, 0, 4, 4, C.gold, 'stroke-width="1.6"'))
export const sunflower = (x, y, s = 1) => T(x, y, s, P('M0 8V56M0 34q14-12 19-1-9 9-19 1', 'none') + P(starPath(12, 18, 11), C.gold) + O(0, 0, 9, 9, C.dark))
export const grass = (x, y) => P(`M${x} ${y}l-3-8M${x + 4} ${y}v-10M${x + 8} ${y}l3-8`)
export const house = (x, y, s = 1, c = C.cream, roof = C.rose) => T(x, y, s, R(-16, -20, 32, 20, c, 1) + P('M-21-19 0-38 21-19Z', roof) + R(-4, -12, 8, 12, C.wood, 2))
export const castle = (x, y, s = 1, c = C.stone, roof = C.purple) => T(x, y, s, R(-30, -34, 60, 34, c, 1) + R(-38, -48, 16, 48, c, 1) + R(22, -48, 16, 48, c, 1) + R(-9, -58, 18, 28, c, 1) + P('M-42-47-30-68-18-47ZM18-47 30-68 42-47ZM-13-57 0-80 13-57Z', roof) + P('M-7 0V-12Q0-21 7-12V0Z', C.night) + P('M-30-36v7M30-36v7M0-48v7'))
export const moon = (x, y, r = 16, c = C.sun, rot = 0) => T(x, y, r / 16, P('M6-15A16 16 0 1 0 15 7 13 13 0 0 1 6-15Z', c), rot)
export const sun = (x, y, r = 20, face = true) => T(x, y, r / 20, each(12, i => `<path transform="rotate(${i * 30})" d="${i % 2 ? 'M-4-24 0-35 4-24Z' : 'M-4-24Q-5-34 1-39 0-32 4-24Z'}" fill="${C.orange}"/>`) + O(0, 0, 22, 22, C.gold) + (face ? P('M-11-3q3-4 6 0M5-3q3-4 6 0M-4 5q4 5 8 0') + O(-12, 5, 3.5, 2.4, C.rose, NS) + O(12, 5, 3.5, 2.4, C.rose, NS) : ''))
export const rays = (x, y, r1, r2, count = 16, c = INK) => P(each(count, i => { const a = i * 2 * Math.PI / count; return `M${n(x + Math.cos(a) * r1)} ${n(y + Math.sin(a) * r1)}L${n(x + Math.cos(a) * r2)} ${n(y + Math.sin(a) * r2)}` }), 'none', `stroke="${c}" stroke-width="2.2"`)
export const pillar = (x, y1, y2, c = C.stone, w = 30) => R(x - w / 2, y1 + 12, w, y2 - y1 - 20, c, 1) + R(x - w / 2 - 6, y1, w + 12, 13, c, 4) + R(x - w / 2 - 5, y2 - 12, w + 10, 12, c, 2) + P(`M${x - 5} ${y1 + 20}V${y2 - 18}M${x + 5} ${y1 + 20}V${y2 - 18}`, 'none', 'stroke-width="1.6"')
export const curtain = (c = C.purple, y = 70) => P(`M-5-5H245V${y}Q215 ${y + 22} 185 ${y}T125 ${y}T65 ${y}T-5 ${y}Z`, c) + P(`M65 0V${y}M125 0V${y}M185 0V${y}`, 'none', 'stroke-width="1.8"')

// ───────── 소품 (0,0 이 손에 쥐는 곳)
export const sword = (x, y, s = 1, rot = 0) => T(x, y, s, P('M-5-10V-74L0-86 5-74V-10Z', C.steel) + P('M0-16V-72', 'none', 'stroke-width="1.6"') + R(-16, -11, 32, 7, C.gold, 3) + R(-4, -4, 8, 16, C.purple, 2) + O(0, 15, 5, 5, C.gold), rot)
export const swordDown = (x, y, s = 1, rot = 0) => sword(x, y, s, 180 + rot)
export const wand = (x, y, s = 1, rot = 0, len = 100) => T(x, y, s, P(`M-5 ${len / 2}Q-8 0-5 ${-len / 2 + 6}-7 ${-len / 2 - 4} 0 ${-len / 2 - 5} 7 ${-len / 2 - 4} 5 ${-len / 2 + 6} 8 0 5 ${len / 2}Z`, C.wood) + P(`M5 ${-len / 2 + 14}q4-13 15-9-2 12-15 9M-5 ${-len / 2 + 32}q-4-13-15-9 2 12 15 9`, C.green) + P(`M-1 ${-len * .1}v${n(len * .16)}M2 ${len * .2}v${n(len * .12)}`, 'none', 'stroke-width="1.6"'), rot)
export const cup = (x, y, s = 1, rot = 0, fillc = C.gold) => T(x, y, s, P('M-15-17H15Q16 3 4 7V14Q11 16 12 21H-12Q-11 16-4 14V7Q-16 3-15-17Z', fillc) + O(0, -17, 15, 4, '#fff6cf') + P('M-3 0l3-6 3 6-3 4Z', C.rose, 'stroke-width="1.4"'), rot)
export const coin = (x, y, r = 16) => T(x, y, 1, O(0, 0, r, r, C.gold) + O(0, 0, r * .8, r * .8, 'none', 'stroke-width="1.5"') + P(starPath(5, r * .66, r * .28), '#fff6cf', 'stroke-width="1.8"'))
export const crown = (c = C.gold, gem = C.rose) => P('M-19 0-23-18-10-9 0-24 10-9 23-18 19 0Q0 5-19 0Z', c) + O(0, -6, 3, 3, gem, 'stroke-width="1.6"') + O(-23, -19, 2.6, 2.6, gem, 'stroke-width="1.6"') + O(23, -19, 2.6, 2.6, gem, 'stroke-width="1.6"') + O(0, -25, 2.6, 2.6, gem, 'stroke-width="1.6"')
export const wreath = (x, y, rx, ry = rx, c = C.green, count = 18) => O(x, y, rx, ry, 'none', `stroke="${C.leaf}"`) + each(count, i => { const a = i * 2 * Math.PI / count; return `<ellipse transform="translate(${n(x + Math.cos(a) * rx)} ${n(y + Math.sin(a) * ry)}) rotate(${n(a * 57.3 + 60)})" rx="9" ry="4.6" fill="${i % 2 ? c : C.leaf}" stroke-width="1.8"/>` })
export const heart = (x, y, s = 1, c = C.rose) => T(x, y, s, P('M0 30Q-44 2-34-20-20-40 0-18 20-40 34-20 44 2 0 30Z', c) + P('M-23-14q2-8 9-8', 'none', 'stroke="#fff"'))
export const infinity = (x, y, s = 1) => T(x, y, s, P('M0 0C8-12 24-10 24 0S8 12 0 0-24-10-24 0-8 12 0 0Z', 'none', `stroke-width="${n(8 / s)}"`) + P('M0 0C8-12 24-10 24 0S8 12 0 0-24-10-24 0-8 12 0 0Z', 'none', `stroke="${C.gold}" stroke-width="${n(3.2 / s)}"`))
export const wing = (x, y, s, c = '#fff', flip = false) => T(x, y, s, P('M0 8Q10-34 50-34 46-22 38-19 46-14 37-6 42 0 30 5 32 13 18 13 6 18 0 8Z', c) + P('M12-2q8-12 20-15M13 6q8-4 16-6'), 0, flip)
export const batWing = (x, y, s, flip = false) => T(x, y, s, P('M0 6Q8-36 50-40 46-22 52-8 40-14 34-2 26-6 20 10 10 4 0 6Z', C.purple) + P('M4 2 46-36M10-2 34-4'), 0, flip)
export const lantern = (x, y, s = 1) => T(x, y, s, P('M-6-16Q0-26 6-16') + R(-10, -16, 20, 5, C.purple, 2) + R(-9, -11, 18, 22, C.yellow, 2) + P(starPath(6, 8, 4), C.gold, 'stroke-width="1.6"') + R(-11, 11, 22, 5, C.purple, 2))
export const butterfly = (x, y, s = 1, c = C.pink) => T(x, y, s, P('M0 0Q-14-16-16-3-16 5 0 2 16 5 16-3 14-16 0 0ZM0 2Q-12 6-8 13-2 14 0 4 2 14 8 13 12 6 0 2Z', c) + P('M0-3V11'))
export const bird = (x, y, s = 1, c = '#fff', flip = false) => T(x, y, s, P('M-16 4Q-4-10 6-6 10-14 17-8L23-5 17-3Q15 10 0 10-8 10-16 4Z', c) + P('M-6 1Q-10-14-20-14-14 0-2 4Z', c) + O(13, -7, 1.3, 1.3, INK), 0, flip)
export const fish = (x, y, s = 1, c = C.orange, rot = 0) => T(x, y, s, P('M-14 0-24-8V8ZM-15 0Q0-13 16 0 0 13-15 0Z', c) + O(9, -2, 1.6, 1.6, INK) + P('M1-6q-4 6 0 12'), rot)
export const boat = (x, y, s = 1) => T(x, y, s, P('M-22 6H22Q18 20 0 20T-22 6Z', C.wood) + P('M0 6V-26') + P('M3-24Q22-10 18 2H3Z', '#fff'))
export const bow = (x, y, s = 1, c = C.rose) => T(x, y, s, P('M0 0Q-20-13-21 0T0 0Q20-13 21 0T0 0Z', c) + P('M-2 2-9 16M2 2 9 16') + O(0, 0, 4, 4, c))
export const flag = (x, y, s, c, inner = '', flip = false) => T(x, y, s, P('M0 48V-46', 'none', `stroke-width="${6 / s}"`) + P('M2-46Q20-54 36-46T66-46V-8Q50-2 36-8T2-8Z', c) + inner, 0, flip)
export const throne = (x, y, s, c = C.purple, seat = C.lav, top = '') => T(x, y, s, P('M-46 60V-46Q-46-78 0-82 46-78 46-46V60Z', c) + P('M-34 60V-42Q-34-64 0-68 34-64 34-42V60Z', seat) + top + R(-58, 22, 22, 46, c, 6) + R(36, 22, 22, 46, c, 6) + O(-47, 22, 13, 9, c) + O(47, 22, 13, 9, c))
/** 구름에서 나온 고양이 앞발 (에이스) */
export const cloudPaw = (x, y, fur, hold, flip = false) => T(x, y, 1, rays(4, 0, 34, 46, 18, '#ffffff') + hold + limb('M-60 6Q-30 12 0 0', fur, 26) + O(3, -1, 18, 16, fur) + P('M12-10q6 2 7 7M14 1q6 1 6 7') + cloud(-72, 16, 1.05) + cloud(-92, -4, .9), 0, flip)
export const lionHead = (x, y, s = 1) => T(x, y, s, P(starPath(12, 34, 27), C.wood) + O(0, 0, 21, 19, C.sand) + P('M-11-2q4-5 8 0M3-2q4-5 8 0M-3 5h6l-3 3ZM0 8q-5 6-9 1M0 8q5 6 9 1'))
/** 오른쪽을 보는 통통한 말 */
export const horse = (x, y, s, c = '#fff', mane = C.lav, o = {}) => T(x, y, s, limb('M-40 6Q-58 10-54 36', mane, 8, s) + limb('M-28 24L-34 62', c, 11, s) + limb(o.run ? 'M22 24L48 50' : 'M22 24L20 62', c, 11, s) + O(-4, 10, 40, 25, c) + limb(o.run ? 'M-22 28L-42 56' : 'M-18 28L-18 64', c, 11, s) + limb(o.run ? 'M28 22L38 58' : 'M30 26L32 64', c, 11, s) + P('M16 4Q18-28 34-46L42-58 47-47Q66-36 70-22 68-13 58-15 50-22 46-20 46 0 34 16Z', c) + P('M39-54Q20-46 16-22 10-8 14 4 26-6 27-20 32-38 43-46Z', mane) + O(51, -32, 2, 3, INK) + P('M62-22v2M55-15q5-3 9-1') + P('M44-40 60-18M20-6Q40-2 50-24', 'none', `stroke="${o.rein ?? C.rose}" stroke-width="${3 / s}"`) + (o.cloth ? P('M-26-12Q-4-20 16-12L18 18Q-4 26-28 18Z', o.cloth) : ''), 0, o.flip)

// ───────── 고양이. (0,0)이 머리 가운데, 발끝은 약 y=98
const FUR = { cream: [C.cream, C.sand], orange: [C.orange, '#e58f47'], grey: [C.grey, '#8f8aa6'], black: [C.black, '#45385a'], white: ['#fffdf8', '#fffdf8'], brown: [C.brown, '#a97750'], calico: ['#fffaf0', '#f3a75c'], tux: ['#fffdf8', C.black], siam: ['#fbe9d2', '#a98672'] }
const EYES = {
  dot: O(-15, 0, 3.4, 4.4, INK) + O(15, 0, 3.4, 4.4, INK) + O(-13.8, -1.6, 1.3, 1.3, '#fff', NS) + O(16.2, -1.6, 1.3, 1.3, '#fff', NS),
  big: O(-15, 0, 5, 6.2, INK) + O(15, 0, 5, 6.2, INK) + O(-13.4, -2.4, 2, 2, '#fff', NS) + O(16.6, -2.4, 2, 2, '#fff', NS),
  happy: P('M-20 2q5-7 10 0M10 2q5-7 10 0'), closed: P('M-20-1q5 6 10 0M10-1q5 6 10 0'),
  sad: O(-15, 1, 3.2, 4, INK) + O(15, 1, 3.2, 4, INK) + P('M-22-7l9-4M22-7l-9-4') + P('M-19 9q-4 7 0 8 4-1 0-8Z', C.sky, 'stroke-width="1.5"'),
  cry: P('M-20-1q5 6 10 0M10-1q5 6 10 0') + P('M-16 6q-5 9 0 10 5-1 0-10ZM16 6q-5 9 0 10 5-1 0-10Z', C.sky, 'stroke-width="1.5"'),
  angry: O(-15, 1, 3.2, 4, INK) + O(15, 1, 3.2, 4, INK) + P('M-22-9l10 4M22-9l-10 4'), wink: O(-15, 0, 3.4, 4.4, INK) + P('M10 1q5-6 10 0'), x: P('M-19-4l8 8M-11-4l-8 8M11-4l8 8M19-4l-8 8'),
}
const MOUTH = { w: 'M-6 9q3 5 6 0 3 5 6 0', o: '', smile: 'M-8 8Q0 19 8 8Z', sad: 'M-5 13q5-5 10 0', flat: 'M-4 11h8' }
const HAT = {
  crown: T(0, -29, .95, crown()), silver: T(0, -29, .95, crown(C.steel, C.sea)), star: P('M-27-20Q-14-62 16-74 26-72 26-63 16-64 18-52 24-36 28-20 0-10-27-20Z', C.purple) + P('M-30-18Q0-4 30-18L28-26Q0-14-27-26Z', C.gold) + T(2, -44, 1, P(starPath(5, 8, 4), C.sun)),
  wreath: each(7, i => O(-27 + i * 9, -23 - Math.sin((i + .5) * .45) * 7, 5.4, 4.6, i % 2 ? C.green : C.rose, 'stroke-width="2"')), laurel: each(8, i => `<ellipse transform="translate(${-28 + i * 8} ${n(-22 - Math.sin((i + .5) * .4) * 8)}) rotate(${i < 4 ? -50 : 50})" rx="7" ry="3.6" fill="${C.green}" stroke-width="1.8"/>`),
  feather: P('M-30-20Q0-44 30-20 0-8-30-20Z', C.leaf) + P('M12-28Q20-54 40-50 36-34 18-26Z', C.rose) + P('M16-29 34-46'), helmet: P('M-37-6Q-38-42 0-43 38-42 37-6L27-9Q0-23-27-9Z', C.steel) + P('M0-42Q-6-66 20-68 40-62 30-46 18-54 8-42Z', C.rose) + P('M-33-16Q0-32 33-16'),
  band: P('M-38-10Q0-26 38-10L37-18Q0-34-36-18Z', '#fff') + P('M37-14l13-7M37-13l13 3'), cap: P('M-33-16Q-32-44 0-42 36-46 42-20 48-6 38 2 38-14 30-18 0-28-33-16Z', C.sea) + P('M-34-15Q0-34 34-15L33-22Q0-40-33-22Z', C.sky),
  hood: P('M-43 14Q-54-32-26-39L-25-52Q-12-50-4-44H4Q12-50 25-52L26-39Q54-32 43 14 38-24 0-25-38-24-43 14Z', C.night), papal: P('M-20-26Q-26-62 0-74 26-62 20-26 0-18-20-26Z', C.gold) + P('M-21-36Q0-28 21-36M-20-50Q0-42 20-50') + P('M0-74v-10M-5-80H5'), moon: T(0, -38, 1, O(0, 0, 10, 10, '#fff') + P('M-12 5Q-26-8-20-21-8-16-10-4M12 5Q26-8 20-21 8-16 10-4', C.gold)) + P('M-30-18Q0-34 30-18L28-26Q0-38-28-26Z', C.gold),
  horns: P('M-22-28Q-38-40-28-58-22-44-10-35ZM22-28Q38-40 28-58 22-44 10-35Z', C.wine), blind: P('M-41-8Q0 2 41-8L41 6Q0 14-41 6Z', '#fff') + P('M40-1l13-5M40 1l11 9'), halo: O(0, -47, 22, 6, 'none', `stroke-width="8"`) + O(0, -47, 22, 6, 'none', `stroke="${C.gold}" stroke-width="3.4"`),
  scarf: P('M-42 8Q-46-38 0-41 46-38 42 8 36-20 0-22-36-20-42 8Z', C.rose), sunhat: O(0, -20, 44, 10, C.sand) + P('M-24-22Q-22-46 0-46 22-46 24-22 0-14-24-22Z', C.sand) + P('M-24-24Q0-14 24-24', 'none', `stroke="${C.rose}" stroke-width="5"`), turban: P('M-34-14Q-36-46 0-48 36-46 34-14 0-28-34-14Z', C.rose) + P('M-28-32Q0-20 24-40M-14-45Q8-36 32-24') + O(0, -30, 5, 5, C.gold),
  fez: P('M-17-28-12-54H12L17-28Q0-20-17-28Z', C.red) + P('M0-55Q18-56 20-38'), pharaoh: P('M-38 26Q-50-34 0-42 50-34 38 26L26 22Q38-20 0-23-38-20-26 22Z', C.gold) + P('M-42 6l10-3M-43-10l12 2M-32-28l9 8M32-28l-9 8M43-10l-12 2M42 6l-10-3', 'none', `stroke="${C.navy}" stroke-width="5"`),
}
export function cat(x, y, s, o = {}) {
  const [fur, mark] = FUR[o.fur ?? 'cream'], W = v => `stroke-width="${n(v / s)}"`, look = o.look ?? 0, robe = o.robe ?? fur, sleeve = o.sleeve ?? robe
  const kind = o.fur ?? 'cream', L = o.L ?? [-20, 66], Rr = o.R ?? [20, 66]
  const arm = (sx, [hx, hy]) => { const mx = (sx + hx) / 2 + (Math.abs(hx) > Math.abs(sx) ? Math.sign(sx) * 3 : Math.sign(sx) * 12), my = (44 + hy) / 2 + 5; return limb(`M${sx} 44Q${n(mx)} ${n(my)} ${hx} ${hy}`, sleeve, 12, s) + O(hx, hy, 8, 7.6, fur) }
  const body = o.sit ? 'M-19 26Q-42 58-38 80 0 92 38 80 42 58 19 26Z' : 'M-19 26Q-34 60-31 90 0 101 31 90 34 60 19 26Z'
  const ears = P('M-37-8-35-45Q-19-41-10-30ZM37-8 35-45Q19-41 10-30Z', kind === 'siam' || kind === 'tux' ? mark : fur) + (kind === 'calico' ? P('M37-8 35-45Q19-41 10-30Z', mark) : '') + (o.back ? '' : P('M-31-21-30-35-20-29ZM31-21 30-35 20-29Z', C.skin, NS))
  const marks = { orange: P('M-9-31v9M0-33v12M9-31v9M-40-2h9M-39 6h8M40-2h-9M39 6h-8', 'none', `stroke="${mark}" ${W(3.4)}`), brown: P('M-9-31v9M0-33v12M9-31v9', 'none', `stroke="${mark}" ${W(3.4)}`), grey: P('M-7-32v9M7-32v9M0-33v7', 'none', `stroke="${mark}" ${W(3.4)}`), calico: `<path d="M4-34Q8-10 30-8 42-6 42-2 40-32 4-34Z" fill="${mark}" stroke="none"/><path d="M-41 0Q-28 0-28-14-34-26-38-18Z" fill="${C.black}" stroke="none" opacity=".75"/>`, tux: `<path d="M0-34Q-8-16-20-8-34-2-41 4-46-34 0-34ZM0-34Q8-16 20-8 34-2 41 4 46-34 0-34Z" fill="${mark}" stroke="none"/>`, siam: O(0, 9, 17, 14, mark, NS + ' opacity=".55"') }[kind] ?? ''
  const eyeColor = kind === 'black' || kind === 'tux' ? e => kind === 'black' ? e.replaceAll(`fill="${INK}"`, `fill="#ffe9a3"`) : e : e => e
  const face = o.back ? P('M-10-30q3 10 0 18M0-32v22M10-30q-3 10 0 18', 'none', `stroke="${mark === fur ? C.sand : mark}" ${W(3)}`) : `<g transform="translate(${look} 0)">` + O(-24, 10, 5.5, 3.6, C.pink, NS) + O(24, 10, 5.5, 3.6, C.pink, NS) + `<g${kind === 'black' && !['dot', 'big'].includes(o.eye ?? 'dot') ? ' stroke="#ffe9a3"' : ''}>${eyeColor(EYES[o.eye ?? 'dot'])}</g>` + (o.mouth === 'o' ? O(0, 13, 3.6, 4.6, C.wine) : P(MOUTH[o.mouth ?? 'w'], o.mouth === 'smile' ? C.rose : 'none')) + P('M-3 5H3L0 8.6Z', C.rose, W(1.6)) + P('M-33 6l-14-3M-33 12l-13 3M33 6l14-3M33 12l13 3', 'none', W(1.7)) + '</g>'
  return T(x, y, s, [
    o.behind ?? '', o.cape ? P(o.sit ? 'M-16 26Q-58 62-52 92 0 104 52 92 58 62 16 26Z' : 'M-16 26Q-52 64-46 98 0 108 46 98 52 64 16 26Z', o.cape) : '',
    o.tail === false ? '' : limb(o.sit ? 'M34 76Q62 78 58 50' : 'M26 82Q54 84 50 52', kind === 'siam' || kind === 'tux' || kind === 'calico' ? mark : fur, 8, s),
    o.noFeet ? '' : o.sit ? O(-19, 86, 13, 8, o.shoe ?? fur) + O(19, 86, 13, 8, o.shoe ?? fur) : O(-14, 95, 12, 7, o.shoe ?? fur) + O(14, 95, 12, 7, o.shoe ?? fur),
    P(body, robe), robe === fur && !o.back ? O(0, o.sit ? 64 : 68, 14, 17, '#fff', NS + ' opacity=".55"') : '',
    o.pattern ? each(7, i => { const [px, py] = [[-15, 50], [12, 44], [0, 60], [-20, 74], [18, 68], [-4, 80], [22, 84]][i]; return o.pattern(px, py) }) : '',
    o.trim ? P(o.sit ? 'M-38 80Q0 92 38 80L38 72Q0 84-38 72Z' : 'M-31 90Q0 101 31 90L32 81Q0 92-32 81Z', o.trim) : '', o.belt ? P(o.sit ? 'M-31 60Q0 70 31 60L29 53Q0 62-29 53Z' : 'M-29 64Q0 72 29 64L28 57Q0 65-28 57Z', o.belt) : '', o.front ?? '',
    o.chest && !o.back ? T(0, 36, 1, o.chest) : '',
    o.behindArms ?? '', o.holdL ? T(...L, 1, o.holdL) : '', o.holdR ? T(...Rr, 1, o.holdR) : '', o.mid ?? '', o.arms === false ? '' : arm(-19, L) + arm(19, Rr),
    `<g${o.tilt ? ` transform="rotate(${o.tilt})"` : ''}>`, ears, O(0, 0, 41, 34, fur), marks && !o.back ? marks : '', marks && !o.back ? O(0, 0, 41, 34) : '', face, o.hat ? (HAT[o.hat] ?? '') : '', o.over ?? '', '</g>',
  ].join('')).replace(/ stroke-width="(\d+\.?\d*)" \/>/g, '/>')
}
/** 옆으로 누워 자는 고양이 */
export const lying = (x, y, s, o = {}) => T(x, y, s, limb('M96 16Q124 18 118-4', FUR[o.fur ?? 'cream'][0], 8, s) + P('M8 26Q0-22 46-22 100-22 106 22 60 34 8 26Z', o.blanket ?? C.lav) + P('M30-19Q24 4 30 28M52-22Q46 4 54 30M76-19Q70 4 80 29', 'none', `stroke-width="${n(1.8 / s)}"`)) + cat(x, y, s, { ...o, arms: false, tail: false, noFeet: true, robe: 'none' }).replace(/<path d="M-19 26Q[^>]*>/, '')
export const HATS = HAT

// ───────── 카드 틀
export function frame(card, scene) {
  const roman = ['0', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII', 'XIII', 'XIV', 'XV', 'XVI', 'XVII', 'XVIII', 'XIX', 'XX', 'XXI']
  const major = card.arcana === 'major', num = Number(card.id.split('_')[1]), accent = major ? '#a48acd' : { wands: '#ef9d6c', cups: '#7db4e3', swords: '#9d95c4', pentacles: '#86bd86' }[card.suit]
  const label = card.name_ko, w = Math.min(190, 62 + [...label].length * 15), a = 120 - w / 2, b = 120 + w / 2
  const corner = (x, y, r) => `<g transform="translate(${x} ${y}) rotate(${r})"><path d="M0 0H34Q30 9 20 9 21 20 9 20 9 30 0 34Z" fill="#fff" stroke="${accent}" stroke-width="2"/><path d="${starPath(4, 6, 2.2)}" transform="translate(9.5 9.5)" fill="${accent}" stroke="none"/></g>`
  const numeral = major ? roman[num] : num <= 10 ? roman[num] : ''
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 360"><defs><pattern id="d" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><circle cx="4" cy="4" r="1.5" fill="#fff"/></pattern><pattern id="k" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><circle cx="3.5" cy="3.5" r="1" fill="${INK}" opacity=".35"/></pattern><clipPath id="c"><rect x="13" y="13" width="214" height="334" rx="9"/></clipPath></defs><rect x="1" y="1" width="238" height="358" rx="19" fill="#fffdf9" stroke="${accent}" stroke-width="2"/><g clip-path="url(#c)" stroke="${INK}" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" fill="none">${scene}${corner(13, 13, 0)}${corner(227, 13, 90)}${corner(227, 347, 180)}${corner(13, 347, 270)}</g><rect x="13" y="13" width="214" height="334" rx="9" fill="none" stroke="${accent}" stroke-width="3"/>`
    + (numeral ? `<path d="M${120 - 12 - numeral.length * 5} 5H${132 + numeral.length * 5}Q${134 + numeral.length * 5} 36 120 36T${108 - numeral.length * 5} 5Z" fill="#fffdf9" stroke="${accent}" stroke-width="2"/>${text(numeral, 120, 27, 19)}` : '')
    + `<g stroke="${INK}" stroke-width="2.6" stroke-linejoin="round"><path d="M${a + 8} 316H${a - 14}l8 13-8 13H${a + 16}ZM${b - 8} 316H${b + 14}l-8 13 8 13H${b - 16}Z" fill="${accent}"/><path d="M${a} 309Q120 302 ${b} 309V336Q120 329 ${a} 336Z" fill="#fff8e6"/></g>${text(label, 120, 328, 18)}</svg>`
}
