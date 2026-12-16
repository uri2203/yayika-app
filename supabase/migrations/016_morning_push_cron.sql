-- Morning check-in push at 08:00 America/Mexico_City (14:00 UTC).
-- Credentials are read from Supabase Vault (secrets yayika_supabase_url and
-- yayika_service_role_key). Status: APPLIED 2026-12-16.

CREATE OR REPLACE FUNCTION public.yayika_morning_push_job()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, vault
AS $$
BEGIN
  PERFORM net.http_post(
    url := (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'yayika_supabase_url') || '/functions/v1/send-morning-push',
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'yayika_service_role_key'),
      'Content-Type', 'application/json'
    ),
    body := '{}'::jsonb
  );
END;
$$;

SELECT cron.unschedule('send-morning-push');

SELECT cron.schedule(
  'send-morning-push',
  '0 14 * * *',
  $$ SELECT public.yayika_morning_push_job(); $$
);
