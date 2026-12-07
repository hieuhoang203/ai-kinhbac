import { NextRequest, NextResponse } from "next/server";
import { checkPayOsStatusAndFulfill } from "@/lib/payos-server";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ orderCode: string }> }
) {
  try {
    const { orderCode } = await context.params;
    const orderToken = req.nextUrl.searchParams.get("token") || undefined;
    const result = await checkPayOsStatusAndFulfill(Number(orderCode), orderToken);
    return NextResponse.json(result, { status: 200 });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Lỗi kiểm tra thanh toán";
    return NextResponse.json({ success: false, message }, { status: 500 });
  }
}
