import { extractAccountInfoOnly, normalizeSupplierDelivery } from "@/lib/delivery-normalizer";
import { logSourceApiCall, safeHeaders } from "@/lib/source-api-log";
import type { SourceCode } from "@/types";

export const LEHAI_BASE_URL = (
  process.env.LEHAI_BASE_URL || "https://api.lehaipremium.me"
).replace(/\/+$/, "");

export function getLehaiApiKey(): string {
  return (process.env.LEHAI_API_KEY || "").trim();
}

export function isLehaiConfigured(): boolean {
  return getLehaiApiKey().length > 0;
}

export interface LehaiBuyerProduct {
  _id: string;
  product_name: string;
  product_name_raw?: string;
  icon?: string;
  pricing: number;
  description?: string;
  description_raw?: string;
  walletCurrency: string;
  walletPricing: number;
  walletPricingText?: string;
  usdPricing?: number | null;
  isSlotProduct?: boolean;
  slotDurations?: unknown[];
  requiresCustomerEmail?: boolean;
  purchaseType?: "instant" | "chatgpt_business" | string;
  maxQuantityPerOrder?: number;
  purchaseEndpoint?: string;
  requiresCustomerEmails?: boolean;
  asynchronousDelivery?: boolean;
  requiresSlotMonths?: boolean;
  quantityFixed?: number | null;
  slotPricingMode?: string | null;
  promotions?: Array<Record<string, unknown>>;
  stats?: {
    available: number;
  };
}

export interface LehaiBalanceResponse {
  success: boolean;
  lang?: string;
  walletCurrency: string;
  balance: number;
  balanceText?: string;
  usdtBalance?: number;
  usdtBalanceText?: string;
  walletStatus?: string;
  updatedAt?: string | null;
}

export interface LehaiDeliveredAccount {
  productItemId?: string | null;
  user: string;
  password?: string | null;
  verifyEmail?: string | null;
  deliveredAt?: string;
}

interface LehaiPurchaseResponse {
  success: boolean;
  lang?: string;
  walletCurrency?: string;
  orderCode: string;
  productType?: string;
  quantity?: number;
  bonusQuantity?: number;
  finalQuantity?: number;
  originalAmount?: number;
  discountPercent?: number;
  discountAmount?: number;
  amount?: number;
  amountText?: string;
  balance?: number;
  balanceText?: string;
  deliveredAccounts?: LehaiDeliveredAccount[];
}

interface LehaiBusinessOrderResponse {
  success: boolean;
  orderCode: string;
  productType?: string;
  quantity?: number;
  emails?: string[];
  status: "processing" | "completed" | "manual_review" | "refunded" | "failed" | string;
  terminal: boolean;
  message?: string;
  walletCurrency?: string;
  amount?: number;
  amountText?: string;
  balance?: number;
  balanceText?: string;
  statusUrl?: string;
  createdAt?: string;
  updatedAt?: string;
  invitations?: Array<{
    email: string;
    status: "pending" | "invited" | "manual_review" | "failed" | string;
  }>;
}

interface LehaiErrorPayload {
  detail?: string;
  errorCode?: string;
  errors?: Array<Record<string, unknown>> | null;
}

export interface LehaiCategoryClassification {
  slug: string;
  displayName: string;
}

/**
 * Classifies flat LeHai products (which do not include a category field from the API)
 * into clean, consistent categories so Admin can toggle ON/OFF or merge each category.
 *
 * Order matters: test & internal tools are matched first so `tool_regchatgpt` or
 * `tool_gemini18m` are never mixed into consumer ChatGPT / Gemini categories.
 */
