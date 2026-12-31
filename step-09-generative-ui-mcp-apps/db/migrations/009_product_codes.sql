-- Product codes for three sample products, to test search by exact code.
-- The old embedding no longer matches the text, so it is cleared: run npm run embed.
UPDATE public.products AS p
SET description = p.description || ' Product code ' || c.code || '.',
	description_embedding = NULL,
	description_embedding_model = NULL
FROM (VALUES
	('Ballpoint Pens', 'BP07'),
	('Stapler', 'ST26'),
	('Label Printer', 'LP58')
) AS c(name, code)
WHERE p.name = c.name AND p.description IS NOT NULL;
