import { NextResponse } from "next/server";
import { dbQuery } from "@/lib/db";

export const dynamic = "force-dynamic";

function maskName(name?: string | null): string {
  const clean = (name || "Khách").trim();
  if (clean.length <= 2) return `${clean.charAt(0)}***`;
  return `${clean.slice(0, 2)}***${clean.slice(-1)}`;
}

function formatRelativeTimeVi(dateInput: Date | string): string {
  const ts = typeof dateInput === "string" ? new Date(dateInput).getTime() : dateInput.getTime();
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return "Vừa xong";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} phút trước`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `${diffHours} tiếng trước`;
  const diffDays = Math.floor(diffHours / 24);
  return `${diffDays} ngày trước`;
}

export async function GET() {
  try {
    const res = await dbQuery<{
      customer_name: string | null;
      telegram_username: string | null;
      product_name: string;
      paid_at: Date | null;
      created_at: Date;
    }>(
      `SELECT customer_name, telegram_username, product_name, paid_at, created_at
       FROM orders
       WHERE payment_status = 'PAID'
         AND date_trunc('month', COALESCE(paid_at, created_at) AT TIME ZONE 'Asia/Ho_Chi_Minh')
             = date_trunc('month', NOW() AT TIME ZONE 'Asia/Ho_Chi_Minh')
       ORDER BY COALESCE(paid_at, created_at) DESC
       LIMIT 8`
    );

    const items = (res?.rows ?? []).map((r) => ({
      buyer: maskName(r.customer_name || r.telegram_username),
      productName: r.product_name,
      time: formatRelativeTimeVi(r.paid_at || r.created_at),
    }));

    return NextResponse.json({ success: true, items });
  } catch {
    return NextResponse.json({ success: true, items: [] });
  }
}
