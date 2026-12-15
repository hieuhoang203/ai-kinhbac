import { NextRequest, NextResponse } from "next/server";
import { isAdminRequest } from "@/lib/admin-auth";
import {
  retryFailedOrderFulfillment,
  runAutoRetryFailedOrders,
} from "@/lib/payos-server";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  if (!isAdminRequest(req)) {
    return NextResponse.json(
      { success: false, message: "Bạn không có quyền thực hiện thao tác này" },
      { status: 401 }
    );
  }

  try {
    const body = (await req.json().catch(() => null)) as {
      orderId?: number;
      autoAll?: boolean;
    } | null;

    if (body?.autoAll) {
      const summary = await runAutoRetryFailedOrders({
        maxOrders: 5,
        minIntervalSec: 0,
      });
      return NextResponse.json({
        success: true,
        ...summary,
        message:
          summary.checked === 0
            ? summary.skippedReason === "insufficient_or_unavailable_balance"
              ? "Ví Altivox hiện tại không đủ số dư hoặc không kiểm tra được số dư."
              : "Không có đơn lỗi nguồn nào gần đây đủ điều kiện để tự động giao lại."
            : `Auto-Retry hoàn tất: thành công ${summary.succeeded}/${summary.checked} đơn.`,
      });
    }

    const orderId = Number(body?.orderId || 0);
    if (!Number.isInteger(orderId) || orderId <= 0) {
      return NextResponse.json(
        { success: false, message: "Thiếu orderId hợp lệ" },
        { status: 400 }
      );
    }

    const result = await retryFailedOrderFulfillment(orderId, "admin");
    return NextResponse.json(result, { status: result.success ? 200 : 400 });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Lỗi khi gọi lại nguồn giao hàng";
    return NextResponse.json({ success: false, message }, { status: 500 });
  }
}
