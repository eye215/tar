-- AI 모델 목록, 순서 설정, 점검·품질 시험 결과를 담는 자리. 상담 카드와는 관계없다.
create table if not exists ai_state (
  owner_id uuid not null, key text not null, value jsonb not null, updated_at timestamptz not null default now(),
  primary key (owner_id, key)
);
alter table ai_state enable row level security;   -- 정책이 없으므로 서버 말고는 읽지 못한다
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on table ai_state from anon, authenticated; end if;
end $$;
-- 해석마다 걸린 시간, 대신 답한 모델인지, 어떤 종류의 상담이었는지
alter table interpretations add column if not exists latency_ms int;
alter table interpretations add column if not exists fallback boolean not null default false;
alter table interpretations add column if not exists task text;
