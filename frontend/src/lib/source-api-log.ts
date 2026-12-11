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

function truncate(text: string | null | undefined): string | null {
  if (text == null) return null;
  return text.length > MAX_BODY_LOG_LEN
    ? `${text.slice(0, MAX_BODY_LOG_LEN)}…[truncated ${text.length} chars]`
    : text;
}

/**
 * Fire-and-forget audit log for every outbound supplier API call. Never
 * throws, never blocks the caller — logging failures must not affect the
 * purchase flow. Response/request bodies are truncated to 4KB.
 */
export function logSourceApiCall(entry: SourceApiLogEntry): void {
  void (async () => {
    try {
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
    } catch {
      // Logging must never break the purchase flow.
    }
  })();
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
