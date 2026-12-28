import crypto from "crypto";
import { EventEmitter } from "events";
import { ensureCouponsSchema, incrementCouponUsage } from "@/lib/coupons";
import { dbQuery } from "@/lib/db";
import { appendOrderToGoogleSheet } from "@/lib/google-sheets-sync";
import { fetchLehaiBalanceRaw, isLehaiConfigured } from "@/lib/lehai-server";
import { isRedisConfigured, redisGetJson, redisSetJson, redisSetNx } from "@/lib/redis";
import { parseSourceFromProductId, placeOrderAtExactSource } from "@/lib/sources";
import { escapeTelegramHtml, notifyAdmins, sendTelegramText } from "@/lib/telegram-notify";
import { getSheetMonthLabel, parseWarrantySpec } from "@/lib/warranty";
import { ensureWebUserSchema } from "@/lib/web-auth";
import type { SourceCode } from "@/types";

const SEPAY_BANK_CODE = (process.env.SEPAY_BANK_CODE || "MB").trim();
const SEPAY_ACCOUNT_NUMBER = (process.env.SEPAY_ACCOUNT_NUMBER || "").trim();
const SEPAY_ACCOUNT_NAME = (process.env.SEPAY_ACCOUNT_NAME || "").trim();
const SEPAY_SECRET_KEY = (
  process.env.SEPAY_SECRET_KEY ||
  process.env.SEPAY_WEBHOOK_API_KEY ||
  ""
).trim();
const SEPAY_API_TOKEN = (process.env.SEPAY_API_TOKEN || SEPAY_SECRET_KEY || "").trim();
const SEPAY_API_BASE = "https://my.sepay.vn/userapi";
const ORDER_TOKEN_SECRET =
  SEPAY_SECRET_KEY || process.env.ADMIN_SESSION_SECRET || "aishop-sepay-order-token";

// Source balance endpoints configuration (3 active suppliers: Altivox, CatAI, Yumiko Shop)
const ALTIVOX_BASE_URL = (process.env.ALTIVOX_BASE_URL || "https://api.altivoxai.com/api/v1").replace(/\/+$/, "");
const ALTIVOX_API_KEY = (process.env.ALTIVOX_API_KEY || "").trim();

const CATAI_BASE_URL = (process.env.CATAI_BASE_URL || "https://cms.cataishop.shop/api/v1/telehub").replace(/\/+$/, "");
const CATAI_API_KEY = (process.env.CATAI_API_KEY || "").trim();

const YUMIKO_BASE_URL = (process.env.YUMIKO_BASE_URL || "https://canboso.com/api/v2/telegram-buyer").replace(/\/+$/, "");
const YUMIKO_API_KEY = (process.env.YUMIKO_API_KEY || "").trim();

const BALANCE_FETCH_TIMEOUT_MS = 4000;

interface SourceBalanceInfo {
  sourceCode: string;
  label: string;
  balance: number | null;
  currency: string;
  status: "ok" | "no_key" | "error";
  errorMessage?: string;
}

async function fetchAltivoxBalance(): Promise<SourceBalanceInfo> {
  if (!ALTIVOX_API_KEY) {
    return { sourceCode: "ALTIVOX", label: "Altivox", balance: null, currency: "VND", status: "no_key" };
  }
  try {
    const res = await fetch(`${ALTIVOX_BASE_URL}/internal-source/v1/balance`, {
      headers: { "X-Source-Api-Key": ALTIVOX_API_KEY, "User-Agent": "AiShop-Fulfillment/1.0" },
      cache: "no-store",
      signal: AbortSignal.timeout(BALANCE_FETCH_TIMEOUT_MS),
    });
    const json = await res.json().catch(() => null);
    if (res.ok && json?.success && json.balance != null) {
      return { sourceCode: "ALTIVOX", label: "Altivox", balance: Number(json.balance), currency: json.currency || "VND", status: "ok" };
    }
    return { sourceCode: "ALTIVOX", label: "Altivox", balance: null, currency: "VND", status: "error", errorMessage: json?.message || `HTTP ${res.status}` };
  } catch (err) {
    return { sourceCode: "ALTIVOX", label: "Altivox", balance: null, currency: "VND", status: "error", errorMessage: err instanceof Error ? err.message : String(err) };
  }
}

async function fetchCatAiBalance(): Promise<SourceBalanceInfo> {
  if (!CATAI_API_KEY) {
    return { sourceCode: "CAT_AI", label: "CatAI", balance: null, currency: "VND", status: "no_key" };
  }
  try {
    const res = await fetch(`${CATAI_BASE_URL}/balance`, {
      headers: { "X-API-KEY": CATAI_API_KEY, Accept: "application/json", "User-Agent": "AiShop-Fulfillment/1.0" },
      cache: "no-store",
      signal: AbortSignal.timeout(BALANCE_FETCH_TIMEOUT_MS),
    });
    const json = await res.json().catch(() => null);
    const bal = json?.balance ?? json?.data?.balance;
    if (res.ok && json?.success && bal != null) {
      return { sourceCode: "CAT_AI", label: "CatAI", balance: Number(bal), currency: json.currency || json?.data?.currency || "VND", status: "ok" };
    }
    return { sourceCode: "CAT_AI", label: "CatAI", balance: null, currency: "VND", status: "error", errorMessage: json?.message || `HTTP ${res.status}` };
  } catch (err) {
    return { sourceCode: "CAT_AI", label: "CatAI", balance: null, currency: "VND", status: "error", errorMessage: err instanceof Error ? err.message : String(err) };
  }
}

async function fetchYumikoBalance(): Promise<SourceBalanceInfo> {
  if (!YUMIKO_API_KEY) {
    return { sourceCode: "YUMIKO_SHOP", label: "Yumiko Shop", balance: null, currency: "VND", status: "no_key" };
  }
  try {
    const res = await fetch(`${YUMIKO_BASE_URL}/balance?key=${encodeURIComponent(YUMIKO_API_KEY)}`, {
      headers: { Accept: "application/json", "User-Agent": "AiShop-Fulfillment/1.0" },
      cache: "no-store",
      signal: AbortSignal.timeout(BALANCE_FETCH_TIMEOUT_MS),
    });
    const json = await res.json().catch(() => null);
    if (res.ok && json?.success && json.balance != null) {
      return { sourceCode: "YUMIKO_SHOP", label: "Yumiko Shop", balance: Number(json.balance), currency: json.currency || "VND", status: "ok" };
    }
    return { sourceCode: "YUMIKO_SHOP", label: "Yumiko Shop", balance: null, currency: "VND", status: "error", errorMessage: json?.message || `HTTP ${res.status}` };
  } catch (err) {
    return { sourceCode: "YUMIKO_SHOP", label: "Yumiko Shop", balance: null, currency: "VND", status: "error", errorMessage: err instanceof Error ? err.message : String(err) };
  }
}

async function fetchLehaiBalance(): Promise<SourceBalanceInfo> {
  if (!isLehaiConfigured()) {
    return { sourceCode: "LEHAI", label: "LeHai Premium", balance: null, currency: "VND", status: "no_key" };
  }
  const res = await fetchLehaiBalanceRaw(BALANCE_FETCH_TIMEOUT_MS);
  if (res.ok && res.data) {
    const usdtSuffix =
      typeof res.data.usdtBalance === "number" && res.data.usdtBalance > 0
        ? ` (+ ${res.data.usdtBalance} USDT)`
        : "";
    return {
      sourceCode: "LEHAI",
      label: `LeHai Premium${usdtSuffix}`,
      balance: Number(res.data.balance),
      currency: res.data.walletCurrency || "VND",
      status: "ok",
    };
  }
  return {
    sourceCode: "LEHAI",
    label: "LeHai Premium",
    balance: null,
    currency: "VND",
    status: "error",
    errorMessage: res.error || "unknown",
  };
}

export function getSourceDisplayLabel(sourceCode: SourceCode | string): string {
  switch (String(sourceCode).toUpperCase()) {
    case "LEHAI":
      return "LeHai Premium";
    case "CAT_AI":
      return "CatAI";
    case "YUMIKO_SHOP":
      return "Yumiko Shop";
    case "MATRIX_DIGITAL":
      return "Matrix Digital";
    default:
      return "Altivox";
  }
}

const LOW_BALANCE_ALERT_VND = Math.max(
  50_000,
  Number(process.env.ALTIVOX_LOW_BALANCE_THRESHOLD || 200_000) || 200_000
);

declare global {
  // eslint-disable-next-line no-var
  var __aishopSourceBalanceCache:
    | Partial<Record<SourceCode, { info: SourceBalanceInfo; fetchedAt: number }>>
    | undefined;
  // eslint-disable-next-line no-var
  var __aishopLowBalanceAlertAt: Map<string, number> | undefined;
  // eslint-disable-next-line no-var
  var __aishopAutoRetryLastRunAt: number | undefined;
}

export async function getSourceBalanceCached(
  sourceCode: SourceCode = "ALTIVOX",
  maxAgeSec = 25
): Promise<SourceBalanceInfo> {
  const now = Date.now();
  const redisKey = `aishop:source:balance:v1:${sourceCode}`;
  if (maxAgeSec > 0) {
    const cached = globalThis.__aishopSourceBalanceCache?.[sourceCode];
    if (cached && now - cached.fetchedAt < maxAgeSec * 1000) {
      return cached.info;
    }
    const redisCached = await redisGetJson<SourceBalanceInfo>(redisKey);
    if (redisCached && redisCached.status === "ok") {
      if (!globalThis.__aishopSourceBalanceCache) globalThis.__aishopSourceBalanceCache = {};
      globalThis.__aishopSourceBalanceCache[sourceCode] = { info: redisCached, fetchedAt: now };
      return redisCached;
    }
  }

  let fresh: SourceBalanceInfo;
  switch (sourceCode) {
    case "LEHAI":
      fresh = await fetchLehaiBalance();
      break;
    case "CAT_AI":
      fresh = await fetchCatAiBalance();
      break;
    case "YUMIKO_SHOP":
      fresh = await fetchYumikoBalance();
      break;
    default:
      fresh = await fetchAltivoxBalance();
      break;
  }

  if (fresh.status === "ok") {
    if (!globalThis.__aishopSourceBalanceCache) globalThis.__aishopSourceBalanceCache = {};
    globalThis.__aishopSourceBalanceCache[sourceCode] = { info: fresh, fetchedAt: now };
    if (maxAgeSec > 0) {
      void redisSetJson(redisKey, fresh, Math.max(10, maxAgeSec));
    }
  }
  return fresh;
}

