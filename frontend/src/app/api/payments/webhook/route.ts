import { NextRequest, NextResponse } from "next/server";
import { fulfillAltivoxOrderOnce, verifyPayOsWebhook } from "@/lib/payos-server";

export const maxDuration = 60;

export async function POST(req: NextRequest) {
  try {
    const payload = (await req.json()) as Record<string, unknown>;
    const data = payload?.data as Record<string, unknown> | undefined;
    const signature = String(payload?.signature || "");

    if (!data || !verifyPayOsWebhook(data, signature)) {
      return NextResponse.json(
        { success: false, message: "Chữ ký webhook payOS không hợp lệ" },
        { status: 401 }
      );
    }

    const orderCode = Number(data.orderCode || 0);
    // payOS dashboard sends orderCode = 123 when clicking "Confirm Webhook URL"
    if (orderCode === 123) {
      return NextResponse.json({ success: true, verified: true, orderCode });
    }
    if (payload.code === "00" && orderCode > 0) {
      const fulfillment = await fulfillAltivoxOrderOnce(orderCode, null, payload);
      return NextResponse.json({ success: true, orderCode, fulfillment });
    }

    return NextResponse.json({ success: true, orderCode });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Lỗi xử lý webhook";
    return NextResponse.json({ success: false, message }, { status: 500 });
  }
}
