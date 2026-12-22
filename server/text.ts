/** 받침 유무에 맞춰 조사를 붙인다. josa('바보','이/가') → '바보가' */
export function josa(word: string, pair: '은/는' | '이/가' | '을/를' | '과/와' | '으로/로' | '이에요/예요'): string {
  const [a, b] = pair.split('/') as [string, string]
  const ch = word.trim().replace(/[)"'’”\]]+$/, '').at(-1) ?? ''
  const code = ch.charCodeAt(0) - 0xac00
  let final = 0
  if (code >= 0 && code <= 11171) final = code % 28
  else if (/[013678]/.test(ch)) final = pair === '으로/로' && /[178]/.test(ch) ? 8 : 1
  else if (/[lmnLMN]/.test(ch)) final = 1
  if (pair === '으로/로' && final === 8) return word + b
  return word + (final ? a : b)
}
export const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s)
export function pick<T>(items: readonly T[], seed: string): T {
  let h = 7
  for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return items[h % items.length]!
}
/** 외부 AI로 보내기 전에 연락처와 번호를 가린다. */
export const redact = (s: string) => s.replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[이메일]').replace(/\b\d{6}[- ]?[1-8]\d{6}\b/g, '[주민번호]')
  .replace(/\b(\d{4}[- ]){3}\d{4}\b/g, '[카드번호]').replace(/(\+82[- ]?|\b0)\d{1,2}[- .]?\d{3,4}[- .]?\d{4}\b/g, '[전화번호]').replace(/\b\d{2,6}-\d{2,6}-\d{4,8}\b/g, '[계좌번호]')
