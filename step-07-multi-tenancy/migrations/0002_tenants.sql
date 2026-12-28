-- Which database each company uses. No row means the shared tier.
-- Holds a binding name, never a connection string.
create table "tenants" (
	"org_id" text not null primary key references "organization" ("id") on delete cascade,
	"tier" text not null default 'shared' check ("tier" in ('shared', 'enterprise')),
	"database_binding" text,
	check (("tier" = 'shared' and "database_binding" is null)
		or ("tier" = 'enterprise' and "database_binding" is not null))
);
