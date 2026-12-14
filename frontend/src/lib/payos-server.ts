import crypto from "crypto";
import { EventEmitter } from "events";
import QRCode from "qrcode";
import { dbQuery } from "@/lib/db";
import { appendOrderToGoogleSheet } from "@/lib/google-sheets-sync";
import { isRedisConfigured, redisGetJson, redisSetJson, redisSetNx } from "@/lib/redis";
import { placeOrderAtExactSource } from "@/lib/sources";
import { notifyAdmins, sendTelegramText } from "@/lib/telegram-notify";
import { getSheetMonthLabel, parseWarrantySpec } from "@/lib/warranty";

const PAYOS_BASE_URL = process.env.PAYOS_BASE_URL || "https://api-merchant.payos.vn";
const PAYOS_CLIENT_ID = process.env.PAYOS_CLIENT_ID || "";
const PAYOS_API_KEY = process.env.PAYOS_API_KEY || "";
const PAYOS_CHECKSUM_KEY = process.env.PAYOS_CHECKSUM_KEY || "";
const APP_URL = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";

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

export async function fetchAllSourceBalances(): Promise<SourceBalanceInfo[]> {
  // Single unified supplier: ALTIVOX
  const altivox = await fetchAltivoxBalance();
  return [altivox];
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
        else if (b.balance && b.balance < 50000) text += `    ⚠️ Số dư thấp (< 50.000đ)\n`;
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
  const sig = hmacSha256(payload, PAYOS_CHECKSUM_KEY || "fallback");
  return `${payload}.${sig}`;
}

export function verifyOrderToken(token?: string): PendingOrderContext | null {
  if (!token || !token.includes(".")) return null;
  const [payload, sig] = token.split(".");
  const expected = hmacSha256(payload, PAYOS_CHECKSUM_KEY || "fallback");
  if (sig !== expected) return null;
  try {
    return JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as PendingOrderContext;
  } catch {
    return null;
  }
}