export function classifyLehaiProductCategory(
  product: Pick<LehaiBuyerProduct, "_id" | "product_name" | "product_name_raw" | "purchaseType">
): LehaiCategoryClassification {
  const id = String(product._id || "").toLowerCase();
  const name = String(product.product_name || product.product_name_raw || "");
  const hay = `${id} ${name}`;

  if (/^test/i.test(id) || /\btest\s*api\b/i.test(name)) {
    return { slug: "test-api", displayName: "Test API" };
  }
  if (/^tool_/i.test(id) || /\b(tool|extractor|source\s*bot)\b/i.test(name)) {
    return { slug: "tool-source", displayName: "Tool / Source" };
  }
  if (/^sms_/i.test(id) || /\b(thuê\s*số|xác\s*minh|hotmail|outlook|mail\s*trắng)\b/i.test(name)) {
    return { slug: "mail-otp", displayName: "Mail / OTP" };
  }
  if (product.purchaseType === "chatgpt_business" || /chat\s*gpt|\bgpt\b|openai|sora/i.test(hay)) {
    return { slug: "chatgpt", displayName: "ChatGPT" };
  }
  if (/claude/i.test(hay)) {
    return { slug: "claude", displayName: "Claude" };
  }
  if (/gemini|\bgg\s*pro\b|\bgmn\b/i.test(hay)) {
    return { slug: "gemini", displayName: "Gemini" };
  }
  if (/cap\s*cut/i.test(hay)) {
    return { slug: "capcut", displayName: "CapCut" };
  }
  if (/canva/i.test(hay)) {
    return { slug: "canva", displayName: "Canva" };
  }
  if (/notion/i.test(hay)) {
    return { slug: "notion", displayName: "Notion" };
  }
  if (/\bm365\b|microsoft\s*365|office\s*365/i.test(hay)) {
    return { slug: "microsoft-365", displayName: "Microsoft 365" };
  }
  if (/net\s*flix/i.test(hay)) {
    return { slug: "netflix", displayName: "Netflix" };
  }
  if (/muse\s*ai/i.test(hay)) {
    return { slug: "muse-ai", displayName: "Muse AI" };
  }
  if (/locket/i.test(hay)) {
    return { slug: "locket", displayName: "Locket" };
  }
  if (/duolingo|super\s*12m/i.test(hay)) {
    return { slug: "duolingo", displayName: "Duolingo" };
  }
  if (/linkedin/i.test(hay)) {
    return { slug: "linkedin", displayName: "LinkedIn" };
  }
  if (/spotify/i.test(hay)) {
    return { slug: "spotify", displayName: "Spotify" };
  }
  if (/you\s*tube|\bytb\b/i.test(hay)) {
    return { slug: "youtube", displayName: "YouTube" };
  }
  if (/grok/i.test(hay)) {
    return { slug: "grok", displayName: "Grok" };
  }
  if (/figma/i.test(hay)) {
    return { slug: "figma", displayName: "Figma" };
  }
  if (/eleven\s*labs?/i.test(hay)) {
    return { slug: "elevenlabs", displayName: "ElevenLabs" };
  }
  if (/cursor/i.test(hay)) {
    return { slug: "cursor", displayName: "Cursor" };
  }

  return { slug: "khac", displayName: "Khác" };
}

/**
 * Strips supplier branding, Telegram channel links, support handles, and duplicate
 * English sections from LeHai product descriptions for clean white-label display.
 */
export function sanitizeLehaiDescription(raw?: string | null): string | null {
  if (!raw) return null;

  let text = raw
    .replace(/\r\n/g, "\n")
    .replace(/<tg-emoji[^>]*>.*?<\/tg-emoji>/gi, "")
    .replace(/<[^>]+>/g, "");

  // Drop duplicate English block (LeHai appends 🇬🇧 ENGLISH or ============== English section)
  const engMarkerIdx = text.search(/\n?\s*(?:🇬🇧\s*ENGLISH|={6,}\s*\n\s*(?:💭|Format:))/i);
  if (engMarkerIdx > 0) {
    text = text.slice(0, engMarkerIdx);
  }

  // Remove Vietnamese header badge and supplier Telegram/contact lines
  const lines = text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => {
      if (!line) return true;
      if (/^🇻🇳\s*TIẾNG\s*VIỆT$/i.test(line)) return false;
      if (/^[━─═=\-_]{4,}$/.test(line)) return false;
      if (/t\.me\/lehai|lehaipreshopnoti|lehaipremium|@arjso1612sp|@lehai/i.test(line)) {
        return false;
      }
      if (/^xem\s+kỹ\s+\/hdsd/i.test(line)) return false;
      if (/^cảm\s+ơn\s+bạn\s+đã\s+mua\s+hàng/i.test(line)) return false;
      if (/send\s+the\s+key\s+along\s+with|upgrade\s+to\s+@/i.test(line)) return false;
      return true;
    });

  const cleaned = lines
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  return cleaned || null;
}

