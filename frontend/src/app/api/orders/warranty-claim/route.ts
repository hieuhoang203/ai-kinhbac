import { NextRequest, NextResponse } from "next/server";
import { dbQuery } from "@/lib/db";
import { notifyAdmins } from "@/lib/telegram-notify";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      orderId?: number;
      orderCode?: string;
      telegramUserId?: number;
      telegramUsername?: string;
      customerName?: string;
      productName?: string;
      reason?: string;
    };

    const orderCode = String(body?.orderCode || "").trim();
    const reason = String(body?.reason || "").trim();

    if (!orderCode || !reason) {
      return NextResponse.json(
        { success: false, message: "Vui lòng nhập mô tả lỗi cần bảo hành" },
        { status: 400 }
      );
    }

    await dbQuery(
      `INSERT INTO warranty_claims (
        order_id, order_code, telegram_user_id, telegram_username,
        customer_name, product_name, reason, status
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,'OPEN')`,
      [
        body.orderId || null,
        orderCode,
        body.telegramUserId || null,
        body.telegramUsername || null,
        body.customerName || null,
        body.productName || null,
        reason,
      ]
    );

    if (body.orderId) {
      await dbQuery(
        `UPDATE orders SET warranty_note = $2, updated_at = NOW() WHERE id = $1`,
        [body.orderId, `Yêu cầu BH: ${reason}`]
      );
    }

    const teleTag = body.telegramUsername
      ? `@${body.telegramUsername}`
      : body.telegramUserId
        ? `ID ${body.telegramUserId}`
        : "Khách hàng";

    void notifyAdmins(
      `YÊU CẦU BẢO HÀNH MỚI!\n` +
        `Mã đơn: ${orderCode}\n` +
        `Sản phẩm: ${body.productName || "—"}\n` +
        `Khách: ${body.customerName || "—"} (${teleTag})\n` +
        `Tele ID: ${body.telegramUserId || "—"}\n` +
        `Lý do lỗi: ${reason}`
    );

    return NextResponse.json({
      success: true,
      message: "Đã gửi yêu cầu bảo hành tới Admin! Shop sẽ hỗ trợ bạn ngay.",
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Không thể gửi yêu cầu bảo hành";
    return NextResponse.json({ success: false, message }, { status: 500 });
  }
}
