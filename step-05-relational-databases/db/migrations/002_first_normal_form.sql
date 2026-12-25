-- 1NF: every cell holds one value, and every row has a key.

-- The spreadsheet now belongs to the demo company, so reads can filter by company.
ALTER TABLE staging.flat_sales ADD COLUMN org_id text NOT NULL DEFAULT 'demo';
ALTER TABLE staging.flat_sales ALTER COLUMN org_id DROP DEFAULT;

CREATE TABLE staging.sales_1nf (
	org_id         text          NOT NULL,
	order_id       integer       NOT NULL,
	line_no        integer       NOT NULL,
	order_date     date          NOT NULL,
	customer_name  text          NOT NULL,
	customer_email text          NOT NULL,
	customer_city  text          NOT NULL,
	product_name   text          NOT NULL,
	category       text          NOT NULL,
	unit_price     numeric(12,2) NOT NULL,
	quantity       integer       NOT NULL,
	PRIMARY KEY (org_id, order_id, line_no)
);

-- Split 'Stapler, Glue Stick' and its matching cells into one row per product.
INSERT INTO staging.sales_1nf
SELECT f.org_id, f.order_id,
	row_number() OVER (PARTITION BY f.org_id, f.order_id ORDER BY item.product_name),
	f.order_date, f.customer_name, f.customer_email, f.customer_city,
	item.product_name, item.category, item.unit_price::numeric, item.quantity::integer
FROM staging.flat_sales f
CROSS JOIN LATERAL unnest(
	string_to_array(f.product_name, ', '),
	string_to_array(f.category, ', '),
	string_to_array(f.unit_price, ', '),
	string_to_array(f.quantity, ', ')
) AS item(product_name, category, unit_price, quantity);
