-- ============================================================================
-- RTIAssist — Supabase schema
-- ----------------------------------------------------------------------------
-- Run this file once in the Supabase SQL editor (Dashboard → SQL → New query).
-- It creates every table used by the frontend's Supabase adapter
-- (src/lib/backends/supabase.js), enables Row Level Security, and creates
-- the storage bucket used for uploaded government responses.
--
-- Auth users live in Supabase's built-in "auth.users" table. The frontend
-- signs up / signs in with email + password through supabase-js.
-- ============================================================================

create extension if not exists "pgcrypto";

-- ---------------------------------------------------------------------------
-- Helper: keep updated_at fresh
-- ---------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- profiles (1:1 with auth.users)
-- ---------------------------------------------------------------------------
create table if not exists public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  email       text,
  full_name   text,
  role        text not null default 'USER' check (role in ('USER', 'ADMIN')),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

alter table public.profiles enable row level security;

drop policy if exists "profiles: read own"   on public.profiles;
drop policy if exists "profiles: update own" on public.profiles;

create policy "profiles: read own"
  on public.profiles for select
  using (auth.uid() = id);

create policy "profiles: update own"
  on public.profiles for update
  using (auth.uid() = id)
  with check (auth.uid() = id);

-- Auto-create a profile whenever a user signs up.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  insert into public.profiles (id, email, full_name)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data ->> 'name', split_part(new.email, '@', 1))
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

drop trigger if exists trg_profiles_updated_at on public.profiles;
create trigger trg_profiles_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- authorities (reference data; seeded by an admin / import script)
-- ---------------------------------------------------------------------------
create table if not exists public.authorities (
  id                             uuid primary key default gen_random_uuid(),
  name                           text not null,
  department                     text,
  ministry                       text,
  state                          text,
  address                        text,
  pio_designation                text,
  appellate_authority_designation text,
  filing_fee                     text,
  fee_payment_modes              jsonb default '[]'::jsonb,
  response_timeline_days         int  default 30,
  life_threatening_timeline_days int  default 2,
  online_portal                  text,
  additional_notes               text,
  verified                       boolean not null default false,
  created_at                     timestamptz not null default now(),
  updated_at                     timestamptz not null default now()
);

create index if not exists authorities_department_idx on public.authorities (department);
create index if not exists authorities_state_idx      on public.authorities (state);

alter table public.authorities enable row level security;

drop policy if exists "authorities: public read" on public.authorities;
create policy "authorities: public read"
  on public.authorities for select
  using (true);

-- Writes to authorities are expected to happen with the service-role key
-- (admin scripts / imports), which bypasses RLS.

drop trigger if exists trg_authorities_updated_at on public.authorities;
create trigger trg_authorities_updated_at
  before update on public.authorities
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- cases
-- ---------------------------------------------------------------------------
create table if not exists public.cases (
  id                          uuid primary key default gen_random_uuid(),
  user_id                     uuid not null references auth.users (id) on delete cascade,
  title                       text,
  problem_description         text not null,
  state                       text default '',
  status                      text not null default 'UNDERSTANDING',
  priority                    text,
  recommended_action          text,
  case_objective              text,
  extracted_facts             jsonb,
  facts_confirmed             boolean not null default false,
  authority_id                uuid references public.authorities (id) on delete set null,
  authority_resolution_status text,
  authority_resolution_reason text,
  department                  text,
  ministry                    text,
  filing_date                 date,
  next_deadline               date,
  created_at                  timestamptz not null default now(),
  updated_at                  timestamptz not null default now()
);

create index if not exists cases_user_idx     on public.cases (user_id);
create index if not exists cases_status_idx   on public.cases (status);
create index if not exists cases_created_idx  on public.cases (created_at desc);

-- Allowed lifecycle statuses (kept in sync with src/lib/constants.js).
alter table public.cases drop constraint if exists cases_status_check;
alter table public.cases
  add constraint cases_status_check check (status in (
    'UNDERSTANDING',
    'ACTION_RECOMMENDED',
    'ACTION_CONFIRMED',
    'NEEDS_CLARIFICATION',
    'AUTHORITY_RESOLVED',
    'AUTHORITY_REVIEW_REQUIRED',
    'READY_TO_FILE',
    'FILED',
    'AWAITING_RESPONSE',
    'RESPONSE_RECEIVED',
    'ANALYSIS_READY',
    'APPEAL_RECOMMENDED',
    'APPEAL_CONFIRMED',
    'APPEAL_FILED',
    'CLOSED'
  ));

