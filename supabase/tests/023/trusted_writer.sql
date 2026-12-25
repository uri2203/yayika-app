CREATE OR REPLACE FUNCTION public.yayika_is_trusted_writer()
RETURNS boolean
LANGUAGE plpgsql
STABLE
AS $$
DECLARE
  jwt_role text := coalesce(
    nullif(current_setting('request.jwt.claim.role', true), ''),
    nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role'
  );
BEGIN
  RETURN jwt_role IS NULL
      OR jwt_role = 'service_role'
      OR coalesce(current_setting('yayika.trusted', true), '') = 'on';
END;
$$;
