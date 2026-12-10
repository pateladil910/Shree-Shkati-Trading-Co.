-- RETINA RICE Phase 2 Schema: Users/Roles, GST/HSN Settings, Stock Lots, Stock Transactions, and Invoices

CREATE SEQUENCE IF NOT EXISTS invoice_number_seq START WITH 1 INCREMENT BY 1;
CREATE SEQUENCE IF NOT EXISTS stock_tx_seq START WITH 1 INCREMENT BY 1;

-- 1. Users & Role-Based Access Control (3 Owners + Staff)
CREATE TABLE IF NOT EXISTS users (
    id SERIAL PRIMARY KEY,
    username VARCHAR(80) NOT NULL UNIQUE,
    full_name VARCHAR(150) NOT NULL,
    role VARCHAR(30) NOT NULL CHECK (role IN ('owner', 'manager', 'billing_staff', 'storekeeper')),
    password_hash TEXT NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    must_change_password BOOLEAN NOT NULL DEFAULT TRUE,
    last_login_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. CA-Confirmed GST & HSN Settings (Depends on packing)
CREATE TABLE IF NOT EXISTS gst_tax_settings (
    id SERIAL PRIMARY KEY,
    setting_code VARCHAR(60) NOT NULL UNIQUE,
    category VARCHAR(30) NOT NULL CHECK (category IN ('rice', 'wheat', 'pulses', 'flour')),
    label VARCHAR(140) NOT NULL,
    bag_size_kg INTEGER CHECK (bag_size_kg IS NULL OR bag_size_kg IN (25, 26, 30, 50)),
    hsn_code VARCHAR(20) NOT NULL DEFAULT 'Pending CA',
    gst_rate_percent NUMERIC(5, 2) NOT NULL DEFAULT 0.00 CHECK (gst_rate_percent >= 0 AND gst_rate_percent <= 28),
    ca_confirmed BOOLEAN NOT NULL DEFAULT FALSE,
    notes TEXT NOT NULL DEFAULT 'Depends on packing; pending CA confirmation.',
    updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Stock Lots (Variety, Grade, Brand, Bag Size, Lot Number, Rice Mill)
CREATE TABLE IF NOT EXISTS stock_lots (
    id SERIAL PRIMARY KEY,
    product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
    lot_number VARCHAR(80) NOT NULL,
    rice_mill VARCHAR(160) NOT NULL,
    variety VARCHAR(120) NOT NULL,
    grade VARCHAR(120) NOT NULL,
    brand VARCHAR(120) NOT NULL DEFAULT 'RETINA RICE',
    bag_size_kg INTEGER NOT NULL CHECK (bag_size_kg IN (25, 26, 30, 50)),
    bags_on_hand NUMERIC(14, 3) NOT NULL DEFAULT 0 CHECK (bags_on_hand >= 0),
    kg_on_hand NUMERIC(14, 3) GENERATED ALWAYS AS (bags_on_hand * bag_size_kg) STORED,
    unit_cost_per_bag NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (unit_cost_per_bag >= 0),
    gst_setting_id INTEGER REFERENCES gst_tax_settings(id) ON DELETE SET NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (product_id, lot_number, bag_size_kg, rice_mill)
);

CREATE INDEX IF NOT EXISTS idx_stock_lots_active ON stock_lots (is_active, product_id);

-- 4. Invoices (Automatic Sequential Numbers + Totals)
CREATE TABLE IF NOT EXISTS invoices (
    id BIGSERIAL PRIMARY KEY,
    invoice_number VARCHAR(40) NOT NULL UNIQUE,
    invoice_type VARCHAR(20) NOT NULL DEFAULT 'sale'
        CHECK (invoice_type IN ('sale', 'sale_return', 'purchase', 'purchase_return')),
    party_name VARCHAR(160) NOT NULL,
    party_phone VARCHAR(25) NOT NULL DEFAULT '',
    party_gstin VARCHAR(25) NOT NULL DEFAULT '',
    party_city VARCHAR(120) NOT NULL DEFAULT '',
    subtotal NUMERIC(14, 2) NOT NULL DEFAULT 0,
    gst_total NUMERIC(14, 2) NOT NULL DEFAULT 0,
    grand_total NUMERIC(14, 2) NOT NULL DEFAULT 0,
    status VARCHAR(20) NOT NULL DEFAULT 'issued' CHECK (status IN ('issued', 'cancelled')),
    notes TEXT NOT NULL DEFAULT '',
    idempotency_key VARCHAR(80) UNIQUE,
    created_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_invoices_created ON invoices (created_at DESC);

-- 5. Invoice Line Items
CREATE TABLE IF NOT EXISTS invoice_items (
    id BIGSERIAL PRIMARY KEY,
    invoice_id BIGINT NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
    lot_id INTEGER NOT NULL REFERENCES stock_lots(id) ON DELETE RESTRICT,
    description VARCHAR(220) NOT NULL,
    lot_number VARCHAR(80) NOT NULL,
    rice_mill VARCHAR(160) NOT NULL,
    bag_size_kg INTEGER NOT NULL,
    bags NUMERIC(14, 3) NOT NULL CHECK (bags > 0),
    total_kg NUMERIC(14, 3) NOT NULL,
    rate_per_bag NUMERIC(12, 2) NOT NULL CHECK (rate_per_bag >= 0),
    hsn_code VARCHAR(20) NOT NULL,
    gst_rate_percent NUMERIC(5, 2) NOT NULL,
    taxable_amount NUMERIC(14, 2) NOT NULL,
    gst_amount NUMERIC(14, 2) NOT NULL,
    line_total NUMERIC(14, 2) NOT NULL
);

-- 6. Stock Movement Ledger (Purchases, Sales, Returns)
CREATE TABLE IF NOT EXISTS stock_transactions (
    id BIGSERIAL PRIMARY KEY,
    tx_code VARCHAR(40) NOT NULL UNIQUE,
    tx_type VARCHAR(30) NOT NULL CHECK (tx_type IN ('purchase', 'sale', 'purchase_return', 'sale_return')),
    lot_id INTEGER NOT NULL REFERENCES stock_lots(id) ON DELETE RESTRICT,
    party_name VARCHAR(160) NOT NULL,
    party_phone VARCHAR(25) NOT NULL DEFAULT '',
    bags_delta NUMERIC(14, 3) NOT NULL,
    bag_size_kg INTEGER NOT NULL,
    total_kg NUMERIC(14, 3) NOT NULL,
    unit_price_per_bag NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (unit_price_per_bag >= 0),
    reference_invoice_id BIGINT REFERENCES invoices(id) ON DELETE SET NULL,
    notes TEXT NOT NULL DEFAULT '',
    idempotency_key VARCHAR(80) UNIQUE,
    created_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_stock_tx_lot ON stock_transactions (lot_id, created_at DESC);