alter table public.cases enable row level security;

drop policy if exists "cases: owner select" on public.cases;
drop policy if exists "cases: owner insert" on public.cases;
drop policy if exists "cases: owner update" on public.cases;
drop policy if exists "cases: owner delete" on public.cases;

create policy "cases: owner select"
  on public.cases for select
  using (auth.uid() = user_id);

create policy "cases: owner insert"
  on public.cases for insert
  with check (auth.uid() = user_id);

create policy "cases: owner update"
  on public.cases for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "cases: owner delete"
  on public.cases for delete
  using (auth.uid() = user_id);

drop trigger if exists trg_cases_updated_at on public.cases;
create trigger trg_cases_updated_at
  before update on public.cases
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Child tables — access is inherited from the parent case's owner.
-- ---------------------------------------------------------------------------
create or replace function public.owns_case(p_case_id uuid)
returns boolean
language sql
stable
security definer set search_path = public
as $$
  select exists (
    select 1 from public.cases c
    where c.id = p_case_id and c.user_id = auth.uid()
  );
$$;

-- case_events -----------------------------------------------------------------
create table if not exists public.case_events (
  id          uuid primary key default gen_random_uuid(),
  case_id     uuid not null references public.cases (id) on delete cascade,
  event_type  text not null,
  description text,
  created_at  timestamptz not null default now()
);

create index if not exists case_events_case_idx on public.case_events (case_id, created_at);

alter table public.case_events enable row level security;

drop policy if exists "case_events: owner all" on public.case_events;
create policy "case_events: owner all"
  on public.case_events for all
  using (public.owns_case(case_id))
  with check (public.owns_case(case_id));

-- documents -------------------------------------------------------------------
create table if not exists public.documents (
  id            uuid primary key default gen_random_uuid(),
  case_id       uuid not null references public.cases (id) on delete cascade,
  document_type text not null default 'RTI',   -- RTI | RESPONSE | APPEAL | LEGAL_NOTICE
  status        text default 'DRAFT',           -- DRAFT | READY_TO_FILE | FILED | RECEIVED
  title         text,
  content       text,
  language      text default 'english',
  version       text default 'v1',
  quality_score text,
  file_path     text,                           -- path inside the storage bucket
  mime_type     text,
  created_at    timestamptz not null default now()
);

create index if not exists documents_case_idx on public.documents (case_id, created_at);

alter table public.documents enable row level security;

drop policy if exists "documents: owner all" on public.documents;
create policy "documents: owner all"
  on public.documents for all
  using (public.owns_case(case_id))
  with check (public.owns_case(case_id));

-- filings ---------------------------------------------------------------------
create table if not exists public.filings (
  id                     uuid primary key default gen_random_uuid(),
  case_id                uuid not null references public.cases (id) on delete cascade,
  document_id            uuid references public.documents (id) on delete set null,
  filing_date            date not null default current_date,
  filing_method          text default 'ONLINE',  -- ONLINE | POST | IN_PERSON
  reference_number       text,
  acknowledgement_number text,
  notes                  text,
  created_at             timestamptz not null default now()
);

create index if not exists filings_case_idx on public.filings (case_id, created_at);

alter table public.filings enable row level security;

drop policy if exists "filings: owner all" on public.filings;
create policy "filings: owner all"
  on public.filings for all
  using (public.owns_case(case_id))
  with check (public.owns_case(case_id));

-- deadlines -------------------------------------------------------------------
create table if not exists public.deadlines (
  id            uuid primary key default gen_random_uuid(),
  case_id       uuid not null references public.cases (id) on delete cascade,
  filing_id     uuid references public.filings (id) on delete cascade,
  deadline_type text not null default 'RTI_RESPONSE',
  trigger_date  date,
  due_date      date not null,
  status        text not null default 'UPCOMING',  -- UPCOMING | MET | MISSED
  created_at    timestamptz not null default now()
);

