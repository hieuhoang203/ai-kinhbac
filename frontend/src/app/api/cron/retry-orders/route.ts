import { NextRequest, NextResponse } from "next/server";
import { isAdminRequest } from "@/lib/admin-auth";
import { cleanupAbandonedOrders, expireStalePendingOrders } from "@/lib/order-cleanup";
import { runAutoRetryFailedOrders } from "@/lib/payos-server";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function isAuthorizedCron(req: NextRequest): boolean {
  if (isAdminRequest(req)) return true;
  const cronSecret = (process.env.CRON_SECRET || "").trim();
  if (!cronSecret) return false;
  const auth = (req.headers.get("authorization") || "").trim();
  const querySecret = (req.nextUrl.searchParams.get("secret") || "").trim();
  return auth === `Bearer ${cronSecret}` || querySecret === cronSecret;
}

async function handle(req: NextRequest) {
  if (!isAuthorizedCron(req)) {
    return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
  }
  try {
    const [summary, expired, cleaned] = await Promise.all([
      runAutoRetryFailedOrders({
        maxOrders: 5,
        minIntervalSec: 30,
      }),
      expireStalePendingOrders(10),
      cleanupAbandonedOrders(24 * 60),
    ]);
    return NextResponse.json({
      success: true,
      ...summary,
      hygiene: { ...expired, ...cleaned },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Lỗi chạy Auto-Retry";
    return NextResponse.json({ success: false, message }, { status: 500 });
  }
}

export async function GET(req: NextRequest) {
  return handle(req);
}

export async function POST(req: NextRequest) {
  return handle(req);
}