/**
 * Formats LeHai `deliveredAccounts[]` into the unified AI Kinh Bắc credential text.
 * Supports accounts (`user` + `password` + `verifyEmail`) AND keys/links/raw lines (`user` only).
 */
export function formatLehaiDeliveredAccounts(
  accounts: LehaiDeliveredAccount[]
): string | undefined {
  if (!Array.isArray(accounts) || accounts.length === 0) return undefined;

  const formatted = accounts
    .map((acc, idx) => {
      const user = typeof acc.user === "string" ? extractAccountInfoOnly(acc.user) : "";
      const password = typeof acc.password === "string" ? acc.password.trim() : "";
      const verifyEmail = typeof acc.verifyEmail === "string" ? acc.verifyEmail.trim() : "";

      const lines: string[] = [];
      if (accounts.length > 1) {
        lines.push(`--- Sản phẩm #${idx + 1} ---`);
      }

      if (password || verifyEmail) {
        if (user) lines.push(`Tài khoản: ${user}`);
        if (password) lines.push(`Mật khẩu: ${password}`);
        if (verifyEmail) lines.push(`Email xác minh: ${verifyEmail}`);
      } else if (user) {
        // Key / link / cookie / already-formatted `Gmail|Password|2FA`
        lines.push(user);
      }

      return lines.join("\n");
    })
    .filter(Boolean)
    .join("\n\n")
    .trim();

  return formatted || undefined;
}

/**
 * Formats LeHai ChatGPT Business invitation results into unified AI Kinh Bắc delivery text.
 */
export function formatLehaiBusinessDelivery(order: LehaiBusinessOrderResponse): string {
  const invitations = Array.isArray(order.invitations) ? order.invitations : [];
  if (invitations.length === 0) {
    const emailList = Array.isArray(order.emails) ? order.emails.join("\n") : "";
    return emailList
      ? `Email nâng cấp ChatGPT Business:\n${emailList}\nTrạng thái: Đã gửi lời mời thành công. Vui lòng kiểm tra hộp thư để chấp nhận lời mời vào Workspace.`
      : "Đã gửi lời mời ChatGPT Business thành công. Vui lòng kiểm tra email để chấp nhận lời mời.";
  }

  const lines = invitations.map((inv) => {
    const statusLabel =
      inv.status === "invited"
        ? "Đã gửi lời mời thành công"
        : inv.status === "pending"
          ? "Đang gửi lời mời"
          : inv.status === "manual_review"
            ? "Đang kiểm tra thủ công"
            : "Gửi lời mời thất bại";
    return `${inv.email} — ${statusLabel}`;
  });

  return [
    "Kết quả mời ChatGPT Business:",
    ...lines,
    "Vui lòng kiểm tra hộp thư (kể cả mục Spam/Quảng cáo) và chấp nhận lời mời từ OpenAI.",
  ].join("\n");
}

function normalizeLehaiIdempotencyKey(raw: string): string {
  const cleaned = raw.replace(/[^A-Za-z0-9._:-]/g, "_");
  const prefixed = cleaned.length >= 8 ? cleaned : `akb_ord_${cleaned}`;
  return prefixed.slice(0, 128);
}

