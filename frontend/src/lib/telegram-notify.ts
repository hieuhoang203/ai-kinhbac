const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || "";
// Always-notify owner chat (username), independent of TELEGRAM_ADMIN_IDS.
const OWNER_USERNAME = (process.env.TELEGRAM_OWNER_USERNAME || "@hieuhv203").trim();

export function escapeTelegramHtml(input: unknown): string {
  return String(input ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

export interface TelegramSendOptions {
  parseMode?: "HTML";
  disableWebPagePreview?: boolean;
}

export async function sendTelegramText(
  chatId: number | string,
  text: string,
  options?: TelegramSendOptions
): Promise<boolean> {
  if (!BOT_TOKEN || !chatId) return false;
  try {
    const payload: Record<string, unknown> = {
      chat_id: chatId,
      text,
    };
    if (options?.parseMode) {
      payload.parse_mode = options.parseMode;
    }
    if (options?.disableWebPagePreview) {
      payload.disable_web_page_preview = true;
    }

    const res = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      cache: "no-store",
    });

    if (res.ok) return true;

    // Safe fallback: if HTML parsing ever fails on unexpected characters, strip tags and retry plain text
    if (options?.parseMode === "HTML") {
      const plain = text
        .replace(/<\/?(?:b|i|u|s|code|pre|blockquote|a[^>]*)>/gi, "")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&amp;/g, "&");
      const retry = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: chatId,
          text: plain,
          disable_web_page_preview: Boolean(options?.disableWebPagePreview),
        }),
        cache: "no-store",
      });
      return retry.ok;
    }

    return false;
  } catch {
    return false;
  }
}

export async function sendTelegramWebAppMessage(
  chatId: number | string,
  text: string,
  buttonLabel: string,
  webAppUrl: string,
  options?: TelegramSendOptions
): Promise<boolean> {
  if (!BOT_TOKEN || !chatId) return false;
  try {
    const payload: Record<string, unknown> = {
      chat_id: chatId,
      text,
    };
    if (options?.parseMode) {
      payload.parse_mode = options.parseMode;
    }
    if (options?.disableWebPagePreview) {
      payload.disable_web_page_preview = true;
    }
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
    if (res.ok) return true;

    if (options?.parseMode === "HTML") {
      const plain = text
        .replace(/<\/?(?:b|i|u|s|code|pre|blockquote|a[^>]*)>/gi, "")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&amp;/g, "&");
      const fallbackPayload: Record<string, unknown> = {
        chat_id: chatId,
        text: plain,
        disable_web_page_preview: Boolean(options?.disableWebPagePreview),
      };
      if (payload.reply_markup) {
        fallbackPayload.reply_markup = payload.reply_markup;
      }
      const retry = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(fallbackPayload),
        cache: "no-store",
      });
      return retry.ok;
    }
    return false;
  } catch {
    return false;
  }
}

export async function notifyAdmins(
  text: string,
  options?: TelegramSendOptions
): Promise<void> {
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
  await Promise.all(targets.map((id) => sendTelegramText(id, text, options)));
}
