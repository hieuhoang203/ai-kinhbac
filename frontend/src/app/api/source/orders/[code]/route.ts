import { NextRequest, NextResponse } from "next/server";
import { callAltivox } from "@/lib/altivox-server";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ code: string }> }
) {
  const { code } = await context.params;
  const trimmed = (code || "").trim();

  // Matrix Digital order codes start with "MD"
  if (trimmed.toUpperCase().startsWith("MD")) {
    const baseUrl = (
      process.env.MATRIX_BASE_URL || "https://matrix-dasboard.shop/api/telegram-buyer"
    ).replace(/\/+$/, "");
    const apiKey = (process.env.MATRIX_API_KEY || "").trim();
    if (!apiKey) {
      return NextResponse.json(
        { error: "MATRIX_API_KEY chưa được cấu hình" },
        { status: 500 }
      );
    }
    try {
      const res = await fetch(
        `${baseUrl}/orders?order_code=${encodeURIComponent(trimmed)}`,
        {
          method: "GET",
          headers: {
            Authorization: `Bearer ${apiKey}`,
            Accept: "application/json",
          },
          cache: "no-store",
        }
      );
      const data = await res.json().catch(() => ({}));
      return NextResponse.json(data, { status: res.status });
    } catch (err) {
      return NextResponse.json(
        { error: err instanceof Error ? err.message : "Matrix lookup failed" },
        { status: 502 }
      );
    }
  }

  const { status, data } = await callAltivox(`/orders/${encodeURIComponent(trimmed)}`, {
    method: "GET",
  });
  return NextResponse.json(data, { status });
}
