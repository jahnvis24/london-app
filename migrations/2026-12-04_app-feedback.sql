-- Tester feedback from the in-app Feedback button (plan screen first).
-- Anyone signed in can send feedback and read their own; admins read everything.
create table if not exists app_feedback (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  screen text not null default 'plan',
  plan_id text,
  plan_title text,
  plan_snapshot jsonb,
  message text not null check (char_length(message) between 1 and 4000),
  platform text,
  status text not null default 'new' check (status in ('new', 'seen', 'done')),
  created_at timestamptz not null default now()
);
create index if not exists app_feedback_created_idx on app_feedback (created_at desc);

alter table app_feedback enable row level security;

drop policy if exists "feedback insert own" on app_feedback;
create policy "feedback insert own" on app_feedback for insert to authenticated
  with check (user_id = auth.uid());

drop policy if exists "feedback read own or admin" on app_feedback;
create policy "feedback read own or admin" on app_feedback for select to authenticated
  using (user_id = auth.uid() or exists (select 1 from profiles p where p.id = auth.uid() and p.is_admin));

drop policy if exists "feedback admin update" on app_feedback;
create policy "feedback admin update" on app_feedback for update to authenticated
  using (exists (select 1 from profiles p where p.id = auth.uid() and p.is_admin));
