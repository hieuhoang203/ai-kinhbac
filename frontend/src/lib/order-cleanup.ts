import { dbQuery } from "@/lib/db";

export interface ExpireResult {
  expiredOrders: number;
  expiredTxs: number;
}

export interface CleanupResult {
  deletedOrders: number;
  deletedTxs: number;
}

/**
 * Automatically transitions stale unpaid PENDING orders & transactions
 * (older than `expireAfterMinutes`, default 10 min) to EXPIRED.
 *
 * Safe for late bank transfers: SePay webhook/polling matches by `payos_order_code`
 * and `fulfillment_status = 'PENDING'`, so even if a customer pays at minute 15,
 * their order still transitions cleanly to PAID + FULFILLED.
 */
export async function expireStalePendingOrders(
  expireAfterMinutes = 10
): Promise<ExpireResult> {
  const mins = Math.max(3, Math.round(expireAfterMinutes));
  try {
    const [ordRes, txRes] = await Promise.all([
      dbQuery(
        `UPDATE orders
         SET payment_status = 'EXPIRED', updated_at = NOW()
         WHERE payment_status = 'PENDING'
           AND fulfillment_status = 'PENDING'
           AND paid_at IS NULL
           AND created_at < NOW() - make_interval(mins => $1)`,
        [mins]
      ),
      dbQuery(
        `UPDATE payment_transactions
         SET status = 'EXPIRED', updated_at = NOW()
         WHERE status = 'PENDING'
           AND COALESCE(amount_paid, 0) = 0
           AND created_at < NOW() - make_interval(mins => $1)`,
        [mins]
      ),
    ]);

    return {
      expiredOrders: ordRes?.rowCount ?? 0,
      expiredTxs: txRes?.rowCount ?? 0,
    };
  } catch (err) {
    console.warn(
      "expireStalePendingOrders warning:",
      err instanceof Error ? err.message : err
    );
    return { expiredOrders: 0, expiredTxs: 0 };
  }
}

/**
 * Strictly safe deletion of abandoned unpaid orders & transactions older than `olderThanMinutes`.
 * NEVER touches any PAID, PROCESSING, FULFILLED, delivered, or amount_paid > 0 record.
 */
export async function cleanupAbandonedOrders(
  olderThanMinutes = 24 * 60
): Promise<CleanupResult> {
  const mins = Math.max(10, Math.round(olderThanMinutes));
  try {
    // Delete unpaid abandoned transactions first (only if not tied to any PAID order)
    const txRes = await dbQuery(
      `DELETE FROM payment_transactions pt
       WHERE pt.status IN ('PENDING', 'EXPIRED', 'CANCELLED')
         AND COALESCE(pt.amount_paid, 0) = 0
         AND pt.created_at < NOW() - make_interval(mins => $1)
         AND NOT EXISTS (
           SELECT 1 FROM orders o
           WHERE o.payos_order_code = pt.payos_order_code
             AND (o.payment_status = 'PAID' OR o.paid_at IS NOT NULL OR o.delivered_text IS NOT NULL)
         )`,
      [mins]
    );

    const ordRes = await dbQuery(
      `DELETE FROM orders
       WHERE payment_status IN ('PENDING', 'EXPIRED', 'CANCELLED')
         AND fulfillment_status = 'PENDING'
         AND paid_at IS NULL
         AND source_order_code IS NULL
         AND delivered_text IS NULL
         AND created_at < NOW() - make_interval(mins => $1)`,
      [mins]
    );

    return {
      deletedOrders: ordRes?.rowCount ?? 0,
      deletedTxs: txRes?.rowCount ?? 0,
    };
  } catch (err) {
    console.warn(
      "cleanupAbandonedOrders warning:",
      err instanceof Error ? err.message : err
    );
    return { deletedOrders: 0, deletedTxs: 0 };
  }
}
