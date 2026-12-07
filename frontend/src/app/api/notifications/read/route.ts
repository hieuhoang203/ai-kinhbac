import { NextRequest, NextResponse } from "next/server";
import { dbQuery } from "@/lib/db";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      telegramUserId?: number;
      notificationId?: number;
      read?: boolean;
      markAll?: boolean;
    };

    const userId = body.telegramUserId ? Number(body.telegramUserId) : null;
    if (!userId) {
      // Guest browser users persist read state in localStorage
      return NextResponse.json({ success: true });
    }

    if (body.markAll) {
      await dbQuery(
        `INSERT INTO notification_reads (notification_id, telegram_user_id)
         SELECT id, $1 FROM notifications WHERE is_active = TRUE
         ON CONFLICT (notification_id, telegram_user_id) DO NOTHING`,
        [userId]
      );
      return NextResponse.json({ success: true });
    }

    if (!body.notificationId) {
      return NextResponse.json(
        { success: false, message: "Thiếu notificationId" },
        { status: 400 }
      );
    }

    const markRead = body.read !== false;
    if (markRead) {
      await dbQuery(
        `INSERT INTO notification_reads (notification_id, telegram_user_id)
         VALUES ($1, $2)
         ON CONFLICT (notification_id, telegram_user_id) DO NOTHING`,
        [Number(body.notificationId), userId]
      );
    } else {
      await dbQuery(
        `DELETE FROM notification_reads
         WHERE notification_id = $1 AND telegram_user_id = $2`,
        [Number(body.notificationId), userId]
      );
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Không thể cập nhật trạng thái đọc";
    return NextResponse.json({ success: false, message }, { status: 500 });
  }
}
