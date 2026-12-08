const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || "";

export async function sendTelegramText(chatId: number | string, text: string): Promise<boolean> {
  if (!BOT_TOKEN || !chatId) return false;
  try {
    const res = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text,
      }),
      cache: "no-store",
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function sendTelegramWebAppMessage(
  chatId: number | string,
  text: string,
  buttonLabel: string,
  webAppUrl: string
): Promise<boolean> {
  if (!BOT_TOKEN || !chatId) return false;
  try {
    const payload: Record<string, unknown> = {
      chat_id: chatId,
      text,
    };
    if (webAppUrl && webAppUrl.startsWith("https://")) {
      payload.reply_markup = {
        inline_keyboard: [[{ text: buttonLabel, web_app: { url: webAppUrl } }]],
      };
    }
    const res = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      cache: "no-store",
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function notifyAdmins(text: string): Promise<void> {
  const adminIds = (process.env.TELEGRAM_ADMIN_IDS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  if (!adminIds.length) return;
  await Promise.all(adminIds.map((id) => sendTelegramText(id, text)));
}
