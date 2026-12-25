-- The messy spreadsheet, kept as it arrived: one row per order line, with the
-- customer and product details repeated on every row.
CREATE SCHEMA staging;

CREATE TABLE staging.flat_sales (
	order_id       integer NOT NULL,
	order_date     date    NOT NULL,
	customer_name  text    NOT NULL,
	customer_email text    NOT NULL,
	customer_city  text    NOT NULL,
	-- Text on purpose: a few cells hold several values, such as 'Stapler, Glue Stick'.
	product_name   text    NOT NULL,
	category       text    NOT NULL,
	unit_price     text    NOT NULL, -- in PKR
	quantity       text    NOT NULL
);

-- 150 ordinary orders from January to December 2026, one to three lines each.
-- Calculated, not random, so every database gets the same rows.
WITH customers(i, name, email, city) AS (VALUES
	(0,  'Ayesha Khan',    'ayesha@example.com',  'Lahore'),
	(1,  'Bilal Ahmed',    'bilal@example.com',   'Karachi'),
	(2,  'Sana Malik',     'sana@example.com',    'Islamabad'),
	(3,  'Usman Tariq',    'usman@example.com',   'Faisalabad'),
	(4,  'Hira Siddiqui',  'hira@example.com',    'Karachi'),
	(5,  'Imran Qureshi',  'imran@example.com',   'Multan'),
	(6,  'Nadia Hussain',  'nadia@example.com',   'Hyderabad'),
	(7,  'Faisal Shaikh',  'faisal@example.com',  'Karachi'),
	(8,  'Maryam Iqbal',   'maryam@example.com',  'Peshawar'),
	(9,  'Kamran Ali',     'kamran@example.com',  'Quetta'),
	(10, 'Zainab Raza',    'zainab@example.com',  'Lahore'),
	(11, 'Tariq Mehmood',  'tariq@example.com',   'Sialkot')
), products(i, name, category, price) AS (VALUES
	(0, 'A4 Paper Ream',  'Paper',      1450),
	(1, 'Ballpoint Pens', 'Writing',     350),
	(2, 'Stapler',        'Desk',        600),
	(3, 'Glue Stick',     'Adhesives',   120),
	(4, 'Box File',       'Filing',      280),
	(5, 'Whiteboard',     'Boards',     3200),
	(6, 'Marker Set',     'Writing',     450),
	(7, 'Notebook',       'Paper',       220),
	(8, 'Calculator',     'Electronics',1800),
	(9, 'Packing Tape',   'Adhesives',   180)
)
INSERT INTO staging.flat_sales
SELECT 1000 + n,
	date '2026-01-01' + (n - 1) * 353 / 149,
	c.name,
	c.email,
	-- Ayesha moved in July; the older rows were never updated.
	CASE WHEN c.name = 'Ayesha Khan' AND date '2026-01-01' + (n - 1) * 353 / 149 >= date '2026-07-01'
		THEN 'Islamabad' ELSE c.city END,
	p.name,
	p.category,
	p.price::text,
	(1 + (n * line) % 5)::text
FROM generate_series(1, 150) AS n
CROSS JOIN LATERAL generate_series(1, 1 + n % 3) AS line
JOIN customers c ON c.i = (n * 5) % 12
JOIN products p ON p.i = (n + line * 3) % 10;

-- Rows with several products in one cell, and one product that was sold only once.
INSERT INTO staging.flat_sales VALUES
	(1151, '2026-03-14', 'Bilal Ahmed', 'bilal@example.com', 'Karachi',
		'Stapler, Glue Stick', 'Desk, Adhesives', '600, 120', '1, 4'),
	(1152, '2026-06-02', 'Sana Malik', 'sana@example.com', 'Islamabad',
		'A4 Paper Ream, Box File, Marker Set', 'Paper, Filing, Writing', '1450, 280, 450', '5, 10, 2'),
	(1153, '2026-09-21', 'Hira Siddiqui', 'hira@example.com', 'Karachi',
		'Notebook, Ballpoint Pens', 'Paper, Writing', '220, 350', '12, 3'),
	(1154, '2026-11-05', 'Kamran Ali', 'kamran@example.com', 'Quetta',
		'Label Printer', 'Electronics', '14500', '1');
