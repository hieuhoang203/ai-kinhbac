import { Pool, type QueryResult, type QueryResultRow } from "pg";

declare global {
  // eslint-disable-next-line no-var
  var __aishopPgPoolV2: Pool | undefined;
}

export function getDbPool(): Pool | null {
  const rawUrl = process.env.DATABASE_URL;
  if (!rawUrl) return null;

  if (!globalThis.__aishopPgPoolV2) {
    const isLocal = rawUrl.includes("localhost") || rawUrl.includes("127.0.0.1");
    // Strip sslmode from URL so pg v8.13+ does not override ssl.rejectUnauthorized=false
    // on Supabase Transaction Pooler (which uses a self-signed cert chain)
    const connectionString = isLocal
      ? rawUrl
      : rawUrl
          .replace(/([?&])sslmode=[^&]+&?/gi, "$1")
          .replace(/[?&]$/, "");

    globalThis.__aishopPgPoolV2 = new Pool({
      connectionString,
      ssl: isLocal ? false : { rejectUnauthorized: false },
      max: 10,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000,
    });
  }
  return globalThis.__aishopPgPoolV2;
}

export async function dbQuery<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params?: unknown[]
): Promise<QueryResult<T> | null> {
  const pool = getDbPool();
  if (!pool) return null;
  return pool.query<T>(text, params);
}
