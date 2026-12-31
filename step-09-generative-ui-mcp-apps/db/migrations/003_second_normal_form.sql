-- 2NF: no column depends on only part of the key (org_id, order_id, line_no).
-- The date and customer depend on the order alone, so they move to orders.
CREATE TABLE public.orders (
	org_id         text    NOT NULL,
	order_id       integer NOT NULL,
	order_date     date    NOT NULL,
	customer_name  text    NOT NULL,
	customer_email text    NOT NULL,
	customer_city  text    NOT NULL,
	PRIMARY KEY (org_id, order_id)
);

CREATE TABLE public.order_items (
	org_id       text          NOT NULL,
	order_id     integer       NOT NULL,
	line_no      integer       NOT NULL CHECK (line_no > 0),
	product_name text          NOT NULL,
	category     text          NOT NULL,
	unit_price   numeric(12,2) NOT NULL CHECK (unit_price > 0),
	quantity     integer       NOT NULL CHECK (quantity > 0),
	PRIMARY KEY (org_id, order_id, line_no),
	FOREIGN KEY (org_id, order_id) REFERENCES public.orders (org_id, order_id)
);

INSERT INTO public.orders
SELECT DISTINCT org_id, order_id, order_date, customer_name, customer_email, customer_city
FROM staging.sales_1nf;

INSERT INTO public.order_items
SELECT org_id, order_id, line_no, product_name, category, unit_price, quantity
FROM staging.sales_1nf;

-- Only a stepping stone; the original spreadsheet stays for comparison.
DROP TABLE staging.sales_1nf;
