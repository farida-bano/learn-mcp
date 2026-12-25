// The ten questions. All SQL is fixed here; the only parameter is the company ($1),
// which comes from the signed token. The model can only pick a name.

// Both designs are turned into the same "lines" shape, so each question is written once.
export const sources = {
	normalized: `
		SELECT o.order_id, o.order_date, cu.name AS customer, cu.email, cu.city,
			p.name AS product, ca.name AS category, i.unit_price, i.quantity
		FROM public.orders o
		JOIN public.order_items i ON i.org_id = o.org_id AND i.order_id = o.order_id
		JOIN public.customers cu ON cu.org_id = o.org_id AND cu.customer_id = o.customer_id
		JOIN public.products p ON p.org_id = i.org_id AND p.product_id = i.product_id
		JOIN public.categories ca ON ca.org_id = p.org_id AND ca.category_id = p.category_id
		WHERE o.org_id = $1`,
	// The spreadsheet's multi-value cells are split so that totals can be compared.
	flat: `
		SELECT f.order_id, f.order_date, f.customer_name AS customer, f.customer_email AS email,
			f.customer_city AS city, item.product, item.category,
			item.unit_price::numeric AS unit_price, item.quantity::integer AS quantity
		FROM staging.flat_sales f
		CROSS JOIN LATERAL unnest(
			string_to_array(f.product_name, ', '), string_to_array(f.category, ', '),
			string_to_array(f.unit_price, ', '), string_to_array(f.quantity, ', ')
		) AS item(product, category, unit_price, quantity)
		WHERE f.org_id = $1`,
};

const revenue = "round(sum(unit_price * quantity), 2)::float8 AS revenue";
const orders = "count(DISTINCT order_id)::int AS orders";

export const questions = {
	monthly_revenue: `SELECT to_char(order_date, 'YYYY-MM') AS month, ${revenue}
		FROM lines GROUP BY 1 ORDER BY 1 LIMIT 120`,
	top_products: `SELECT product, ${revenue}, sum(quantity)::int AS units
		FROM lines GROUP BY product ORDER BY 2 DESC, 1 LIMIT 10`,
	best_customers: `SELECT customer, email, city, ${revenue}
		FROM lines GROUP BY customer, email, city ORDER BY 4 DESC, 2, 3 LIMIT 10`,
	revenue_by_category: `SELECT category, ${revenue}
		FROM lines GROUP BY category ORDER BY 2 DESC, 1 LIMIT 100`,
	revenue_by_city: `SELECT city, ${revenue}
		FROM lines GROUP BY city ORDER BY 2 DESC, 1 LIMIT 100`,
	average_order_value: `SELECT round(avg(total), 2)::float8 AS average_order_value,
			count(*)::int AS orders
		FROM (SELECT sum(unit_price * quantity) AS total FROM lines GROUP BY order_id) t`,
	orders_per_month: `SELECT to_char(order_date, 'YYYY-MM') AS month, ${orders}
		FROM lines GROUP BY 1 ORDER BY 1 LIMIT 120`,
	largest_orders: `SELECT order_id, to_char(order_date, 'YYYY-MM-DD') AS date, customer, ${revenue}
		FROM lines GROUP BY order_id, order_date, customer ORDER BY 4 DESC, 1 LIMIT 10`,
	// No order in the 30 days before the newest order on record.
	inactive_customers: `SELECT email, to_char(max(order_date), 'YYYY-MM-DD') AS last_order
		FROM lines GROUP BY email
		HAVING max(order_date) < (SELECT max(order_date) - 30 FROM lines)
		ORDER BY 2, 1 LIMIT 100`,
	repeat_customers: `SELECT email, ${orders}
		FROM lines GROUP BY email HAVING count(DISTINCT order_id) > 1
		ORDER BY 2 DESC, 1 LIMIT 100`,
};

export type Question = keyof typeof questions;
export type Design = keyof typeof sources;

export const questionNames = Object.keys(questions) as [Question, ...Question[]];

export const sqlFor = (question: Question, design: Design) =>
	`WITH lines AS (${sources[design]}) ${questions[question]}`;
