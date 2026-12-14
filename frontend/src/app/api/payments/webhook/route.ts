import { NextRequest, NextResponse } from "next/server";
import {
  handleSepayWebhookPayment,
  verifySepayWebhookAuth,
  type SepayWebhookPayload,
} from "@/lib/payos-server";

export const maxDuration = 60;

export async function POST(req: NextRequest) {
  try {
    if (!verifySepayWebhookAuth(req.headers)) {
      return NextResponse.json(
        { success: false, message: "Xác thực webhook SePay không hợp lệ" },
        { status: 401 }
      );
    }

    const payload = (await req.json().catch(() => null)) as SepayWebhookPayload | null;
    if (!payload || typeof payload !== "object") {
      return NextResponse.json(
        { success: false, message: "Payload webhook SePay trống hoặc không hợp lệ" },
        { status: 400 }
      );
    }

    const result = await handleSepayWebhookPayment(payload);
    // Always return HTTP 200 for valid authenticated webhooks so SePay does not retry endlessly
    return NextResponse.json(
      {
        success: true,
        handled: result.handled,
        reason: result.reason,
        orderCode: result.orderCode,
        fulfillment: result.fulfillment,
      },
      { status: 200 }
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : "Lỗi xử lý webhook SePay";
    return NextResponse.json({ success: false, message }, { status: 500 });
  }
}
