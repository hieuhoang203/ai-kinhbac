import { NextRequest, NextResponse } from "next/server";
import { isAdminRequest } from "@/lib/admin-auth";
import { dbQuery } from "@/lib/db";
import { ensureSourceApiLogsTable } from "@/lib/source-api-log";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  if (!isAdminRequest(req)) {
    return NextResponse.json(
      { success: false, message: "Bạn không có quyền truy cập log API nguồn" },
      { status: 401 }
    );
  }

  try {
    await ensureSourceApiLogsTable();
    const url = new URL(req.url);
    const source = (url.searchParams.get("source") || "ALL").toUpperCase();
    const limit = Math.min(Number(url.searchParams.get("limit") || 80) || 80, 200);

    const rows =
      source === "ALL"
        ? await dbQuery(
            `SELECT id, source_code, method, url, request_body, request_headers,
                    response_status, response_body, duration_ms, attempt, order_code,
                    error, created_at
             FROM source_api_logs
             ORDER BY created_at DESC
             LIMIT $1`,
            [limit]
          )
        : await dbQuery(
            `SELECT id, source_code, method, url, request_body, request_headers,
                    response_status, response_body, duration_ms, attempt, order_code,
                    error, created_at
             FROM source_api_logs
             WHERE source_code = $1
             ORDER BY created_at DESC
             LIMIT $2`,
            [source, limit]
          );

    return NextResponse.json({ success: true, logs: rows?.rows ?? [] });
  } catch (err) {
    return NextResponse.json(
      {
        success: false,
        message: err instanceof Error ? err.message : "Không thể tải log API nguồn",
      },
      { status: 500 }
    );
  }
}
