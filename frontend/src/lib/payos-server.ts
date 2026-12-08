import crypto from "crypto";
import { EventEmitter } from "events";
import QRCode from "qrcode";
import { callAltivox } from "@/lib/altivox-server";
import { dbQuery } from "@/lib/db";
import { appendOrderToGoogleSheet } from "@/lib/google-sheets-sync";
import { redisGetJson, redisSetJson } from "@/lib/redis";
import { notifyAdmins, sendTelegramText } from "@/lib/telegram-notify";
import { getSheetMonthLabel, parseWarrantyDays } from "@/lib/warranty";

const PAYOS_BASE_URL = process.env.PAYOS_BASE_URL || "https://api-merchant.payos.vn";
const PAYOS_CLIENT_ID = process.env.PAYOS_CLIENT_ID || "";
const PAYOS_API_KEY = process.env.PAYOS_API_KEY || "";
const PAYOS_CHECKSUM_KEY = process.env.PAYOS_CHECKSUM_KEY || "";
const APP_URL = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";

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
  orderCode?: string;
  deliveredText?: string;
  refunded?: boolean;
  message?: string;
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
  return redisGetJson<FulfillmentResult>(`aishop:payment:fulfilled:${orderCode}`);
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
  const warrantyDays = parseWarrantyDays(input.warrantyPolicy, input.durationType);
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
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,'ACTIVE',$17,'PENDING','PENDING')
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
        input.warrantyPolicy || null,
        warrantyDays,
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
      total_amount: string;
      warranty_days: number | null;
      sheet_month: string | null;
      fulfillment_status: string;
      source_order_code: string | null;
      delivered_text: string | null;
      error_message: string | null;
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
        return {
          success: false,
          message: row.error_message || "Đơn nguồn trước đó gặp lỗi",
        };
      }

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
        const { status, data } = await callAltivox("/orders", {
          method: "POST",
          body: JSON.stringify({
            productId: row.product_id,
            quantity: row.quantity,
            clientOrderCode: `AI_KinhBAC_${orderCode}`,
            customerEmail: row.customer_email || undefined,
          }),
        });

        const d = (data || {}) as Record<string, unknown>;
        const ok = status >= 200 && status < 300 && d.success === true;
        const sourceCode = ok ? String(d.orderCode || `AI_KinhBAC_${orderCode}`) : null;
        const delivered = ok && typeof d.deliveredText === "string" ? d.deliveredText : null;
        const errMsg = !ok
          ? typeof d.message === "string"
            ? d.message
            : `Đã nhận thanh toán nhưng gọi nguồn hàng thất bại (HTTP ${status})`
          : null;

        await dbQuery(
          `UPDATE orders
           SET fulfillment_status = $2,
               source_order_code = $3,
               delivered_text = $4,
               error_message = $5,
               fulfilled_at = CASE WHEN $2 = 'FULFILLED' THEN NOW() ELSE fulfilled_at END,
               updated_at = NOW()
           WHERE payos_order_code = $1`,
          [orderCode, ok ? "FULFILLED" : "FAILED", sourceCode, delivered, errMsg]
        );

        if (ok && row.telegram_user_id) {
          const buyerId = Number(row.telegram_user_id);

          // Send purchased product / delivered credentials directly to buyer's Telegram chat
          void sendTelegramText(
            buyerId,
            `ĐẶT HÀNG THÀNH CÔNG!\n\n` +
              `Sản phẩm: ${row.quantity}x ${row.product_name}\n` +
              `Mã đơn: ${sourceCode || row.order_code}\n` +
              `Số tiền: ${Number(row.total_amount).toLocaleString("vi-VN")}đ\n` +
              (delivered ? `\nThông tin bàn giao:\n${delivered}\n` : "") +
              `\nBạn có thể xem lại đơn hàng và Thẻ Bảo Hành bất cứ lúc nào trong tab Đơn hàng của Mini App!`
          );

          await dbQuery(
            `UPDATE customers
             SET total_orders = total_orders + 1,
                 total_spent = total_spent + $2,
                 last_seen_at = NOW()
             WHERE telegram_user_id = $1`,
            [buyerId, Number(row.total_amount)]
          );

          // Reward referrer (+10,000 VND) on buyer's first qualifying paid order (>= 50,000 VND)
          const MIN_REFERRAL_ORDER_VND = 50_000;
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
                     reward_balance = reward_balance + 10000
                 WHERE telegram_user_id = $1`,
                [referrerId]
              );
              await dbQuery(
                `UPDATE orders SET referrer_id = $2, referral_rewarded = TRUE WHERE payos_order_code = $1`,
                [orderCode, referrerId]
              );
              void sendTelegramText(
                referrerId,
                `Chúc mừng! Bạn bè bạn giới thiệu vừa mua đơn hàng từ 50.000đ thành công.\nBạn vừa được cộng +10.000đ vào Ví Điểm Thưởng AI Kinh Bắc!`
              );
            }
          }
        }

        // If customer already PAID via payOS but Altivox failed (e.g. balance = 0 or out of stock), alert Admin immediately!
        if (!ok) {
          void notifyAdmins(
            `CẢNH BÁO ĐƠN ĐÃ THANH TOÁN NHƯNG LỖI NGUỒN ALTIVOX!\n` +
              `Mã đơn: ${row.order_code} (payOS #${orderCode})\n` +
              `Sản phẩm: ${row.quantity}x ${row.product_name}\n` +
              `Khách: ${row.customer_name || "—"} (${row.telegram_username ? "@" + row.telegram_username : row.telegram_user_id || "—"})\n` +
              `Số tiền khách đã chuyển: ${Number(row.total_amount).toLocaleString("vi-VN")}đ\n` +
              `Lỗi từ Altivox: ${errMsg || "Không rõ"}`
          );
        }

        // Auto-sync paid order into monthly Google Sheet tab (non-blocking)
        void appendOrderToGoogleSheet({
          sheetMonth: row.sheet_month || getSheetMonthLabel(new Date()),
          customerName: row.customer_name || row.telegram_username || "Khách hàng",
          orderCode: row.order_code || `AI_KinhBAC_${orderCode}`,
          sourceOrderCode: sourceCode || undefined,
          telegramUsername: row.telegram_username || undefined,
          telegramUserId: row.telegram_user_id || undefined,
          productName: `${row.quantity}x ${row.product_name}`,
          purchaseDate: new Date().toISOString(),
          totalAmount: Number(row.total_amount),
          warrantyDays: row.warranty_days ?? 30,
          warrantyStatus: ok ? "Đang bảo hành" : "Chờ xử lý nguồn",
          note: errMsg || "",
        });

        const result: FulfillmentResult = ok
          ? { success: true, orderCode: sourceCode || undefined, deliveredText: delivered || undefined }
          : { success: false, refunded: Boolean(d.refunded), message: errMsg || undefined };

        const stored = getPendingMap().get(orderCode);
        if (stored) stored.fulfillmentResult = result;
        void redisSetJson(`aishop:payment:fulfilled:${orderCode}`, result, 3600);
        getPaymentEmitter().emit(`paid:${orderCode}`, {
          orderCode,
          status: "PAID",
          fulfillment: result,
        } satisfies PaymentPushEvent);
        return result;
      }
    }
  } catch (err) {
    console.warn("DB fulfill fallback:", err instanceof Error ? err.message : err);
  }

  // In-memory fallback if DB unavailable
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

  stored.fulfilled = true;
  stored.fulfillmentPromise = (async () => {
    const { status, data } = await callAltivox("/orders", {
      method: "POST",
      body: JSON.stringify({
        productId: stored.productId,
        quantity: stored.quantity,
        clientOrderCode: `AI_KinhBAC_${orderCode}`,
        customerEmail: stored.customerEmail,
      }),
    });
    const d = (data || {}) as Record<string, unknown>;
    const ok = status >= 200 && status < 300 && d.success === true;
    const result: FulfillmentResult = ok
      ? {
          success: true,
          orderCode: String(d.orderCode || `AI_KinhBAC_${orderCode}`),
          deliveredText: typeof d.deliveredText === "string" ? d.deliveredText : undefined,
        }
      : {
          success: false,
          refunded: Boolean(d.refunded),
          message:
            typeof d.message === "string"
              ? d.message
              : `Đã nhận thanh toán nhưng gọi nguồn hàng thất bại (HTTP ${status})`,
        };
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
  const res = await fetch(`${PAYOS_BASE_URL}/v2/payment-requests/${orderCode}`, {
    method: "GET",
    headers: {
      "x-client-id": PAYOS_CLIENT_ID,
      "x-api-key": PAYOS_API_KEY,
    },
    cache: "no-store",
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
