-- Readers now send a heartbeat every 3 minutes instead of every 30 seconds (fewer server calls),
-- so "live" means seen in the last 4 minutes. Also a cleanup function for rows that only grow
-- (presence, job history, rate-limit windows), called daily by Supabase Cron (see supabase/cron.sql).

create or replace function public.live_readers()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with live as (
    select article_id from public.reader_presence where last_seen > now() - interval '240 seconds'
  )
  select case when public.is_staff() then jsonb_build_object(
    'total', (select count(*) from live),
    'articles', coalesce((
      select jsonb_agg(jsonb_build_object('article_id', article_id, 'readers', n) order by n desc)
      from (select article_id, count(*) as n from live where article_id is not null group by article_id order by n desc limit 20) t
    ), '[]'::jsonb)
  ) end;
$$;

create or replace function public.prune_operational_data()
returns void
language sql
security definer
set search_path = public
as $$
  delete from public.reader_presence where last_seen < now() - interval '1 day';
  delete from public.rate_limits where window_start < now() - interval '1 day';
  delete from public.oauth_states where expires_at < now();
  delete from public.job_runs where started_at < now() - interval '30 days';
$$;
revoke all on function public.prune_operational_data() from public, anon, authenticated;
grant execute on function public.prune_operational_data() to service_role;
