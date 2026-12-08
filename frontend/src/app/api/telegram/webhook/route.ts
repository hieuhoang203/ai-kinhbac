import { NextRequest, NextResponse } from "next/server";

const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || "";
const WEBHOOK_SECRET = process.env.TELEGRAM_WEBHOOK_SECRET || "";
const MINI_APP_URL =
  process.env.TELEGRAM_MINI_APP_URL || process.env.NEXT_PUBLIC_APP_URL || "";
const ADMIN_IDS = (process.env.TELEGRAM_ADMIN_IDS || "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

function isAllowedAdmin(userId?: number): boolean {
  if (ADMIN_IDS.length === 0) return true;
  if (!userId) return false;
  return ADMIN_IDS.includes(String(userId));
}

async function sendTelegramMessage(
  chatId: number,
  text: string,
  button?: { label: string; url: string; mode: "web_app" | "external_url" }
) {
  if (!BOT_TOKEN) return;

  const payload: Record<string, unknown> = {
    chat_id: chatId,
    text,
  };

  if (button && button.url.startsWith("https://")) {
    const inlineButton =
      button.mode === "web_app"
        ? { text: button.label, web_app: { url: button.url } }
        : { text: button.label, url: button.url };

    payload.reply_markup = {
      inline_keyboard: [[inlineButton]],
    };
  }

  await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export async function POST(req: NextRequest) {
  if (WEBHOOK_SECRET) {
    const headerSecret = req.headers.get("x-telegram-bot-api-secret-token");
    if (headerSecret !== WEBHOOK_SECRET) {
      return NextResponse.json({ ok: false }, { status: 401 });
    }
  }

  const update = await req.json().catch(() => null);
  const message = update?.message;
  if (!message?.chat?.id || typeof message?.text !== "string") {
    return NextResponse.json({ ok: true });
  }

  const chatId = Number(message.chat.id);
  const userId = message.from?.id ? Number(message.from.id) : undefined;
  const firstName = String(message.from?.first_name || "bạn");
  const command = message.text.trim().split(/\s+/)[0].toLowerCase();
  const host = req.headers.get("x-forwarded-host") || req.headers.get("host") || "";
  const requestOrigin = host ? `https://${host}` : "";
  const configuredUrl = MINI_APP_URL.replace(/\/+$/, "");
  // If env still points to an expired trycloudflare tunnel or localhost, use the live request domain
  const baseUrl =
    configuredUrl &&
    !configuredUrl.includes("trycloudflare.com") &&
    !configuredUrl.includes("localhost")
      ? configuredUrl
      : requestOrigin || configuredUrl;

  if (command === "/start") {
    await sendTelegramMessage(
      chatId,
      `Xin chào ${firstName}!\n\nChào mừng bạn đến với AI Kinh Bắc Store. Nhấn nút bên dưới để mở cửa hàng Mini App:`,
      baseUrl.startsWith("https://")
        ? { label: "Mở Cửa Hàng AI Kinh Bắc", url: baseUrl, mode: "web_app" }
        : undefined
    );
  } else if (command === "/admin") {
    // Hidden secret command — silently ignored for non-admin users
    if (!isAllowedAdmin(userId)) {
      return NextResponse.json({ ok: true });
    }

    const adminUrl = `${baseUrl}/admin/pricing`;
    await sendTelegramMessage(
      chatId,
      `Chào Admin! Nhấn nút bên dưới để mở trang Web Quản lý giá bán:\n${adminUrl}`,
      baseUrl.startsWith("https://")
        ? { label: "Mở Web Quản Trị Admin", url: adminUrl, mode: "external_url" }
        : undefined
    );
  }

  return NextResponse.json({ ok: true });
}
