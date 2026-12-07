-- ============================================================
-- AiShop (AI Kinh Bắc) — V3: Warranty Claims & Referral System
-- ============================================================

-- 1. Mở rộng bảng customers cho hệ thống giới thiệu bạn bè & ví thưởng
ALTER TABLE customers
    ADD COLUMN IF NOT EXISTS referred_by BIGINT,
    ADD COLUMN IF NOT EXISTS referral_count INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS reward_balance BIGINT NOT NULL DEFAULT 0;

-- 2. Mở rộng bảng orders lưu giảm giá & người giới thiệu
ALTER TABLE orders
    ADD COLUMN IF NOT EXISTS discount_amount BIGINT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS referrer_id BIGINT,
    ADD COLUMN IF NOT EXISTS referral_rewarded BOOLEAN NOT NULL DEFAULT FALSE;

-- 3. Bảng yêu cầu bảo hành 1 chạm từ khách hàng
CREATE TABLE IF NOT EXISTS warranty_claims (
    id                  BIGSERIAL PRIMARY KEY,
    order_id            BIGINT REFERENCES orders(id) ON DELETE CASCADE,
    order_code          VARCHAR(64) NOT NULL,
    telegram_user_id    BIGINT,
    telegram_username   VARCHAR(128),
    customer_name       VARCHAR(255),
    product_name        TEXT,
    reason              TEXT NOT NULL,
    status              VARCHAR(32) NOT NULL DEFAULT 'OPEN',
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    resolved_at         TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_warranty_claims_status
    ON warranty_claims (status, created_at DESC);