export async function createPayOsPayment(input: {
  productId: string;
  productName: string;
  quantity: number;
  costUnitPrice: number;
  sellingUnitPrice: number;
  amount: number;
  warrantyPolicy?: string | null;
  durationType?: string | null;
  warrantyDays?: number;
  customerEmail?: string;
  telegramUserId?: number;
  telegramUsername?: string;
  customerFullName?: string;
  returnUrl?: string;
  cancelUrl?: string;
}) {
  if (!PAYOS_CLIENT_ID || !PAYOS_API_KEY || !PAYOS_CHECKSUM_KEY) {
    throw new Error("Thiếu cấu hình PAYOS_CLIENT_ID / PAYOS_API_KEY / PAYOS_CHECKSUM_KEY");
  }

  const orderCode = Number(String(Date.now()).slice(-8));
  const description = `AI_KinhBAC ${orderCode}`;
  const returnUrl = input.returnUrl || APP_URL;
  const cancelUrl = input.cancelUrl || APP_URL;

  const rawSignature = `amount=${input.amount}&cancelUrl=${cancelUrl}&description=${description}&orderCode=${orderCode}&returnUrl=${returnUrl}`;
  const signature = hmacSha256(rawSignature, PAYOS_CHECKSUM_KEY);

  const res = await fetch(`${PAYOS_BASE_URL}/v2/payment-requests`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-client-id": PAYOS_CLIENT_ID,
      "x-api-key": PAYOS_API_KEY,
    },
    body: JSON.stringify({
      orderCode,
      amount: input.amount,
      description,
      items: [
        {
          name: input.productName,
          quantity: input.quantity,
          price: input.sellingUnitPrice,
        },
      ],
      returnUrl,
      cancelUrl,
      signature,
    }),
    cache: "no-store",
  });

  const json = await res.json().catch(() => null);
  if (!res.ok || !json || json.code !== "00" || !json.data) {
    throw new Error(json?.desc || json?.message || `payOS error HTTP ${res.status}`);
  }

  const qrCodeString: string = json.data.qrCode || "";
  const qrDataUrl = qrCodeString
    ? await QRCode.toDataURL(qrCodeString, {
        width: 300,
        margin: 2,
        color: { dark: "#060908", light: "#ffffff" },
      })
    : "";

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

    await dbQuery(
      `INSERT INTO payment_transactions (
        payos_order_code, payment_link_id, description, amount, status,
        account_number, account_name, bin, qr_code, checkout_url
      ) VALUES ($1,$2,$3,$4,'PENDING',$5,$6,$7,$8,$9)
      ON CONFLICT (payos_order_code) DO NOTHING`,
      [
        orderCode,
        json.data.paymentLinkId || null,
        description,
        input.amount,
        json.data.accountNumber || null,
        json.data.accountName || null,
        json.data.bin || null,
        qrCodeString,
        json.data.checkoutUrl || null,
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
    paymentLinkId: json.data.paymentLinkId,
    checkoutUrl: json.data.checkoutUrl,
    qrCode: qrCodeString,
    qrDataUrl,
    accountNumber: json.data.accountNumber,
    accountName: json.data.accountName,
    bin: json.data.bin,
    status: json.data.status || "PENDING",
    orderToken: signOrderToken(ctx),
  };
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

          let cleanDelivered: string | undefined = delivered ?? undefined;
          if (cleanDelivered) {
            const warningPatterns = [
              /s[oô]\s*d[ưu]\s*k[ếe]\t?n[oô]i\s*b[ăa]ng\s*0[^.]*(?:n[ạa]p\s*ti[ềe]n\s+v[àa]o\s*bot\s*ngu[ồo]n\s*PRO\s*tr[ưu]ớc\s*khi\s*đ[ặa]t\s*h[àa]ng)?/i,
              /vui\s*l[òo]ng\s*n[ạa]p\s*ti[ềe]n\s+v[àa]o\s*bot\s*ngu[ồo]n\s*PRO\s*tr[ưu]ớc\s*khi\s*đ[ặa]t\s*h[àa]ng/i,
              /n[ạa]p\s*ti[ềe]n\s+v[àa]o\s*bot\s*ngu[ồo]n/i,
              /top\s*up\s*(?:your\s+)?(?:source\s+)?(?:wallet|balance)/i,
              /wallet\s+balance\s+is\s+0/i,
              /insufficient\s+balance/i,
              /v[ìi]\s+(?:s[ốo]|s[ốố])\s*d[ưu]\s*k[ếe]\t?n[oô]i/i,
            ];
            let cleaned = cleanDelivered;
            for (const pattern of warningPatterns) {
              cleaned = cleaned.replace(pattern, "");
            }
            cleaned = cleaned
              .replace(/[\.\;]\s*[\.\;]/g, ".")
              .replace(/\(\s*\)/g, "")
              .replace(/\n{3,}/g, "\n\n")
              .trim();
            cleanDelivered = cleaned || undefined;
          }

          // Buyer Telegram: ONLY order info, credentials, and thank-you note (NEVER source balance)
          postTasks.push(
            sendTelegramText(
              buyerId,
              `🎉 ĐẶT HÀNG THÀNH CÔNG!\n\n` +
                `📦 Sản phẩm: ${row.quantity}x ${row.product_name}\n` +
                `🧾 Mã đơn: ${sourceCode || row.order_code}\n` +
                `💰 Số tiền: ${Number(row.total_amount).toLocaleString("vi-VN")}đ\n` +
                (cleanDelivered ? `\n🔑 Thông tin tài khoản:\n${cleanDelivered}\n` : "") +
                `\n💚 Cảm ơn bạn đã tin tưởng AI Kinh Bắc!`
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
                    `Chúc mừng! Bạn bè bạn giới thiệu vừa mua đơn hàng từ 50.000đ thành công.\nBạn vừa được cộng +5.000đ vào Ví Điểm Thưởng AI Kinh Bắc!`
                  );
                }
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
                delivered ? `\n🔑 Thông tin tài khoản bàn giao:\n${delivered}` : "",
                row.customer_email ? `\n📧 TK khách gửi nâng cấp:\n${row.customer_email}` : "",
              ]
                .filter(Boolean)
                .join("");

              await notifyAdmins(
                `✅ ĐƠN THÀNH CÔNG — ${row.quantity}x ${row.product_name}\n` +
                  `${customerLine}\n` +
                  `Mã đơn: ${row.order_code}\n` +
                  `Số tiền: ${Number(row.total_amount).toLocaleString("vi-VN")}đ\n` +
                  `Nguồn: ${sourceResult.sourceCode || "ALTIVOX"}` +
                  accountBlock +
                  balanceSummary
              );
            } else {
              await notifyAdmins(
                `🚨 CẢNH BÁO ĐƠN ĐÃ THANH TOÁN NHƯNG LỖI NGUỒN ${sourceResult.sourceCode}!\n` +
                  `Mã đơn: ${row.order_code} (payOS #${orderCode})\n` +
                  `Sản phẩm: ${row.quantity}x ${row.product_name}\n` +
                  `${customerLine}\n` +
                  `Số tiền khách đã chuyển: ${Number(row.total_amount).toLocaleString("vi-VN")}đ\n` +
                  `Lỗi từ nguồn: ${errMsg || "Không rõ"}` +
                  balanceSummary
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

export async function checkPayOsStatusAndFulfill(
  orderCode: number,
  orderToken?: string
) {
  // Fast path: if webhook already fulfilled this order in RAM/Redis/PostgreSQL, return immediately!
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

  const res = await fetch(`${PAYOS_BASE_URL}/v2/payment-requests/${orderCode}`, {
    method: "GET",
    headers: {
      "x-client-id": PAYOS_CLIENT_ID,
      "x-api-key": PAYOS_API_KEY,
    },
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
  });

  const json = await res.json().catch(() => null);
  if (!res.ok || !json || json.code !== "00") {
    throw new Error(json?.desc || `Không thể kiểm tra trạng thái payOS (HTTP ${res.status})`);
  }

  const status: string = json.data?.status || "PENDING";
  let fulfillment: FulfillmentResult | null = null;

  if (status === "PAID") {
    const fallbackCtx = verifyOrderToken(orderToken);
    fulfillment = await fulfillAltivoxOrderOnce(orderCode, fallbackCtx);
  }

  return {
    success: true,
    orderCode,
    status,
    amountPaid: json.data?.amountPaid ?? 0,
    amountRemaining: json.data?.amountRemaining ?? 0,
    fulfillment,
  };
}

export function verifyPayOsWebhook(
  data: Record<string, unknown>,
  signature: string
): boolean {
  if (!data || !signature || !PAYOS_CHECKSUM_KEY) return false;
  const sortedKeys = Object.keys(data).sort();
  const raw = sortedKeys
    .map((key) => {
      const val = data[key];
      const strVal = val === null || val === undefined ? "" : String(val);
      return `${key}=${strVal}`;
    })
    .join("&");
  return hmacSha256(raw, PAYOS_CHECKSUM_KEY).toLowerCase() === signature.toLowerCase();
}
