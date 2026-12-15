import { NextRequest, NextResponse } from "next/server";
import { dbQuery } from "@/lib/db";
import { escapeTelegramHtml, notifyAdmins } from "@/lib/telegram-notify";
import { ensureWebUserSchema, getWebSessionUser } from "@/lib/web-auth";

const MIN_WITHDRAW_VND = 50_000;

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      telegramUserId?: number;
      telegramUsername?: string;
      customerName?: string;
      amount?: number;
    };

    const userId = body.telegramUserId ? Number(body.telegramUserId) : 0;
    const amount = Math.round(Number(body.amount || 0));

    if (!Number.isFinite(amount) || amount < MIN_WITHDRAW_VND) {
      return NextResponse.json(
        {
          success: false,
          message: `Số tiền rút tối thiểu là ${MIN_WITHDRAW_VND.toLocaleString("vi-VN")}₫`,
        },
        { status: 400 }
      );
    }

    // 1. Telegram Mini App mode (unchanged)
    if (userId > 0) {
      const custRes = await dbQuery<{
        reward_balance: string;
        qr_image_url: string | null;
        bank_note: string | null;
        telegram_username: string | null;
        full_name: string | null;
      }>(
        `SELECT reward_balance, qr_image_url, bank_note, telegram_username, full_name
         FROM customers WHERE telegram_user_id = $1`,
        [userId]
      );

      const cust = custRes?.rows[0];
      if (!cust || !cust.qr_image_url) {
        return NextResponse.json(
          {
            success: false,
            message: "Vui lòng tải ảnh mã QR ngân hàng nhận tiền lên trước khi gửi yêu cầu rút",
          },
          { status: 400 }
        );
      }

      // Atomic balance deduction (locks funds immediately so user cannot double-withdraw)
      const deducted = await dbQuery<{ reward_balance: string }>(
        `UPDATE customers
         SET reward_balance = reward_balance - $2,
             last_seen_at = NOW()
         WHERE telegram_user_id = $1 AND reward_balance >= $2
         RETURNING reward_balance`,
        [userId, amount]
      );

      if (!deducted || deducted.rows.length === 0) {
        return NextResponse.json(
          {
            success: false,
            message: `Số dư ví không đủ (hiện có ${Number(cust.reward_balance).toLocaleString("vi-VN")}₫)`,
          },
          { status: 400 }
        );
      }

      const requestCode = `WD-${String(Date.now()).slice(-6)}`;
      const username = body.telegramUsername || cust.telegram_username || null;
      const customerName = body.customerName || cust.full_name || username || "Khách hàng";

      await dbQuery(
        `INSERT INTO withdrawal_requests (
          request_code, telegram_user_id, telegram_username, customer_name,
          amount, qr_image_url, bank_note, status
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,'PENDING')`,
        [
          requestCode,
          userId,
          username,
          customerName,
          amount,
          cust.qr_image_url,
          cust.bank_note || null,
        ]
      );

      const teleTag = username ? `@${username}` : `ID ${userId}`;
      void notifyAdmins(
        `💸 <b>YÊU CẦU RÚT TIỀN MỚI!</b>\n\n` +
          `🧾 <b>Mã lệnh:</b> <code>${escapeTelegramHtml(requestCode)}</code>\n` +
          `💰 <b>Số tiền rút:</b> <b>${amount.toLocaleString("vi-VN")}đ</b>\n` +
          `👤 <b>Khách:</b> ${escapeTelegramHtml(customerName)} (${escapeTelegramHtml(teleTag)})\n` +
          `🆔 <b>Tele ID:</b> <code>${userId}</code>\n` +
          `💳 <b>Số dư còn lại:</b> ${Number(deducted.rows[0].reward_balance).toLocaleString("vi-VN")}đ\n\n` +
          `👉 <i>Vào Admin → tab Rút tiền & QR để quét mã và duyệt!</i>`,
        { parseMode: "HTML" }
      );

      return NextResponse.json(
        {
          success: true,
          requestCode,
          remainingBalance: Number(deducted.rows[0].reward_balance),
          message: `Đã gửi yêu cầu rút ${amount.toLocaleString("vi-VN")}₫ (#${requestCode}). Admin sẽ kiểm tra và chuyển khoản sớm nhất!`,
        },
        { status: 201 }
      );
    }

    // 2. Web User mode (authenticated via HttpOnly cookie)
    const webUser = getWebSessionUser(req);
    if (!webUser) {
      return NextResponse.json(
        { success: false, message: "Vui lòng đăng nhập tài khoản Web để rút tiền" },
        { status: 401 }
      );
    }

    await ensureWebUserSchema();
    const userRes = await dbQuery<{
      reward_balance: string;
      qr_image_url: string | null;
      bank_note: string | null;
      full_name: string | null;
      email: string;
    }>(
      `SELECT reward_balance, qr_image_url, bank_note, full_name, email
       FROM web_users WHERE id = $1 LIMIT 1`,
      [webUser.id]
    );

    const wu = userRes?.rows[0];
    if (!wu || !wu.qr_image_url) {
      return NextResponse.json(
        {
          success: false,
          message: "Vui lòng tải ảnh mã QR ngân hàng nhận tiền lên trước khi gửi yêu cầu rút",
        },
        { status: 400 }
      );
    }

    // Atomic balance deduction on web_users (prevents double-withdraw race)
    const deducted = await dbQuery<{ reward_balance: string }>(
      `UPDATE web_users
       SET reward_balance = reward_balance - $2
       WHERE id = $1 AND reward_balance >= $2
       RETURNING reward_balance`,
      [webUser.id, amount]
    );

    if (!deducted || deducted.rows.length === 0) {
      return NextResponse.json(
        {
          success: false,
          message: `Số dư ví không đủ (hiện có ${Number(wu.reward_balance).toLocaleString("vi-VN")}₫)`,
        },
        { status: 400 }
      );
    }

    const requestCode = `WDW-${String(Date.now()).slice(-6)}`;
    const customerName = wu.full_name || wu.email;

    await dbQuery(
      `INSERT INTO withdrawal_requests (
        request_code, telegram_user_id, web_user_id, buyer_email,
        telegram_username, customer_name, amount, qr_image_url, bank_note, status
      ) VALUES ($1, NULL, $2, $3, NULL, $4, $5, $6, $7, 'PENDING')`,
      [
        requestCode,
        webUser.id,
        wu.email,
        customerName,
        amount,
        wu.qr_image_url,
        wu.bank_note || null,
      ]
    );

    void notifyAdmins(
      `💸 <b>YÊU CẦU RÚT TIỀN MỚI (KHÁCH WEB)!</b>\n\n` +
        `🧾 <b>Mã lệnh:</b> <code>${escapeTelegramHtml(requestCode)}</code>\n` +
        `💰 <b>Số tiền rút:</b> <b>${amount.toLocaleString("vi-VN")}đ</b>\n` +
        `👤 <b>Khách Web:</b> ${escapeTelegramHtml(customerName)} (${escapeTelegramHtml(wu.email)})\n` +
        `💳 <b>Số dư còn lại:</b> ${Number(deducted.rows[0].reward_balance).toLocaleString("vi-VN")}đ\n\n` +
        `👉 <i>Vào Admin → tab Rút tiền & QR để quét mã và duyệt!</i>`,
      { parseMode: "HTML" }
    );

    return NextResponse.json(
      {
        success: true,
        requestCode,
        remainingBalance: Number(deducted.rows[0].reward_balance),
        message: `Đã gửi yêu cầu rút ${amount.toLocaleString("vi-VN")}₫ (#${requestCode}). Admin sẽ kiểm tra và chuyển khoản sớm nhất!`,
      },
      { status: 201 }
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : "Không thể tạo yêu cầu rút tiền";
    return NextResponse.json({ success: false, message }, { status: 500 });
  }
}
