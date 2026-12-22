# 개발 지시서
React/TypeScript/Vite, Tailwind, Motion, Supabase Auth/Postgres, Cloudflare Workers/Pages, Zod, PWA 제안. 무료 정책 확인 후 사용. 서버 비밀키만 사용, 공개 가입 차단, 단일 사용자 allowlist, RLS owner_id. 개발 환경과 실제 운영 환경 분리. 오프라인에는 앱 셸만 캐시하고 민감 응답은 캐시하지 않는다.

## RNG
서버 Web Crypto getRandomValues로 Fisher–Yates. 범위 n에 대해 32비트 정수 x가 floor(2^32/n)*n 미만일 때만 x%n 사용. 78개 ID를 중복 없이 섞고 각 방향은 독립 50%(역방향 OFF는 전부 upright). 선택 화면 전 DB 트랜잭션으로 전체 덱 확정. nonce 128비트 이상, canonical JSON(고정 필드 순서, UTF-8) SHA-256 commitment. 선택 전 해시 저장·표시. 미선택 ID/방향은 서버만 보관. 리딩 종료 시 전체 덱과 nonce 공개하여 해시 재계산; 이는 사후 변경 검증이지 난수 공정성 증명은 아님. 자동 선택도 같은 난수 방식으로 위치만 선택. 공개 전 선택 수정 가능, 공개 후 불가. 보충은 동일 덱의 미선택 슬롯만. 덱 공개 후 sealed 처리.

## DB (UUID PK, created_at timestamptz 기본)
| 테이블 | 핵심 컬럼 및 제약 |
|---|---|
| user_settings | owner_id PK, reverse_enabled, style, detail, provider, memory_scope |
| cards | id text PK, arcana, suit, rank, name_ko, name_en, meanings jsonb |
| topics | id, owner_id, title, status, archived_at |
| conversations | id, owner_id, topic_id FK, title, summary, deleted_at |
| messages | id, owner_id, conversation_id FK, role, content, reading_id nullable |
| readings | id, owner_id, conversation_id FK, parent_id nullable, question, spread jsonb, status, deck_id FK, version int |
| deck_sessions | id, owner_id, scope, commitment, nonce private, sealed_at, reverse_enabled |
| deck_slots | deck_id FK, slot int, card_id FK, orientation; PK(deck_id,slot), UNIQUE(deck_id,card_id) |
| reading_cards | reading_id FK, deck_id, slot, position_id, selection_order, revealed_at; UNIQUE(deck_id,slot), UNIQUE(reading_id,position_id) |
| interpretations | id, owner_id, reading_id FK, version, provider, model, result jsonb, source, status |
| outcomes | id, owner_id, topic_id FK, reading_id nullable, occurred_at, status, note |
| ai_usage_logs | id, owner_id, provider, model, tokens nullable, status, latency_ms, error_code |

서버 전용 deck_slots/nonce 접근 차단. FK 및 소유권 교차 검증. 선택 수정·확정은 트랜잭션과 version 검사로 경쟁 조건 방지. 로그에 API 키나 원문 질문 저장 금지. 백업은 민감 정보 안내 및 스키마 버전 검증.

## API
모든 엔드포인트 인증 및 소유권 검증. POST는 idempotency key 지원. 오류 형식 {code,message,retryable}.
| Method / path | 요청 → 응답 |
|---|---|
| POST /plan | question, conversationId → action, spread 또는 clarification |
| POST /decks | readingId, scope, reverse → deckId, slotCount, commitment |
| PUT /readings/:id/selection | slots[], version → selection, version |
| POST /readings/:id/lock | version → locked state |
| POST /readings/:id/reveal | positionIds[] → 공개된 카드만 |
| POST /readings/:id/interpret | style, detail → interpretationId, result |
| POST /readings/:id/followup | question → action 및 계획 |
| POST /decks/:id/seal | confirm → 전체 덱, nonce, commitment |
| GET /conversations/:id | 상담·선택·공개 상태 복원 |
| GET /topics | 검색·페이지네이션 |
| POST /outcomes | topicId, status, note, occurredAt → outcome |
| GET /stats | 기간·범위 → 집계 |
| GET /backup | JSON export |
| POST /restore | 검증된 JSON → 복원 결과 |

## 배포 및 보안
서버 AI 프록시, 요청 크기·호출량 제한, HTTPS, 비밀키 환경변수, CORS 제한, 입력 검증. 무료 한도 불명 또는 유료 전환 가능성이 있으면 호출 금지. 실제 API 키·계정·배포 권한은 사용자 제공 필요. 자동 테스트(unit/integration/e2e)와 모바일 실기기 검증 후 완료 보고. WBS 없이 즉시 구현.
