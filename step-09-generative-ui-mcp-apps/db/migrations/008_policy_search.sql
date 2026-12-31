-- Search by meaning: policy passages and product descriptions, with their embeddings.
-- The vectors are filled in later by `npm run embed`.
CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE public.policy_documents (
	org_id      text NOT NULL CHECK (org_id <> ''),
	document_id text NOT NULL CHECK (document_id <> ''),
	title       text NOT NULL CHECK (title <> ''),
	file        text NOT NULL CHECK (file <> ''),
	PRIMARY KEY (org_id, document_id)
);

-- One rule per row. The company and the vector share the row, so a search can
-- filter by company before it compares meanings.
CREATE TABLE public.policy_passages (
	org_id          text    NOT NULL CHECK (org_id <> ''),
	document_id     text    NOT NULL,
	line            integer NOT NULL CHECK (line > 0),
	content         text    NOT NULL CHECK (content <> ''),
	embedding       vector(1024) NOT NULL,
	-- Vectors from different models cannot be compared, so each row names its own.
	embedding_model text    NOT NULL CHECK (embedding_model <> ''),
	PRIMARY KEY (org_id, document_id, line),
	FOREIGN KEY (org_id, document_id)
		REFERENCES public.policy_documents (org_id, document_id) ON DELETE CASCADE
);

-- The same policies as step 6. No TO clause: they are for every role.
ALTER TABLE public.policy_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.policy_documents FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON public.policy_documents
	USING (org_id = current_setting('app.tenant_id', true))
	WITH CHECK (org_id = current_setting('app.tenant_id', true));

ALTER TABLE public.policy_passages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.policy_passages FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON public.policy_passages
	USING (org_id = current_setting('app.tenant_id', true))
	WITH CHECK (org_id = current_setting('app.tenant_id', true));

GRANT SELECT, INSERT, UPDATE, DELETE
	ON public.policy_documents, public.policy_passages TO stockroom_app;
-- Row-level security does not apply to TRUNCATE, so neither role keeps the right.
REVOKE TRUNCATE ON public.policy_documents, public.policy_passages
	FROM PUBLIC, stockroom_app, CURRENT_USER;

-- products already has row-level security and grants, which cover new columns.
ALTER TABLE public.products
	ADD COLUMN description text CHECK (description <> ''),
	ADD COLUMN description_embedding vector(1024),
	ADD COLUMN description_embedding_model text,
	ADD CONSTRAINT description_embedding_has_model
		CHECK ((description_embedding IS NULL) = (description_embedding_model IS NULL));

-- Matched by name, so every company that holds the sample products gets them.
UPDATE public.products AS p
SET description = d.description
FROM (VALUES
	('A4 Paper Ream', 'A pack of plain A4 sheets for everyday printing and photocopying.'),
	('Ballpoint Pens', 'Smooth ink pens for daily writing, signing forms and taking notes.'),
	('Stapler', 'A desk tool that fastens loose sheets of paper together with metal staples.'),
	('Glue Stick', 'A clean solid adhesive for sticking paper and card without spills.'),
	('Box File', 'A sturdy lidded folder for storing and protecting documents on a shelf.'),
	('Whiteboard', 'A wipe-clean wall board for writing plans and diagrams during meetings.'),
	('Marker Set', 'Bold coloured markers for highlighting ideas and writing large on boards.'),
	('Notebook', 'A bound pad of lined pages for keeping meeting notes and to-do lists.'),
	('Calculator', 'A handheld electronic device for adding up bills, totals and percentages.'),
	('Packing Tape', 'Strong sticky tape for sealing cartons and parcels before shipping.'),
	('Label Printer', 'A small machine that prints sticky labels for parcels, shelves and files.')
) AS d(name, description)
WHERE p.name = d.name;
