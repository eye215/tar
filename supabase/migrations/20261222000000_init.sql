-- 별냥이 점술소 초기 스키마 (Postgres 15+ / Supabase / PGlite 공용)
-- 안전장치: 다른 앱의 테이블과 이름이 겹치면 아무것도 만들지 않고 멈춘다.
do $$
declare clash text;
begin
  if to_regclass('public.deck_slots') is null then
    select string_agg(tablename, ', ') into clash from pg_tables where schemaname = 'public'
      and tablename in ('cards', 'user_settings', 'topics', 'conversations', 'deck_sessions', 'deck_slots', 'readings', 'messages', 'reading_cards', 'physical_cards', 'interpretations', 'outcomes', 'ai_usage_logs', 'idempotency_keys', 'login_attempts');
    if clash is not null then raise exception '이미 다른 앱이 쓰는 테이블이 있어 멈췄습니다: %', clash; end if;
  end if;
end $$;
create table if not exists cards (
  id text primary key, arcana text not null, suit text, rank text,
  name_ko text not null, name_en text not null, meanings jsonb not null,
  created_at timestamptz not null default now()
);
create table if not exists user_settings (
  owner_id uuid primary key,
  reverse_enabled boolean not null default true,
  style text not null default 'warm' check (style in ('warm','balanced','cool','expert')),
  detail text not null default 'normal' check (detail in ('brief','normal','deep')),
  provider text not null default 'local', model text,
  memory_scope text not null default 'conversation' check (memory_scope in ('none','conversation','topic')),
  ai_consent boolean not null default false,
  created_at timestamptz not null default now()
);
create table if not exists topics (
  id uuid primary key default gen_random_uuid(), owner_id uuid not null, title text not null,
  status text not null default 'open' check (status in ('open','resolved')),
  archived_at timestamptz, created_at timestamptz not null default now(), unique (owner_id, id)
);
create table if not exists conversations (
  id uuid primary key default gen_random_uuid(), owner_id uuid not null, topic_id uuid not null,
  title text not null, summary text not null default '', favorite boolean not null default false,
  deleted_at timestamptz, updated_at timestamptz not null default now(), created_at timestamptz not null default now(),
  unique (owner_id, id),
  foreign key (owner_id, topic_id) references topics (owner_id, id) on delete cascade
);
create table if not exists deck_sessions (
  id uuid primary key default gen_random_uuid(), owner_id uuid not null,
  scope text not null default 'reading', commitment text not null, nonce text not null,
  reverse_enabled boolean not null, integrity text not null default 'ok' check (integrity in ('ok','partial')),
  sealed_at timestamptz, created_at timestamptz not null default now(), unique (owner_id, id)
);
create table if not exists deck_slots (
  deck_id uuid not null references deck_sessions (id) on delete cascade,
  slot int not null check (slot between 1 and 78), card_id text not null references cards (id),
  orientation text not null check (orientation in ('upright','reversed')),
  created_at timestamptz not null default now(),
  primary key (deck_id, slot), unique (deck_id, card_id)
);
create table if not exists readings (
  id uuid primary key default gen_random_uuid(), owner_id uuid not null, conversation_id uuid not null,
  parent_id uuid, question text not null, reason text not null default '', spread jsonb not null,
  source text not null default 'digital' check (source in ('digital','physical')), deck_name text,
  planned_by text not null default 'local',
  status text not null default 'planned' check (status in
    ('draft','planning','planned','shuffling','selecting','locked','revealed','interpreting','completed','abandoned','sealed')),
  prev_status text, error_code text, deck_id uuid, version int not null default 1,
  created_at timestamptz not null default now(), unique (owner_id, id),
  foreign key (owner_id, conversation_id) references conversations (owner_id, id) on delete cascade,
  foreign key (owner_id, parent_id) references readings (owner_id, id) on delete cascade,
  foreign key (owner_id, deck_id) references deck_sessions (owner_id, id)
);
create index if not exists readings_conversation on readings (conversation_id, created_at);
create table if not exists messages (
  id uuid primary key default gen_random_uuid(), seq bigint generated always as identity,
  owner_id uuid not null, conversation_id uuid not null,
  role text not null check (role in ('user','assistant')), kind text not null default 'text',
  content text not null, reading_id uuid, created_at timestamptz not null default now(),
  foreign key (owner_id, conversation_id) references conversations (owner_id, id) on delete cascade,
  foreign key (owner_id, reading_id) references readings (owner_id, id) on delete cascade
);
create index if not exists messages_conversation on messages (conversation_id, seq);
create table if not exists reading_cards (
  reading_id uuid not null references readings (id) on delete cascade, deck_id uuid not null, slot int not null,
  position_id text not null, selection_order int not null, revealed_at timestamptz,
  created_at timestamptz not null default now(),
  primary key (reading_id, position_id), unique (deck_id, slot),
  foreign key (deck_id, slot) references deck_slots (deck_id, slot)
);
-- 실물 카드 입력은 앱 난수 덱과 완전히 분리해 보관한다.
create table if not exists physical_cards (
  reading_id uuid not null references readings (id) on delete cascade, position_id text not null,
  selection_order int not null, card_id text not null references cards (id),
  orientation text not null check (orientation in ('upright','reversed')),
  created_at timestamptz not null default now(),
  primary key (reading_id, position_id), unique (reading_id, card_id)
);
create table if not exists interpretations (
  id uuid primary key default gen_random_uuid(), owner_id uuid not null, reading_id uuid not null,
  version int not null, provider text not null, model text not null, style text not null, detail text not null,
  focus text, result jsonb not null, source text not null check (source in ('ai','local')),
  status text not null default 'ok', notice text, created_at timestamptz not null default now(),
  unique (reading_id, version),
  foreign key (owner_id, reading_id) references readings (owner_id, id) on delete cascade
);
create table if not exists outcomes (
  id uuid primary key default gen_random_uuid(), owner_id uuid not null, topic_id uuid not null, reading_id uuid,
  occurred_at text not null, status text not null check (status in ('happened','partial','not_happened','ongoing')),
  note text not null default '', created_at timestamptz not null default now(),
  foreign key (owner_id, topic_id) references topics (owner_id, id) on delete cascade,
  foreign key (reading_id) references readings (id) on delete set null
);
create table if not exists ai_usage_logs (
  id uuid primary key default gen_random_uuid(), owner_id uuid not null, provider text not null, model text not null,
  tokens int, status text not null, latency_ms int not null, error_code text, created_at timestamptz not null default now()
);
create index if not exists ai_usage_recent on ai_usage_logs (owner_id, created_at);
create table if not exists idempotency_keys (
  owner_id uuid not null, key text not null, route text not null, status int, response jsonb,
  created_at timestamptz not null default now(), primary key (owner_id, key)
);
create table if not exists login_attempts (
  id bigint generated always as identity primary key, bucket text not null, created_at timestamptz not null default now()
);

-- RLS: 앱은 서버(Worker)만 DB에 접속한다. 직접 접근용 역할은 정책과 권한 양쪽에서 막는다.
do $$
declare t text;
begin
  foreach t in array array['user_settings','topics','conversations','readings','messages','interpretations','outcomes','ai_usage_logs'] loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists owner_only on %I', t);
    execute format($p$create policy owner_only on %I
      using (owner_id::text = nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
      with check (owner_id::text = nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')$p$, t);
  end loop;
  -- 정책이 하나도 없는 RLS 테이블 = 직접 접근 전면 차단 (덱 순서와 nonce 포함)
  foreach t in array array['cards','deck_sessions','deck_slots','reading_cards','physical_cards','idempotency_keys','login_attempts'] loop
    execute format('alter table %I enable row level security', t);
  end loop;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    foreach t in array array['cards','user_settings','topics','conversations','readings','messages','interpretations','outcomes',
      'ai_usage_logs','deck_sessions','deck_slots','reading_cards','physical_cards','idempotency_keys','login_attempts'] loop
      execute format('revoke all on table %I from anon, authenticated', t);
    end loop;
  end if;
end $$;
