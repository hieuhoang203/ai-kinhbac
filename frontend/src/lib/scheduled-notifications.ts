import { dbQuery } from "@/lib/db";
import {
  escapeTelegramHtml,
  notifyAdmins,
  sendTelegramWebAppMessage,
} from "@/lib/telegram-notify";

export interface ScheduledNotificationRow {
  id: number;
  name: string;
  send_hour_vn: number;
  send_minute_vn: number;
  title: string;
  body: string;
  send_telegram: boolean;
  publish_in_app: boolean;
  is_active: boolean;
  last_sent_slot: string | null;
  last_sent_at: string | null;
  last_sent_count: number;
  created_at: string;
  updated_at: string;
}

const DEFAULT_KINH_BAC_SCHEDULES = [
  {
    name: "Chào buổi sáng xứ Kinh Bắc (08:00)",
    send_hour_vn: 8,
    send_minute_vn: 0,
    title: "🌿 CHÀO BUỔI SÁNG AN LÀNH — AI KINH BẮC STORE",
    body: [
      `🎶 "Mỗi khi khách đến chơi nhà,`,
      `Đốt than quạt nước pha trà mời người xơi..."`,
      ``,
      `🌸 Chào buổi sáng quý liền anh, liền chị!`,
      `Sương mai vừa tan trên miền Kinh Bắc, chúc mọi người một ngày mới thật nhiều sức khỏe, tinh thần phơi phới, công việc hanh thông vẹn tròn.`,
      ``,
      `✨ Cần trợ thủ AI đồng hành trong ngày:`,
      `• ChatGPT, Claude, Gemini, Grok...`,
      `• CapCut Pro, Canva Pro, YouTube, Spotify...`,
      `• Thanh toán VietQR tự động 24/7 — nhận tài khoản trong 3 giây, bảo hành tận tâm như tình người Quan họ!`,
      ``,
      `💚 Bấm nút bên dưới để ghé thăm Shop bất cứ lúc nào ạ!`,
    ].join("\n"),
    send_telegram: true,
    publish_in_app: false,
    is_active: true,
  },
  {
    name: "Tiếp năng lượng buổi chiều (15:00)",
    send_hour_vn: 15,
    send_minute_vn: 0,
    title: "🍵 TRÀ CHIỀU TIẾP SỨC — AI KINH BẮC STORE",
    body: [
      `🎶 "Người ơi người ở đừng về,`,
      `Chiều lên nắng nhẹ, ta kề bên nhau..."`,
      ``,
      `☀️ Chào buổi chiều quý liền anh, liền chị!`,
      `Sau giờ nghỉ trưa thư thái, AI Kinh Bắc Store xin gửi chút năng lượng ngọt lành xứ Kinh Bắc để buổi chiều làm việc thật tỉnh táo, bứt tốc hoàn thành mọi mục tiêu.`,
      ``,
      `🚀 Chiều nay cần trợ thủ AI làm việc & giải trí:`,
      `• Viết báo cáo, lập trình, thiết kế, dựng video cực nhanh`,
      `• Giá mềm dễ chọn — giao tự động 3 giây, hỗ trợ chu đáo 24/7`,
      ``,
      `💚 Mời liền anh, liền chị bấm nút bên dưới ghé Shop ạ!`,
    ].join("\n"),
    send_telegram: true,
    publish_in_app: false,
    is_active: true,
  },
];

declare global {
  // eslint-disable-next-line no-var
  var __aishopSchedNotifReady: boolean | undefined;
}

