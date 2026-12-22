// 실제 빌드 + 실제 서버를 띄워 브라우저로 전체 흐름을 확인한다: npm run build && npm run test:e2e
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { hashPassword } from '../server/password.ts'

let chromium
try { ({ chromium } = createRequire(import.meta.url)('playwright')) } catch { console.error('playwright가 필요합니다: npm i --no-save playwright && npx playwright install chromium'); process.exit(1) }
const PORT = 8790, URL_ = `http://localhost:${PORT}`, OUT = 'test-results', data = mkdtempSync(join(tmpdir(), 'bn-')), PW = 'e2e-password', SECRET = 'e2e-session-secret'
mkdirSync(OUT, { recursive: true })
let server
const start = async () => {
  server = spawn('node', ['server/node.ts'], { stdio: ['ignore', 'ignore', 'inherit'], env: { ...process.env, NODE_ENV: 'production', PORT: String(PORT), DATA_DIR: data, OWNER_EMAIL: 'me@e2e.dev', OWNER_PASSWORD_HASH: hashPassword(PW), SESSION_SECRET: SECRET, GEMINI_API_KEY: 'e2e-should-never-leak' } })
  for (let i = 0; i < 100; i++) { try { if ((await fetch(URL_ + '/api/me')).status === 401) return } catch {} await new Promise(r => setTimeout(r, 200)) }
  throw new Error('서버가 뜨지 않음')
}
const stop = () => new Promise(r => { server.once('exit', r); server.kill('SIGTERM') })
const results = []
const check = async (id, name, fn) => { try { await fn(); results.push([id, 'PASS']); console.log('PASS', id, name) } catch (e) { results.push([id, 'FAIL']); console.log('FAIL', id, name, '\n   ', String(e.message).split('\n').slice(0, 6).join('\n    ')); await page.screenshot({ path: `${OUT}/fail-${id}.png` }).catch(() => {}) } }
const eq = (a, b, m = '') => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m} 기대 ${JSON.stringify(b)} 실제 ${JSON.stringify(a)}`) }
const truthy = (v, m) => { if (!v) throw new Error(m) }

await start()
const browser = await chromium.launch()
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, locale: 'ko-KR', deviceScaleFactor: 2 })
let page = await ctx.newPage()
page.setDefaultTimeout(8000)
const errors = [], bodies = []
page.on('pageerror', e => errors.push(e.message)); page.on('console', m => { if (m.type() === 'error' && !/401|ERR_INTERNET|Failed to load resource/.test(m.text())) errors.push(m.text()) })
page.on('response', async r => { if (r.url().includes('/api/')) bodies.push(await r.text().catch(() => '')) })
const shot = n => page.screenshot({ path: `${OUT}/${n}.png` })
const btn = (name, o) => page.getByRole('button', { name, ...o }), slot = n => page.locator(`[data-slot="${n}"]`)

await check('AUTH', '로그인 실패 안내 후 로그인', async () => {
  await page.goto(URL_); await page.getByLabel('이메일').fill('me@e2e.dev'); await page.getByLabel('비밀번호').fill('wrong'); await btn('들어가기').click()
  await page.getByText('이메일이나 비밀번호가 맞지 않아요').waitFor(); await shot('01-login')
  await page.getByLabel('비밀번호').fill(PW); await btn('들어가기').click(); await page.getByText('최근 상담').waitFor(); await shot('02-home')
})
await check('Q29a', '질문에서 배열까지', async () => {
  await page.getByLabel('고민을 편하게 적어주세요').fill('지금 회사에서 이직을 준비하는 게 좋을까요?'); await btn('물어보기').click()
  await page.getByRole('link', { name: '자리 보고 카드 섞기' }).waitFor(); await page.waitForTimeout(200); await shot('03-chat')
  await page.getByRole('link', { name: '자리 보고 카드 섞기' }).click(); await btn('카드 섞기').waitFor(); await shot('04-plan')
  await btn('카드 섞기').click(); await page.getByText('0/6').waitFor(); await shot('05-deck')
})
await check('Q06', '78장 끝까지 스크롤하고, 스와이프는 선택이 아니다', async () => {
  const deck = page.getByRole('group', { name: /카드 덱 78장/ }), box = await deck.boundingBox(), cdp = await ctx.newCDPSession(page)
  const y = box.y + 80
  const touch = (type, x) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] })
  for (let i = 0; i < 2; i++) { await touch('touchStart', 330); for (let x = 320; x >= 60; x -= 20) { await touch('touchMove', x); await page.waitForTimeout(8) } await touch('touchEnd') }
  await page.waitForTimeout(300)
  const moved = await deck.evaluate(e => e.scrollLeft); truthy(moved > 200, `스와이프로 움직이지 않음 (${moved})`); await page.getByText('0/6').waitFor()
  await deck.evaluate(e => { e.scrollLeft = 1e6 })
  const last = await slot(78).boundingBox(); truthy(last.x >= 0 && last.x + last.width <= 390, '78번이 화면 밖')
  for (const n of [1, 39, 78]) { await slot(n).scrollIntoViewIfNeeded(); const b = await slot(n).boundingBox(); truthy(b.x > -1 && b.x + b.width < 392, `${n}번에 닿을 수 없음`) }
})
await check('Q07', '선택·취소·순서 변경', async () => {
  for (const n of [3, 5, 2, 8]) { await slot(n).scrollIntoViewIfNeeded(); await slot(n).click({ position: { x: 20, y: 40 } }) }
  await page.getByText('4/6').waitFor(); await slot(8).click({ position: { x: 20, y: 40 } }); await page.getByText('3/6').waitFor()
  await page.getByRole('button', { name: /^3번째/ }).click(); await btn('앞으로').click()
  await page.getByRole('button', { name: /^2번째 .*, 2번 위치/ }).waitFor(); await btn('빼기').waitFor(); await shot('06-picked')
  eq(await page.locator('[data-mini].bg-up').getAttribute('data-mini'), '3')   // 미니 지도: 다음에 고를 네 번째 자리
  const bar = page.locator('[data-deckbar]'), box = await bar.boundingBox()
  await bar.click({ position: { x: box.width / 2, y: 12 } }); await page.waitForTimeout(250); const [, a, b] = (await page.getByText(/78장 중/).textContent()).match(/(\d+)~(\d+)/).map(Number); truthy(a < 40 && b > 39, `막대 가운데를 눌렀는데 ${a}~${b}`); await shot('06b-middle')
  await slot(2).scrollIntoViewIfNeeded()
})
const readingId = page.url().split('/').pop(), api = path => page.evaluate(async p => (await fetch('/api' + p)).json(), path)
await check('Q26', '저장 실패·오프라인에서 선택 보존 후 재시도', async () => {
  await ctx.setOffline(true); await slot(7).click({ position: { x: 20, y: 40 } }); await page.getByRole('alert').waitFor(); await page.getByText('4/6').waitFor(); await shot('07-offline')
  await ctx.setOffline(false); await page.getByRole('alert').waitFor({ state: 'detached' })
  eq((await api(`/readings/${readingId}`)).cards.map(c => c.slot), [3, 2, 5, 7])
})
await check('Q09', '새로고침과 서버 재시작 뒤에도 같은 덱·선택·스크롤', async () => {
  const deck = page.getByRole('group', { name: /카드 덱 78장/ }); await deck.evaluate(e => { e.scrollLeft = 900 }); await page.waitForTimeout(100)
  const before = await api(`/readings/${readingId}`); await stop(); await start(); await page.reload(); await page.getByText('4/6').waitFor()
  eq(await api(`/readings/${readingId}`), before); eq(await deck.evaluate(e => Math.round(e.scrollLeft)), 900)
})
await check('Q22', '확정 전까지 카드 ID가 네트워크에 없다', async () => {
  await btn('나머지 자동').click(); await page.getByText('6/6').waitFor(); await btn('이대로 확정').click(); await btn('한꺼번에 공개').waitFor(); await shot('08-locked')
  truthy(bodies.length > 10, '응답 수집 실패'); for (const b of bodies) truthy(!/(major|wands|cups|swords|pentacles)_\d\d|nonce/.test(b), '카드 정보 노출')
})
await check('Q29b', '공개·자동 해석·저장', async () => {
  await page.getByRole('button', { name: /^1번째 .* 공개하기/ }).click(); await page.getByText('남은 카드도 눌러서').waitFor(); await page.waitForTimeout(500); await shot('09-reveal')
  await btn('한꺼번에 공개').click(); await page.getByText('카드별로 보기').waitFor(); await page.waitForTimeout(500); await page.evaluate(() => scrollTo(0, 0)); await shot('10-reading')
  await page.screenshot({ path: `${OUT}/11-reading-full.png`, fullPage: true })
})
await check('Q18', '후속 재해석은 같은 카드', async () => {
  const before = (await api(`/readings/${readingId}`)).cards
  await btn('다른 관점으로 다시 해석해줘').click(); await btn('보내기').click(); await page.getByRole('link', { name: '카드별로 자세히 보기' }).waitFor(); await page.waitForTimeout(200); await shot('12-reinterpret')
  const r = await api(`/readings/${readingId}`); eq(r.cards, before); eq(r.interpretations.length, 2)
})
await check('Q12', '보충 카드는 같은 덱에서', async () => {
  await page.getByLabel('이어서 물어보기').fill('조언 카드 한 장 더 뽑아줘'); await btn('보내기').click(); await page.getByRole('link', { name: '자리 보고 카드 섞기' }).click()
  await btn('남은 카드 펼치기').click(); await page.getByText('0/1').waitFor(); eq(await page.getByRole('button', { name: /이미 뽑은 자리/ }).count(), 6)
  await btn('자동으로 고르기').click(); await page.getByText('1/1').waitFor(); await btn('이대로 확정').click(); await btn('한꺼번에 공개').click(); await page.getByText('카드별로 보기').waitFor()
})
await check('Q13', '덱을 펼쳐 브라우저에서 해시 재계산', async () => {
  await page.getByRole('link', { name: '덱 확인' }).click(); await btn('덱 펼쳐서 확인하기').click(); await btn('펼치기', { exact: true }).click(); await page.getByText('처음 그대로예요').waitFor(); await shot('13-verify')
})
await check('Q19', '실제 결과를 일지에 따로 기록', async () => {
  await page.goto(URL_ + '/journal'); await page.getByRole('listitem').getByRole('link').first().waitFor(); await shot('14-journal'); await page.getByRole('listitem').getByRole('link').first().click()
  await btn('실제 결과 적기', { exact: true }).click(); await btn('일부만 일어났어요').click(); await page.getByLabel('있었던 일').fill('면접을 한 번 봤다'); await shot('15-outcome'); await btn('일지에 남기기').click()
  await page.getByText('면접을 한 번 봤다').waitFor(); await btn('리딩 비교').click(); for (const b of await page.getByLabel('비교에 넣기').all()) await b.check(); await btn('비교', { exact: true }).click(); await page.getByText(/겹친 카드/).waitFor(); await btn('닫기').click(); await shot('16-topic')
})
await check('PHYS', '실물 카드 입력', async () => {
  await page.goto(URL_ + '/physical'); await page.getByLabel('질문').fill('실물로 뽑아본 고민'); await page.getByLabel('1번 카드', { exact: true }).selectOption('major_17'); await btn('해석하기').click(); await page.getByText('카드별로 보기').waitFor()
})
await check('CARD', '도감·통계·설정', async () => {
  await page.goto(URL_ + '/cards'); await page.getByRole('button', { name: /바보/ }).first().waitFor(); eq(await page.locator('li button').count(), 78); await shot('17-cards'); await page.getByRole('button', { name: /바보/ }).first().click(); await page.getByText('The Fool').waitFor(); await shot('18-card')
  await page.goto(URL_ + '/stats'); await page.getByText('카드 7장을 공개').waitFor(); await shot('19-stats')
  await page.goto(URL_ + '/settings'); await page.getByText('해석 엔진').waitFor(); await page.screenshot({ path: `${OUT}/20-settings.png`, fullPage: true })
  truthy(await page.getByRole('radio', { name: /Gemini 3.6/ }).isDisabled(), '확인되지 않은 키인데 모델이 켜짐')
  const dl = page.waitForEvent('download'); await btn('내려받기').click(); const f = await (await dl).path()
  await page.locator('input[type=file]').setInputFiles({ name: 'b.json', mimeType: 'application/json', buffer: readFileSync(f) }); await btn('되살리기', { exact: true }).click(); await page.getByText('상담 0개').waitFor()
  await page.locator('input[type=file]').setInputFiles({ name: 'x.json', mimeType: 'application/json', buffer: readFileSync(f).subarray(0, 500) }); await btn('되살리기', { exact: true }).click(); await page.getByText('손상된 파일').waitFor()
})
await check('Q24', '320/390/768/1440px에서 가로 넘침 없음', async () => {
  const conv = (await api('/conversations'))[0].id, topic = (await api('/topics')).items[0].id
  const deckReading = await page.evaluate(async () => { const j = (u, b) => fetch('/api' + u, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }).then(r => r.json()); const a = await j('/plan', { question: '켈틱 크로스로 봐줘 전체 흐름' }); await j('/decks', { readingId: a.readingId }); return a.readingId })
  await Promise.all([320, 390, 768, 1440].map(async w => {
    const pg = await ctx.newPage(); await pg.setViewportSize({ width: w, height: 800 })
    for (const u of ['/', '/chat', `/chat/${conv}`, `/reading/${readingId}`, `/reading/${deckReading}`, '/journal', `/topic/${topic}`, '/cards', '/stats', '/physical', '/settings']) {
      await pg.goto(URL_ + u); await pg.waitForLoadState('networkidle')
      const over = await pg.evaluate(() => document.documentElement.scrollWidth - innerWidth); truthy(over <= 0, `${w}px ${u} ${over}px 넘침`)
      const small = await pg.evaluate(() => [...document.querySelectorAll('button, nav a, select, textarea, input:not([type=checkbox]):not([type=radio]):not([type=file])')].filter(e => { const r = e.getBoundingClientRect(); return r.width && (r.height < 43.5 || r.width < 43.5) && !e.closest('[aria-hidden=true]') }).map(e => (e.getAttribute('aria-label') ?? e.textContent).slice(0, 20)))
      eq(small, [], `${w}px ${u} 44px 미만 터치 영역`)
      if (['/', `/reading/${readingId}`, `/reading/${deckReading}`].includes(u) && w !== 390) await pg.screenshot({ path: `${OUT}/w${w}-${u === '/' ? 'home' : u.includes(deckReading) ? 'deck' : 'reading'}.png` })
    }
    await pg.close()
  }))
})
await check('Q25', '키보드만으로 선택, 모션 감소', async () => {
  await page.emulateMedia({ reducedMotion: 'reduce' }); await page.setViewportSize({ width: 1024, height: 800 })
  await page.goto(URL_); await page.getByLabel('고민을 편하게 적어주세요').fill('오늘 하루 어떤 마음으로 보낼까?'); await page.keyboard.press('Control+Enter')
  await page.getByRole('link', { name: '자리 보고 카드 섞기' }).focus(); await page.keyboard.press('Enter'); await btn('카드 섞기').focus(); await page.keyboard.press('Enter'); await page.getByText('0/1').waitFor()
  await slot(1).focus(); await page.keyboard.press('End'); eq(await page.evaluate(() => document.activeElement.dataset.slot), '78'); await page.keyboard.press('ArrowLeft'); await page.keyboard.press('Enter'); await page.getByText('1/1').waitFor()
  await btn('이대로 확정').focus(); await page.keyboard.press('Enter'); await page.getByRole('button', { name: /공개하기/ }).focus(); await page.keyboard.press('Enter'); await page.getByText('카드별로 보기').waitFor()
})
await check('PWA', '오프라인 새로고침은 껍데기만, 상담 내용은 캐시에 없음', async () => {
  await page.waitForFunction(() => navigator.serviceWorker.controller); await ctx.setOffline(true); await page.reload(); await page.getByText('점술소에 연결되지 않았어요').waitFor()
  const urls = await page.evaluate(async () => { const out = []; for (const k of await caches.keys()) for (const r of await (await caches.open(k)).keys()) out.push(r.url); return out }); truthy(urls.length > 2 && !urls.some(u => u.includes('/api')), 'API 응답이 캐시됨'); await ctx.setOffline(false)
})
await check('Q23', '번들에 비밀 값과 서버 코드 없음', async () => {
  const js = readdirSync('dist/assets').filter(f => f.endsWith('.js')).map(f => readFileSync(`dist/assets/${f}`, 'utf8')).join('')
  for (const s of [SECRET, 'e2e-should-never-leak', 'GEMINI_API_KEY', 'DATABASE_URL', 'x-goog-api-key', 'deck_slots']) truthy(!js.includes(s), s)
})
await check('ERR', '브라우저 오류 없음', () => eq(errors, []))
await browser.close(); await stop()
const fail = results.filter(r => r[1] === 'FAIL').length
console.log(`\n${results.length - fail}/${results.length} 통과`); process.exit(fail ? 1 : 0)
