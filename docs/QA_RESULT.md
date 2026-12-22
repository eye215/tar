# QA 결과 (2026-12-22)

환경: Node 22, PGlite, Postgres 16, Chromium(Playwright), 로컬 workerd. U = `tests/unit.test.ts`, A = `tests/api.test.ts`, E = `tests/e2e.mjs`

| ID | 결과 | 근거 |
|---|---|---|
| Q01 | PASS | U: 질문별 1·6·7·10·13·15장, 선택지 이름 반영 |
| Q02 | PASS | U, A: 되묻기만 하고 리딩·덱 없음 |
| Q03 | PASS | U: 10,000회 모두 78장 고유, 위치 분포 카이제곱 6시그마 이내 |
| Q04 | PASS | U, A: OFF는 전부 정방향, ON은 50% ±0.5%p |
| Q05 | PASS | A: 선택 전 78칸과 commitment 저장 |
| Q06 | PASS | E: 터치 이벤트 스와이프로 이동하고 선택 0장, 1·39·78번 접근 |
| Q07 | PASS | A: 3→5→2 순서대로 사전 배정 카드 공개 |
| Q08 | PASS | A, E: 확정 뒤 변경 409 |
| Q09 | PASS | E: 새로고침 + 서버 재시작 뒤 동일 |
| Q10 | PASS | A: 동시 저장 1건만 성공, 멱등 키 |
| Q11 | PASS | A |
| Q12 | PASS | A, E: 같은 덱의 미선택 카드만, 부족하면 안내 |
| Q13 | PASS | U, A, E: 브라우저 재계산 일치, 변조 불일치 |
| Q14 | PASS | A |
| Q15 | PASS | A: 모의 AI 응답의 카드 ID를 바꾸면 폐기 |
| Q16 | PASS | A: 모의 429·타임아웃·깨진 JSON |
| Q17 | PASS | A: 저장 거부, DB를 직접 바꿔도 호출 0회 |
| Q18 | PASS | A, E |
| Q19 | PASS | A, E |
| Q20 | PASS | A |
| Q21 | PASS | A: 401/403, 다른 소유자는 404 |
| Q22 | PASS | A, E: 확정 전 모든 응답에 카드 ID·nonce 없음 |
| Q23 | PASS | E |
| Q24 | PASS | E: 네 폭, 11개 화면에서 넘침 없음, 터치 영역 44px |
| Q25 | PASS | E |
| Q26 | PASS | E: 오프라인 선택 보존 후 재저장 |
| Q27 | PASS | A: 빈 DB 복원 일치, 손상·위조·끊긴 참조 거부 |
| Q28 | PASS | A |
| Q29 | PASS | E |

## 실행하지 않은 것 (NOT RUN)

- 실제 Gemini 호출과 한국어 해석 품질: API 키 없음. 위 AI 테스트는 모두 모의 응답
- 실제 휴대폰 확인: Chromium 모바일 에뮬레이션만 수행. iOS Safari는 확인하지 않음
- 실제 Cloudflare·Supabase 배포: 계정 없음. Worker는 로컬 workerd + Postgres + 모의 인증 서버로 로그인부터 해석까지 확인
- 스크린리더 실사용