export async function ensureScheduledNotificationsSchema(): Promise<void> {
  if (globalThis.__aishopSchedNotifReady) return;
  await dbQuery(`
    CREATE TABLE IF NOT EXISTS scheduled_notifications (
      id              SERIAL PRIMARY KEY,
      name            VARCHAR(120) NOT NULL,
      send_hour_vn    INTEGER NOT NULL CHECK (send_hour_vn >= 0 AND send_hour_vn <= 23),
      send_minute_vn  INTEGER NOT NULL DEFAULT 0 CHECK (send_minute_vn >= 0 AND send_minute_vn <= 59),
      title           VARCHAR(255) NOT NULL,
      body            TEXT NOT NULL,
      send_telegram   BOOLEAN NOT NULL DEFAULT TRUE,
      publish_in_app  BOOLEAN NOT NULL DEFAULT FALSE,
      is_active       BOOLEAN NOT NULL DEFAULT TRUE,
      last_sent_slot  VARCHAR(32),
      last_sent_at    TIMESTAMPTZ,
      last_sent_count INTEGER NOT NULL DEFAULT 0,
      created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  // Seed default 08:00 & 15:00 Kinh Bắc Quan họ templates if table is empty
  const countRes = await dbQuery<{ cnt: number }>(
    `SELECT COUNT(*)::int AS cnt FROM scheduled_notifications`
  );
  if ((countRes?.rows[0]?.cnt ?? 0) === 0) {
    for (const item of DEFAULT_KINH_BAC_SCHEDULES) {
      await dbQuery(
        `INSERT INTO scheduled_notifications
          (name, send_hour_vn, send_minute_vn, title, body, send_telegram, publish_in_app, is_active)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          item.name,
          item.send_hour_vn,
          item.send_minute_vn,
          item.title,
          item.body,
          item.send_telegram,
          item.publish_in_app,
          item.is_active,
        ]
      );
    }
  }
  globalThis.__aishopSchedNotifReady = true;
}

export function getVietnamNowParts(): {
  dateStr: string;
  hour: number;
  minute: number;
  slotKey: string;
  display: string;
} {
  const now = new Date();
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(now);

  const get = (type: string) => parts.find((p) => p.type === type)?.value || "00";
  const year = get("year");
  const month = get("month");
  const day = get("day");
  const rawHour = Number(get("hour"));
  const hour = rawHour === 24 ? 0 : rawHour;
  const minute = Number(get("minute"));
  const hh = String(hour).padStart(2, "0");
  const mm = String(minute).padStart(2, "0");
  const dateStr = `${year}-${month}-${day}`;
  return {
    dateStr,
    hour,
    minute,
    slotKey: `${dateStr} ${hh}`,
    display: `${hh}:${mm} ${day}/${month}/${year}`,
  };
}

export function formatScheduledTelegramHtml(title: string, body: string): string {
  const safeTitle = escapeTelegramHtml(title.trim());
  const paragraphs = body
    .trim()
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter(Boolean)
    .map((block) => {
      const safeBlock = escapeTelegramHtml(block);
      // Render Quan họ folk verse block inside an elegant Telegram blockquote
      if (block.startsWith("🎶")) {
        return `<blockquote><i>${safeBlock}</i></blockquote>`;
      }
      return safeBlock;
    });

  return [
    `<b>${safeTitle}</b>`,
    `━━━━━━━━━━━━━━━━━━`,
    paragraphs.join("\n\n"),
  ].join("\n");
}

export function resolveMiniAppUrl(hostHeader?: string | null): string {
  const envUrl = (
    process.env.TELEGRAM_MINI_APP_URL ||
    process.env.NEXT_PUBLIC_APP_URL ||
    ""
  ).replace(/\/+$/, "");
  if (envUrl && !envUrl.includes("trycloudflare.com") && !envUrl.includes("localhost")) {
    return envUrl;
  }
  if (hostHeader && !hostHeader.includes("localhost")) {
    return `https://${hostHeader}`;
  }
  return "";
}

