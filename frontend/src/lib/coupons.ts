import { dbQuery } from "@/lib/db";
import { ensureWebUserSchema } from "@/lib/web-auth";

export type CouponDiscountType = "FIXED" | "PERCENT";

export interface CouponRow {
  id: number;
  code: string;
  description: string | null;
  discount_type: CouponDiscountType;
  discount_value: string | number;
  max_discount_amount: string | number | null;
  min_order_amount: string | number;
  max_uses: number | null;
  used_count: number;
  per_user_limit: number;
  first_order_only: boolean;
  expires_at: string | Date | null;
  is_active: boolean;
  created_at: string | Date;
}

declare global {
  // eslint-disable-next-line no-var
  var __aishopCouponsSchemaReady: boolean | undefined;
}

export async function ensureCouponsSchema(): Promise<void> {
  if (globalThis.__aishopCouponsSchemaReady) return;
  try {
    await dbQuery(`
      CREATE TABLE IF NOT EXISTS coupons (
        id                  BIGSERIAL PRIMARY KEY,
        code                VARCHAR(64) NOT NULL UNIQUE,
        description         TEXT,
        discount_type       VARCHAR(16) NOT NULL DEFAULT 'FIXED',
        discount_value      BIGINT NOT NULL,
        max_discount_amount BIGINT,
        min_order_amount    BIGINT NOT NULL DEFAULT 0,
        max_uses            INTEGER,
        used_count          INTEGER NOT NULL DEFAULT 0,
        per_user_limit      INTEGER NOT NULL DEFAULT 1,
        first_order_only    BOOLEAN NOT NULL DEFAULT FALSE,
        expires_at          TIMESTAMPTZ,
        is_active           BOOLEAN NOT NULL DEFAULT TRUE,
        created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
    await dbQuery(`ALTER TABLE orders ADD COLUMN IF NOT EXISTS coupon_code VARCHAR(64)`);
    await dbQuery(
      `ALTER TABLE orders ADD COLUMN IF NOT EXISTS discount_amount BIGINT NOT NULL DEFAULT 0`
    );
    await dbQuery(`
      CREATE INDEX IF NOT EXISTS idx_orders_coupon_code
      ON orders (UPPER(coupon_code))
      WHERE coupon_code IS NOT NULL
    `);
    globalThis.__aishopCouponsSchemaReady = true;
  } catch (err) {
    console.warn("ensureCouponsSchema warning:", err instanceof Error ? err.message : err);
  }
}

export function normalizeCouponCode(raw?: string | null): string {
  return String(raw || "")
    .trim()
    .toUpperCase()
    .replace(/\s+/g, "");
}

export interface CouponEvaluationResult {
  valid: boolean;
  code: string;
  discountAmount: number;
  originalAmount: number;
  finalAmount: number;
  cappedByMargin: boolean;
  message: string;
}

const MIN_KEEP_PROFIT_VND = 2_000;

/**
 * Authoritatively validates a coupon and computes the exact safe discount.
 * Built-in Anti-Loss Guard: finalAmount is guaranteed to stay strictly above totalCost
 * (preserving at least MIN_KEEP_PROFIT_VND whenever margin allows).
 */
export async function evaluateCouponForOrder(input: {
  rawCode?: string | null;
  subtotal: number;
  totalCost: number;
  telegramUserId?: number;
  webUserId?: number;
  buyerEmail?: string;
}): Promise<CouponEvaluationResult> {
  const code = normalizeCouponCode(input.rawCode);
  const subtotal = Math.max(0, Math.round(Number(input.subtotal || 0)));
  const totalCost = Math.max(0, Math.round(Number(input.totalCost || 0)));

  if (!code) {
    return {
      valid: false,
      code: "",
      discountAmount: 0,
      originalAmount: subtotal,
      finalAmount: subtotal,
      cappedByMargin: false,
      message: "Vui lòng nhập mã giảm giá",
    };
  }

  await ensureCouponsSchema();
  const res = await dbQuery<CouponRow>(
    `SELECT * FROM coupons WHERE UPPER(code) = $1 LIMIT 1`,
    [code]
  );
  const coupon = res?.rows[0];
  if (!coupon) {
    return {
      valid: false,
      code,
      discountAmount: 0,
      originalAmount: subtotal,
      finalAmount: subtotal,
      cappedByMargin: false,
      message: "Mã giảm giá không tồn tại",
    };
  }

  if (!coupon.is_active) {
    return {
      valid: false,
      code: coupon.code,
      discountAmount: 0,
      originalAmount: subtotal,
      finalAmount: subtotal,
      cappedByMargin: false,
      message: "Mã giảm giá hiện đang tạm khóa",
    };
  }

  if (coupon.expires_at && new Date(coupon.expires_at).getTime() < Date.now()) {
    return {
      valid: false,
      code: coupon.code,
      discountAmount: 0,
      originalAmount: subtotal,
      finalAmount: subtotal,
      cappedByMargin: false,
      message: "Mã giảm giá đã hết hạn sử dụng",
    };
  }

  if (coupon.max_uses != null && coupon.used_count >= coupon.max_uses) {
    return {
      valid: false,
      code: coupon.code,
      discountAmount: 0,
      originalAmount: subtotal,
      finalAmount: subtotal,
      cappedByMargin: false,
      message: "Mã giảm giá đã hết lượt sử dụng",
    };
  }

  const minOrder = Number(coupon.min_order_amount || 0);
  if (minOrder > 0 && subtotal < minOrder) {
    return {
      valid: false,
      code: coupon.code,
      discountAmount: 0,
      originalAmount: subtotal,
      finalAmount: subtotal,
      cappedByMargin: false,
      message: `Mã ${coupon.code} chỉ áp dụng cho đơn từ ${minOrder.toLocaleString("vi-VN")}₫`,
    };
  }

  // Check per-user & first-order rules if we have a user identifier
  const cleanEmail = input.buyerEmail ? input.buyerEmail.trim().toLowerCase() : "";
  const hasIdentity = Boolean(input.telegramUserId || input.webUserId || cleanEmail);

  if (hasIdentity && (coupon.first_order_only || coupon.per_user_limit > 0)) {
    await ensureWebUserSchema();
    const conditions: string[] = [];
    const params: unknown[] = [];
    if (input.telegramUserId) {
      params.push(input.telegramUserId);
      conditions.push(`telegram_user_id = $${params.length}`);
    }
    if (input.webUserId) {
      params.push(input.webUserId);
      conditions.push(`web_user_id = $${params.length}`);
    }
    if (cleanEmail) {
      params.push(cleanEmail);
      conditions.push(`LOWER(buyer_email) = $${params.length}`);
    }
    const identityWhere = `(${conditions.join(" OR ")})`;

    if (coupon.first_order_only) {
      const priorPaid = await dbQuery<{ cnt: number }>(
        `SELECT COUNT(*)::int AS cnt FROM orders WHERE payment_status = 'PAID' AND ${identityWhere}`,
        params
      );
      if ((priorPaid?.rows[0]?.cnt ?? 0) > 0) {
        return {
          valid: false,
          code: coupon.code,
          discountAmount: 0,
          originalAmount: subtotal,
          finalAmount: subtotal,
          cappedByMargin: false,
          message: `Mã ${coupon.code} chỉ dành cho đơn hàng đầu tiên của khách mới`,
        };
      }
    }

    if (coupon.per_user_limit > 0) {
      const codeParamIdx = params.length + 1;
      const usedByUser = await dbQuery<{ cnt: number }>(
        `SELECT COUNT(*)::int AS cnt
         FROM orders
         WHERE payment_status = 'PAID'
           AND UPPER(coupon_code) = $${codeParamIdx}
           AND ${identityWhere}`,
        [...params, coupon.code.toUpperCase()]
      );
      if ((usedByUser?.rows[0]?.cnt ?? 0) >= coupon.per_user_limit) {
        return {
          valid: false,
          code: coupon.code,
          discountAmount: 0,
          originalAmount: subtotal,
          finalAmount: subtotal,
          cappedByMargin: false,
          message: `Bạn đã dùng hết lượt áp dụng mã ${coupon.code}`,
        };
      }
    }
  }

  // Compute raw discount
  const discountValue = Number(coupon.discount_value || 0);
  let rawDiscount = 0;
  if (coupon.discount_type === "PERCENT") {
    rawDiscount = Math.floor((subtotal * Math.min(100, Math.max(0, discountValue))) / 100);
    const maxCap = coupon.max_discount_amount != null ? Number(coupon.max_discount_amount) : null;
    if (maxCap !== null && maxCap > 0) {
      rawDiscount = Math.min(rawDiscount, maxCap);
    }
  } else {
    rawDiscount = discountValue;
  }

  // Round down to nearest 1.000đ for clean VietQR amounts (keep exact if < 1000)
  if (rawDiscount >= 1000) {
    rawDiscount = Math.floor(rawDiscount / 1000) * 1000;
  }
  rawDiscount = Math.min(rawDiscount, subtotal);

  // HARD ANTI-LOSS GUARD: never discount below cost + minimum keep profit
  const grossMargin = subtotal - totalCost;
  const maxSafeDiscount =
    totalCost > 0
      ? Math.max(0, Math.floor((grossMargin - MIN_KEEP_PROFIT_VND) / 1000) * 1000)
      : rawDiscount;

  const safeDiscount = Math.min(rawDiscount, maxSafeDiscount);
  const cappedByMargin = safeDiscount < rawDiscount;

  if (safeDiscount <= 0) {
    return {
      valid: false,
      code: coupon.code,
      discountAmount: 0,
      originalAmount: subtotal,
      finalAmount: subtotal,
      cappedByMargin: true,
      message: "Sản phẩm này đã có giá ưu đãi sát gốc, không áp dụng thêm mã giảm giá.",
    };
  }

  const finalAmount = Math.max(2000, subtotal - safeDiscount);
  const actualDiscount = subtotal - finalAmount;

  return {
    valid: true,
    code: coupon.code,
    discountAmount: actualDiscount,
    originalAmount: subtotal,
    finalAmount,
    cappedByMargin,
    message: cappedByMargin
      ? `Đã áp dụng mã ${coupon.code}: giảm tối đa ${actualDiscount.toLocaleString("vi-VN")}₫ cho sản phẩm này!`
      : `Đã áp dụng mã ${coupon.code}: giảm ${actualDiscount.toLocaleString("vi-VN")}₫!`,
  };
}

export async function incrementCouponUsage(couponCode?: string | null): Promise<void> {
  const code = normalizeCouponCode(couponCode);
  if (!code) return;
  try {
    await ensureCouponsSchema();
    await dbQuery(
      `UPDATE coupons SET used_count = used_count + 1 WHERE UPPER(code) = $1`,
      [code]
    );
  } catch (err) {
    console.warn("incrementCouponUsage warning:", err instanceof Error ? err.message : err);
  }
}
