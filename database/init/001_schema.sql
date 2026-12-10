-- RETINA RICE PostgreSQL Schema (Phase 1 Foundation)
-- Uses transactions, strict constraints, audit logging, and duplicate protection.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Business Settings (configurable address, GSTIN, hours, WhatsApp, CA GST/HSN settings)
CREATE TABLE IF NOT EXISTS business_settings (
    setting_key VARCHAR(100) PRIMARY KEY,
    setting_value TEXT NOT NULL,
    category VARCHAR(50) NOT NULL DEFAULT 'general',
    is_public BOOLEAN NOT NULL DEFAULT TRUE,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Owners / Leadership Directory
CREATE TABLE IF NOT EXISTS owners (
    id SERIAL PRIMARY KEY,
    full_name VARCHAR(150) NOT NULL UNIQUE,
    role_title_en VARCHAR(100) NOT NULL DEFAULT 'Managing Partner',
    role_title_gu VARCHAR(100) NOT NULL DEFAULT 'મેનેજિંગ પાર્ટનર',
    display_order INTEGER NOT NULL DEFAULT 1,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Wholesale Product Catalog (Rice, Wheat, Pulses, Flour)
CREATE TABLE IF NOT EXISTS products (
    id SERIAL PRIMARY KEY,
    slug VARCHAR(120) NOT NULL UNIQUE,
    category VARCHAR(30) NOT NULL CHECK (category IN ('rice', 'wheat', 'pulses', 'flour')),
    name_en VARCHAR(160) NOT NULL,
    name_gu VARCHAR(160) NOT NULL,
    variety VARCHAR(120) NOT NULL,
    grade VARCHAR(120) NOT NULL,
    brand VARCHAR(120) NOT NULL DEFAULT 'RETINA RICE',
    bag_sizes_kg INTEGER[] NOT NULL CHECK (array_length(bag_sizes_kg, 1) > 0),
    description_en TEXT NOT NULL,
    description_gu TEXT NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    sort_order INTEGER NOT NULL DEFAULT 100,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_products_category_active
    ON products (category, is_active, sort_order);

-- 4. Bulk Enquiries (with duplicate submission protection)
CREATE TABLE IF NOT EXISTS bulk_enquiries (
    id BIGSERIAL PRIMARY KEY,
    enquiry_code VARCHAR(32) NOT NULL UNIQUE,
    customer_name VARCHAR(140) NOT NULL,
    business_name VARCHAR(180) DEFAULT '',
    phone VARCHAR(25) NOT NULL,
    email VARCHAR(160) DEFAULT '',
    city VARCHAR(120) NOT NULL,
    product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
    commodity_label VARCHAR(160) NOT NULL,
    grade_requested VARCHAR(120) DEFAULT '',
    bag_size_kg INTEGER CHECK (bag_size_kg IS NULL OR bag_size_kg IN (25, 26, 30, 50)),
    quantity_value NUMERIC(12, 2) NOT NULL CHECK (quantity_value > 0),
    quantity_unit VARCHAR(20) NOT NULL CHECK (quantity_unit IN ('bags', 'kg', 'quintals', 'tons')),
    notes TEXT DEFAULT '',
    preferred_language VARCHAR(10) NOT NULL DEFAULT 'en' CHECK (preferred_language IN ('en', 'gu')),
    status VARCHAR(20) NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'contacted', 'quoted', 'closed')),
    dedup_fingerprint VARCHAR(64) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_bulk_enquiries_dedup
    ON bulk_enquiries (dedup_fingerprint, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_bulk_enquiries_created
    ON bulk_enquiries (created_at DESC);

-- 5. AI Chatbot Interaction Log
CREATE TABLE IF NOT EXISTS chat_logs (
    id BIGSERIAL PRIMARY KEY,
    session_id VARCHAR(80) NOT NULL,
    language VARCHAR(10) NOT NULL DEFAULT 'en',
    user_message TEXT NOT NULL,
    bot_reply TEXT NOT NULL,
    intent VARCHAR(60) NOT NULL DEFAULT 'general',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_chat_logs_session
    ON chat_logs (session_id, created_at DESC);

-- 6. Audit Log (Immutable trail of key actions)
CREATE TABLE IF NOT EXISTS audit_logs (
    id BIGSERIAL PRIMARY KEY,
    actor_type VARCHAR(40) NOT NULL,
    actor_id VARCHAR(80) NOT NULL DEFAULT 'public',
    action VARCHAR(80) NOT NULL,
    entity_type VARCHAR(60) NOT NULL,
    entity_id VARCHAR(80) NOT NULL,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    ip_address VARCHAR(64) DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_entity
    ON audit_logs (entity_type, entity_id, created_at DESC);
