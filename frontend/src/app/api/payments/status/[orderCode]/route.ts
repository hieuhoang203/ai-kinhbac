import { NextRequest, NextResponse } from "next/server";
import { encryptPayload } from "@/lib/payload-crypto";
import { checkPayOsStatusAndFulfill } from "@/lib/payos-server";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ orderCode: string }> }
) {
  try {
    const { orderCode } = await context.params;
    const orderToken = req.nextUrl.searchParams.get("token") || undefined;
    const result = await checkPayOsStatusAndFulfill(Number(orderCode), orderToken);
    const encrypted = await encryptPayload(result);
    return NextResponse.json({ d: encrypted }, { status: 200 });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Lỗi kiểm tra thanh toán";
    return NextResponse.json({ success: false, message }, { status: 500 });
  }
}
