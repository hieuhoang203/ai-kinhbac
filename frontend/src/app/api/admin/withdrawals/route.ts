import { NextRequest, NextResponse } from "next/server";
import { isAdminRequest } from "@/lib/admin-auth";
import { dbQuery } from "@/lib/db";
import { sendTelegramText } from "@/lib/telegram-notify";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  if (!isAdminRequest(req)) {
    return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
  }

  try {
    const [wdRes, custRes] = await Promise.all([
      dbQuery(
        `SELECT w.id, w.request_code, w.telegram_user_id, w.telegram_username,
                w.customer_name, w.amount, w.qr_image_url, w.bank_note, w.status,
                w.admin_note, w.created_at, w.processed_at,
                COALESCE(c.reward_balance, 0) AS current_balance,
                COALESCE(c.referral_count, 0) AS referral_count,
                COALESCE(c.total_orders, 0) AS total_orders
         FROM withdrawal_requests w
         LEFT JOIN customers c ON c.telegram_user_id = w.telegram_user_id
         ORDER BY
           CASE WHEN w.status = 'PENDING' THEN 0 ELSE 1 END,
           w.created_at DESC
         LIMIT 200`
      ),
      dbQuery(
        `SELECT telegram_user_id, telegram_username, full_name, total_orders,
                total_spent, referral_count, reward_balance, qr_image_url, bank_note,
                last_seen_at
         FROM customers
         ORDER BY
           CASE WHEN qr_image_url IS NOT NULL THEN 0 ELSE 1 END,
           reward_balance DESC,
           last_seen_at DESC
         LIMIT 200`
      ),
    ]);

    return NextResponse.json({
      success: true,
      withdrawals: wdRes?.rows ?? [],
      customers: custRes?.rows ?? [],
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Lỗi đọc danh sách rút tiền";
    return NextResponse.json({ success: false, message }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  if (!isAdminRequest(req)) {
    return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = (await req.json()) as {
      id?: number;
      action?: "APPROVE" | "REJECT";
      adminNote?: string;
    };

    if (!body?.id || (body.action !== "APPROVE" && body.action !== "REJECT")) {
      return NextResponse.json(
        { success: false, message: "Thiếu id hoặc action (APPROVE / REJECT)" },
        { status: 400 }
      );
    }

    const nextStatus = body.action === "APPROVE" ? "APPROVED" : "REJECTED";
    const note = body.adminNote?.trim() || null;

    // Atomic claim: only process if currently PENDING (prevents double approve/refund)
    const updated = await dbQuery<{
      id: number;
      request_code: string;
      telegram_user_id: string;
      amount: string;
      customer_name: string | null;
    }>(
      `UPDATE withdrawal_requests
       SET status = $2,
           admin_note = $3,
           processed_at = NOW()
       WHERE id = $1 AND status = 'PENDING'
       RETURNING id, request_code, telegram_user_id, amount, customer_name`,
      [Number(body.id), nextStatus, note]
    );

    if (!updated || updated.rows.length === 0) {
      return NextResponse.json(
        { success: false, message: "Yêu cầu này đã được xử lý trước đó rồi" },
        { status: 409 }
      );
    }

    const row = updated.rows[0];
    const userId = Number(row.telegram_user_id);
    const amount = Number(row.amount);

    if (body.action === "REJECT") {
      // Auto-refund locked funds back to customer's reward wallet
      await dbQuery(
        `UPDATE customers
         SET reward_balance = reward_balance + $2
         WHERE telegram_user_id = $1`,
        [userId, amount]
      );

      void sendTelegramText(
        userId,
        `Yêu cầu rút tiền #${row.request_code} (${amount.toLocaleString("vi-VN")}đ) đã bị từ chối.\n` +
          (note ? `Lý do: ${note}\n` : "") +
          `Hệ thống đã tự động hoàn lại ${amount.toLocaleString("vi-VN")}đ về Ví Điểm Thưởng của bạn.`
      );
    } else {
      void sendTelegramText(
        userId,
        `CHUYỂN KHOẢN THÀNH CÔNG!\n\n` +
          `Mã lệnh rút: #${row.request_code}\n` +
          `Số tiền: ${amount.toLocaleString("vi-VN")}đ\n` +
          (note ? `Ghi chú: ${note}\n` : "") +
          `Tiền đã được chuyển về mã QR ngân hàng bạn cung cấp. Cảm ơn bạn đã giới thiệu bạn bè cho AI Kinh Bắc!`
      );
    }

    return NextResponse.json({
      success: true,
      status: nextStatus,
      requestCode: row.request_code,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Lỗi xử lý yêu cầu rút tiền";
    return NextResponse.json({ success: false, message }, { status: 500 });
  }
}
