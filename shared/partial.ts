/** 쓰다 만 JSON에서 지금까지 읽을 수 있는 부분만 꺼낸다. whole이면 쓰다 만 마지막 항목은 버리고 다 쓴 항목만 남긴다 */
export function partial(text: string, whole = false): any {
  const a = text.indexOf('{'); if (a < 0) return null
  const s = text.slice(a), cuts: [number, string][] = []; let stack = '', str = false, esc = false
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]
    if (str) { if (esc) esc = false; else if (ch === '\\') esc = true; else if (ch === '"') str = false; continue }
    if (ch === '"') str = true
    else if (ch === '{' || ch === '[') { stack = (ch === '{' ? '}' : ']') + stack; cuts.push([i + 1, stack]) }
    else if (ch === '}' || ch === ']') stack = stack.slice(1)
    else if (ch === ',') cuts.push([i, stack])
  }
  if (!stack) whole = false
  for (const t of [...(whole ? [] : [(str ? (esc ? s.slice(0, -1) : s) + '"' : s) + stack]), ...cuts.slice(-6).reverse().map(([i, st]) => s.slice(0, i) + st)]) try { return JSON.parse(t) } catch { /* 더 앞에서 끊어 본다 */ }
  return null
}