export async function getAltivoxBalanceCached(maxAgeSec = 25): Promise<SourceBalanceInfo> {
  return getSourceBalanceCached("ALTIVOX", maxAgeSec);
}

export async function notifyAdminInsufficientBalancePreOrder(params: {
  sourceCode?: SourceCode;
  productId: string;
  productName: string;
  quantity: number;
  totalCost: number;
  currentBalance: number;
  customerName?: string;
  telegramUsername?: string;
  telegramUserId?: number;
}): Promise<void> {
  if (!globalThis.__aishopLowBalanceAlertAt) {
    globalThis.__aishopLowBalanceAlertAt = new Map();
  }
  const sourceCode = params.sourceCode || "ALTIVOX";
  const sourceLabel = getSourceDisplayLabel(sourceCode);
  const key = `pre:${sourceCode}:${params.productId}`;
  const lastAt = globalThis.__aishopLowBalanceAlertAt.get(key) || 0;
  if (Date.now() - lastAt < 120_000) return; // 2 min cooldown per product
  globalThis.__aishopLowBalanceAlertAt.set(key, Date.now());

  const shortfall = Math.max(0, Math.ceil(params.totalCost - params.currentBalance));
  const customerTag = params.telegramUsername
    ? `@${params.telegramUsername}`
    : params.telegramUserId
      ? `ID ${params.telegramUserId}`
      : "Khách vãng lai";

  await notifyAdmins(
    `🚨 <b>CHẶN TẠO QR — VÍ ${escapeTelegramHtml(sourceLabel.toUpperCase())} KHÔNG ĐỦ TIỀN!</b>\n\n` +
      `📦 <b>Sản phẩm:</b> ${params.quantity}x ${escapeTelegramHtml(params.productName)}\n` +
      `👤 <b>Khách đang mua:</b> ${escapeTelegramHtml(params.customerName || "—")} (${escapeTelegramHtml(customerTag)})\n` +
      `💵 <b>Giá vốn cần có:</b> <b>${params.totalCost.toLocaleString("vi-VN")}đ</b>\n` +
      `💳 <b>Số dư ${escapeTelegramHtml(sourceLabel)}:</b> <b>${params.currentBalance.toLocaleString("vi-VN")}đ</b>\n` +
      `⚡ <b>Cần nạp tối thiểu:</b> <code>${shortfall.toLocaleString("vi-VN")}đ</code>`,
    { parseMode: "HTML", disableWebPagePreview: true }
  );
}

export async function fetchAllSourceBalances(): Promise<SourceBalanceInfo[]> {
  const tasks: Array<Promise<SourceBalanceInfo>> = [fetchAltivoxBalance()];
  if (isLehaiConfigured()) {
    tasks.push(fetchLehaiBalance());
  }
  const results = await Promise.all(tasks);
  if (!globalThis.__aishopSourceBalanceCache) globalThis.__aishopSourceBalanceCache = {};
  const now = Date.now();
  for (const info of results) {
    if (info.status === "ok") {
      globalThis.__aishopSourceBalanceCache[info.sourceCode as SourceCode] = { info, fetchedAt: now };
    }
  }
  return results;
}

/**
 * Builds a human-readable balance summary for admin notification.
 */
export function formatBalanceSummary(balances: SourceBalanceInfo[]): string {
  if (balances.length === 0) return "";

  let text = "\n\n📊 Số dư ví nguồn:\n";
  for (const b of balances) {
    switch (b.status) {
      case "ok":
        text += `  • ${b.label}: ${b.balance!.toLocaleString("vi-VN")} ${b.currency}\n`;
        if (b.balance === 0) text += `    ⚠️ Số dư bằng 0 — CẦN NẠP TIỀN NGAY!\n`;
        else if (b.balance !== null && b.balance < LOW_BALANCE_ALERT_VND) {
          text += `    ⚠️ Số dư thấp (< ${LOW_BALANCE_ALERT_VND.toLocaleString("vi-VN")}đ) — nên nạp thêm!\n`;
        }
        break;
      case "no_key":
        text += `  • ${b.label}: Chưa cấu hình API key\n`;
        break;
      case "error":
        text += `  • ${b.label}: Lỗi (${b.errorMessage || "unknown"})\n`;
        break;
    }
  }
  return text;
}