function parseRetryAfterMs(headers: Headers, defaultMs = 1500): number {
  const raw = headers.get("retry-after");
  if (!raw) return defaultMs;
  const sec = Number(raw);
  if (Number.isFinite(sec) && sec > 0) {
    return Math.min(Math.max(sec * 1000, 500), 8000);
  }
  return defaultMs;
}

function formatLehaiErrorMessage(
  status: number,
  errorCode: string | null,
  detail: string | null
): string {
  switch (errorCode) {
    case "CHANNEL_MEMBERSHIP_REQUIRED":
      return "LEHAI: Tài khoản Telegram gắn API key chưa tham gia channel @lehaipreshopnoti (CHANNEL_MEMBERSHIP_REQUIRED)";
    case "TELEGRAM_OWNER_REQUIRED":
      return "LEHAI: API key chưa được liên kết tài khoản Telegram chủ sở hữu (TELEGRAM_OWNER_REQUIRED)";
    case "API_KEY_SCOPE_DENIED":
      return "LEHAI: API key không có quyền mua hàng purchase:write (API_KEY_SCOPE_DENIED)";
    case "INVALID_API_KEY":
      return "LEHAI: API key không hợp lệ hoặc đã bị tắt (INVALID_API_KEY)";
    case "INSUFFICIENT_BALANCE":
      return "LEHAI: Ví nguồn không đủ số dư VND/USDT (INSUFFICIENT_BALANCE)";
    case "INVENTORY_NOT_ENOUGH":
      return "LEHAI: Kho nguồn không đủ tồn kho (INVENTORY_NOT_ENOUGH)";
    case "WALLET_FROZEN":
      return "LEHAI: Ví nguồn đang bị khóa (WALLET_FROZEN)";
    case "DELIVERY_REQUIRES_REVIEW":
      return "LEHAI: DELIVERY_REQUIRES_REVIEW — Giữ nguyên mã đơn, liên hệ hỗ trợ LeHai kiểm tra, không tạo đơn mới";
    case "IDEMPOTENCY_CONFLICT":
      return "LEHAI: Trùng idempotency_key với dữ liệu khác (IDEMPOTENCY_CONFLICT)";
    case "ORDER_REFUNDED":
      return "LEHAI: Đơn hàng đã được hoàn tiền về ví nguồn (ORDER_REFUNDED)";
    case "ORDER_CLOSED":
      return "LEHAI: Đơn hàng đã đóng/hủy phía nguồn (ORDER_CLOSED)";
    case "BUSINESS_ENDPOINT_REQUIRED":
      return "LEHAI: Sản phẩm ChatGPT Business yêu cầu gọi endpoint chatgpt-business (BUSINESS_ENDPOINT_REQUIRED)";
    default:
      return detail
        ? `LEHAI (${errorCode || `HTTP ${status}`}): ${detail}`
        : `LEHAI trả lỗi HTTP ${status}`;
  }
}

export async function fetchLehaiRawProducts(): Promise<{
  ok: boolean;
  products: LehaiBuyerProduct[];
  error?: string;
}> {
  const apiKey = getLehaiApiKey();
  if (!apiKey) {
    return { ok: false, products: [], error: "Chưa cấu hình LEHAI_API_KEY" };
  }

  const url = `${LEHAI_BASE_URL}/api/telegram-buyer/products`;
  let lastError = "Không thể kết nối LeHai API";

  for (let attempt = 0; attempt <= 1; attempt++) {
    try {
      const res = await fetch(url, {
        method: "GET",
        headers: {
          "X-API-Key": apiKey,
          Accept: "application/json",
          "User-Agent": "AiShop-MiniApp/1.0",
        },
        cache: "no-store",
        signal: AbortSignal.timeout(10_000),
      });

      if (res.status === 429 && attempt === 0) {
        await new Promise((r) => setTimeout(r, parseRetryAfterMs(res.headers, 1200)));
        continue;
      }

      const json = (await res.json().catch(() => null)) as
        | ({ success?: boolean; products?: LehaiBuyerProduct[] } & LehaiErrorPayload)
        | null;

      if (res.ok && json?.success && Array.isArray(json.products)) {
        return { ok: true, products: json.products };
      }

      const errCode = res.headers.get("x-error-code") || json?.errorCode || null;
      lastError = formatLehaiErrorMessage(res.status, errCode, json?.detail || null);
      if (res.status >= 400 && res.status < 500 && res.status !== 429) {
        break;
      }
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }

    if (attempt === 0) {
      await new Promise((r) => setTimeout(r, 500));
    }
  }

  return { ok: false, products: [], error: lastError };
}

