import { NextRequest, NextResponse } from "next/server";
import { isAdminRequest } from "@/lib/admin-auth";
import { dbQuery } from "@/lib/db";
import { calculateSellingPrice, getPricingConfigAsync } from "@/lib/pricing";
import { sendTelegramWebAppMessage } from "@/lib/telegram-notify";

export const dynamic = "force-dynamic";

const ALLOWED_TYPES = new Set(["ADMIN", "RESTOCK", "PROMO", "SYSTEM"]);

export async function GET(req: NextRequest) {
  if (!isAdminRequest(req)) {
    return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
  }

  try {
    const res = await dbQuery<{
      id: number;
      title: string;
      body: string;
      type: string;
      metadata: Record<string, unknown> | null;
      is_active: boolean;
      created_at: Date;
    }>(
      `SELECT id, title, body, type, metadata, is_active, created_at
       FROM notifications
       ORDER BY created_at DESC
       LIMIT 100`
    );

    return NextResponse.json({
      success: true,
      notifications: res?.rows ?? [],
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Lỗi đọc danh sách thông báo";
    return NextResponse.json({ success: false, message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  if (!isAdminRequest(req)) {
    return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = (await req.json()) as {
      title?: string;
      body?: string;
      type?: string;
      broadcastToTelegram?: boolean;
      metadata?: {
        productId?: string;
        productName?: string;
        addedQty?: number;
        stockQty?: number;
        priceVnd?: number;
        costPriceVnd?: number;
      } | null;
    };

    const rawType = String(body?.type || "ADMIN").toUpperCase();
    const type = ALLOWED_TYPES.has(rawType) ? rawType : "ADMIN";

    let metadata: Record<string, unknown> | null = null;
    if (body?.metadata && typeof body.metadata === "object") {
      let priceVnd = body.metadata.priceVnd ? Number(body.metadata.priceVnd) : undefined;
      // If upstream source sends costPriceVnd instead of retail price, auto-apply reseller markup!
      if (!priceVnd && body.metadata.costPriceVnd) {
        const cfg = await getPricingConfigAsync();
        priceVnd = calculateSellingPrice(
          body.metadata.productId || "",
          Number(body.metadata.costPriceVnd),
          cfg
        );
      }
      metadata = {
        productId: body.metadata.productId || undefined,
        productName: body.metadata.productName || undefined,
        addedQty:
          body.metadata.addedQty !== undefined ? Number(body.metadata.addedQty) : undefined,
        stockQty:
          body.metadata.stockQty !== undefined ? Number(body.metadata.stockQty) : undefined,
        priceVnd,
      };
    }

    const title = String(body?.title || (type === "RESTOCK" ? "Hàng về" : "")).trim();
    const content = String(
      body?.body ||
        (metadata?.productName
          ? `${metadata.productName} • Thêm: +${metadata.addedQty ?? 1} • Tồn kho: ${metadata.stockQty ?? "—"}`
          : "")
    ).trim();

    if (!title || !content) {
      return NextResponse.json(
        { success: false, message: "Vui lòng nhập đầy đủ Tiêu đề và Nội dung thông báo" },
        { status: 400 }
      );
    }

    const res = await dbQuery(
      `INSERT INTO notifications (title, body, type, metadata, is_active)
       VALUES ($1, $2, $3, $4::jsonb, TRUE)
       RETURNING id, title, body, type, metadata, is_active, created_at`,
      [title, content, type, metadata ? JSON.stringify(metadata) : null]
    );

    let broadcast: { total: number; sent: number; failed: number } | null = null;
    if (body?.broadcastToTelegram) {
      const host = req.headers.get("x-forwarded-host") || req.headers.get("host") || "";
      const envUrl = (process.env.TELEGRAM_MINI_APP_URL || process.env.NEXT_PUBLIC_APP_URL || "").replace(
        /\/+$/,
        ""
      );
      const miniAppUrl =
        envUrl && !envUrl.includes("trycloudflare.com") && !envUrl.includes("localhost")
          ? envUrl
          : host
            ? `https://${host}`
            : "";

      const usersRes = await dbQuery<{ telegram_user_id: string }>(
        "SELECT DISTINCT telegram_user_id FROM customers WHERE telegram_user_id IS NOT NULL"
      );
      const userIds = (usersRes?.rows ?? []).map((r) => Number(r.telegram_user_id)).filter(Boolean);

      const broadcastText =
        type === "RESTOCK" && metadata?.productName
          ? `HÀNG VỀ — AI KINH BẮC\n\n` +
            `${metadata.productName}\n` +
            `+ Thêm mới: ${metadata.addedQty ?? 1}\n` +
            (metadata.stockQty !== undefined ? `• Tồn kho: ${metadata.stockQty}\n` : "") +
            (metadata.priceVnd
              ? `• Giá bán: ${Number(metadata.priceVnd).toLocaleString("vi-VN")}đ\n`
              : "") +
            `\nBấm nút bên dưới để mở Cửa hàng đặt ngay!`
          : `${title}\n\n${content}`;

      let sent = 0;
      let failed = 0;
      const batchSize = 20;
      for (let i = 0; i < userIds.length; i += batchSize) {
        const batch = userIds.slice(i, i + batchSize);
        const results = await Promise.all(
          batch.map((uid) =>
            sendTelegramWebAppMessage(
              uid,
              broadcastText,
              type === "RESTOCK" ? "Mua ngay trong Mini App" : "Mở Cửa Hàng AI Kinh Bắc",
              miniAppUrl
            )
          )
        );
        for (const ok of results) {
          if (ok) sent++;
          else failed++;
        }
        if (i + batchSize < userIds.length) {
          await new Promise((r) => setTimeout(r, 120));
        }
      }
      broadcast = { total: userIds.length, sent, failed };
    }

    return NextResponse.json(
      { success: true, notification: res?.rows[0] ?? null, broadcast },
      { status: 201 }
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : "Không thể tạo thông báo";
    return NextResponse.json({ success: false, message }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  if (!isAdminRequest(req)) {
    return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
  }

  const id = req.nextUrl.searchParams.get("id");
  if (!id || !/^\d+$/.test(id)) {
    return NextResponse.json({ success: false, message: "Thiếu id thông báo" }, { status: 400 });
  }

  try {
    await dbQuery("DELETE FROM notifications WHERE id = $1", [Number(id)]);
    return NextResponse.json({ success: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Không thể xóa thông báo";
    return NextResponse.json({ success: false, message }, { status: 500 });
  }
}
