import { NextRequest, NextResponse } from "next/server";
import { dbQuery } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const userIdRaw = req.nextUrl.searchParams.get("telegramUserId");
  const telegramUserId = userIdRaw && /^\d+$/.test(userIdRaw) ? Number(userIdRaw) : null;

  try {
    const res = telegramUserId
      ? await dbQuery<{
          id: number;
          title: string;
          body: string;
          type: string;
          metadata: Record<string, unknown> | null;
          created_at: Date;
          is_read: boolean;
        }>(
          `SELECT n.id, n.title, n.body, n.type, n.metadata, n.created_at,
                  (nr.notification_id IS NOT NULL) AS is_read
           FROM notifications n
           LEFT JOIN notification_reads nr
             ON nr.notification_id = n.id AND nr.telegram_user_id = $1
           WHERE n.is_active = TRUE
           ORDER BY n.created_at DESC, n.id DESC
           LIMIT 100`,
          [telegramUserId]
        )
      : await dbQuery<{
          id: number;
          title: string;
          body: string;
          type: string;
          metadata: Record<string, unknown> | null;
          created_at: Date;
          is_read: boolean;
        }>(
          `SELECT id, title, body, type, metadata, created_at, FALSE AS is_read
           FROM notifications
           WHERE is_active = TRUE
           ORDER BY created_at DESC, id DESC
           LIMIT 100`
        );

    const notifications = (res?.rows ?? []).map((r) => ({
      id: Number(r.id),
      title: r.title,
      body: r.body,
      type: r.type,
      metadata: r.metadata ?? null,
      isRead: Boolean(r.is_read),
      createdAt: new Date(r.created_at).toISOString(),
    }));

    return NextResponse.json({ success: true, notifications });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Lỗi tải thông báo";
    return NextResponse.json({ success: false, message, notifications: [] }, { status: 500 });
  }
}
