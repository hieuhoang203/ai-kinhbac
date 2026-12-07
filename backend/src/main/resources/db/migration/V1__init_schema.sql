-- ============================================================
-- AiShop (AI Kinh Bắc) — Initial PostgreSQL Schema
-- ============================================================

-- 1. Cấu hình biên lợi nhuận chung (Admin Pricing Rules)
CREATE TABLE IF NOT EXISTS pricing_settings (
    id              SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    markup_percent  NUMERIC(8, 2) NOT NULL DEFAULT 20,
    markup_fixed    BIGINT NOT NULL DEFAULT 0,
    round_step      BIGINT NOT NULL DEFAULT 1000,
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO pricing_settings (id, markup_percent, markup_fixed, round_step)
VALUES (1, 20, 0, 1000)
ON CONFLICT (id) DO NOTHING;

-- 2. Quản lý sản phẩm & giá bán riêng từng sản phẩm (đồng bộ từ Altivox + Override của Admin)
CREATE TABLE IF NOT EXISTS product_pricing (
    product_id              VARCHAR(128) PRIMARY KEY,
    product_name            TEXT NOT NULL,
    category_id             VARCHAR(128),
    category_name           VARCHAR(255),
    cost_price              BIGINT NOT NULL DEFAULT 0,
    override_price          BIGINT,
    available               INTEGER,
    warranty_policy         VARCHAR(64),
    delivery_mode           VARCHAR(64),
    is_upgrade_account      BOOLEAN NOT NULL DEFAULT FALSE,
    requires_customer_email BOOLEAN NOT NULL DEFAULT FALSE,
    last_synced_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_product_pricing_category
    ON product_pricing (category_name);

-- 3. Quản lý khách hàng Telegram
CREATE TABLE IF NOT EXISTS customers (
    telegram_user_id    BIGINT PRIMARY KEY,
    telegram_username   VARCHAR(128),
    full_name           VARCHAR(255),
    total_orders        INTEGER NOT NULL DEFAULT 0,
    total_spent         BIGINT NOT NULL DEFAULT 0,
    first_seen_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_seen_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. Lịch sử đơn hàng (liên kết payOS + Altivox + lợi nhuận thực nhận)
CREATE TABLE IF NOT EXISTS orders (
    id                  BIGSERIAL PRIMARY KEY,
    order_code          VARCHAR(64) NOT NULL UNIQUE,
    payos_order_code    BIGINT UNIQUE,
    source_order_code   VARCHAR(128),
    telegram_user_id    BIGINT,
    telegram_username   VARCHAR(128),
    product_id          VARCHAR(128) NOT NULL,
    product_name        TEXT NOT NULL,
    quantity            INTEGER NOT NULL DEFAULT 1,
    cost_unit_price     BIGINT NOT NULL DEFAULT 0,
    selling_unit_price  BIGINT NOT NULL DEFAULT 0,
    total_cost          BIGINT NOT NULL DEFAULT 0,
    total_amount        BIGINT NOT NULL DEFAULT 0,
    profit_amount       BIGINT NOT NULL DEFAULT 0,
    customer_email      TEXT,
    payment_status      VARCHAR(32) NOT NULL DEFAULT 'PENDING',
    fulfillment_status  VARCHAR(32) NOT NULL DEFAULT 'PENDING',
    delivered_text      TEXT,
    error_message       TEXT,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    paid_at             TIMESTAMPTZ,
    fulfilled_at        TIMESTAMPTZ,
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_orders_telegram_user
    ON orders (telegram_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_payment_status
    ON orders (payment_status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_source_code
    ON orders (source_order_code);

-- 5. Lịch sử giao dịch thanh toán payOS & Webhook log
CREATE TABLE IF NOT EXISTS payment_transactions (
    id                  BIGSERIAL PRIMARY KEY,
    payos_order_code    BIGINT NOT NULL UNIQUE,
    payment_link_id     VARCHAR(128),
    description         VARCHAR(128) NOT NULL,
    amount              BIGINT NOT NULL,
    amount_paid         BIGINT NOT NULL DEFAULT 0,
    status              VARCHAR(32) NOT NULL DEFAULT 'PENDING',
    account_number      VARCHAR(64),
    account_name        VARCHAR(255),
    bin                 VARCHAR(32),
    qr_code             TEXT,
    checkout_url        TEXT,
    webhook_payload     JSONB,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_payment_tx_status
    ON payment_transactions (status, created_at DESC);
