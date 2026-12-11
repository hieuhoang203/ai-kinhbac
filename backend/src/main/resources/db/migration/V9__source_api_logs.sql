-- 9. Source API request/response logs (admin debugging)
-- Records every outbound call to supplier APIs (CAT_AI / MATRIX / ALTIVOX)
-- so the shop owner can diagnose source failures without contacting the supplier.
CREATE TABLE IF NOT EXISTS source_api_logs (
    id              BIGSERIAL PRIMARY KEY,
    source_code     VARCHAR(32)  NOT NULL,
    method          VARCHAR(8)   NOT NULL,
    url             TEXT         NOT NULL,
    request_body    TEXT,
    request_headers TEXT,
    response_status INTEGER,
    response_body   TEXT,
    duration_ms     INTEGER,
    attempt         INTEGER      NOT NULL DEFAULT 1,
    order_code      VARCHAR(64),
    error           TEXT,
    created_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_source_api_logs_created
    ON source_api_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_source_api_logs_source
    ON source_api_logs (source_code, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_source_api_logs_order
    ON source_api_logs (order_code);
