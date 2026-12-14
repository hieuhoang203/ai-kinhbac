import { NextRequest, NextResponse } from "next/server";
import { callAltivox } from "@/lib/altivox-server";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ code: string }> }
) {
  const { code } = await context.params;
  const trimmed = (code || "").trim();

  // Yumiko Shop order codes start with "ORDER"
  if (trimmed.toUpperCase().startsWith("ORDER")) {
    const baseUrl = (
      process.env.YUMIKO_BASE_URL || "https://canboso.com/api/v2/telegram-buyer"
    ).replace(/\/+$/, "");
    const apiKey = (process.env.YUMIKO_API_KEY || "").trim();
    if (!apiKey) {
      return NextResponse.json(
        { success: false, message: "YUMIKO_API_KEY chưa được cấu hình" },
        { status: 500 }
      );
    }
    try {
      const res = await fetch(
        `${baseUrl}/orders?orderCode=${encodeURIComponent(trimmed)}`,
        {
          method: "GET",
          headers: {
            "x-buyer-key": apiKey,
            Accept: "application/json",
          },
          cache: "no-store",
        }
      );
      const json = (await res.json().catch(() => null)) as {
        success?: boolean;
        message?: string;
        orders?: Array<{
          orderCode?: string;
          productName?: string;
          status?: string;
          quantity?: number;
          payment?: { amount?: number };
          createdAt?: string;
        }>;
      } | null;
      const first = json?.orders?.[0];
      if (res.ok && json?.success && first) {
        return NextResponse.json(
          {
            success: true,
            orderCode: first.orderCode || trimmed,
            productName: first.productName,
            status: first.status,
            quantity: first.quantity,
            totalPrice: first.payment?.amount,
            createdAt: first.createdAt,
          },
          { status: 200 }
        );
      }
      return NextResponse.json(
        { success: false, message: json?.message || `Không tìm thấy đơn ${trimmed}` },
        { status: res.status }
      );
    } catch (err) {
      return NextResponse.json(
        { success: false, message: err instanceof Error ? err.message : "Yumiko lookup failed" },
        { status: 502 }
      );
    }
  }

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
