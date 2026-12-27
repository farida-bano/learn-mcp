-- The role the Worker connects as. It reads and writes business rows, but owns
-- nothing, so it cannot change the schema or the policies.
-- No password here: set one per Neon branch by hand.
CREATE ROLE stockroom_app WITH LOGIN NOBYPASSRLS NOCREATEDB NOCREATEROLE;

GRANT USAGE ON SCHEMA public, staging TO stockroom_app;
GRANT SELECT, INSERT, UPDATE, DELETE
	ON public.customers, public.categories, public.products, public.orders,
		public.order_items, staging.flat_sales
	TO stockroom_app;
