-- Run one block at a time. Every change is rolled back.

-- 1. Update anomaly: one customer, two cities.
SELECT customer_city, count(*) AS rows, min(order_date), max(order_date)
FROM staging.flat_sales
WHERE customer_email = 'ayesha@example.com'
GROUP BY customer_city;

-- Fixing a price on one order leaves every other row with the old one.
BEGIN;
UPDATE staging.flat_sales SET unit_price = '650'
WHERE product_name = 'Stapler'
	AND order_id = (SELECT min(order_id) FROM staging.flat_sales WHERE product_name = 'Stapler');
SELECT unit_price, count(*) AS rows FROM staging.flat_sales
WHERE product_name = 'Stapler' GROUP BY unit_price;
ROLLBACK;

-- 2. Insert anomaly: a new product cannot be added until somebody orders it.
-- This INSERT is meant to fail.
BEGIN;
INSERT INTO staging.flat_sales (product_name, category, unit_price)
VALUES ('Desk Lamp', 'Desk', '2500');
ROLLBACK;

-- 3. Delete anomaly: cancelling one order also erases the product.
BEGIN;
DELETE FROM staging.flat_sales WHERE order_id = 1154;
SELECT count(*) AS rows_that_still_know_the_label_printer
FROM staging.flat_sales WHERE product_name LIKE '%Label Printer%';
ROLLBACK;
