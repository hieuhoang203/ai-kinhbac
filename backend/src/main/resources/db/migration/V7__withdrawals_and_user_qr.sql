-- ============================================================
-- AiShop (AI Kinh Bắc) — V7: User Bank QR & Withdrawal Requests
-- ============================================================

ALTER TABLE customers
    ADD COLUMN IF NOT EXISTS qr_image_url TEXT,
    ADD COLUMN IF NOT EXISTS bank_note VARCHAR(255);

CREATE TABLE IF NOT EXISTS withdrawal_requests (
    id                  BIGSERIAL PRIMARY KEY,
    request_code        VARCHAR(64) NOT NULL UNIQUE,
    telegram_user_id    BIGINT NOT NULL,
    telegram_username   VARCHAR(128),
    customer_name       VARCHAR(255),
    amount              BIGINT NOT NULL,
    qr_image_url        TEXT NOT NULL,
    bank_note           VARCHAR(255),
    status              VARCHAR(32) NOT NULL DEFAULT 'PENDING',
    admin_note          TEXT,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    processed_at        TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_withdrawals_status_created
    ON withdrawal_requests (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_withdrawals_user_created
    ON withdrawal_requests (telegram_user_id, created_at DESC);
