-- Audit log is append-only (BP §5.8). UPDATE/DELETE/TRUNCATE are rejected unless the
-- owner-configured retention job opts in for its own transaction with:
--   SET LOCAL scholar_compass.audit_purge = 'on';
-- (DELETE only, for rows older than the retention period.)
CREATE OR REPLACE FUNCTION audit_events_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' AND coalesce(current_setting('scholar_compass.audit_purge', true), 'off') = 'on' THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'audit_events is append-only (% rejected)', TG_OP
    USING ERRCODE = 'insufficient_privilege';
END;
$$;--> statement-breakpoint
CREATE TRIGGER audit_events_no_update
  BEFORE UPDATE OR DELETE ON audit_events
  FOR EACH ROW EXECUTE FUNCTION audit_events_guard();--> statement-breakpoint
CREATE TRIGGER audit_events_no_truncate
  BEFORE TRUNCATE ON audit_events
  FOR EACH STATEMENT EXECUTE FUNCTION audit_events_guard();--> statement-breakpoint
-- The settings singleton row (configuration, not catalog data).
INSERT INTO app_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;
