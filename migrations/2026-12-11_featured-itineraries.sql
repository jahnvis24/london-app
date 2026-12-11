-- Featured itineraries on Discover (shown beside Guides). Run in the Supabase SQL editor.
-- A plan is featured by setting featured_at on its shared_plans row. Nothing else changes:
-- shared_plans stays readable by anyone, as before, and the app only lists featured rows.
alter table shared_plans
  add column if not exists featured_at timestamptz,
  add column if not exists featured_sort int default 0;
create index if not exists shared_plans_featured_idx on shared_plans (featured_at) where featured_at is not null;
comment on column shared_plans.featured_at is 'Set by hand to show this plan in Discover. Null = link-only.';
