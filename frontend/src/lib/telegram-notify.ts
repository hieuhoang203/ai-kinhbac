const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || "";
// Always-notify owner chat (username), independent of TELEGRAM_ADMIN_IDS.
const OWNER_USERNAME = (process.env.TELEGRAM_OWNER_USERNAME || "@hieuhv203").trim();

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

  // Dedupe: username owner + configured numeric admin IDs.
  const targets: string[] = [];
  if (OWNER_USERNAME) targets.push(OWNER_USERNAME);
  for (const id of adminIds) {
    if (!targets.includes(id)) targets.push(id);
  }
  // Never leave admin notifications unsent just because TELEGRAM_ADMIN_IDS
  // is missing — the owner username is the guaranteed fallback.
  if (!targets.length) return;
  await Promise.all(targets.map((id) => sendTelegramText(id, text)));
}
