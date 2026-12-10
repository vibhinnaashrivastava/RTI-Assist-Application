-- ===========================================================================
-- RTIAssist — AI usage log + per-user rate limiting
-- ---------------------------------------------------------------------------
-- Run this once in the Supabase SQL editor (Dashboard -> SQL -> New query),
-- AFTER supabase/schema.sql. The ai-rti Edge Function writes here with the
-- service-role key; citizens may read only their own rows (future usage UI).
-- ===========================================================================

create table if not exists public.ai_requests (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid references auth.users (id) on delete cascade,
  case_id     uuid references public.cases (id) on delete set null,
  feature     text not null check (feature in ('extract', 'recommend', 'draft', 'analyze')),
  provider    text not null,
  model       text,
  tokens_in   int,
  tokens_out  int,
  input_chars int,
  latency_ms  int,
  status      text not null check (status in ('OK', 'ERROR')),
  error       text,
  created_at  timestamptz not null default now()
);

create index if not exists ai_requests_user_time_idx
  on public.ai_requests (user_id, created_at desc);

create index if not exists ai_requests_case_idx
  on public.ai_requests (case_id);

alter table public.ai_requests enable row level security;

drop policy if exists "ai_requests: read own" on public.ai_requests;
create policy "ai_requests: read own"
  on public.ai_requests for select
  using (auth.uid() = user_id);

-- No insert/update/delete policy for citizens: only the Edge Function's
-- service-role client can write, and it bypasses RLS.
