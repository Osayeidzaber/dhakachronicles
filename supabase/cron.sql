-- =============================================================================
-- Supabase Cron setup. Run ONCE in the Supabase SQL editor AFTER deploying the
-- site (it needs your public site URL and the CRON_SECRET from your env vars).
-- Not a migration because it contains deployment-specific values.
-- =============================================================================

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- 1. Store secrets in Vault (replace the placeholders; never commit real values).
select vault.create_secret('https://YOUR-SITE.example.com', 'app_url');
select vault.create_secret('REPLACE_WITH_CRON_SECRET', 'cron_secret');

-- 2. Publish scheduled articles. Checked every minute inside the database (free), but the
--    site is only called when a story is actually due, so it costs no hosting quota otherwise.
select cron.schedule('publish-scheduled-articles', '* * * * *', $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'app_url') || '/api/cron/publish',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')
    ),
    body := '{}'::jsonb
  )
  where exists (select 1 from public.articles where status = 'scheduled' and scheduled_at <= now());
$$);

-- 3. Instagram sync every 30 minutes, only while an account is connected.
select cron.schedule('instagram-sync', '*/30 * * * *', $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'app_url') || '/api/cron/instagram-sync',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')
    ),
    body := '{}'::jsonb
  )
  where exists (select 1 from public.instagram_accounts where status = 'connected');
$$);

-- 4. Housekeeping, daily: stale presence, rate-limit windows, OAuth states, job history > 30 days.
select cron.schedule('cleanup', '15 3 * * *', $$ select public.prune_operational_data(); $$);

-- Inspect: select * from cron.job;  select * from cron.job_run_details order by start_time desc limit 20;
