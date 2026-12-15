import { NextRequest, NextResponse } from "next/server";
import { isAdminRequest } from "@/lib/admin-auth";
import { dbQuery } from "@/lib/db";
import { escapeTelegramHtml, sendTelegramText } from "@/lib/telegram-notify";
import { ensureWebUserSchema } from "@/lib/web-auth";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  if (!isAdminRequest(req)) {
    return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
  }

  try {
    await ensureWebUserSchema();

    const [wdRes, custRes] = await Promise.all([
      dbQuery(
        `SELECT w.id, w.request_code, w.telegram_user_id,
                COALESCE(w.telegram_username, w.buyer_email, wu.email) AS telegram_username,
                w.web_user_id, w.buyer_email,
                w.customer_name, w.amount, w.qr_image_url, w.bank_note, w.status,
                w.admin_note, w.created_at, w.processed_at,
                COALESCE(c.reward_balance, wu.reward_balance, 0) AS current_balance,
                COALESCE(c.referral_count, wu.referral_count, 0) AS referral_count,
                COALESCE(c.total_orders, wu.total_orders, 0) AS total_orders
         FROM withdrawal_requests w
         LEFT JOIN customers c ON c.telegram_user_id = w.telegram_user_id
         LEFT JOIN web_users wu ON wu.id = w.web_user_id
         ORDER BY
           CASE WHEN w.status = 'PENDING' THEN 0 ELSE 1 END,
           w.created_at DESC
         LIMIT 200`
      ),
      dbQuery(
        `SELECT * FROM (
           SELECT telegram_user_id::text AS telegram_user_id,
                  telegram_username,
                  full_name,
                  total_orders,
                  total_spent,
                  referral_count,
                  reward_balance,
                  qr_image_url,
                  bank_note,
                  last_seen_at
           FROM customers
           UNION ALL
           SELECT ('WEB-' || id::text) AS telegram_user_id,
                  email AS telegram_username,
                  COALESCE(full_name, email) AS full_name,
                  total_orders,
                  total_spent,
                  referral_count,
                  reward_balance,
                  qr_image_url,
                  bank_note,
                  last_login_at AS last_seen_at
           FROM web_users
         ) combined
         ORDER BY
           CASE WHEN qr_image_url IS NOT NULL THEN 0 ELSE 1 END,
           reward_balance DESC,
           last_seen_at DESC
         LIMIT 250`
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
    await ensureWebUserSchema();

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
      telegram_user_id: string | null;
      web_user_id: string | null;
      amount: string;
      customer_name: string | null;
    }>(
      `UPDATE withdrawal_requests
       SET status = $2,
           admin_note = $3,
           processed_at = NOW()
       WHERE id = $1 AND status = 'PENDING'
       RETURNING id, request_code, telegram_user_id, web_user_id, amount, customer_name`,
      [Number(body.id), nextStatus, note]
    );

    if (!updated || updated.rows.length === 0) {
      return NextResponse.json(
        { success: false, message: "Yêu cầu này đã được xử lý trước đó rồi" },
        { status: 409 }
      );
    }

    const row = updated.rows[0];
    const teleUserId = row.telegram_user_id ? Number(row.telegram_user_id) : 0;
    const webUserId = row.web_user_id ? Number(row.web_user_id) : 0;
    const amount = Number(row.amount);

    if (body.action === "REJECT") {
      // Auto-refund locked funds back to the exact owner's reward wallet (Web or Telegram)
      if (webUserId > 0) {
        await dbQuery(
          `UPDATE web_users
           SET reward_balance = reward_balance + $2
           WHERE id = $1`,
          [webUserId, amount]
        );
      } else if (teleUserId > 0) {
        await dbQuery(
          `UPDATE customers
           SET reward_balance = reward_balance + $2
           WHERE telegram_user_id = $1`,
          [teleUserId, amount]
        );
      }

      if (teleUserId > 0) {
        void sendTelegramText(
          teleUserId,
          `⚠️ <b>YÊU CẦU RÚT TIỀN BỊ TỪ CHỐI</b>\n\n` +
            `🧾 <b>Mã lệnh:</b> <code>#${escapeTelegramHtml(row.request_code)}</code>\n` +
            `💰 <b>Số tiền:</b> <b>${amount.toLocaleString("vi-VN")}đ</b>\n` +
            (note ? `📝 <b>Lý do:</b> ${escapeTelegramHtml(note)}\n` : "") +
            `\n♻️ <i>Hệ thống đã tự động hoàn lại <b>${amount.toLocaleString("vi-VN")}đ</b> về Ví Điểm Thưởng của bạn.</i>`,
          { parseMode: "HTML" }
        );
      }
    } else if (teleUserId > 0) {
      void sendTelegramText(
        teleUserId,
        `💸 <b>CHUYỂN KHOẢN THÀNH CÔNG!</b>\n\n` +
          `🧾 <b>Mã lệnh rút:</b> <code>#${escapeTelegramHtml(row.request_code)}</code>\n` +
          `💰 <b>Số tiền:</b> <b>${amount.toLocaleString("vi-VN")}đ</b>\n` +
          (note ? `📝 <b>Ghi chú:</b> ${escapeTelegramHtml(note)}\n` : "") +
          `\n🎉 <i>Tiền đã được chuyển về mã QR ngân hàng của bạn. Cảm ơn bạn đã giới thiệu bạn bè cho AI Kinh Bắc!</i>`,
        { parseMode: "HTML" }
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
