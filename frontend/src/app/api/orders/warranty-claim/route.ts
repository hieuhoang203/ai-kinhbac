import { NextRequest, NextResponse } from "next/server";
import { dbQuery } from "@/lib/db";
import { escapeTelegramHtml, notifyAdmins } from "@/lib/telegram-notify";
import { parseWarrantySpec } from "@/lib/warranty";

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

    // Reject warranty claims for non-warranty (NW / KBH) products
    if (body.productName && !parseWarrantySpec({ productName: body.productName }).hasWarranty) {
      return NextResponse.json(
        { success: false, message: "Sản phẩm này không áp dụng chế độ bảo hành." },
        { status: 400 }
      );
    }

    if (body.orderId) {
      const orderCheck = await dbQuery<{
        product_name: string | null;
        warranty_policy: string | null;
        warranty_days: number | null;
        warranty_status: string | null;
      }>(
        `SELECT product_name, warranty_policy, warranty_days, warranty_status
         FROM orders WHERE id = $1 LIMIT 1`,
        [body.orderId]
      );
      const ord = orderCheck?.rows[0];
      if (ord) {
        const spec = parseWarrantySpec({
          productName: ord.product_name,
          warrantyPolicy: ord.warranty_policy,
          storedWarrantyDays: ord.warranty_days,
        });
        if (!spec.hasWarranty || ord.warranty_status === "NONE") {
          return NextResponse.json(
            { success: false, message: "Sản phẩm này không áp dụng chế độ bảo hành." },
            { status: 400 }
          );
        }
      }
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
      `🛡️ <b>YÊU CẦU BẢO HÀNH MỚI!</b>\n\n` +
        `🧾 <b>Mã đơn:</b> <code>${escapeTelegramHtml(orderCode)}</code>\n` +
        `📦 <b>Sản phẩm:</b> ${escapeTelegramHtml(body.productName || "—")}\n` +
        `👤 <b>Khách:</b> ${escapeTelegramHtml(body.customerName || "—")} (${escapeTelegramHtml(teleTag)})\n` +
        `🆔 <b>Tele ID:</b> <code>${escapeTelegramHtml(body.telegramUserId || "—")}</code>\n\n` +
        `⚠️ <b>Mô tả lỗi:</b>\n<blockquote>${escapeTelegramHtml(reason)}</blockquote>`,
      { parseMode: "HTML", disableWebPagePreview: true }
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
