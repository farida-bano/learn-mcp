-- One row per company. No row means the defaults the server shows.
CREATE TABLE public.company_settings (
	org_id text PRIMARY KEY,
	currency text NOT NULL DEFAULT 'PKR' CHECK (currency ~ '^[A-Z]{3}$'),
	fiscal_year_start integer NOT NULL DEFAULT 7 CHECK (fiscal_year_start BETWEEN 1 AND 12),
	sales_threshold numeric(14, 2) NOT NULL DEFAULT 0 CHECK (sales_threshold >= 0),
	updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.company_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.company_settings FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON public.company_settings
	USING (org_id = current_setting('app.tenant_id', true))
	WITH CHECK (org_id = current_setting('app.tenant_id', true));

GRANT SELECT, INSERT, UPDATE, DELETE ON public.company_settings TO stockroom_app;
REVOKE TRUNCATE ON public.company_settings FROM PUBLIC, stockroom_app, CURRENT_USER;
