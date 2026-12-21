-- Monthly counter for paid third-party API calls (first user: Street View photos, free up to
-- 10,000 requests a month). Server-side only: RLS on, no policies, function not callable by clients.
-- Applied to production via the Supabase MCP on 2026-12-21.

-- (an earlier attempt created this overload by mistake; harmless if absent)
drop function if exists public.bump_api_usage(text, text, integer);

create table if not exists public.service_usage (
  service text not null,
  period  text not null,          -- 'YYYY-MM'
  count   integer not null default 0,
  primary key (service, period)
);
alter table public.service_usage enable row level security;

-- Atomically add 1 unless the month is already at the limit. Returns true if the call may go ahead.
create or replace function public.bump_service_usage(p_service text, p_period text, p_limit integer)
returns boolean
language plpgsql
as $$
declare v integer;
begin
  insert into public.service_usage (service, period, count) values (p_service, p_period, 1)
  on conflict (service, period) do update set count = public.service_usage.count + 1
    where public.service_usage.count < p_limit
  returning count into v;
  return v is not null;
end;
$$;
revoke all on function public.bump_service_usage(text, text, integer) from public, anon, authenticated;
