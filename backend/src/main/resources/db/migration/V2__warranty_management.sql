-- ============================================================
-- AiShop (AI Kinh Bắc) — V2: Warranty & Monthly Sheet Tracking
-- ============================================================

ALTER TABLE orders
    ADD COLUMN IF NOT EXISTS customer_name VARCHAR(255),
    ADD COLUMN IF NOT EXISTS warranty_policy VARCHAR(64),
    ADD COLUMN IF NOT EXISTS warranty_days INTEGER NOT NULL DEFAULT 30,
    ADD COLUMN IF NOT EXISTS warranty_status VARCHAR(32) NOT NULL DEFAULT 'ACTIVE',
    ADD COLUMN IF NOT EXISTS warranty_note TEXT,
    ADD COLUMN IF NOT EXISTS sheet_month VARCHAR(32);

CREATE INDEX IF NOT EXISTS idx_orders_sheet_month
    ON orders (sheet_month, created_at DESC);
