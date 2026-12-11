-- RETINA RICE Phase 3 Schema: Customer/Supplier Ledgers, Credit Limits, Due Dates, Partial Payments, Expenses & Actual Lot-Cost Profit

CREATE SEQUENCE IF NOT EXISTS party_code_seq START WITH 1 INCREMENT BY 1;
CREATE SEQUENCE IF NOT EXISTS payment_code_seq START WITH 1 INCREMENT BY 1;
CREATE SEQUENCE IF NOT EXISTS expense_code_seq START WITH 1 INCREMENT BY 1;

-- 1. Parties (Customers & Suppliers)
CREATE TABLE IF NOT EXISTS parties (
    id SERIAL PRIMARY KEY,
    party_code VARCHAR(32) NOT NULL UNIQUE,
    party_type VARCHAR(20) NOT NULL CHECK (party_type IN ('customer', 'supplier', 'both')),
    name VARCHAR(160) NOT NULL,
    phone VARCHAR(25) NOT NULL DEFAULT '',
    city VARCHAR(120) NOT NULL DEFAULT '',
    gstin VARCHAR(25) NOT NULL DEFAULT '',
    credit_limit NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (credit_limit >= 0),
    default_credit_days INTEGER NOT NULL DEFAULT 0 CHECK (default_credit_days >= 0),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_parties_name_phone
    ON parties (LOWER(name), phone);

-- 2. Extend Invoices with Party link, Due Date, Partial Payment tracking
ALTER TABLE invoices
    ADD COLUMN IF NOT EXISTS party_id INTEGER REFERENCES parties(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS due_date DATE,
    ADD COLUMN IF NOT EXISTS paid_amount NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (paid_amount >= 0),
    ADD COLUMN IF NOT EXISTS payment_status VARCHAR(20) NOT NULL DEFAULT 'unpaid'
        CHECK (payment_status IN ('unpaid', 'partial', 'paid'));

CREATE INDEX IF NOT EXISTS idx_invoices_due_status
    ON invoices (due_date, payment_status)
    WHERE status = 'issued';

-- 3. Extend Invoice Items with Actual Lot Cost snapshot (Profit from actual lot cost, never sales total alone)
ALTER TABLE invoice_items
    ADD COLUMN IF NOT EXISTS unit_cost_per_bag NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (unit_cost_per_bag >= 0),
    ADD COLUMN IF NOT EXISTS cost_amount NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (cost_amount >= 0);

-- 4. Payments (Cash, UPI, Bank — supports partial & FIFO allocation)
CREATE TABLE IF NOT EXISTS payments (
    id BIGSERIAL PRIMARY KEY,
    payment_code VARCHAR(40) NOT NULL UNIQUE,
    direction VARCHAR(20) NOT NULL CHECK (direction IN ('received', 'paid')),
    party_id INTEGER NOT NULL REFERENCES parties(id) ON DELETE RESTRICT,
    invoice_id BIGINT REFERENCES invoices(id) ON DELETE SET NULL,
    payment_mode VARCHAR(20) NOT NULL CHECK (payment_mode IN ('cash', 'upi', 'bank')),
    amount NUMERIC(14, 2) NOT NULL CHECK (amount > 0),
    reference_no VARCHAR(100) NOT NULL DEFAULT '',
    payment_date DATE NOT NULL DEFAULT CURRENT_DATE,
    notes TEXT NOT NULL DEFAULT '',
    idempotency_key VARCHAR(80) UNIQUE,
    created_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_payments_party ON payments (party_id, payment_date DESC);

-- 5. Operating Expenses (Transport, Labour, Broker Commission, Other)
CREATE TABLE IF NOT EXISTS expenses (
    id BIGSERIAL PRIMARY KEY,
    expense_code VARCHAR(40) NOT NULL UNIQUE,
    category VARCHAR(30) NOT NULL CHECK (category IN ('transport', 'labour', 'broker_commission', 'other')),
    description VARCHAR(240) NOT NULL,
    party_name VARCHAR(160) NOT NULL DEFAULT '',
    payment_mode VARCHAR(20) NOT NULL CHECK (payment_mode IN ('cash', 'upi', 'bank')),
    amount NUMERIC(14, 2) NOT NULL CHECK (amount > 0),
    reference_invoice_id BIGINT REFERENCES invoices(id) ON DELETE SET NULL,
    expense_date DATE NOT NULL DEFAULT CURRENT_DATE,
    notes TEXT NOT NULL DEFAULT '',
    idempotency_key VARCHAR(80) UNIQUE,
    created_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_expenses_date ON expenses (expense_date DESC, category);
