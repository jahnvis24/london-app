-- First test of the "Muse" integration pattern (see docs/ux-reports if any notes exist):
-- Meta's Muse AI agent already has sanctioned access to a user's Instagram saves, and
-- can be instructed in plain English to POST matching saves to an arbitrary API. This
-- gives Curated a receiving endpoint + a per-user key, same shape as Rodeo's flow.
--
-- This migration only proves connectivity (does Muse actually call out, with what
-- shape of payload). It deliberately does NOT yet run anything through Claude/Google
-- enrichment — that's a follow-up once we've confirmed Muse calls the endpoint at all.

create table if not exists public.integration_keys (
  key        text primary key,
  user_id    uuid not null references auth.users(id) on delete cascade,
  provider   text not null default 'muse',
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);
alter table public.integration_keys enable row level security;
-- No client policies: only ever read/written with the service key from api/*.mjs.

create table if not exists public.muse_imports (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  provider    text not null default 'muse',
  raw_text    text,
  source_url  text,
  received_at timestamptz not null default now()
);
alter table public.muse_imports enable row level security;

create policy "users read own integration imports"
  on public.muse_imports for select
  using (auth.uid() = user_id);
