-- ============================================================
-- AiShop (AI Kinh Bắc) — V6: Custom Product Images
-- ============================================================

ALTER TABLE product_pricing
    ADD COLUMN IF NOT EXISTS image_url TEXT;