export async function dispatchScheduledNotification(
  schedule: ScheduledNotificationRow,
  miniAppUrl: string
): Promise<{ total: number; sent: number; failed: number; inAppCreated: boolean }> {
  let inAppCreated = false;
  if (schedule.publish_in_app) {
    try {
      await dbQuery(
        `INSERT INTO notifications (title, body, type, is_active)
         VALUES ($1, $2, 'ADMIN', TRUE)`,
        [schedule.title, schedule.body]
      );
      inAppCreated = true;
    } catch {
      // non-blocking
    }
  }

  let total = 0;
  let sent = 0;
  let failed = 0;

  if (schedule.send_telegram) {
    const usersRes = await dbQuery<{ telegram_user_id: string }>(
      `SELECT DISTINCT telegram_user_id FROM customers WHERE telegram_user_id IS NOT NULL`
    );
    const userIds = (usersRes?.rows ?? [])
      .map((r) => Number(r.telegram_user_id))
      .filter(Boolean);
    total = userIds.length;

    const htmlText = formatScheduledTelegramHtml(schedule.title, schedule.body);
    const batchSize = 20;
    for (let i = 0; i < userIds.length; i += batchSize) {
      const batch = userIds.slice(i, i + batchSize);
      const results = await Promise.all(
        batch.map((uid) =>
          sendTelegramWebAppMessage(
            uid,
            htmlText,
            "🛍️ Ghé thăm AI Kinh Bắc Store",
            miniAppUrl,
            { parseMode: "HTML", disableWebPagePreview: true }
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
  }

  await dbQuery(
    `UPDATE scheduled_notifications
     SET last_sent_at = NOW(), last_sent_count = $2, updated_at = NOW()
     WHERE id = $1`,
    [schedule.id, sent]
  );

  return { total, sent, failed, inAppCreated };
}

export async function sendTestScheduledToAdmin(
  schedule: ScheduledNotificationRow,
  miniAppUrl: string
): Promise<void> {
  const htmlText =
    `<i>[BẢN XEM THỬ — Lịch ${String(schedule.send_hour_vn).padStart(2, "0")}:${String(
      schedule.send_minute_vn
    ).padStart(2, "0")} hàng ngày]</i>\n\n` +
    formatScheduledTelegramHtml(schedule.title, schedule.body);

  const adminIds = (process.env.TELEGRAM_ADMIN_IDS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  if (adminIds.length > 0) {
    await Promise.all(
      adminIds.map((id) =>
        sendTelegramWebAppMessage(id, htmlText, "🛍️ Ghé thăm AI Kinh Bắc Store", miniAppUrl, {
          parseMode: "HTML",
          disableWebPagePreview: true,
        })
      )
    );
  } else {
    await notifyAdmins(htmlText, { parseMode: "HTML", disableWebPagePreview: true });
  }
}

/**
 * Checks all active schedules matching current Vietnam hour (`Asia/Ho_Chi_Minh`)
 * and atomically dispatches each due schedule at most once per (date + hour) slot.
 */
export async function runDueScheduledNotifications(miniAppUrl: string): Promise<{
  vnTime: string;
  slotKey: string;
  triggered: number;
  results: Array<{
    id: number;
    name: string;
    total: number;
    sent: number;
    failed: number;
    inAppCreated: boolean;
  }>;
}> {
  await ensureScheduledNotificationsSchema();
  const vn = getVietnamNowParts();

  const dueRes = await dbQuery<ScheduledNotificationRow>(
    `SELECT * FROM scheduled_notifications
     WHERE is_active = TRUE
       AND send_hour_vn = $1
       AND send_minute_vn <= $2
       AND COALESCE(last_sent_slot, '') <> $3
     ORDER BY id ASC`,
    [vn.hour, vn.minute, vn.slotKey]
  );

  const candidates = dueRes?.rows ?? [];
  const results: Array<{
    id: number;
    name: string;
    total: number;
    sent: number;
    failed: number;
    inAppCreated: boolean;
  }> = [];

  for (const item of candidates) {
    // Atomic claim so parallel cron invocations can never double-broadcast
    const claim = await dbQuery<ScheduledNotificationRow>(
      `UPDATE scheduled_notifications
       SET last_sent_slot = $2, updated_at = NOW()
       WHERE id = $1 AND COALESCE(last_sent_slot, '') <> $2
       RETURNING *`,
      [item.id, vn.slotKey]
    );
    const claimed = claim?.rows[0];
    if (!claimed) continue;

    const stats = await dispatchScheduledNotification(claimed, miniAppUrl);
    results.push({
      id: claimed.id,
      name: claimed.name,
      ...stats,
    });
  }

  return {
    vnTime: vn.display,
    slotKey: vn.slotKey,
    triggered: results.length,
    results,
  };
}
