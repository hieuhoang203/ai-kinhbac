import { NextRequest, NextResponse } from "next/server";
import { dbQuery } from "@/lib/db";
import { formatVnDateTime } from "@/lib/format";
import { computeWarrantyMetrics } from "@/lib/warranty";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const telegramUserId = req.nextUrl.searchParams.get("telegramUserId");
  if (!telegramUserId || !/^\d+$/.test(telegramUserId)) {
    return NextResponse.json({ success: true, orders: [] });
  }

  try {
    const res = await dbQuery<{
      id: number;
      order_code: string;
      source_order_code: string | null;
      product_name: string;
      quantity: number;
      total_amount: string;
      warranty_policy: string | null;
      warranty_days: number | null;
      warranty_status: string | null;
      payment_status: string;
      fulfillment_status: string;
      customer_email: string | null;
      delivered_text: string | null;
      created_at: Date;
      paid_at: Date | null;
    }>(
      `SELECT id, order_code, source_order_code, product_name, quantity, total_amount,
              warranty_policy, warranty_days, warranty_status, payment_status, fulfillment_status,
              customer_email, delivered_text, created_at, paid_at
       FROM orders
       WHERE telegram_user_id = $1
       ORDER BY created_at DESC
       LIMIT 50`,
      [Number(telegramUserId)]
    );

    const orders = (res?.rows ?? []).map((r) => {
      const purchaseDate = r.paid_at || r.created_at;
      const warranty = computeWarrantyMetrics({
        totalAmount: Number(r.total_amount),
        warrantyDays: r.warranty_days,
        purchaseDate,
        warrantyStatus: r.warranty_status,
        productName: r.product_name,
        warrantyPolicy: r.warranty_policy,
      });

      return {
        id: r.id,
        orderCode: r.source_order_code || r.order_code,
        clientOrderCode: r.order_code,
        productName: r.product_name,
        quantity: r.quantity,
        totalAmount: Number(r.total_amount),
        paymentStatus: r.payment_status,
        status:
          r.fulfillment_status === "FULFILLED"
            ? "ĐÃ GIAO HÀNG"
            : r.payment_status === "PAID"
              ? "ĐÃ THANH TOÁN"
              : "CHỜ THANH TOÁN",
        customerEmail: r.customer_email || undefined,
        deliveredText: r.delivered_text || undefined,
        createdAt: formatVnDateTime(purchaseDate),
        hasWarranty: warranty.hasWarranty,
        warrantyLabel: warranty.warrantyLabel,
        warrantyUnit: warranty.warrantyUnit,
        remainingDisplay: warranty.remainingDisplay,
        usedDisplay: warranty.usedDisplay,
        remainingPercent: warranty.remainingPercent,
        warrantyDays: warranty.warrantyDays,
        daysUsed: warranty.daysUsed,
        remainingDays: warranty.remainingDays,
        warrantyRefundValue: warranty.warrantyRefundValue,
        warrantyStatus: warranty.effectiveWarrantyStatus,
      };
    });

    return NextResponse.json({ success: true, orders });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Lỗi đọc lịch sử đơn hàng";
    return NextResponse.json({ success: false, message, orders: [] }, { status: 500 });
  }
}
