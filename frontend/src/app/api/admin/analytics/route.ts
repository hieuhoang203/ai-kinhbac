import { NextRequest, NextResponse } from "next/server";
import { isAdminRequest } from "@/lib/admin-auth";
import { dbQuery } from "@/lib/db";
import { formatVnDateTime } from "@/lib/format";
import { ensureWebUserSchema } from "@/lib/web-auth";

export const dynamic = "force-dynamic";

type RangeKey = "7d" | "30d" | "90d" | "all";

function getVnDateKey(date: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const y = parts.find((p) => p.type === "year")?.value ?? "2026";
  const m = parts.find((p) => p.type === "month")?.value ?? "01";
  const d = parts.find((p) => p.type === "day")?.value ?? "01";
  return `${y}-${m}-${d}`;
}

function buildContiguousDayKeys(days: number): string[] {
  const out: string[] = [];
  const now = Date.now();
  for (let i = days - 1; i >= 0; i--) {
    out.push(getVnDateKey(new Date(now - i * 86_400_000)));
  }
  return Array.from(new Set(out));
}

export async function GET(req: NextRequest) {
  if (!isAdminRequest(req)) {
    return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
  }

  const rawRange = (req.nextUrl.searchParams.get("range") || "30d").toLowerCase();
  const range: RangeKey =
    rawRange === "7d" || rawRange === "30d" || rawRange === "90d" || rawRange === "all"
      ? rawRange
      : "30d";
  const rangeDays = range === "7d" ? 7 : range === "30d" ? 30 : range === "90d" ? 90 : null;

  try {
    await ensureWebUserSchema();

    const dateFilterSql = rangeDays
      ? `AND COALESCE(paid_at, created_at) >= NOW() - INTERVAL '${rangeDays} days'`
      : "";

    const [kpiRes, todayRes, dailyRes, topProductsRes, recentRes, failedRes] = await Promise.all([
      dbQuery<{
        paid_orders: number;
        total_units: number;
        revenue: string;
        cost: string;
        profit: string;
        web_orders: number;
        web_revenue: string;
        tele_orders: number;
        tele_revenue: string;
      }>(
        `SELECT
           COUNT(*)::int AS paid_orders,
           COALESCE(SUM(quantity), 0)::int AS total_units,
           COALESCE(SUM(total_amount), 0)::bigint AS revenue,
           COALESCE(SUM(total_cost), 0)::bigint AS cost,
           COALESCE(SUM(profit_amount), 0)::bigint AS profit,
           COUNT(*) FILTER (WHERE telegram_user_id IS NULL)::int AS web_orders,
           COALESCE(SUM(total_amount) FILTER (WHERE telegram_user_id IS NULL), 0)::bigint AS web_revenue,
           COUNT(*) FILTER (WHERE telegram_user_id IS NOT NULL)::int AS tele_orders,
           COALESCE(SUM(total_amount) FILTER (WHERE telegram_user_id IS NOT NULL), 0)::bigint AS tele_revenue
         FROM orders
         WHERE payment_status = 'PAID' ${dateFilterSql}`
      ),
      dbQuery<{
        today_orders: number;
        today_revenue: string;
        today_profit: string;
      }>(
        `SELECT
           COUNT(*)::int AS today_orders,
           COALESCE(SUM(total_amount), 0)::bigint AS today_revenue,
           COALESCE(SUM(profit_amount), 0)::bigint AS today_profit
         FROM orders
         WHERE payment_status = 'PAID'
           AND (COALESCE(paid_at, created_at) AT TIME ZONE 'Asia/Ho_Chi_Minh')::date
               = (NOW() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date`
      ),
      dbQuery<{
        day_key: string;
        orders_count: number;
        revenue: string;
        cost: string;
        profit: string;
      }>(
        `SELECT
           TO_CHAR((COALESCE(paid_at, created_at) AT TIME ZONE 'Asia/Ho_Chi_Minh')::date, 'YYYY-MM-DD') AS day_key,
           COUNT(*)::int AS orders_count,
           COALESCE(SUM(total_amount), 0)::bigint AS revenue,
           COALESCE(SUM(total_cost), 0)::bigint AS cost,
           COALESCE(SUM(profit_amount), 0)::bigint AS profit
         FROM orders
         WHERE payment_status = 'PAID' ${dateFilterSql}
         GROUP BY 1
         ORDER BY 1 ASC`
      ),
      dbQuery<{
        product_name: string;
        orders_count: number;
        units_sold: number;
        revenue: string;
        cost: string;
        profit: string;
      }>(
        `SELECT
           product_name,
           COUNT(*)::int AS orders_count,
           COALESCE(SUM(quantity), 0)::int AS units_sold,
           COALESCE(SUM(total_amount), 0)::bigint AS revenue,
           COALESCE(SUM(total_cost), 0)::bigint AS cost,
           COALESCE(SUM(profit_amount), 0)::bigint AS profit
         FROM orders
         WHERE payment_status = 'PAID' ${dateFilterSql}
         GROUP BY product_name
         ORDER BY SUM(total_amount) DESC, SUM(quantity) DESC
         LIMIT 8`
      ),
      dbQuery<{
        id: number;
        order_code: string;
        product_name: string;
        quantity: number;
        total_amount: string;
        profit_amount: string;
        customer_name: string | null;
        telegram_username: string | null;
        telegram_user_id: string | null;
        buyer_email: string | null;
        paid_at: Date | null;
        created_at: Date;
      }>(
        `SELECT id, order_code, product_name, quantity, total_amount, profit_amount,
                customer_name, telegram_username, telegram_user_id, buyer_email,
                paid_at, created_at
         FROM orders
         WHERE payment_status = 'PAID'
         ORDER BY COALESCE(paid_at, created_at) DESC
         LIMIT 6`
      ),
      dbQuery<{ cnt: number }>(
        `SELECT COUNT(*)::int AS cnt
         FROM orders
         WHERE payment_status = 'PAID'
           AND fulfillment_status = 'FAILED'
           AND delivered_text IS NULL`
      ),
    ]);

    const k = kpiRes?.rows[0];
    const t = todayRes?.rows[0];
    const revenue = Number(k?.revenue ?? 0);
    const cost = Number(k?.cost ?? 0);
    const profit = Number(k?.profit ?? 0);
    const paidOrders = Number(k?.paid_orders ?? 0);
    const marginPercent = revenue > 0 ? Number(((profit / revenue) * 100).toFixed(1)) : 0;
    const aov = paidOrders > 0 ? Math.round(revenue / paidOrders) : 0;

    // Build contiguous daily series (filling 0s for days with no orders)
    const dailyMap = new Map<
      string,
      { orders: number; revenue: number; cost: number; profit: number }
    >();
    for (const r of dailyRes?.rows ?? []) {
      dailyMap.set(r.day_key, {
        orders: Number(r.orders_count || 0),
        revenue: Number(r.revenue || 0),
        cost: Number(r.cost || 0),
        profit: Number(r.profit || 0),
      });
    }

    const keys = rangeDays
      ? buildContiguousDayKeys(rangeDays)
      : Array.from(dailyMap.keys()).sort();

    const dailySeries = keys.map((dayKey) => {
      const found = dailyMap.get(dayKey);
      const [, mm, dd] = dayKey.split("-");
      return {
        date: dayKey,
        label: `${dd}/${mm}`,
        orders: found?.orders ?? 0,
        revenue: found?.revenue ?? 0,
        cost: found?.cost ?? 0,
        profit: found?.profit ?? 0,
      };
    });

    const topProducts = (topProductsRes?.rows ?? []).map((p) => {
      const pRev = Number(p.revenue || 0);
      const pProfit = Number(p.profit || 0);
      return {
        productName: p.product_name,
        ordersCount: Number(p.orders_count || 0),
        unitsSold: Number(p.units_sold || 0),
        revenue: pRev,
        profit: pProfit,
        marginPercent: pRev > 0 ? Number(((pProfit / pRev) * 100).toFixed(1)) : 0,
        sharePercent: revenue > 0 ? Math.min(100, Math.round((pRev / revenue) * 100)) : 0,
      };
    });

    const recentPaidOrders = (recentRes?.rows ?? []).map((o) => ({
      id: o.id,
      orderCode: o.order_code,
      productName: o.product_name,
      quantity: o.quantity,
      totalAmount: Number(o.total_amount || 0),
      profitAmount: Number(o.profit_amount || 0),
      buyer:
        o.customer_name ||
        (o.telegram_username ? `@${o.telegram_username}` : o.buyer_email || "Khách hàng"),
      channel: o.telegram_user_id ? ("TELEGRAM" as const) : ("WEB" as const),
      paidAt: formatVnDateTime(o.paid_at || o.created_at),
    }));

    return NextResponse.json({
      success: true,
      range,
      kpi: {
        revenue,
        cost,
        profit,
        marginPercent,
        paidOrders,
        totalUnits: Number(k?.total_units ?? 0),
        aov,
        todayRevenue: Number(t?.today_revenue ?? 0),
        todayProfit: Number(t?.today_profit ?? 0),
        todayOrders: Number(t?.today_orders ?? 0),
        webOrders: Number(k?.web_orders ?? 0),
        webRevenue: Number(k?.web_revenue ?? 0),
        teleOrders: Number(k?.tele_orders ?? 0),
        teleRevenue: Number(k?.tele_revenue ?? 0),
        failedPaidOrders: Number(failedRes?.rows[0]?.cnt ?? 0),
      },
      dailySeries,
      topProducts,
      recentPaidOrders,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Không thể tải dữ liệu thống kê";
    return NextResponse.json({ success: false, message }, { status: 500 });
  }
}
