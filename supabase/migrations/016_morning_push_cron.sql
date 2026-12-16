-- Morning check-in push at 08:00 America/Mexico_City (14:00 UTC).
-- Requires app.settings.supabase_url and app.settings.supabase_service_role_key.
-- Status: NOT APPLIED (PAT expirado en el entorno actual).

SELECT cron.schedule(
  'send-morning-push',
  '0 14 * * *',
  $$
  SELECT net.http_post(
    url := current_setting('app.settings.supabase_url') || '/functions/v1/send-morning-push',
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || current_setting('app.settings.supabase_service_role_key'),
      'Content-Type', 'application/json'
    ),
    body := '{}'::jsonb
  );
  $$
);
