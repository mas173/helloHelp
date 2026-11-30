-- Ensure Supabase Data API `service_role` (used by SUPABASE_SERVICE_KEY /
-- SUPABASE_SECRET_KEY) has table & sequence privileges when migrations are
-- applied via the SQL Editor. Without explicit GRANTs, Postgres returns:
--   42501: permission denied for table calls

GRANT USAGE ON SCHEMA public TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO service_role;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO service_role;

ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO service_role;

-- Public read for schemes only (matches public_read_schemes RLS policy)
GRANT SELECT ON TABLE public.schemes TO anon;
