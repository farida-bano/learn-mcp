-- Every business row belongs to one company, set per transaction in app.tenant_id.
-- No company set means current_setting() is null or empty, so nothing matches.
DO $$
DECLARE t regclass;
BEGIN
	FOR t IN
		SELECT c.oid::regclass FROM pg_class c
		JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'org_id' AND NOT a.attisdropped
		WHERE c.relnamespace IN ('public'::regnamespace, 'staging'::regnamespace)
			AND c.relkind IN ('r', 'p')
	LOOP
		EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY', t);
		EXECUTE format('ALTER TABLE %s FORCE ROW LEVEL SECURITY', t);
		-- No TO clause: the policy is for every role.
		EXECUTE format($p$CREATE POLICY tenant_isolation ON %s
			USING (org_id = current_setting('app.tenant_id', true))
			WITH CHECK (org_id = current_setting('app.tenant_id', true))$p$, t);
	END LOOP;
END $$;

-- Row-level security does not apply to TRUNCATE, so neither role keeps the right.
-- CURRENT_USER is the owner running this; it could grant the right back to itself.
REVOKE TRUNCATE ON ALL TABLES IN SCHEMA public, staging FROM PUBLIC, stockroom_app, CURRENT_USER;
