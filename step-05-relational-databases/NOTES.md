# Step 5 notes: from one spreadsheet to five tables

## The starting point

`staging.flat_sales` (migration `001`) has one row per order line and repeats the customer and product details on every row. That causes three anomalies (queries in `db/queries/anomalies.sql`):

- **Update:** one customer shows two cities, because only newer rows were changed.
- **Insert:** a new product cannot be recorded until somebody orders it.
- **Delete:** removing the only order for a product also removes its category and price.

## 1NF (`002_first_normal_form.sql`)

**Rule:** every cell holds one value, and every row has a key.

**Broken by:** `product_name`, `category`, `unit_price` and `quantity`, which hold lists such as `Stapler, Glue Stick`.

**Fix:** one row per product, keyed by `(org_id, order_id, line_no)`. The migration also adds `org_id` to the spreadsheet (the sample belongs to company `demo`).

## 2NF (`003_second_normal_form.sql`)

**Rule:** 1NF, and no non-key column depends on only part of a composite key.

**Broken by:** `order_date`, `customer_name`, `customer_email` and `customer_city`. They depend on `(org_id, order_id)`, not on `line_no`.

**Fix:** move them to `orders`. The lines stay in `order_items`.

## 3NF (`004_third_normal_form.sql`)

**Rule:** 2NF, and no non-key column depends on another non-key column.

**Broken by:** `orders.customer_name` and `customer_city` (decided by `customer_email`), and `order_items.category` (decided by `product_name`).

**Fix:** `customers`, `categories` and `products` each get their own table. Where old and new rows disagreed, the latest order won.

## Why `order_items.unit_price` is a copy

`products.unit_price` is today's list price. `order_items.unit_price` is what was charged on the day of the order. They are two different facts. If old orders looked up the current price, every price change would rewrite past revenue.

## Why the company is in every key

Each key starts with `org_id`, and each foreign key includes it (book lesson 19.7). An order in one company therefore cannot point at another company's customer: the database rejects it. Queries must still filter by `org_id` to keep reads separate.

## Why the old spreadsheet gave a customer two cities

The city was written on every order line. When Ayesha moved from Lahore to Islamabad, new rows got the new city and old rows kept the old one. Now the city is stored once, in `customers`, so there is only one value to change. The old value is not kept as history.

## Entity relationship diagram

```mermaid
erDiagram
    customers ||--o{ orders : places
    orders ||--o{ order_items : contains
    products ||--o{ order_items : "sold as"
    categories ||--o{ products : groups

    customers {
        text org_id PK
        int customer_id PK
        text name
        text email UK "unique per company"
        text city
    }
    categories {
        text org_id PK
        int category_id PK
        text name UK "unique per company"
    }
    products {
        text org_id PK, FK
        int product_id PK
        int category_id FK
        text name UK "unique per company"
        numeric unit_price
    }
    orders {
        text org_id PK, FK
        int order_id PK
        int customer_id FK
        date order_date
    }
    order_items {
        text org_id PK, FK
        int order_id PK, FK
        int line_no PK
        int product_id FK
        numeric unit_price
        int quantity
    }
```

## Loading your own company

The migrations load the sample into company `demo`. `npm run seed -- <your-company-id>` copies it into your company. It does nothing if that company already has customers.