function sanitizeDeliveredForBuyer(delivered?: string | null): string | undefined {
  if (!delivered) return undefined;
  const warningPatterns = [
    /s[oô]\s*d[ưu]\s*k[ếe]\t?n[oô]i\s*b[ăa]ng\s*0[^.]*(?:n[ạa]p\s*ti[ềe]n\s+v[àa]o\s*bot\s*ngu[ồo]n\s*PRO\s*tr[ưu]ớc\s*khi\s*đ[ặa]t\s*h[àa]ng)?/i,
    /vui\s*l[òo]ng\s*n[ạa]p\s*ti[ềe]n\s+v[àa]o\s*bot\s*ngu[ồo]n\s*PRO\s*tr[ưu]ớc\s*khi\s*đ[ặa]t\s*h[àa]ng/i,
    /n[ạa]p\s*ti[ềe]n\s+v[àa]o\s*bot\s*ngu[ồo]n/i,
    /top\s*up\s*(?:your\s+)?(?:source\s+)?(?:wallet|balance)/i,
    /wallet\s+balance\s+is\s+0/i,
    /insufficient\s+balance/i,
    /v[ìi]\s+(?:s[ốo]|s[ốố])\s*d[ưu]\s*k[ếe]\t?n[oô]i/i,
  ];
  let cleaned = delivered;
  for (const pattern of warningPatterns) {
    cleaned = cleaned.replace(pattern, "");
  }
  cleaned = cleaned
    .replace(/[\.\;]\s*[\.\;]/g, ".")
    .replace(/\(\s*\)/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return cleaned || undefined;
}

export interface PendingOrderContext {
  orderCode: number;
  description: string;
  productId: string;
  productName: string;
  quantity: number;
  costUnitPrice: number;
  sellingUnitPrice: number;
  amount: number;
  customerEmail?: string;
  buyerEmail?: string;
  webUserId?: number;
  telegramUserId?: number;
  telegramUsername?: string;
  customerFullName?: string;
}

interface StoredPendingOrder extends PendingOrderContext {
  fulfilled: boolean;
  fulfillmentPromise?: Promise<FulfillmentResult>;
  fulfillmentResult?: FulfillmentResult;
}

export interface FulfillmentResult {
  success: boolean;
  inProgress?: boolean;
  orderCode?: string;
  deliveredText?: string;
  refunded?: boolean;
  message?: string;
}

/**
 * Customer-facing safety net: upstream source errors (wallet balance, HTTP,
 * connection failures) must never be shown verbatim to a paying customer.
 * The order itself is tracked in DB/admin Telegram — the customer only sees
 * a calm, actionable message.
 */
function customerSafeFulfillment(result: FulfillmentResult): FulfillmentResult {
  if (result.success) return result;
  const rawMessage = result.message || "";
  const sourceError =
    /s[ốo]\s*d[ưuu]|\bbalance\b|n[aậ]p\s*ti[ềe]n|v[íi]\s*ngu[ồo]n|insufficient|l[ôo]i\s*k[êe]t\s*n[ôo]i|HTTP\s*\d+|thi[êe]u\s*c[âa]u\s*h[ìi]nh/i.test(
      rawMessage
    );
  return {
    ...result,
    message: sourceError
      ? "Thanh toán của bạn đã được ghi nhận thành công. Đơn hàng đang được hệ thống xử lý và sẽ được giao trong tab Đơn hàng trong ít phút. Vui lòng liên hệ hỗ trợ nếu cần hỗ trợ thêm."
      : rawMessage || undefined,
  };
}

/**
 * Distributed claim so a paid order is purchased at the source EXACTLY once,
 * even when payOS webhook + browser status-poll fire concurrently across
 * serverless instances. Returns true only for the single caller that acquired
 * the lock. Null = Redis unavailable (fall back to DB claim only).
 */
async function claimFulfillmentLock(orderCode: number, ttlSec = 120): Promise<boolean | null> {
  if (!isRedisConfigured()) return null;
  try {
    return await redisSetNx(`aishop:fulfill:lock:${orderCode}`, String(Date.now()), ttlSec);
  } catch {
    return null;
  }
}

export interface PaymentPushEvent {
  orderCode: number;
  status: string;
  fulfillment: FulfillmentResult;
}

declare global {
  // eslint-disable-next-line no-var
  var __aishopPendingOrders: Map<number, StoredPendingOrder> | undefined;
  // eslint-disable-next-line no-var
  var __aishopPaymentEvents: EventEmitter | undefined;
}

function getPendingMap(): Map<number, StoredPendingOrder> {
  if (!globalThis.__aishopPendingOrders) {
    globalThis.__aishopPendingOrders = new Map();
  }
  return globalThis.__aishopPendingOrders;
}

function getPaymentEmitter(): EventEmitter {
  if (!globalThis.__aishopPaymentEvents) {
    const emitter = new EventEmitter();
    emitter.setMaxListeners(200);
    globalThis.__aishopPaymentEvents = emitter;
  }
  return globalThis.__aishopPaymentEvents;
}

export async function getFulfilledResultAsync(orderCode: number): Promise<FulfillmentResult | null> {
  const local = getPendingMap().get(orderCode)?.fulfillmentResult;
  if (local) return local;

  const fromRedis = await redisGetJson<FulfillmentResult>(`aishop:payment:fulfilled:${orderCode}`);
  if (fromRedis) return fromRedis;

  // L3 PostgreSQL fallback: guarantees cross-instance Serverless SSE/status always sees PAID orders
  try {
    const res = await dbQuery<{
      order_code: string;
      source_order_code: string | null;
      fulfillment_status: string;
      delivered_text: string | null;
      error_message: string | null;
    }>(
      `SELECT order_code, source_order_code, fulfillment_status, delivered_text, error_message
       FROM orders
       WHERE payos_order_code = $1`,
      [orderCode]
    );
    const row = res?.rows[0];
    if (!row) return null;
    if (row.fulfillment_status === "FULFILLED") {
      const result: FulfillmentResult = {
        success: true,
        orderCode: row.source_order_code || row.order_code || `AI_KinhBAC_${orderCode}`,
        deliveredText: row.delivered_text || undefined,
      };
      void redisSetJson(`aishop:payment:fulfilled:${orderCode}`, result, 3600);
      return result;
    }
    if (row.fulfillment_status === "FAILED") {
      return customerSafeFulfillment({
        success: false,
        message: row.error_message || "Đơn nguồn trước đó gặp lỗi",
      });
    }
  } catch {
    // non-fatal
  }

  return null;
}

export function getFulfilledResult(orderCode: number): FulfillmentResult | null {
  return getPendingMap().get(orderCode)?.fulfillmentResult ?? null;
}

export function subscribePaymentEvent(
  orderCode: number,
  listener: (event: PaymentPushEvent) => void
): () => void {
  const emitter = getPaymentEmitter();
  const channel = `paid:${orderCode}`;
  emitter.on(channel, listener);
  return () => {
    emitter.off(channel, listener);
  };
}

export function hmacSha256(data: string, key: string): string {
  return crypto.createHmac("sha256", key).update(data, "utf8").digest("hex");
}

function signOrderToken(ctx: PendingOrderContext): string {
  const payload = Buffer.from(JSON.stringify(ctx), "utf8").toString("base64url");
  const sig = hmacSha256(payload, ORDER_TOKEN_SECRET);
  return `${payload}.${sig}`;
}

export function verifyOrderToken(token?: string): PendingOrderContext | null {
  if (!token || !token.includes(".")) return null;
  const [payload, sig] = token.split(".");
  const expected = hmacSha256(payload, ORDER_TOKEN_SECRET);
  if (sig !== expected) return null;
  try {
    return JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as PendingOrderContext;
  } catch {
    return null;
  }
}

export function buildSepayQrUrl(params: {
  accountNumber: string;
  bankCode: string;
  amount: number;
  description: string;
}): string {
  const qs = new URLSearchParams({
    acc: params.accountNumber,
    bank: params.bankCode,
    amount: String(Math.round(params.amount)),
    des: params.description,
    template: "compact",
  });
  return `https://qr.sepay.vn/img?${qs.toString()}`;
}

export async function createPayOsPayment(input: {
  productId: string;
  productName: string;
  quantity: number;
  costUnitPrice: number;
  sellingUnitPrice: number;
  amount: number;
  couponCode?: string;
  discountAmount?: number;
  warrantyPolicy?: string | null;
  durationType?: string | null;
  warrantyDays?: number;
  customerEmail?: string;
  buyerEmail?: string;
  webUserId?: number;
  telegramUserId?: number;
  telegramUsername?: string;
  customerFullName?: string;
  returnUrl?: string;
  cancelUrl?: string;
}) {
  if (!SEPAY_BANK_CODE || !SEPAY_ACCOUNT_NUMBER) {
    throw new Error("Thiếu cấu hình SEPAY_BANK_CODE / SEPAY_ACCOUNT_NUMBER");
  }

  const orderCode = Number(String(Date.now()).slice(-8));
  // Alphanumeric-only transfer code so no Vietnamese bank strips underscores or spaces
  const description = `AIKB${orderCode}`;
  const sepayQrUrl = buildSepayQrUrl({
    accountNumber: SEPAY_ACCOUNT_NUMBER,
    bankCode: SEPAY_BANK_CODE,
    amount: input.amount,
    description,
  });

  const ctx: PendingOrderContext = {
    orderCode,
    description,
    productId: input.productId,
    productName: input.productName,
    quantity: input.quantity,
    costUnitPrice: input.costUnitPrice,
    sellingUnitPrice: input.sellingUnitPrice,
    amount: input.amount,
    customerEmail: input.customerEmail,
    telegramUserId: input.telegramUserId,
    telegramUsername: input.telegramUsername,
    customerFullName: input.customerFullName,
  };

  getPendingMap().set(orderCode, { ...ctx, fulfilled: false });

  // Persist pending order + payment transaction + customer into PostgreSQL
  const totalCost = input.costUnitPrice * input.quantity;
  const profitAmount = input.amount - totalCost;
  const warrantySpec = parseWarrantySpec({
    productName: input.productName,
    warrantyPolicy: input.warrantyPolicy,
    durationType: input.durationType,
    storedWarrantyDays: input.warrantyDays,
  });
  const warrantyDays = warrantySpec.warrantyDays;
  const initialWarrantyStatus = warrantySpec.hasWarranty ? "ACTIVE" : "NONE";
  const sheetMonth = getSheetMonthLabel(new Date());
  try {
    if (input.webUserId || input.buyerEmail) {
      await ensureWebUserSchema();
    }
    if (input.couponCode) {
      await ensureCouponsSchema();
    }
    if (input.telegramUserId) {
      await dbQuery(
        `INSERT INTO customers (telegram_user_id, telegram_username, full_name, last_seen_at)
         VALUES ($1, $2, $3, NOW())
         ON CONFLICT (telegram_user_id) DO UPDATE SET
           telegram_username = COALESCE(EXCLUDED.telegram_username, customers.telegram_username),
           full_name = COALESCE(EXCLUDED.full_name, customers.full_name),
           last_seen_at = NOW()`,
        [input.telegramUserId, input.telegramUsername || null, input.customerFullName || null]
      );
    }

    if (input.webUserId || input.buyerEmail) {
      await dbQuery(
        `INSERT INTO orders (
          order_code, payos_order_code, telegram_user_id, telegram_username, customer_name,
          web_user_id, buyer_email,
          product_id, product_name, quantity, cost_unit_price, selling_unit_price,
          total_cost, total_amount, profit_amount, customer_email,
          warranty_policy, warranty_days, warranty_status, sheet_month,
          payment_status, fulfillment_status
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,'PENDING','PENDING')
        ON CONFLICT (payos_order_code) DO NOTHING`,
        [
          `AI_KinhBAC_${orderCode}`,
          orderCode,
          input.telegramUserId || null,
          input.telegramUsername || null,
          input.customerFullName || input.buyerEmail || null,
          input.webUserId || null,
          input.buyerEmail ? input.buyerEmail.trim().toLowerCase() : null,
          input.productId,
          input.productName,
          input.quantity,
          input.costUnitPrice,
          input.sellingUnitPrice,
          totalCost,
          input.amount,
          profitAmount,
          input.customerEmail || null,
          input.warrantyPolicy || warrantySpec.code,
          warrantyDays,
          initialWarrantyStatus,
          sheetMonth,
        ]
      );
    } else {
      await dbQuery(
        `INSERT INTO orders (
          order_code, payos_order_code, telegram_user_id, telegram_username, customer_name,
          product_id, product_name, quantity, cost_unit_price, selling_unit_price,
          total_cost, total_amount, profit_amount, customer_email,
          warranty_policy, warranty_days, warranty_status, sheet_month,
          payment_status, fulfillment_status
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,'PENDING','PENDING')
        ON CONFLICT (payos_order_code) DO NOTHING`,
        [
          `AI_KinhBAC_${orderCode}`,
          orderCode,
          input.telegramUserId || null,
          input.telegramUsername || null,
          input.customerFullName || null,
          input.productId,
          input.productName,
          input.quantity,
          input.costUnitPrice,
          input.sellingUnitPrice,
          totalCost,
          input.amount,
          profitAmount,
          input.customerEmail || null,
          input.warrantyPolicy || warrantySpec.code,
          warrantyDays,
          initialWarrantyStatus,
          sheetMonth,
        ]
      );
    }

    if (input.couponCode && (input.discountAmount ?? 0) > 0) {
      await dbQuery(
        `UPDATE orders
         SET coupon_code = $2, discount_amount = $3
         WHERE payos_order_code = $1`,
        [orderCode, input.couponCode, Math.round(input.discountAmount ?? 0)]
      ).catch(() => {});
    }

    await dbQuery(
      `INSERT INTO payment_transactions (
        payos_order_code, payment_link_id, description, amount, status,
        account_number, account_name, bin, qr_code, checkout_url
      ) VALUES ($1,$2,$3,$4,'PENDING',$5,$6,$7,$8,$9)
      ON CONFLICT (payos_order_code) DO NOTHING`,
      [
        orderCode,
        `sepay_${orderCode}`,
        description,
        input.amount,
        SEPAY_ACCOUNT_NUMBER,
        SEPAY_ACCOUNT_NAME || null,
        SEPAY_BANK_CODE,
        sepayQrUrl,
        null,
      ]
    );
  } catch (err) {
    console.warn("DB insert pending order warning:", err instanceof Error ? err.message : err);
  }

  return {
    success: true,
    orderCode,
    description,
    amount: input.amount,
    paymentLinkId: `sepay_${orderCode}`,
    checkoutUrl: "",
    qrCode: sepayQrUrl,
    qrDataUrl: sepayQrUrl,
    accountNumber: SEPAY_ACCOUNT_NUMBER,
    accountName: SEPAY_ACCOUNT_NAME,
    bin: SEPAY_BANK_CODE,
    status: "PENDING",
    orderToken: signOrderToken(ctx),
  };
}

async function creditWebUserOrderAndReferral(orderId: number, totalAmount: number): Promise<void> {
  try {
    await ensureWebUserSchema();
    const ordRes = await dbQuery<{ web_user_id: string | null }>(
      `SELECT web_user_id FROM orders WHERE id = $1 LIMIT 1`,
      [orderId]
    );
    const webUserId = ordRes?.rows[0]?.web_user_id ? Number(ordRes.rows[0].web_user_id) : 0;
    if (!webUserId) return;

    await dbQuery(
      `UPDATE web_users
       SET total_orders = total_orders + 1,
           total_spent = total_spent + $2
       WHERE id = $1`,
      [webUserId, totalAmount]
    );

    const MIN_REFERRAL_ORDER_VND = 50_000;
    const REFERRAL_REWARD_VND = 5_000;
    if (totalAmount < MIN_REFERRAL_ORDER_VND) return;

    const userRes = await dbQuery<{
      referred_by_web_id: string | null;
      already_rewarded: boolean;
    }>(
      `SELECT u.referred_by_web_id,
              EXISTS (
                SELECT 1 FROM orders o
                WHERE o.web_user_id = $1 AND o.referral_rewarded = TRUE
              ) AS already_rewarded
       FROM web_users u
       WHERE u.id = $1`,
      [webUserId]
    );
    const info = userRes?.rows[0];
    if (!info || !info.referred_by_web_id || info.already_rewarded) return;
    const referrerId = Number(info.referred_by_web_id);
    if (!referrerId || referrerId === webUserId) return;

    // Atomic single-claim on the order row — prevents double-crediting
    const claimed = await dbQuery<{ id: number }>(
      `UPDATE orders
       SET web_referrer_id = $2, referral_rewarded = TRUE
       WHERE id = $1 AND referral_rewarded = FALSE
       RETURNING id`,
      [orderId, referrerId]
    );
    if (!claimed || claimed.rows.length === 0) return;

    await dbQuery(
      `UPDATE web_users
       SET referral_count = referral_count + 1,
           reward_balance = reward_balance + $2
       WHERE id = $1`,
      [referrerId, REFERRAL_REWARD_VND]
    );
  } catch (err) {
    console.warn("creditWebUserOrderAndReferral warning:", err instanceof Error ? err.message : err);
  }
}

export async function fulfillAltivoxOrderOnce(
  orderCode: number,
  fallbackCtx?: PendingOrderContext | null,
  webhookPayload?: Record<string, unknown>
): Promise<FulfillmentResult> {
  // Update payment_transactions to PAID first
  try {
    await dbQuery(
      `UPDATE payment_transactions
       SET status = 'PAID',
           amount_paid = amount,
           webhook_payload = COALESCE($2::jsonb, webhook_payload),
           updated_at = NOW()
       WHERE payos_order_code = $1`,
      [orderCode, webhookPayload ? JSON.stringify(webhookPayload) : null]
    );
  } catch {
    // non-fatal
  }

  // Try atomic DB claim first (prevents double-ordering even across multiple serverless instances)
  let sourceBuyAttempted = false;
  try {
    const existingRes = await dbQuery<{
      id: number;
      order_code: string;
      product_id: string;
      product_name: string;
      quantity: number;
      customer_name: string | null;
      customer_email: string | null;
      telegram_user_id: string | null;
      telegram_username: string | null;
      cost_unit_price: string | null;
      total_amount: string;
      warranty_days: number | null;
      sheet_month: string | null;
      fulfillment_status: string;
      source_order_code: string | null;
      delivered_text: string | null;
      error_message: string | null;
      updated_at: string | null;
    }>("SELECT * FROM orders WHERE payos_order_code = $1", [orderCode]);

    if (existingRes && existingRes.rows.length > 0) {
      const row = existingRes.rows[0];
      if (row.fulfillment_status === "FULFILLED") {
        return {
          success: true,
          orderCode: row.source_order_code || `AI_KinhBAC_${orderCode}`,
          deliveredText: row.delivered_text || undefined,
        };
      }
      if (row.fulfillment_status === "FAILED") {
        // A previous attempt already contacted the source and failed. NEVER retry
        // automatically here — for sources without idempotency (CAT_AI) a retry
        // would be a second real purchase. Leave resolution to admin.
        return customerSafeFulfillment({
          success: false,
          refunded: row.delivered_text != null,
          message: row.error_message || "Đơn nguồn trước đó gặp lỗi",
        });
      }
      if (row.fulfillment_status === "PROCESSING") {
        // Crash-recovery: a PROCESSING row older than 10 minutes means the
        // process died mid-fulfillment (source buy always finishes within 25s
        // due to its hard timeout). Re-arm the row so it can be claimed again.
        // For CAT_AI this is the ONLY safe retry: if the original buy had gone
        // through, the row would already be FULFILLED — a timeout means the
        // request never completed at the source.
        const updatedAt = row.updated_at ? new Date(row.updated_at).getTime() : 0;
        const stuckFor = Date.now() - updatedAt;
        if (!Number.isFinite(updatedAt) || updatedAt === 0 || stuckFor > 90 * 1000) {
          const rearmed = await dbQuery(
            `UPDATE orders
             SET fulfillment_status = 'PENDING', updated_at = NOW()
             WHERE payos_order_code = $1 AND fulfillment_status = 'PROCESSING'
             RETURNING id`,
            [orderCode]
          );
          if (rearmed && rearmed.rows.length > 0) {
            void notifyAdmins(
              `♻️ ĐƠN ${row.order_code} (payOS #${orderCode}) bị treo ở PROCESSING quá 90 giây — đã tự động cho phép thử lại giao hàng.`
            );
          } else {
            return {
              success: true,
              inProgress: true,
              orderCode: row.source_order_code || `AI_KinhBAC_${orderCode}`,
              deliveredText:
                row.delivered_text ||
                "Đơn hàng của bạn đã được ghi nhận và đang được hệ thống giao. Vui lòng kiểm tra lại trong tab Đơn hàng sau ít giây.",
            };
          }
        } else {
          // Another instance (webhook or status-poll) is actively placing the
          // source order for this payment. Do NOT place a duplicate — report
          // progress so the customer keeps waiting until credentials arrive.
          return {
            success: true,
            inProgress: true,
            orderCode: row.source_order_code || `AI_KinhBAC_${orderCode}`,
            deliveredText:
              row.delivered_text ||
              "Đơn hàng của bạn đã được ghi nhận và đang được hệ thống giao. Vui lòng kiểm tra lại trong tab Đơn hàng sau ít giây.",
          };
        }
      }

      // Atomic PostgreSQL claim: ONLY ONE caller across all Vercel Serverless instances
      // can ever transition fulfillment_status from PENDING -> PROCESSING.
      // (No Redis gate needed here — Postgres row-level locking is strictly stronger and
      // never blocks orders if Upstash Redis has a transient error or quota limit.)
      const claimed = await dbQuery(
        `UPDATE orders
         SET payment_status = 'PAID',
             paid_at = COALESCE(paid_at, NOW()),
             fulfillment_status = 'PROCESSING',
             updated_at = NOW()
         WHERE payos_order_code = $1 AND fulfillment_status = 'PENDING'
         RETURNING id`,
        [orderCode]
      );

      if (claimed && claimed.rows.length > 0) {
        // Hard guard: once claimed, NEVER allow any catch/fallback path to place a 2nd source order.
        sourceBuyAttempted = true;
        let sourceResult: Awaited<ReturnType<typeof placeOrderAtExactSource>>;
        try {
          sourceResult = await placeOrderAtExactSource({
            productId: row.product_id,
            quantity: row.quantity,
            clientOrderCode: `AI_KinhBAC_${orderCode}`,
            customerEmail: row.customer_email || undefined,
            expectedCostUnitPrice: row.cost_unit_price ? Number(row.cost_unit_price) : undefined,
          });
        } catch (buyErr) {
          sourceResult = {
            success: false,
            sourceCode: "ALTIVOX",
            message: buyErr instanceof Error ? buyErr.message : String(buyErr),
          };
        }

        const ok = sourceResult.success;
        const sourceCode = ok ? sourceResult.orderCode || `AI_KinhBAC_${orderCode}` : null;
        const delivered = ok ? sourceResult.deliveredText || null : null;
        const errMsg = !ok
          ? sourceResult.message || `Đã nhận thanh toán nhưng gọi nguồn ${sourceResult.sourceCode} thất bại`
          : null;

        const nextStatus = ok ? "FULFILLED" : "FAILED";
        try {
          await dbQuery(
            `UPDATE orders
             SET fulfillment_status = $2::varchar,
                 source_order_code = $3,
                 delivered_text = $4,
                 error_message = $5,
                 fulfilled_at = CASE WHEN $2::varchar = 'FULFILLED' THEN NOW() ELSE fulfilled_at END,
                 updated_at = NOW()
             WHERE payos_order_code = $1`,
            [orderCode, nextStatus, sourceCode, delivered, errMsg]
          );
        } catch (updateErr) {
          console.error("CRITICAL: Failed to update orders row after source buy:", updateErr);
        }

        // Publish result to Redis & EventEmitter IMMEDIATELY so SSE / client auto-check
        // receives credentials right away without waiting for Telegram / Sheets calls!
        const result: FulfillmentResult = customerSafeFulfillment(
          ok
            ? { success: true, orderCode: sourceCode || undefined, deliveredText: delivered || undefined }
            : { success: false, refunded: Boolean(sourceResult.refunded), message: errMsg || undefined }
        );
        const stored = getPendingMap().get(orderCode);
        if (stored) stored.fulfillmentResult = result;
        await redisSetJson(`aishop:payment:fulfilled:${orderCode}`, result, 3600);
        getPaymentEmitter().emit(`paid:${orderCode}`, {
          orderCode,
          status: "PAID",
          fulfillment: result,
        } satisfies PaymentPushEvent);

        // Run buyer Telegram, customer stats/referral, admin Telegram + Altivox balance,
        // and Google Sheets sync IN PARALLEL so total latency stays minimal on Vercel!
        const postTasks: Promise<unknown>[] = [];

        if (ok && row.telegram_user_id) {
          const buyerId = Number(row.telegram_user_id);

          const cleanDelivered = sanitizeDeliveredForBuyer(delivered);

          // Buyer Telegram: ONLY order info, credentials, and thank-you note (NEVER source balance)
          postTasks.push(
            sendTelegramText(
              buyerId,
              `🎉 <b>ĐẶT HÀNG THÀNH CÔNG!</b>\n\n` +
                `📦 <b>Sản phẩm:</b> ${row.quantity}x ${escapeTelegramHtml(row.product_name)}\n` +
                `🧾 <b>Mã đơn:</b> <code>${escapeTelegramHtml(sourceCode || row.order_code)}</code>\n` +
                `💰 <b>Số tiền:</b> <b>${Number(row.total_amount).toLocaleString("vi-VN")}đ</b>\n` +
                (cleanDelivered
                  ? `\n🔑 <b>Thông tin tài khoản:</b>\n<blockquote><code>${escapeTelegramHtml(cleanDelivered)}</code></blockquote>\n`
                  : "") +
                `\n💚 <i>Cảm ơn bạn đã tin tưởng AI Kinh Bắc!</i>`,
              { parseMode: "HTML", disableWebPagePreview: true }
            )
          );

          postTasks.push(
            (async () => {
              await dbQuery(
                `UPDATE customers
                 SET total_orders = total_orders + 1,
                     total_spent = total_spent + $2,
                     last_seen_at = NOW()
                 WHERE telegram_user_id = $1`,
                [buyerId, Number(row.total_amount)]
              );

              const MIN_REFERRAL_ORDER_VND = 50_000;
              const REFERRAL_REWARD_VND = 5_000;
              if (Number(row.total_amount) >= MIN_REFERRAL_ORDER_VND) {
                const buyerRes = await dbQuery<{
                  referred_by: string | null;
                  already_rewarded: boolean;
                }>(
                  `SELECT c.referred_by,
                          EXISTS (
                            SELECT 1 FROM orders o
                            WHERE o.telegram_user_id = $1 AND o.referral_rewarded = TRUE
                          ) AS already_rewarded
                   FROM customers c
                   WHERE c.telegram_user_id = $1`,
                  [buyerId]
                );
                const buyerInfo = buyerRes?.rows[0];
                if (buyerInfo && buyerInfo.referred_by && !buyerInfo.already_rewarded) {
                  const referrerId = Number(buyerInfo.referred_by);
                  await dbQuery(
                    `UPDATE customers
                     SET referral_count = referral_count + 1,
                         reward_balance = reward_balance + $2
                     WHERE telegram_user_id = $1`,
                    [referrerId, REFERRAL_REWARD_VND]
                  );
                  await dbQuery(
                    `UPDATE orders SET referrer_id = $2, referral_rewarded = TRUE WHERE payos_order_code = $1`,
                    [orderCode, referrerId]
                  );
                  await sendTelegramText(
                    referrerId,
                    `🎁 <b>CHÚC MỪNG BẠN NHẬN THƯỞNG!</b>\n\n` +
                      `🎉 Bạn bè bạn giới thiệu vừa mua đơn hàng từ <b>50.000đ</b> thành công.\n` +
                      `💰 Bạn vừa được cộng <b>+5.000đ</b> vào <b>Ví Điểm Thưởng AI Kinh Bắc</b>!`,
                    { parseMode: "HTML" }
                  );
                }
              }
            })()
          );
        } else if (!ok && row.telegram_user_id) {
          // Buyer PAID but source failed: immediately reassure buyer on Telegram (never expose balance error)
          const buyerId = Number(row.telegram_user_id);
          postTasks.push(
            sendTelegramText(
              buyerId,
              `✅ <b>ĐÃ NHẬN THANH TOÁN!</b>\n\n` +
                `📦 <b>Sản phẩm:</b> ${row.quantity}x ${escapeTelegramHtml(row.product_name)}\n` +
                `🧾 <b>Mã đơn:</b> <code>${escapeTelegramHtml(row.order_code)}</code>\n` +
                `💰 <b>Số tiền:</b> <b>${Number(row.total_amount).toLocaleString("vi-VN")}đ</b>\n\n` +
                `⏳ <i>Đơn hàng của bạn đang được hệ thống xử lý và sẽ tự động gửi thông tin tài khoản về đây trong ít phút!</i>`,
              { parseMode: "HTML", disableWebPagePreview: true }
            )
          );
        }

        // Credit Web user stats, Web referral reward, and coupon usage counter
        if (ok) {
          postTasks.push(creditWebUserOrderAndReferral(row.id, Number(row.total_amount)));
          postTasks.push(
            (async () => {
              const cRes = await dbQuery<{ coupon_code: string | null }>(
                `SELECT coupon_code FROM orders WHERE id = $1 LIMIT 1`,
                [row.id]
              ).catch(() => null);
              if (cRes?.rows[0]?.coupon_code) {
                await incrementCouponUsage(cRes.rows[0].coupon_code);
              }
            })()
          );
        }

        // Admin Telegram: includes credentials + Altivox source wallet balance
        postTasks.push(
          (async () => {
            const balances = await fetchAllSourceBalances();
            const balanceSummary = formatBalanceSummary(balances);
            const customerLine = `Khách: ${row.customer_name || "—"} (${row.telegram_username ? "@" + row.telegram_username : row.telegram_user_id || "—"})`;

            if (ok) {
              const accountBlock = [
                delivered
                  ? `\n\n🔑 <b>Tài khoản bàn giao:</b>\n<blockquote><code>${escapeTelegramHtml(delivered)}</code></blockquote>`
                  : "",
                row.customer_email
                  ? `\n📧 <b>TK khách gửi nâng cấp:</b> <code>${escapeTelegramHtml(row.customer_email)}</code>`
                  : "",
              ]
                .filter(Boolean)
                .join("");

              await notifyAdmins(
                `✅ <b>ĐƠN THÀNH CÔNG</b> — <b>${row.quantity}x ${escapeTelegramHtml(row.product_name)}</b>\n\n` +
                  `👤 ${escapeTelegramHtml(customerLine)}\n` +
                  `🧾 <b>Mã đơn:</b> <code>${escapeTelegramHtml(row.order_code)}</code>\n` +
                  `💰 <b>Số tiền:</b> <b>${Number(row.total_amount).toLocaleString("vi-VN")}đ</b>\n` +
                  `⚡ <b>Nguồn:</b> ${escapeTelegramHtml(sourceResult.sourceCode || "ALTIVOX")}` +
                  accountBlock +
                  escapeTelegramHtml(balanceSummary),
                { parseMode: "HTML", disableWebPagePreview: true }
              );
            } else {
              const totalCostVnd = Number(row.cost_unit_price || 0) * Number(row.quantity || 1);
              const failedSourceCode = sourceResult.sourceCode || "ALTIVOX";
              const failedSourceLabel = getSourceDisplayLabel(failedSourceCode);
              const matchedBal = balances.find((b) => b.sourceCode === failedSourceCode);
              const srcBal = matchedBal?.status === "ok" ? matchedBal.balance : null;
              const shortfall =
                srcBal !== null && totalCostVnd > srcBal
                  ? Math.ceil(totalCostVnd - srcBal)
                  : 0;

              await notifyAdmins(
                `🚨 <b>CẢNH BÁO ĐƠN ĐÃ THANH TOÁN NHƯNG LỖI NGUỒN ${escapeTelegramHtml(failedSourceCode)}!</b>\n\n` +
                  `🧾 <b>Mã đơn:</b> <code>${escapeTelegramHtml(row.order_code)}</code> (#${orderCode})\n` +
                  `📦 <b>Sản phẩm:</b> ${row.quantity}x ${escapeTelegramHtml(row.product_name)}\n` +
                  `👤 ${escapeTelegramHtml(customerLine)}\n` +
                  `💰 <b>Khách đã chuyển:</b> <b>${Number(row.total_amount).toLocaleString("vi-VN")}đ</b> • <b>Vốn:</b> ${totalCostVnd.toLocaleString("vi-VN")}đ\n` +
                  (shortfall > 0
                    ? `⚡ <b>Cần nạp thêm tối thiểu:</b> <code>${shortfall.toLocaleString("vi-VN")}đ</code>\n`
                    : "") +
                  `❌ <b>Lỗi từ nguồn:</b> <i>${escapeTelegramHtml(errMsg || "Không rõ")}</i>` +
                  escapeTelegramHtml(balanceSummary) +
                  (sourceResult.requiresManualReview
                    ? `\n⛔ <i>Đơn ở trạng thái cần kiểm tra thủ công phía ${escapeTelegramHtml(failedSourceLabel)} — KHÔNG đặt đơn mới, hãy liên hệ hỗ trợ nguồn với mã đơn!</i>`
                    : `\n💡 <i>Nạp tiền vào ${escapeTelegramHtml(failedSourceLabel)} rồi bấm "Mua lại & Giao cho khách" trên Admin (hoặc chờ Auto-Retry).</i>`),
                { parseMode: "HTML", disableWebPagePreview: true }
              );
            }
          })()
        );

        // Google Sheet monthly sync
        const sheetWarrantySpec = parseWarrantySpec({
          productName: row.product_name,
          storedWarrantyDays: row.warranty_days,
        });
        postTasks.push(
          appendOrderToGoogleSheet({
            sheetMonth: row.sheet_month || getSheetMonthLabel(new Date()),
            customerName: row.customer_name || row.telegram_username || "Khách hàng",
            orderCode: row.order_code || `AI_KinhBAC_${orderCode}`,
            sourceOrderCode: sourceCode || undefined,
            telegramUsername: row.telegram_username || undefined,
            telegramUserId: row.telegram_user_id || undefined,
            productName: `${row.quantity}x ${row.product_name}`,
            purchaseDate: new Date().toISOString(),
            totalAmount: Number(row.total_amount),
            warrantyDays: sheetWarrantySpec.warrantyDays,
            warrantyStatus: !sheetWarrantySpec.hasWarranty
              ? "Không bảo hành"
              : ok
                ? "Đang bảo hành"
                : "Chờ xử lý nguồn",
            note: errMsg || "",
          })
        );

        await Promise.allSettled(postTasks);
        return result;
      }

      // Claim lost the race (another caller moved PENDING -> PROCESSING between
      // our SELECT and UPDATE). Never fall through to the in-memory buyer —
      // that would double-charge the source wallet.
      return {
        success: true,
        inProgress: true,
        orderCode: `AI_KinhBAC_${orderCode}`,
        deliveredText:
          "Đơn hàng của bạn đã được ghi nhận và đang được hệ thống giao. Vui lòng kiểm tra lại trong tab Đơn hàng sau ít giây.",
      };
    }
  } catch (err) {
    console.warn("DB fulfill error:", err instanceof Error ? err.message : err);
    // CRITICAL ANTI-DOUBLE-BUY GUARD:
    // If we already called the supplier OR a production DB is configured, NEVER
    // fall through to the in-memory buyer (which could place a 2nd real purchase).
    if (sourceBuyAttempted || process.env.DATABASE_URL) {
      return {
        success: true,
        inProgress: true,
        orderCode: `AI_KinhBAC_${orderCode}`,
        deliveredText:
          "Thanh toán của bạn đã được ghi nhận và đơn hàng đang được xử lý. Vui lòng kiểm tra lại trong tab Đơn hàng sau ít giây.",
      };
    }
  }

  // In-memory fallback ONLY for local dev without DATABASE_URL.
  if (process.env.DATABASE_URL) {
    return {
      success: false,
      message: `Không tìm thấy thông tin đơn chờ cho mã ${orderCode}`,
    };
  }
  // CRITICAL: only place a source order if we can also win the distributed
  // Redis lock — the webhook and the browser status-poll can hit this code
  // concurrently, and for non-idempotent sources (CAT_AI) a second buy is a
  // REAL second charge on the source wallet.
  const map = getPendingMap();
  let stored = map.get(orderCode);
  if (!stored && fallbackCtx && fallbackCtx.orderCode === orderCode) {
    stored = { ...fallbackCtx, fulfilled: false };
    map.set(orderCode, stored);
  }
  if (!stored) {
    return { success: false, message: `Không tìm thấy thông tin đơn chờ cho mã ${orderCode}` };
  }
  if (stored.fulfillmentResult) return stored.fulfillmentResult;
  if (stored.fulfillmentPromise) return stored.fulfillmentPromise;

  const lockAcquired = await claimFulfillmentLock(orderCode);
  if (lockAcquired === false) {
    // Another instance is buying at the source right now.
    return {
      success: true,
      orderCode: `AI_KinhBAC_${orderCode}`,
      deliveredText:
        "Đơn hàng của bạn đã được ghi nhận và đang được hệ thống giao. Vui lòng kiểm tra lại trong tab Đơn hàng sau ít giây.",
    };
  }

  stored.fulfilled = true;
  stored.fulfillmentPromise = (async () => {
    const sourceResult = await placeOrderAtExactSource({
      productId: stored!.productId,
      quantity: stored!.quantity,
      clientOrderCode: `AI_KinhBAC_${orderCode}`,
      customerEmail: stored!.customerEmail,
      expectedCostUnitPrice: stored!.costUnitPrice,
    });
    const result: FulfillmentResult = customerSafeFulfillment(
      sourceResult.success
        ? {
            success: true,
            orderCode: sourceResult.orderCode || `AI_KinhBAC_${orderCode}`,
            deliveredText: sourceResult.deliveredText,
          }
        : {
            success: false,
            refunded: Boolean(sourceResult.refunded),
            message:
              sourceResult.message ||
              `Đã nhận thanh toán nhưng gọi nguồn ${sourceResult.sourceCode} thất bại`,
          }
    );
    stored.fulfillmentResult = result;
    getPaymentEmitter().emit(`paid:${orderCode}`, {
      orderCode,
      status: "PAID",
      fulfillment: result,
    } satisfies PaymentPushEvent);
    return result;
  })();

  return stored.fulfillmentPromise;
}

function safeTimingEqual(a: string, b: string): boolean {
  if (!a || !b) return false;
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Verifies SePay webhook authentication header.
 * Supports:
 * - Authorization: Apikey <key>
 * - Authorization: Bearer <key>
 * - X-Secret-Key: <key>
 * - X-Api-Key: <key>
 */
export function verifySepayWebhookAuth(headers: Headers): boolean {
  if (!SEPAY_SECRET_KEY) return true;

  const candidates: string[] = [];
  const auth = (headers.get("authorization") || "").trim();
  if (auth) {
    const m = auth.match(/^(?:Apikey|Bearer)\s+(.+)$/i);
    if (m && m[1]) candidates.push(m[1].trim());
    else candidates.push(auth);
  }
  const xSecret = (headers.get("x-secret-key") || "").trim();
  if (xSecret) candidates.push(xSecret);
  const xApiKey = (headers.get("x-api-key") || "").trim();
  if (xApiKey) candidates.push(xApiKey);

  return candidates.some((c) => safeTimingEqual(c, SEPAY_SECRET_KEY));
}

export interface SepayWebhookPayload {
  // Format A: Bank Transfer Webhook (my.sepay.vn)
  id?: number | string;
  gateway?: string;
  transactionDate?: string;
  accountNumber?: string;
  subAccount?: string | null;
  code?: string | null;
  content?: string | null;
  transferType?: string;
  transferAmount?: number | string;
  accumulated?: number | string;
  referenceCode?: string | null;
  description?: string | null;
  // Format B: Payment Gateway IPN (pgapi.sepay.vn)
  timestamp?: number;
  notification_type?: string;
  order?: {
    id?: string;
    order_id?: string;
    order_status?: string;
    order_currency?: string;
    order_amount?: string | number;
    order_invoice_number?: string;
    order_description?: string;
  };
  transaction?: {
    id?: string;
    payment_method?: string;
    transaction_id?: string;
    transaction_type?: string;
    transaction_date?: string;
    transaction_status?: string;
    transaction_amount?: string | number;
  };
  [key: string]: unknown;
}

export function extractSepayOrderCode(payload: {
  code?: string | null;
  content?: string | null;
  description?: string | null;
  order_invoice_number?: string | null;
  order_description?: string | null;
}): number | null {
  const texts = [
    payload.order_invoice_number,
    payload.code,
    payload.content,
    payload.order_description,
    payload.description,
  ]
    .filter(Boolean)
    .map((s) => String(s));

  for (const text of texts) {
    // Primary SePay transfer code: AIKB34628146 (tolerant of spaces/dashes)
    const m1 = text.match(/AIKB\s*[-_]?\s*(\d{6,12})/i);
    if (m1 && m1[1]) return Number(m1[1]);
    // Legacy format compatibility: AI_KinhBAC 34628146
    const m2 = text.match(/AI[_\s]?KinhBAC\s*[-_]?\s*(\d{6,12})/i);
    if (m2 && m2[1]) return Number(m2[1]);
  }
  return null;
}

export async function handleSepayWebhookPayment(payload: SepayWebhookPayload): Promise<{
  handled: boolean;
  reason?: string;
  orderCode?: number;
  fulfillment?: FulfillmentResult;
}> {
  let orderCode: number | null = null;
  let transferAmount = 0;
  let txRefId: string | null = null;

  // Format B: SePay Payment Gateway IPN (ORDER_PAID)
  if (payload.notification_type) {
    const notifType = String(payload.notification_type).toUpperCase();
    if (notifType !== "ORDER_PAID") {
      return { handled: false, reason: `ignored_ipn_${notifType}` };
    }
    const orderStatus = String(payload.order?.order_status || "").toUpperCase();
    if (orderStatus && orderStatus !== "CAPTURED" && orderStatus !== "PAID") {
      return { handled: false, reason: `ignored_status_${orderStatus}` };
    }
    orderCode = extractSepayOrderCode({
      order_invoice_number: payload.order?.order_invoice_number,
      order_description: payload.order?.order_description,
    });
    transferAmount = Number(
      payload.transaction?.transaction_amount ?? payload.order?.order_amount ?? 0
    );
    txRefId =
      payload.transaction?.transaction_id ||
      payload.transaction?.id ||
      payload.order?.order_id ||
      null;
  } else {
    // Format A: SePay Bank Transfer Webhook (my.sepay.vn)
    const transferType = String(payload.transferType || "").toLowerCase();
    if (transferType && transferType !== "in") {
      return { handled: false, reason: "ignored_outgoing" };
    }

    if (SEPAY_ACCOUNT_NUMBER && payload.accountNumber) {
      const expectedDigits = SEPAY_ACCOUNT_NUMBER.replace(/\D/g, "");
      const actualDigits = String(payload.accountNumber).replace(/\D/g, "");
      if (expectedDigits && actualDigits && expectedDigits !== actualDigits) {
        return { handled: false, reason: "account_mismatch" };
      }
    }

    orderCode = extractSepayOrderCode(payload);
    transferAmount = Number(payload.transferAmount ?? 0);
    txRefId = payload.id ? `sepay_tx_${payload.id}` : payload.referenceCode || null;
  }

  if (!orderCode) {
    return { handled: false, reason: "no_order_code" };
  }

  if (!Number.isFinite(transferAmount) || transferAmount <= 0) {
    return { handled: false, reason: "invalid_amount", orderCode };
  }

  // Verify order exists and amount is sufficient
  const ordRes = await dbQuery<{
    id: number;
    total_amount: string;
    payment_status: string;
    fulfillment_status: string;
  }>(
    `SELECT id, total_amount, payment_status, fulfillment_status
     FROM orders
     WHERE payos_order_code = $1
     LIMIT 1`,
    [orderCode]
  );

  const order = ordRes?.rows[0];
  if (!order) {
    return { handled: false, reason: "order_not_found", orderCode };
  }

  const expectedAmount = Number(order.total_amount || 0);
  if (transferAmount < expectedAmount) {
    return { handled: false, reason: "underpaid", orderCode };
  }

  // Record SePay transaction details
  try {
    await dbQuery(
      `UPDATE payment_transactions
       SET status = 'PAID',
           amount_paid = $2,
           payment_link_id = COALESCE($3, payment_link_id),
           webhook_payload = $4::jsonb,
           updated_at = NOW()
       WHERE payos_order_code = $1`,
      [
        orderCode,
        Math.round(transferAmount),
        txRefId,
        JSON.stringify(payload),
      ]
    );
  } catch (err) {
    console.warn("Update SePay payment_transactions warning:", err instanceof Error ? err.message : err);
  }

  const fulfillment = await fulfillAltivoxOrderOnce(
    orderCode,
    null,
    payload as Record<string, unknown>
  );
  return { handled: true, orderCode, fulfillment };
}

/**
 * Optional polling fallback via SePay User API (/userapi/transactions/list).
 * Non-fatal: if SEPAY_API_TOKEN is not a userapi Bearer token, returns null silently
 * so webhook-driven flow continues smoothly.
 */
async function findMatchingSepayTransaction(
  orderCode: number,
  expectedAmount: number
): Promise<SepayWebhookPayload | null> {
  if (!SEPAY_API_TOKEN || !SEPAY_ACCOUNT_NUMBER) return null;
  try {
    const qs = new URLSearchParams({
      account_number: SEPAY_ACCOUNT_NUMBER,
      limit: "20",
    });
    const res = await fetch(`${SEPAY_API_BASE}/transactions/list?${qs.toString()}`, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${SEPAY_API_TOKEN}`,
        Accept: "application/json",
      },
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return null;
    const json = (await res.json().catch(() => null)) as {
      status?: number;
      transactions?: Array<{
        id?: string | number;
        bank_brand_name?: string;
        account_number?: string;
        transaction_date?: string;
        amount_in?: string | number;
        amount_out?: string | number;
        transaction_content?: string;
        reference_number?: string;
      }>;
    } | null;

    const txs = Array.isArray(json?.transactions) ? json.transactions : [];
    for (const tx of txs) {
      const amountIn = Number(tx.amount_in ?? 0);
      if (!Number.isFinite(amountIn) || amountIn < expectedAmount) continue;
      const extracted = extractSepayOrderCode({ content: tx.transaction_content });
      if (extracted === orderCode) {
        return {
          id: tx.id,
          gateway: tx.bank_brand_name || SEPAY_BANK_CODE,
          transactionDate: tx.transaction_date,
          accountNumber: tx.account_number || SEPAY_ACCOUNT_NUMBER,
          content: tx.transaction_content,
          transferType: "in",
          transferAmount: amountIn,
          referenceCode: tx.reference_number,
        };
      }
    }
    return null;
  } catch {
    return null;
  }
}

export async function checkPayOsStatusAndFulfill(
  orderCode: number,
  orderToken?: string
) {
  // Fast path 1: if webhook already fulfilled this order in RAM/Redis/PostgreSQL, return immediately!
  const alreadyFulfilled = await getFulfilledResultAsync(orderCode);
  if (alreadyFulfilled && !alreadyFulfilled.inProgress) {
    return {
      success: true,
      orderCode,
      status: "PAID",
      amountPaid: 0,
      amountRemaining: 0,
      fulfillment: alreadyFulfilled,
    };
  }

  // Fast path 2: check PostgreSQL order status (webhook may have just marked PAID)
  let expectedAmount = 0;
  try {
    const ordRes = await dbQuery<{
      payment_status: string;
      fulfillment_status: string;
      total_amount: string;
    }>(
      `SELECT payment_status, fulfillment_status, total_amount
       FROM orders
       WHERE payos_order_code = $1
       LIMIT 1`,
      [orderCode]
    );
    const ord = ordRes?.rows[0];
    if (ord) {
      expectedAmount = Number(ord.total_amount || 0);
      if (ord.payment_status === "PAID") {
        const fallbackCtx = verifyOrderToken(orderToken);
        const fulfillment = await fulfillAltivoxOrderOnce(orderCode, fallbackCtx);
        return {
          success: true,
          orderCode,
          status: "PAID",
          amountPaid: expectedAmount,
          amountRemaining: 0,
          fulfillment,
        };
      }
    }
  } catch {
    // non-fatal
  }

  // Fallback 3: poll SePay User API (if Bearer token is configured)
  if (expectedAmount > 0) {
    const matchedTx = await findMatchingSepayTransaction(orderCode, expectedAmount);
    if (matchedTx) {
      const handled = await handleSepayWebhookPayment(matchedTx);
      if (handled.handled) {
        return {
          success: true,
          orderCode,
          status: "PAID",
          amountPaid: Number(matchedTx.transferAmount ?? expectedAmount),
          amountRemaining: 0,
          fulfillment: handled.fulfillment ?? null,
        };
      }
    }
  }

  return {
    success: true,
    orderCode,
    status: "PENDING",
    amountPaid: 0,
    amountRemaining: expectedAmount,
    fulfillment: null,
  };
}

export interface RetryOrderResult {
  success: boolean;
  orderId: number;
  orderCode?: string;
  deliveredText?: string;
  buyerNotified?: boolean;
  message: string;
}

/**
 * Strictly retries a SINGLE PAID + FAILED order by primary key `orderId`.
 *
 * Safety guarantees:
 * 1. Atomic PostgreSQL lock (`WHERE id = $1 AND payment_status = 'PAID' AND fulfillment_status = 'FAILED' AND delivered_text IS NULL`)
 *    prevents concurrent Admin click + Auto-Retry from ever double-buying.
 * 2. Fresh Altivox balance pre-check before calling Altivox (reverts to FAILED cleanly if still insufficient).
 * 3. Exact buyer binding: all product, order, and `telegram_user_id` fields come exclusively from the
 *    single atomically-claimed DB row — impossible to deliver credentials to the wrong customer.
 */
export async function retryFailedOrderFulfillment(
  orderId: number,
  trigger: "admin" | "auto" = "admin"
): Promise<RetryOrderResult> {
  if (!Number.isInteger(orderId) || orderId <= 0) {
    return { success: false, orderId, message: "ID đơn hàng không hợp lệ" };
  }

  // 1. Atomic single-claim lock on the EXACT order row
  const claimRes = await dbQuery<{
    id: number;
    order_code: string;
    payos_order_code: string | null;
    product_id: string;
    product_name: string;
    quantity: number;
    cost_unit_price: string;
    total_cost: string;
    total_amount: string;
    customer_email: string | null;
    telegram_user_id: string | null;
    telegram_username: string | null;
    customer_name: string | null;
    warranty_days: number | null;
    sheet_month: string | null;
  }>(
    `UPDATE orders
     SET fulfillment_status = 'PROCESSING',
         updated_at = NOW()
     WHERE id = $1
       AND payment_status = 'PAID'
       AND fulfillment_status = 'FAILED'
       AND delivered_text IS NULL
     RETURNING id, order_code, payos_order_code, product_id, product_name,
               quantity, cost_unit_price, total_cost, total_amount,
               customer_email, telegram_user_id, telegram_username,
               customer_name, warranty_days, sheet_month`,
    [orderId]
  );

  const row = claimRes?.rows[0];
  if (!row) {
    return {
      success: false,
      orderId,
      message:
        "Đơn hàng không ở trạng thái Lỗi nguồn đã thanh toán (có thể đang được xử lý hoặc đã giao thành công trước đó).",
    };
  }

  const totalCost =
    Number(row.total_cost || 0) || Number(row.cost_unit_price || 0) * Number(row.quantity || 1);
  const { sourceCode: orderSourceCode } = parseSourceFromProductId(row.product_id);
  const orderSourceLabel = getSourceDisplayLabel(orderSourceCode);

  // 2. Fresh balance pre-check for the EXACT supplier BEFORE placing the order
  const freshBal = await getSourceBalanceCached(orderSourceCode, 0);
  if (freshBal.status === "ok" && freshBal.balance !== null && freshBal.balance < totalCost) {
    const shortfall = Math.ceil(totalCost - freshBal.balance);
    await dbQuery(
      `UPDATE orders
       SET fulfillment_status = 'FAILED',
           updated_at = NOW()
       WHERE id = $1 AND fulfillment_status = 'PROCESSING'`,
      [row.id]
    );
    return {
      success: false,
      orderId: row.id,
      orderCode: row.order_code,
      message: `Số dư ví ${orderSourceLabel} hiện tại (${freshBal.balance.toLocaleString("vi-VN")}đ) chưa đủ giá vốn đơn (${totalCost.toLocaleString("vi-VN")}đ). Cần nạp thêm tối thiểu ${shortfall.toLocaleString("vi-VN")}đ.`,
    };
  }

  // 3. Call the EXACT supplier ONCE for this claimed row
  const retryTag = String(Date.now()).slice(-4);
  const sourceResult = await placeOrderAtExactSource({
    productId: row.product_id,
    quantity: row.quantity,
    clientOrderCode: `${row.order_code}_R${retryTag}`,
    customerEmail: row.customer_email || undefined,
    expectedCostUnitPrice: Number(row.cost_unit_price || 0),
  });

  const ok = Boolean(sourceResult.success);
  const delivered = sourceResult.deliveredText || null;
  const sourceCode = sourceResult.orderCode || null;
  const errMsg = ok
    ? null
    : sourceResult.message || `Gọi lại nguồn ${sourceResult.sourceCode || "ALTIVOX"} thất bại`;

  // 4. Persist final result strictly on `WHERE id = $1`
  await dbQuery(
    `UPDATE orders
     SET fulfillment_status = $2::varchar,
         source_order_code = COALESCE($3, source_order_code),
         delivered_text = COALESCE($4, delivered_text),
         error_message = $5,
         fulfilled_at = CASE WHEN $2::varchar = 'FULFILLED' THEN NOW() ELSE fulfilled_at END,
         updated_at = NOW()
     WHERE id = $1`,
    [row.id, ok ? "FULFILLED" : "FAILED", sourceCode, delivered, errMsg]
  );

  if (!ok) {
    return {
      success: false,
      orderId: row.id,
      orderCode: row.order_code,
      message: errMsg || "Gọi lại nguồn thất bại",
    };
  }

  // 5. Notify SSE / Redis cache for this exact payos_order_code
  const numericPayosCode = row.payos_order_code ? Number(row.payos_order_code) : 0;
  const fulfillmentResult: FulfillmentResult = {
    success: true,
    orderCode: sourceCode || row.order_code,
    deliveredText: delivered || undefined,
  };
  if (numericPayosCode > 0) {
    const stored = getPendingMap().get(numericPayosCode);
    if (stored) stored.fulfillmentResult = fulfillmentResult;
    await redisSetJson(`aishop:payment:fulfilled:${numericPayosCode}`, fulfillmentResult, 3600);
    getPaymentEmitter().emit(`paid:${numericPayosCode}`, {
      orderCode: numericPayosCode,
      status: "PAID",
      fulfillment: fulfillmentResult,
    } satisfies PaymentPushEvent);
  }

  // 6. Deliver credentials EXCLUSIVELY to `row.telegram_user_id` (exact buyer of `row.id`)
  let buyerNotified = false;
  const postTasks: Promise<unknown>[] = [];

  if (row.telegram_user_id) {
    const exactBuyerId = Number(row.telegram_user_id);
    const cleanDelivered = sanitizeDeliveredForBuyer(delivered);

    postTasks.push(
      sendTelegramText(
        exactBuyerId,
        `🎉 <b>ĐẶT HÀNG THÀNH CÔNG!</b>\n\n` +
          `📦 <b>Sản phẩm:</b> ${row.quantity}x ${escapeTelegramHtml(row.product_name)}\n` +
          `🧾 <b>Mã đơn:</b> <code>${escapeTelegramHtml(sourceCode || row.order_code)}</code>\n` +
          `💰 <b>Số tiền:</b> <b>${Number(row.total_amount).toLocaleString("vi-VN")}đ</b>\n` +
          (cleanDelivered
            ? `\n🔑 <b>Thông tin tài khoản:</b>\n<blockquote><code>${escapeTelegramHtml(cleanDelivered)}</code></blockquote>\n`
            : "") +
          `\n💚 <i>Cảm ơn bạn đã tin tưởng AI Kinh Bắc!</i>`,
        { parseMode: "HTML", disableWebPagePreview: true }
      ).then((sent) => {
        buyerNotified = sent;
      })
    );

    // Update customer stats + referral reward (was not incremented when initial fulfillment FAILED)
    postTasks.push(
      (async () => {
        await dbQuery(
          `UPDATE customers
           SET total_orders = total_orders + 1,
               total_spent = total_spent + $2,
               last_seen_at = NOW()
           WHERE telegram_user_id = $1`,
          [exactBuyerId, Number(row.total_amount)]
        );
        const MIN_REFERRAL_ORDER_VND = 50_000;
        const REFERRAL_REWARD_VND = 5_000;
        if (Number(row.total_amount) >= MIN_REFERRAL_ORDER_VND) {
          const buyerRes = await dbQuery<{
            referred_by: string | null;
            already_rewarded: boolean;
          }>(
            `SELECT c.referred_by,
                    EXISTS (
                      SELECT 1 FROM orders o
                      WHERE o.telegram_user_id = $1 AND o.referral_rewarded = TRUE
                    ) AS already_rewarded
             FROM customers c
             WHERE c.telegram_user_id = $1`,
            [exactBuyerId]
          );
          const buyerInfo = buyerRes?.rows[0];
          if (buyerInfo && buyerInfo.referred_by && !buyerInfo.already_rewarded) {
            const referrerId = Number(buyerInfo.referred_by);
            await dbQuery(
              `UPDATE customers
               SET referral_count = referral_count + 1,
                   reward_balance = reward_balance + $2
               WHERE telegram_user_id = $1`,
              [referrerId, REFERRAL_REWARD_VND]
            );
            await dbQuery(
              `UPDATE orders SET referrer_id = $2, referral_rewarded = TRUE WHERE id = $1`,
              [row.id, referrerId]
            );
            await sendTelegramText(
              referrerId,
              `🎁 <b>CHÚC MỪNG BẠN NHẬN THƯỞNG!</b>\n\n` +
                `🎉 Bạn bè bạn giới thiệu vừa mua đơn hàng từ <b>50.000đ</b> thành công.\n` +
                `💰 Bạn vừa được cộng <b>+5.000đ</b> vào <b>Ví Điểm Thưởng AI Kinh Bắc</b>!`,
              { parseMode: "HTML" }
            );
          }
        }
      })()
    );
  }

  // Credit Web user stats & Web referral reward if this order belongs to a Web account
  postTasks.push(creditWebUserOrderAndReferral(row.id, Number(row.total_amount)));

  // 7. Notify Admin with exact buyer + delivered credentials + updated Altivox balance
  postTasks.push(
    (async () => {
      const balances = await fetchAllSourceBalances();
      const balanceSummary = formatBalanceSummary(balances);
      const customerLine = `Khách: ${row.customer_name || "—"} (${row.telegram_username ? "@" + row.telegram_username : row.telegram_user_id || "—"})`;
      const triggerLabel = trigger === "auto" ? "Auto-Retry" : "Admin Retry";
      await notifyAdmins(
        `🚀 <b>GIAO LẠI ĐƠN THÀNH CÔNG (${triggerLabel})</b> — <b>${row.quantity}x ${escapeTelegramHtml(row.product_name)}</b>\n\n` +
          `👤 ${escapeTelegramHtml(customerLine)}\n` +
          `🧾 <b>Mã đơn:</b> <code>${escapeTelegramHtml(row.order_code)}</code>\n` +
          `💰 <b>Số tiền:</b> <b>${Number(row.total_amount).toLocaleString("vi-VN")}đ</b>` +
          (delivered
            ? `\n\n🔑 <b>Tài khoản đã giao đúng khách:</b>\n<blockquote><code>${escapeTelegramHtml(delivered)}</code></blockquote>`
            : "") +
          escapeTelegramHtml(balanceSummary),
        { parseMode: "HTML", disableWebPagePreview: true }
      );
    })()
  );

  await Promise.allSettled(postTasks);

  return {
    success: true,
    orderId: row.id,
    orderCode: sourceCode || row.order_code,
    deliveredText: delivered || undefined,
    buyerNotified,
    message: `Đã mua lại nguồn và giao thành công cho đúng khách của đơn ${row.order_code}!`,
  };
}

const RETRYABLE_ERROR_REGEX =
  /balance|s[ốo]\s*d[ưu]|kh[ôo]ng\s*[đd][ủu]|insufficient|timeout|timed\s*out|502|503|504|k[ếe]t\s*n[ốo]i|t[ạa]m\s*th[ờo]i|network|fetch\s*failed|http\s*5\d\d/i;

const NEVER_AUTO_RETRY_REGEX = /DELIVERY_REQUIRES_REVIEW|manual_review|IDEMPOTENCY_CONFLICT/i;

export async function runAutoRetryFailedOrders(options?: {
  maxOrders?: number;
  minIntervalSec?: number;
}): Promise<{
  checked: number;
  succeeded: number;
  failed: number;
  skippedReason?: string;
  results: RetryOrderResult[];
}> {
  const minIntervalSec = options?.minIntervalSec ?? 0;
  if (minIntervalSec > 0) {
    const lastRun = globalThis.__aishopAutoRetryLastRunAt || 0;
    if (Date.now() - lastRun < minIntervalSec * 1000) {
      return { checked: 0, succeeded: 0, failed: 0, skippedReason: "throttled", results: [] };
    }
    globalThis.__aishopAutoRetryLastRunAt = Date.now();
  }

  // Check fresh balances across all active suppliers first
  const balances = await fetchAllSourceBalances();
  const balanceBySource = new Map<string, number>();
  for (const b of balances) {
    if (b.status === "ok" && b.balance !== null && b.balance > 0) {
      balanceBySource.set(b.sourceCode, b.balance);
    }
  }
  if (balanceBySource.size === 0) {
    return {
      checked: 0,
      succeeded: 0,
      failed: 0,
      skippedReason: "insufficient_or_unavailable_balance",
      results: [],
    };
  }

  const maxOrders = Math.min(Math.max(1, options?.maxOrders ?? 5), 10);
  // Strictly select ONLY recent PAID + FAILED + undelivered orders (FIFO by paid_at)
  const candidatesRes = await dbQuery<{
    id: number;
    product_id: string;
    total_cost: string;
    cost_unit_price: string;
    quantity: number;
    error_message: string | null;
  }>(
    `SELECT id, product_id, total_cost, cost_unit_price, quantity, error_message
     FROM orders
     WHERE payment_status = 'PAID'
       AND fulfillment_status = 'FAILED'
       AND delivered_text IS NULL
       AND COALESCE(paid_at, created_at) >= NOW() - INTERVAL '2 hours'
     ORDER BY COALESCE(paid_at, created_at) ASC
     LIMIT $1`,
    [maxOrders]
  );

  const candidates = (candidatesRes?.rows ?? []).filter((r) => {
    const errText = r.error_message || "";
    // NEVER auto-retry manual_review / DELIVERY_REQUIRES_REVIEW orders (anti-double-buy)
    if (errText && NEVER_AUTO_RETRY_REGEX.test(errText)) return false;
    // Only auto-retry balance/transient errors (never auto-retry invalid customer email, etc.)
    if (errText && !RETRYABLE_ERROR_REGEX.test(errText)) return false;
    const { sourceCode } = parseSourceFromProductId(r.product_id);
    const availableBal = balanceBySource.get(sourceCode) ?? 0;
    const cost = Number(r.total_cost || 0) || Number(r.cost_unit_price || 0) * Number(r.quantity || 1);
    return availableBal > 0 && cost <= availableBal;
  });

  const results: RetryOrderResult[] = [];
  let succeeded = 0;
  let failed = 0;

  // Execute strictly sequentially (FIFO) so balance is re-verified before each individual order
  for (const c of candidates) {
    const res = await retryFailedOrderFulfillment(c.id, "auto");
    results.push(res);
    if (res.success) succeeded++;
    else failed++;
  }

  return { checked: candidates.length, succeeded, failed, results };
}
