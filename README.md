# 별냥이 점술소

나만 쓰는 모바일 우선 타로 PWA. 질문을 적으면 배열을 정하고, 미리 섞어 저장한 78장 덱에서 직접 카드를 골라 해석을 받고, 실제 결과까지 일지에 남깁니다.

## 바로 실행 (외부 계정 필요 없음)

Node 22.18 이상이 필요합니다.

```bash
npm install
```

```bash
npm run dev
```

터미널에 나오는 개발용 이메일과 비밀번호로 http://localhost:5173 에 로그인합니다. 데이터는 `.data/`에 저장되고 git에는 올라가지 않습니다.

계속 쓸 용도라면 `.env.example`을 `.env`로 복사해 채운 뒤(`npm run hash-password`로 비밀번호 해시 생성) `npm run build`, `npm start`를 실행합니다. 주소는 http://localhost:8787 입니다.

## 배포 (Cloudflare Workers + Supabase)

1. Supabase 프로젝트를 만들고 Authentication에서 **공개 가입을 끈 뒤** 본인 계정 하나만 추가합니다.
2. GitHub 연동에서 이 저장소를 고르고 **Deploy to production**을 켭니다. `main`에 올릴 때마다 `supabase/migrations`가 적용됩니다. 직접 넣으려면 Connect 화면의 Transaction pooler 주소로 `DATABASE_URL='...' npm run migrate`
   앱에서 DB로는 Cloudflare Hyperdrive로 접속합니다. Workers는 Supabase의 사설 인증서를 믿지 않아 직접 암호화 접속을 하지 못합니다. 대시보드의 Hyperdrive에서 Supabase **Direct connection** 주소로 설정을 만들고(캐시는 끔), 나온 ID를 `wrangler.jsonc`에 넣습니다: `"hyperdrive": [{ "binding": "HYPERDRIVE", "id": "..." }]`
3. `npx wrangler login`
4. 비밀 값을 등록합니다: `npx wrangler secret put 이름`
   - `OWNER_EMAIL`, `SESSION_SECRET`(`openssl rand -hex 32`), `SUPABASE_URL`, `SUPABASE_ANON_KEY`
5. `npm run deploy`

두 서비스 모두 결제 수단을 등록하지 않은 무료 요금제로만 쓰고, 배포 전에 현재 무료 한도를 확인하세요.

## 해석 엔진

AI는 사용자가 고르지 않는다. 무료로 확인된 AI를 하는 일(질문 분석·심층 해석·종합)에 맞는 순서로 부르고, 막히면 다음으로 넘어가며, 모두 막히면 앱에 담긴 **기본 해석**을 쓴다. 외부 AI는 아래 조건을 만족해야만 호출됩니다.

- 회사별 공식 모델 목록에서 하루에 한 번 받아 온 모델 가운데 무료로 확인된 것일 것 (`server/catalog.ts`: OpenRouter는 모든 가격 항목이 0, Gemini는 공식 가격표의 무료 등급, Cloudflare는 공식 가격표에 있는 모델을 하루 무료분 안에서만, NVIDIA는 개발자 회원 시험용). 확인하지 못한 모델은 꺼져 있다
- `GEMINI_API_KEY`가 **결제 계정이 연결되지 않은** 프로젝트의 키일 것. `OPENROUTER_API_KEY`는 가격 0인 무료 라우터로만 쓴다. 확인했다는 뜻으로 `AI_FREE_TIER_CONFIRMED=1`(전부) 또는 `gemini,openrouter`를 설정할 것
- 전화번호·이메일 같은 연락처는 보내기 전에 가린다. 무료 등급의 입력은 제품 개선에 쓰일 수 있어 설정 화면에 어디로 보내는지 적어 둔다
- Cloudflare Workers AI는 `AI` 바인딩으로 부르며, 하루 무료 10,000 Neurons에 닿기 전에 멈춘다

실패하면 다음 순서의 무료 모델로 넘어갑니다. 모두 실패하면 기본 해석으로 몰래 바꾸지 않고 알린 뒤, 다시 시도·다른 AI·기본 해석 중에서 고르게 합니다. 카드는 바뀌지 않습니다. 요청은 Vercel AI SDK로 각 회사 API에 직접 보내며(Cloudflare는 `AI` 바인딩), Mistral과 Groq는 쓰지 않습니다. 모델 테스트·순서 변경·품질 시험은 설정의 AI 관리 화면에서 합니다.

## 구조

| 경로 | 내용 |
|---|---|
| `shared/` | 서버와 화면이 함께 쓰는 계약, 카드 데이터, 해시 계산 |
| `server/app.ts` | API 전체. `node.ts`(내 컴퓨터)와 `worker.ts`(Cloudflare)가 같은 코드를 실행 |
| `server/rng.ts` | 거절 표본추출 + Fisher–Yates |
| `server/planner.ts`, `interpreter.ts` | 규칙 기반 배열 선택과 기본 해석 |
| `scripts/cards/` | 카드 그림 78장을 그리는 도구. `npm run cards`로 `web/public/cards/`를 다시 만듭니다 |
| `supabase/migrations/` | Postgres 스키마와 접근 차단 정책 |
| `web/` | React 화면 |
| `docs/` | 기획 원문과 [QA 결과](docs/QA_RESULT.md) |

## 테스트

```bash
npm test
```

```bash
npm run build && npm run test:e2e
```

E2E에는 Playwright가 필요합니다. `TEST_DATABASE_URL`을 주면 API 테스트를 실제 Postgres에서 돌리는데, 그 DB의 `public` 스키마를 **지우고** 시작하므로 빈 DB만 쓰세요.
