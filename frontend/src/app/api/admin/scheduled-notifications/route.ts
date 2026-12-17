import { NextRequest, NextResponse } from "next/server";
import { isAdminRequest } from "@/lib/admin-auth";
import { dbQuery } from "@/lib/db";
import {
  dispatchScheduledNotification,
  ensureScheduledNotificationsSchema,
  resolveMiniAppUrl,
  sendTestScheduledToAdmin,
  type ScheduledNotificationRow,
} from "@/lib/scheduled-notifications";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  if (!isAdminRequest(req)) {
    return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
  }
  try {
    await ensureScheduledNotificationsSchema();
    const res = await dbQuery<ScheduledNotificationRow>(
      `SELECT * FROM scheduled_notifications ORDER BY send_hour_vn ASC, send_minute_vn ASC, id ASC`
    );
    return NextResponse.json({ success: true, schedules: res?.rows ?? [] });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Lỗi tải lịch thông báo";
    return NextResponse.json({ success: false, message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  if (!isAdminRequest(req)) {
    return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
  }
  try {
    await ensureScheduledNotificationsSchema();
    const body = (await req.json().catch(() => null)) as {
      action?: "create" | "test_admin" | "run_now";
      id?: number;
      name?: string;
      sendHourVn?: number;
      sendMinuteVn?: number;
      title?: string;
      body?: string;
      sendTelegram?: boolean;
      publishInApp?: boolean;
      isActive?: boolean;
    } | null;

    const host = req.headers.get("x-forwarded-host") || req.headers.get("host");
    const miniAppUrl = resolveMiniAppUrl(host);

    if (body?.action === "test_admin" && body.id) {
      const res = await dbQuery<ScheduledNotificationRow>(
        `SELECT * FROM scheduled_notifications WHERE id = $1 LIMIT 1`,
        [Number(body.id)]
      );
      const item = res?.rows[0];
      if (!item) {
        return NextResponse.json({ success: false, message: "Không tìm thấy lịch thông báo" }, { status: 404 });
      }
      await sendTestScheduledToAdmin(item, miniAppUrl);
      return NextResponse.json({
        success: true,
        message: `Đã gửi bản xem thử "${item.name}" về Telegram Admin!`,
      });
    }

    if (body?.action === "run_now" && body.id) {
      const res = await dbQuery<ScheduledNotificationRow>(
        `SELECT * FROM scheduled_notifications WHERE id = $1 LIMIT 1`,
        [Number(body.id)]
      );
      const item = res?.rows[0];
      if (!item) {
        return NextResponse.json({ success: false, message: "Không tìm thấy lịch thông báo" }, { status: 404 });
      }
      const stats = await dispatchScheduledNotification(item, miniAppUrl);
      return NextResponse.json({
        success: true,
        stats,
        message: `Đã bắn ngay "${item.name}" tới ${stats.sent}/${stats.total} khách Telegram!`,
      });
    }

    const name = String(body?.name || "").trim();
    const title = String(body?.title || "").trim();
    const content = String(body?.body || "").trim();
    const sendHourVn = Math.min(23, Math.max(0, Math.round(Number(body?.sendHourVn ?? 8))));
    const sendMinuteVn = Math.min(59, Math.max(0, Math.round(Number(body?.sendMinuteVn ?? 0))));

    if (!title || !content) {
      return NextResponse.json(
        { success: false, message: "Vui lòng nhập Tiêu đề và Nội dung thông báo" },
        { status: 400 }
      );
    }

    const displayName =
      name ||
      `Lịch ${String(sendHourVn).padStart(2, "0")}:${String(sendMinuteVn).padStart(2, "0")} hàng ngày`;

    const inserted = await dbQuery<ScheduledNotificationRow>(
      `INSERT INTO scheduled_notifications
        (name, send_hour_vn, send_minute_vn, title, body, send_telegram, publish_in_app, is_active)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING *`,
      [
        displayName,
        sendHourVn,
        sendMinuteVn,
        title,
        content,
        body?.sendTelegram !== false,
        Boolean(body?.publishInApp),
        body?.isActive !== false,
      ]
    );

    return NextResponse.json(
      {
        success: true,
        schedule: inserted?.rows[0] ?? null,
        message: `Đã tạo lịch thông báo "${displayName}"!`,
      },
      { status: 201 }
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : "Không thể lưu lịch thông báo";
    return NextResponse.json({ success: false, message }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  if (!isAdminRequest(req)) {
    return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
  }
  try {
    await ensureScheduledNotificationsSchema();
    const body = (await req.json().catch(() => null)) as {
      id?: number;
      name?: string;
      sendHourVn?: number;
      sendMinuteVn?: number;
      title?: string;
      body?: string;
      sendTelegram?: boolean;
      publishInApp?: boolean;
      isActive?: boolean;
    } | null;

    if (!body?.id) {
      return NextResponse.json({ success: false, message: "Thiếu id lịch thông báo" }, { status: 400 });
    }

    const updated = await dbQuery<ScheduledNotificationRow>(
      `UPDATE scheduled_notifications
       SET name = COALESCE($2, name),
           send_hour_vn = COALESCE($3, send_hour_vn),
           send_minute_vn = COALESCE($4, send_minute_vn),
           title = COALESCE($5, title),
           body = COALESCE($6, body),
           send_telegram = COALESCE($7, send_telegram),
           publish_in_app = COALESCE($8, publish_in_app),
           is_active = COALESCE($9, is_active),
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [
        Number(body.id),
        body.name !== undefined ? String(body.name).trim() || null : null,
        body.sendHourVn !== undefined
          ? Math.min(23, Math.max(0, Math.round(Number(body.sendHourVn))))
          : null,
        body.sendMinuteVn !== undefined
          ? Math.min(59, Math.max(0, Math.round(Number(body.sendMinuteVn))))
          : null,
        body.title !== undefined ? String(body.title).trim() || null : null,
        body.body !== undefined ? String(body.body).trim() || null : null,
        body.sendTelegram !== undefined ? Boolean(body.sendTelegram) : null,
        body.publishInApp !== undefined ? Boolean(body.publishInApp) : null,
        body.isActive !== undefined ? Boolean(body.isActive) : null,
      ]
    );

    return NextResponse.json({
      success: true,
      schedule: updated?.rows[0] ?? null,
      message: "Đã cập nhật lịch thông báo!",
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Không thể cập nhật lịch thông báo";
    return NextResponse.json({ success: false, message }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  if (!isAdminRequest(req)) {
    return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
  }
  const id = req.nextUrl.searchParams.get("id");
  if (!id || !/^\d+$/.test(id)) {
    return NextResponse.json({ success: false, message: "Thiếu id lịch thông báo" }, { status: 400 });
  }
  try {
    await ensureScheduledNotificationsSchema();
    await dbQuery(`DELETE FROM scheduled_notifications WHERE id = $1`, [Number(id)]);
    return NextResponse.json({ success: true, message: "Đã xóa lịch thông báo!" });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Không thể xóa lịch thông báo";
    return NextResponse.json({ success: false, message }, { status: 500 });
  }
}
