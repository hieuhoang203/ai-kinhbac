import { dbQuery } from "@/lib/db";

export interface SourceApiLogEntry {
  sourceCode: string;
  method: string;
  url: string;
  requestBody?: string | null;
  requestHeaders?: string | null;
  responseStatus?: number | null;
  responseBody?: string | null;
  durationMs?: number | null;
  attempt?: number;
  orderCode?: string | null;
  error?: string | null;
}

const MAX_BODY_LOG_LEN = 4000;

declare global {
  // eslint-disable-next-line no-var
  var __aishopSourceLogsTableReady: boolean | undefined;
}

function truncate(text: string | null | undefined): string | null {
  if (text == null) return null;
  return text.length > MAX_BODY_LOG_LEN
    ? `${text.slice(0, MAX_BODY_LOG_LEN)}…[truncated ${text.length} chars]`
    : text;
}

/**
 * Ensures `source_api_logs` exists even if Flyway V9 has not been manually applied
 * on the production PostgreSQL database yet.
 */
export async function ensureSourceApiLogsTable(): Promise<void> {
  if (globalThis.__aishopSourceLogsTableReady) return;
  try {
    await dbQuery(`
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
    `);
    globalThis.__aishopSourceLogsTableReady = true;
  } catch (err) {
    console.warn("ensureSourceApiLogsTable warning:", err instanceof Error ? err.message : err);
  }
}

/**
 * Persists an audit log for every outbound supplier API call.
 * Returns a Promise so callers on Vercel Serverless can `await` it before returning
 * (preventing the runtime from terminating un-awaited DB writes). Never throws.
 */
export async function logSourceApiCall(entry: SourceApiLogEntry): Promise<void> {
  try {
    await ensureSourceApiLogsTable();
    await dbQuery(
      `INSERT INTO source_api_logs
         (source_code, method, url, request_body, request_headers,
          response_status, response_body, duration_ms, attempt, order_code, error)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [
        entry.sourceCode,
        entry.method,
        entry.url,
        truncate(entry.requestBody),
        truncate(entry.requestHeaders),
        entry.responseStatus ?? null,
        truncate(entry.responseBody),
        entry.durationMs ?? null,
        entry.attempt ?? 1,
        entry.orderCode ?? null,
        truncate(entry.error),
      ]
    );
  } catch (err) {
    console.warn("logSourceApiCall failed:", err instanceof Error ? err.message : err);
  }
}

/** Redacts API keys from header objects before logging. */
export function safeHeaders(headers: Record<string, string>): string {
  const clone: Record<string, string> = {};
  for (const [k, v] of Object.entries(headers)) {
    clone[k] = /key|token|authorization|secret/i.test(k)
      ? `${v.slice(0, 6)}***`
      : v;
  }
  return JSON.stringify(clone);
}
