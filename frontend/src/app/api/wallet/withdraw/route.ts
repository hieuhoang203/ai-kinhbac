import { NextRequest, NextResponse } from "next/server";
import { dbQuery } from "@/lib/db";
import { notifyAdmins } from "@/lib/telegram-notify";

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

    if (!userId) {
      return NextResponse.json(
        { success: false, message: "Vui lòng mở Mini App trong Telegram để rút tiền" },
        { status: 400 }
      );
    }

    if (!Number.isFinite(amount) || amount < MIN_WITHDRAW_VND) {
      return NextResponse.json(
        {
          success: false,
          message: `Số tiền rút tối thiểu là ${MIN_WITHDRAW_VND.toLocaleString("vi-VN")}₫`,
        },
        { status: 400 }
      );
    }

    // Check customer has uploaded a bank QR first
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
      `YÊU CẦU RÚT TIỀN MỚI!\n` +
        `Mã lệnh: ${requestCode}\n` +
        `Số tiền rút: ${amount.toLocaleString("vi-VN")}đ\n` +
        `Khách: ${customerName} (${teleTag})\n` +
        `Tele ID: ${userId}\n` +
        `Số dư còn lại sau trừ: ${Number(deducted.rows[0].reward_balance).toLocaleString("vi-VN")}đ\n\n` +
        `Vào trang Web Admin -> tab Rút tiền & QR để quét mã và duyệt!`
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
