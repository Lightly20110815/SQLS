-- SQLS playground seed: a small e-commerce dataset.
-- Designed so learners can practise JOIN / GROUP BY / aggregates / subqueries.
-- Safe to run repeatedly: it drops and recreates everything.

DROP TABLE IF EXISTS order_items CASCADE;
DROP TABLE IF EXISTS orders CASCADE;
DROP TABLE IF EXISTS products CASCADE;
DROP TABLE IF EXISTS customers CASCADE;

CREATE TABLE customers (
  id          SERIAL PRIMARY KEY,
  name        TEXT        NOT NULL,
  email       TEXT        UNIQUE NOT NULL,
  city        TEXT,
  age         INTEGER,
  created_at  DATE        NOT NULL DEFAULT CURRENT_DATE
);

CREATE TABLE products (
  id          SERIAL PRIMARY KEY,
  name        TEXT        NOT NULL,
  category    TEXT        NOT NULL,
  price       NUMERIC(10,2) NOT NULL,
  stock       INTEGER     NOT NULL DEFAULT 0
);

CREATE TABLE orders (
  id          SERIAL PRIMARY KEY,
  customer_id INTEGER     NOT NULL REFERENCES customers(id),
  status      TEXT        NOT NULL DEFAULT 'pending',
  ordered_at  DATE        NOT NULL DEFAULT CURRENT_DATE
);

CREATE TABLE order_items (
  id          SERIAL PRIMARY KEY,
  order_id    INTEGER     NOT NULL REFERENCES orders(id),
  product_id  INTEGER     NOT NULL REFERENCES products(id),
  quantity    INTEGER     NOT NULL DEFAULT 1
);

INSERT INTO customers (name, email, city, age) VALUES
  ('Alice Chen',   'alice@example.com',  'Beijing',   29),
  ('Bob Li',       'bob@example.com',    'Shanghai',  34),
  ('Carol Wang',   'carol@example.com',  'Beijing',   41),
  ('David Zhao',   'david@example.com',  'Shenzhen',  23),
  ('Eve Liu',      'eve@example.com',    'Shanghai',  38),
  ('Frank Sun',    'frank@example.com',  'Guangzhou', 52),
  ('Grace Zhou',   'grace@example.com',  'Beijing',   27);

INSERT INTO products (name, category, price, stock) VALUES
  ('Mechanical Keyboard', 'Electronics', 399.00, 120),
  ('Wireless Mouse',      'Electronics', 129.00, 300),
  ('USB-C Hub',           'Electronics', 199.00,  80),
  ('Standing Desk',       'Furniture',  1299.00,  25),
  ('Ergonomic Chair',     'Furniture',   899.00,  40),
  ('Notebook',            'Stationery',   19.90, 500),
  ('Gel Pen Set',         'Stationery',   29.90, 450),
  ('4K Monitor',          'Electronics', 1899.00, 60);

INSERT INTO orders (customer_id, status, ordered_at) VALUES
  (1, 'paid',      '2026-05-01'),
  (1, 'paid',      '2026-05-20'),
  (2, 'pending',   '2026-06-02'),
  (3, 'paid',      '2026-06-05'),
  (4, 'cancelled', '2026-06-07'),
  (5, 'paid',      '2026-06-10'),
  (7, 'paid',      '2026-06-15');

INSERT INTO order_items (order_id, product_id, quantity) VALUES
  (1, 1, 1),
  (1, 2, 2),
  (2, 8, 1),
  (2, 3, 1),
  (3, 4, 1),
  (4, 5, 2),
  (4, 7, 3),
  (5, 6, 5),
  (6, 1, 1),
  (6, 8, 1),
  (7, 2, 1),
  (7, 6, 10);