create index if not exists deadlines_case_idx on public.deadlines (case_id, due_date);

alter table public.deadlines enable row level security;

drop policy if exists "deadlines: owner all" on public.deadlines;
create policy "deadlines: owner all"
  on public.deadlines for all
  using (public.owns_case(case_id))
  with check (public.owns_case(case_id));

-- response_analyses -----------------------------------------------------------
create table if not exists public.response_analyses (
  id                 uuid primary key default gen_random_uuid(),
  case_id            uuid not null references public.cases (id) on delete cascade,
  document_id        uuid references public.documents (id) on delete set null,
  status             text default 'PENDING',   -- PENDING | ANSWERED | PARTIALLY_ANSWERED | DENIED
  answered           jsonb not null default '[]'::jsonb,
  not_answered       jsonb not null default '[]'::jsonb,
  recommended_action text,
  request_mapping    jsonb not null default '[]'::jsonb,
  created_at         timestamptz not null default now()
);

create index if not exists response_analyses_case_idx on public.response_analyses (case_id, created_at);

alter table public.response_analyses enable row level security;

drop policy if exists "response_analyses: owner all" on public.response_analyses;
create policy "response_analyses: owner all"
  on public.response_analyses for all
  using (public.owns_case(case_id))
  with check (public.owns_case(case_id));

-- appeals ---------------------------------------------------------------------
create table if not exists public.appeals (
  id            uuid primary key default gen_random_uuid(),
  case_id       uuid not null references public.cases (id) on delete cascade,
  appeal_type   text not null default 'FIRST_APPEAL',  -- FIRST_APPEAL | SECOND_APPEAL
  status        text not null default 'DRAFT',          -- DRAFT | CONFIRMED | FILED | RESOLVED
  authority_id  uuid references public.authorities (id) on delete set null,
  document_id   uuid references public.documents (id) on delete set null,
  filed_date    date,
  notes         text,
  created_at    timestamptz not null default now()
);

create index if not exists appeals_case_idx on public.appeals (case_id, created_at);

alter table public.appeals enable row level security;

drop policy if exists "appeals: owner all" on public.appeals;
create policy "appeals: owner all"
  on public.appeals for all
  using (public.owns_case(case_id))
  with check (public.owns_case(case_id));

-- legal_documents -------------------------------------------------------------
create table if not exists public.legal_documents (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  tool       text not null,   -- second_appeal | consumer_complaint | legal_notice | labour_complaint
  draft      text not null,
  created_at timestamptz not null default now()
);

create index if not exists legal_documents_user_idx on public.legal_documents (user_id, created_at desc);

alter table public.legal_documents enable row level security;

drop policy if exists "legal_documents: owner all" on public.legal_documents;
create policy "legal_documents: owner all"
  on public.legal_documents for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- ---------------------------------------------------------------------------
-- Storage bucket for uploaded government responses
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public)
values ('response-files', 'response-files', false)
on conflict (id) do nothing;

drop policy if exists "response-files: owner read"   on storage.objects;
drop policy if exists "response-files: owner write"  on storage.objects;
drop policy if exists "response-files: owner delete" on storage.objects;

-- Path convention used by the app: <user_id>/<case_id>/<file>
create policy "response-files: owner read"
  on storage.objects for select
  using (
    bucket_id = 'response-files'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

create policy "response-files: owner write"
  on storage.objects for insert
  with check (
    bucket_id = 'response-files'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

create policy "response-files: owner delete"
  on storage.objects for delete
  using (
    bucket_id = 'response-files'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

-- ---------------------------------------------------------------------------
-- Done. Next steps:
--   1. Auth → Providers → Email: turn OFF "Confirm email" for quick local demos
--      (or leave it ON and confirm via email before logging in).
--   2. Auth → URL Configuration: add your dev/prod URLs (e.g. http://localhost:5173).
--   3. Copy your Project URL + anon key into .env (VITE_SUPABASE_URL /
--      VITE_SUPABASE_ANON_KEY) and set VITE_BACKEND=supabase.
-- ---------------------------------------------------------------------------
