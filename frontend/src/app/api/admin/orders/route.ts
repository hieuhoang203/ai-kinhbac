import { NextRequest, NextResponse } from "next/server";
import { isAdminRequest } from "@/lib/admin-auth";
import { dbQuery } from "@/lib/db";
import { cleanupAbandonedOrders, expireStalePendingOrders } from "@/lib/order-cleanup";
import { computeWarrantyMetrics, getSheetMonthLabel } from "@/lib/warranty";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  if (!isAdminRequest(req)) {
    return NextResponse.json(
      { success: false, message: "Bạn không có quyền truy cập lịch sử đơn hàng" },
      { status: 401 }
    );
  }

  try {
    // Auto-mark abandoned PENDING orders/transactions (> 10 minutes) as EXPIRED
    await expireStalePendingOrders(10);

    const [ordersRes, txRes, statsRes] = await Promise.all([
      dbQuery<{
        id: number;
        order_code: string;
        payos_order_code: string | null;
        source_order_code: string | null;
        telegram_user_id: string | null;
        telegram_username: string | null;
        customer_name: string | null;
        product_id: string;
        product_name: string;
        quantity: number;
        cost_unit_price: string;
        selling_unit_price: string;
        total_cost: string;
        total_amount: string;
        profit_amount: string;
        warranty_policy: string | null;
        warranty_days: number | null;
        warranty_status: string | null;
        warranty_note: string | null;
        sheet_month: string | null;
        customer_email: string | null;
        payment_status: string;
        fulfillment_status: string;
        delivered_text: string | null;
        error_message: string | null;
        created_at: Date;
        paid_at: Date | null;
        fulfilled_at: Date | null;
      }>(
        `SELECT id, order_code, payos_order_code, source_order_code, telegram_user_id,
                telegram_username, customer_name, product_id, product_name, quantity,
                cost_unit_price, selling_unit_price, total_cost, total_amount, profit_amount,
                warranty_policy, warranty_days, warranty_status, warranty_note, sheet_month,
                customer_email, payment_status, fulfillment_status, delivered_text, error_message,
                created_at, paid_at, fulfilled_at
         FROM orders
         ORDER BY created_at DESC
         LIMIT 500`
      ),
      dbQuery(
        `SELECT id, payos_order_code, payment_link_id, description, amount, amount_paid,
                status, account_number, account_name, created_at, updated_at
         FROM payment_transactions
         ORDER BY created_at DESC
         LIMIT 200`
      ),
      dbQuery(
        `SELECT
           COUNT(*)::int AS total_orders,
           COUNT(*) FILTER (WHERE payment_status = 'PAID')::int AS paid_orders,
           COALESCE(SUM(total_amount) FILTER (WHERE payment_status = 'PAID'), 0)::bigint AS total_revenue,
           COALESCE(SUM(total_cost) FILTER (WHERE payment_status = 'PAID'), 0)::bigint AS total_cost,
           COALESCE(SUM(profit_amount) FILTER (WHERE payment_status = 'PAID'), 0)::bigint AS total_profit
         FROM orders`
      ),
    ]);

    const monthSet = new Set<string>();
    const enrichedOrders = (ordersRes?.rows ?? []).map((o) => {
      const purchaseDate = o.paid_at || o.created_at;
      const sheetMonth = o.sheet_month || getSheetMonthLabel(purchaseDate);
      monthSet.add(sheetMonth);

      const warranty = computeWarrantyMetrics({
        totalAmount: Number(o.total_amount),
        warrantyDays: o.warranty_days,
        purchaseDate,
        warrantyStatus: o.warranty_status,
        productName: o.product_name,
        warrantyPolicy: o.warranty_policy,
      });

      return {
        ...o,
        sheet_month: sheetMonth,
        has_warranty: warranty.hasWarranty,
        warranty_label: warranty.warrantyLabel,
        warranty_unit: warranty.warrantyUnit,
        remaining_display: warranty.remainingDisplay,
        used_display: warranty.usedDisplay,
        remaining_percent: warranty.remainingPercent,
        unit_label: warranty.unitLabel,
        warranty_days: warranty.warrantyDays,
        days_used: warranty.daysUsed,
        remaining_days: warranty.remainingDays,
        daily_price: warranty.dailyPrice,
        warranty_refund_value: warranty.warrantyRefundValue,
        price_per_remaining_day: warranty.pricePerRemainingDay,
        effective_warranty_status: warranty.effectiveWarrantyStatus,
      };
    });

    // Always ensure current month sheet exists as a tab even if 0 orders yet
    const currentMonth = getSheetMonthLabel(new Date());
    if (monthSet.size === 0) {
      monthSet.add(currentMonth);
    }

    return NextResponse.json({
      success: true,
      summary: statsRes?.rows[0] ?? null,
      monthlySheets: Array.from(monthSet),
      orders: enrichedOrders,
      transactions: txRes?.rows ?? [],
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Lỗi truy xuất dữ liệu DB";
    return NextResponse.json({ success: false, message }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  if (!isAdminRequest(req)) {
    return NextResponse.json(
      { success: false, message: "Bạn không có quyền cập nhật bảo hành" },
      { status: 401 }
    );
  }

  const body = (await req.json().catch(() => null)) as {
    id?: number;
    warrantyStatus?: string;
    warrantyDays?: number;
    warrantyNote?: string;
    deliveredText?: string;
    customerEmail?: string;
  } | null;

  if (!body?.id) {
    return NextResponse.json({ success: false, message: "Thiếu id đơn hàng" }, { status: 400 });
  }

  try {
    await dbQuery(
      `UPDATE orders
       SET warranty_status = COALESCE($2, warranty_status),
           warranty_days = COALESCE($3, warranty_days),
           warranty_note = COALESCE($4, warranty_note),
           delivered_text = CASE WHEN $5::boolean THEN $6 ELSE delivered_text END,
           customer_email = CASE WHEN $7::boolean THEN $8 ELSE customer_email END,
           updated_at = NOW()
       WHERE id = $1`,
      [
        Number(body.id),
        body.warrantyStatus || null,
        body.warrantyDays && body.warrantyDays > 0 ? Math.round(body.warrantyDays) : null,
        body.warrantyNote !== undefined ? body.warrantyNote : null,
        body.deliveredText !== undefined,
        body.deliveredText !== undefined ? body.deliveredText.trim() || null : null,
        body.customerEmail !== undefined,
        body.customerEmail !== undefined ? body.customerEmail.trim() || null : null,
      ]
    );
    return NextResponse.json({ success: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Lỗi cập nhật bảo hành";
    return NextResponse.json({ success: false, message }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  if (!isAdminRequest(req)) {
    return NextResponse.json(
      { success: false, message: "Bạn không có quyền dọn đơn hết hạn" },
      { status: 401 }
    );
  }

  try {
    const rawMins = Number(req.nextUrl.searchParams.get("olderThanMinutes") || 10);
    const olderThanMinutes = Number.isFinite(rawMins) && rawMins >= 10 ? rawMins : 10;

    await expireStalePendingOrders(10);
    const { deletedOrders, deletedTxs } = await cleanupAbandonedOrders(olderThanMinutes);

    return NextResponse.json({
      success: true,
      deletedOrders,
      deletedTxs,
      message:
        deletedOrders > 0 || deletedTxs > 0
          ? `Đã dọn sạch ${deletedOrders} đơn hàng & ${deletedTxs} giao dịch hết hạn (chưa thanh toán)!`
          : "Không có đơn hết hạn nào cần dọn.",
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Không thể dọn đơn hết hạn";
    return NextResponse.json({ success: false, message }, { status: 500 });
  }
}