export async function fetchLehaiBalanceRaw(timeoutMs = 4500): Promise<{
  ok: boolean;
  data?: LehaiBalanceResponse;
  error?: string;
}> {
  const apiKey = getLehaiApiKey();
  if (!apiKey) {
    return { ok: false, error: "Chưa cấu hình LEHAI_API_KEY" };
  }

  try {
    const res = await fetch(`${LEHAI_BASE_URL}/api/telegram-buyer/balance`, {
      method: "GET",
      headers: {
        "X-API-Key": apiKey,
        Accept: "application/json",
        "User-Agent": "AiShop-Fulfillment/1.0",
      },
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
    });

    const json = (await res.json().catch(() => null)) as
      | (LehaiBalanceResponse & LehaiErrorPayload)
      | null;

    if (res.ok && json?.success && json.balance != null) {
      return { ok: true, data: json };
    }

    const errCode = res.headers.get("x-error-code") || json?.errorCode || null;
    return {
      ok: false,
      error: formatLehaiErrorMessage(res.status, errCode, json?.detail || null),
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export interface LehaiOrderResult {
  success: boolean;
  sourceCode: SourceCode;
  orderCode?: string;
  deliveredText?: string;
  refunded?: boolean;
  requiresManualReview?: boolean;
  message?: string;
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function parseUniqueBusinessEmails(raw?: string): string[] {
  if (!raw) return [];
  const seen = new Set<string>();
  const emails: string[] = [];
  for (const part of raw.split(/[\r\n,;]+/)) {
    const clean = part.trim().toLowerCase();
    if (!clean || !EMAIL_REGEX.test(clean) || seen.has(clean)) continue;
    seen.add(clean);
    emails.push(clean);
  }
  return emails;
}

async function placeLehaiBusinessOrder(input: {
  rawProductId: string;
  clientOrderCode: string;
  customerEmail?: string;
  idempotencyKey: string;
  apiKey: string;
}): Promise<LehaiOrderResult> {
  const emails = parseUniqueBusinessEmails(input.customerEmail);
  if (emails.length === 0) {
    return {
      success: false,
      sourceCode: "LEHAI",
      message: "LEHAI: Sản phẩm ChatGPT Business yêu cầu ít nhất 1 địa chỉ email hợp lệ.",
    };
  }

  const createUrl = `${LEHAI_BASE_URL}/api/telegram-buyer/chatgpt-business/orders`;
  const headers = {
    "X-API-Key": input.apiKey,
    "Content-Type": "application/json",
    Accept: "application/json",
    "User-Agent": "AiShop-MiniApp/1.0",
  };
  const bodyObj = {
    product_id: input.rawProductId,
    emails,
    idempotency_key: input.idempotencyKey,
  };
  const bodyText = JSON.stringify(bodyObj);

  let createdOrder: LehaiBusinessOrderResponse | null = null;
  let lastErrMsg = "LEHAI ChatGPT Business purchase failed";

  for (let attempt = 1; attempt <= 3; attempt++) {
    const startedAt = Date.now();
    try {
      const res = await fetch(createUrl, {
        method: "POST",
        headers,
        body: bodyText,
        cache: "no-store",
        signal: AbortSignal.timeout(25_000),
      });
      const responseText = await res.text();
      await logSourceApiCall({
        sourceCode: "LEHAI",
        method: "POST",
        url: createUrl,
        requestBody: bodyText,
        requestHeaders: safeHeaders(headers),
        responseStatus: res.status,
        responseBody: responseText,
        durationMs: Date.now() - startedAt,
        attempt,
        orderCode: input.clientOrderCode,
        error: res.ok || res.status === 202 ? null : `HTTP ${res.status}`,
      });

      let json: (LehaiBusinessOrderResponse & LehaiErrorPayload) | null = null;
      try {
        json = JSON.parse(responseText);
      } catch {
        json = null;
      }

      if ((res.status === 202 || res.ok) && json?.success && json.orderCode) {
        createdOrder = json;
        break;
      }

      const errorCode = res.headers.get("x-error-code") || json?.errorCode || null;
      lastErrMsg = formatLehaiErrorMessage(res.status, errorCode, json?.detail || null);

      if (res.status === 500 || errorCode === "DELIVERY_REQUIRES_REVIEW") {
        return {
          success: false,
          sourceCode: "LEHAI",
          requiresManualReview: true,
          message: lastErrMsg,
        };
      }

      const retryable =
        res.status === 429 ||
        res.status === 503 ||
        (res.status === 409 && errorCode === "PURCHASE_IN_PROGRESS");

      if (!retryable || attempt >= 3) {
        return {
          success: false,
          sourceCode: "LEHAI",
          refunded: errorCode === "ORDER_REFUNDED",
          message: lastErrMsg,
        };
      }

      await new Promise((r) => setTimeout(r, parseRetryAfterMs(res.headers, 1500)));
    } catch (err) {
      lastErrMsg = `Lỗi kết nối LEHAI: ${err instanceof Error ? err.message : String(err)}`;
      await logSourceApiCall({
        sourceCode: "LEHAI",
        method: "POST",
        url: createUrl,
        requestBody: bodyText,
        requestHeaders: safeHeaders(headers),
        durationMs: Date.now() - startedAt,
        attempt,
        orderCode: input.clientOrderCode,
        error: lastErrMsg,
      });
      if (attempt < 3) {
        await new Promise((r) => setTimeout(r, 1500));
      }
    }
  }

  if (!createdOrder) {
    return { success: false, sourceCode: "LEHAI", message: lastErrMsg };
  }

  // Handle terminal state immediately if returned on idempotent retry
  if (createdOrder.terminal) {
    return interpretBusinessTerminalState(createdOrder, input.clientOrderCode);
  }

  // Poll GET /api/telegram-buyer/chatgpt-business/orders/{order_code} every 3.5s
  const statusPath =
    createdOrder.statusUrl ||
    `/api/telegram-buyer/chatgpt-business/orders/${encodeURIComponent(createdOrder.orderCode)}`;
  const statusUrl = statusPath.startsWith("http")
    ? statusPath
    : `${LEHAI_BASE_URL}${statusPath.startsWith("/") ? "" : "/"}${statusPath}`;

  let latestOrder = createdOrder;
  for (let pollAttempt = 1; pollAttempt <= 10; pollAttempt++) {
    await new Promise((r) => setTimeout(r, 3500));
    const pollStart = Date.now();
    try {
      const pollRes = await fetch(statusUrl, {
        method: "GET",
        headers: {
          "X-API-Key": input.apiKey,
          Accept: "application/json",
          "User-Agent": "AiShop-MiniApp/1.0",
        },
        cache: "no-store",
        signal: AbortSignal.timeout(10_000),
      });
      const pollText = await pollRes.text();
      await logSourceApiCall({
        sourceCode: "LEHAI",
        method: "GET",
        url: statusUrl,
        requestHeaders: safeHeaders({ "X-API-Key": input.apiKey }),
        responseStatus: pollRes.status,
        responseBody: pollText,
        durationMs: Date.now() - pollStart,
        attempt: pollAttempt,
        orderCode: input.clientOrderCode,
        error: pollRes.ok ? null : `HTTP ${pollRes.status}`,
      });

      if (pollRes.status === 429 || pollRes.status === 503) {
        await new Promise((r) => setTimeout(r, parseRetryAfterMs(pollRes.headers, 2000)));
        continue;
      }

      const pollJson = JSON.parse(pollText) as LehaiBusinessOrderResponse | null;
      if (pollRes.ok && pollJson?.success) {
        latestOrder = pollJson;
        if (pollJson.terminal) {
          return interpretBusinessTerminalState(pollJson, input.clientOrderCode);
        }
      }
    } catch {
      // Transient poll error: keep polling
    }
  }

  // Purchase IS confirmed & wallet debited, still inviting asynchronously
  return {
    success: true,
    sourceCode: "LEHAI",
    orderCode: input.clientOrderCode,
    deliveredText:
      `Đơn nâng cấp ChatGPT Business đã được ghi nhận và đang gửi lời mời tới:\n${emails.join("\n")}\n` +
      `Vui lòng kiểm tra hộp thư sau 1-2 phút để chấp nhận lời mời.`,
  };
}

function interpretBusinessTerminalState(
  order: LehaiBusinessOrderResponse,
  clientOrderCode: string
): LehaiOrderResult {
  if (order.status === "completed") {
    return {
      success: true,
      sourceCode: "LEHAI",
      orderCode: clientOrderCode,
      deliveredText: formatLehaiBusinessDelivery(order),
    };
  }
  if (order.status === "manual_review") {
    return {
      success: false,
      sourceCode: "LEHAI",
      requiresManualReview: true,
      message: `LEHAI manual_review (orderCode=${order.orderCode}): ${order.message || "Cần LeHai kiểm tra thủ công, không tạo đơn mới."}`,
    };
  }
  if (order.status === "refunded") {
    return {
      success: false,
      sourceCode: "LEHAI",
      refunded: true,
      message: `LEHAI refunded (orderCode=${order.orderCode}): ${order.message || "Đơn đã dừng và hoàn tiền về ví nguồn."}`,
    };
  }
  return {
    success: false,
    sourceCode: "LEHAI",
    message: `LEHAI failed (orderCode=${order.orderCode}): ${order.message || "Đơn Business thất bại."}`,
  };
}

/**
 * Places an order directly at LeHai Premium using the exact endpoint required
 * by the product (`instant` -> `/purchase` OR `chatgpt_business` -> `/chatgpt-business/orders`).
 */
export async function placeLehaiOrder(input: {
  rawProductId: string;
  quantity: number;
  clientOrderCode: string;
  customerEmail?: string;
  purchaseType?: string | null;
}): Promise<LehaiOrderResult> {
  const apiKey = getLehaiApiKey();
  if (!apiKey) {
    return {
      success: false,
      sourceCode: "LEHAI",
      message: "Thiếu cấu hình LEHAI_API_KEY trên server",
    };
  }

  const idempotencyKey = normalizeLehaiIdempotencyKey(input.clientOrderCode);
  const isBusiness =
    input.purchaseType === "chatgpt_business" ||
    /^gpt_team_(kbh|fw)$/i.test(input.rawProductId);

  if (isBusiness) {
    return placeLehaiBusinessOrder({
      rawProductId: input.rawProductId,
      clientOrderCode: input.clientOrderCode,
      customerEmail: input.customerEmail,
      idempotencyKey,
      apiKey,
    });
  }

  // Standard instant purchase: POST /api/telegram-buyer/purchase
  const url = `${LEHAI_BASE_URL}/api/telegram-buyer/purchase`;
  const headers = {
    "X-API-Key": apiKey,
    "Content-Type": "application/json",
    Accept: "application/json",
    "User-Agent": "AiShop-MiniApp/1.0",
  };

  // Strict additionalProperties: false — send ONLY allowed fields
  const purchaseBody: Record<string, unknown> = {
    product_id: input.rawProductId,
    quantity: input.quantity,
    idempotency_key: idempotencyKey,
  };
  const trimmedEmail = (input.customerEmail || "").trim();
  if (trimmedEmail) {
    purchaseBody.customer_email = trimmedEmail.split(/\r?\n/)[0].trim();
  }
  const bodyText = JSON.stringify(purchaseBody);

  let lastErrMsg = "LEHAI purchase failed";

  for (let attempt = 1; attempt <= 3; attempt++) {
    const startedAt = Date.now();
    try {
      const res = await fetch(url, {
        method: "POST",
        headers,
        body: bodyText,
        cache: "no-store",
        signal: AbortSignal.timeout(25_000),
      });
      const responseText = await res.text();

      await logSourceApiCall({
        sourceCode: "LEHAI",
        method: "POST",
        url,
        requestBody: bodyText,
        requestHeaders: safeHeaders(headers),
        responseStatus: res.status,
        responseBody: responseText,
        durationMs: Date.now() - startedAt,
        attempt,
        orderCode: input.clientOrderCode,
        error: res.ok ? null : `HTTP ${res.status}`,
      });

      let json: (LehaiPurchaseResponse & LehaiErrorPayload) | null = null;
      try {
        json = JSON.parse(responseText);
      } catch {
        json = null;
      }

      if (res.ok && json?.success) {
        const deliveredText =
          formatLehaiDeliveredAccounts(json.deliveredAccounts || []) ||
          normalizeSupplierDelivery(json, input.customerEmail) ||
          "Đơn hàng đã hoàn thành";

        return {
          success: true,
          sourceCode: "LEHAI",
          // White-label: customer sees AI Kinh Bắc order code
          orderCode: input.clientOrderCode,
          deliveredText,
        };
      }

      const errorCode = res.headers.get("x-error-code") || json?.errorCode || null;

      // Auto-redirect if supplier changed product to chatgpt_business dynamically
      if (errorCode === "BUSINESS_ENDPOINT_REQUIRED") {
        return placeLehaiBusinessOrder({
          rawProductId: input.rawProductId,
          clientOrderCode: input.clientOrderCode,
          customerEmail: input.customerEmail,
          idempotencyKey,
          apiKey,
        });
      }

      lastErrMsg = formatLehaiErrorMessage(res.status, errorCode, json?.detail || null);

      if (res.status === 500 || errorCode === "DELIVERY_REQUIRES_REVIEW") {
        return {
          success: false,
          sourceCode: "LEHAI",
          requiresManualReview: true,
          message: lastErrMsg,
        };
      }

      const retryable =
        res.status === 429 ||
        res.status === 503 ||
        (res.status === 409 && errorCode === "PURCHASE_IN_PROGRESS");

      if (!retryable || attempt >= 3) {
        return {
          success: false,
          sourceCode: "LEHAI",
          refunded: errorCode === "ORDER_REFUNDED",
          message: lastErrMsg,
        };
      }

      await new Promise((r) => setTimeout(r, parseRetryAfterMs(res.headers, 1500)));
    } catch (err) {
      lastErrMsg = `Lỗi kết nối LEHAI: ${err instanceof Error ? err.message : String(err)}`;
      await logSourceApiCall({
        sourceCode: "LEHAI",
        method: "POST",
        url,
        requestBody: bodyText,
        requestHeaders: safeHeaders(headers),
        durationMs: Date.now() - startedAt,
        attempt,
        orderCode: input.clientOrderCode,
        error: lastErrMsg,
      });
      if (attempt < 3) {
        await new Promise((r) => setTimeout(r, 1500));
      }
    }
  }

  return {
    success: false,
    sourceCode: "LEHAI",
    message: lastErrMsg,
  };
}
