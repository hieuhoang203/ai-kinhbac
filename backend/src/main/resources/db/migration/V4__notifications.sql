-- ============================================================
-- AiShop (AI Kinh Bắc) — V4: Notifications & Per-User Read State
-- ============================================================

CREATE TABLE IF NOT EXISTS notifications (
    id          BIGSERIAL PRIMARY KEY,
    title       VARCHAR(255) NOT NULL,
    body        TEXT NOT NULL,
    type        VARCHAR(32) NOT NULL DEFAULT 'ADMIN',
    is_active   BOOLEAN NOT NULL DEFAULT TRUE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notifications_active_created
    ON notifications (is_active, created_at DESC);

CREATE TABLE IF NOT EXISTS notification_reads (
    notification_id     BIGINT NOT NULL REFERENCES notifications(id) ON DELETE CASCADE,
    telegram_user_id    BIGINT NOT NULL,
    read_at             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (notification_id, telegram_user_id)
);
