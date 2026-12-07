-- ============================================================
-- AiShop (AI Kinh Bắc) — V5: Structured Notification Metadata
-- ============================================================

ALTER TABLE notifications
    ADD COLUMN IF NOT EXISTS metadata JSONB;
