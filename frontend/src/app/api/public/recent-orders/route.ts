import { NextResponse } from "next/server";
import { dbQuery } from "@/lib/db";

export const dynamic = "force-dynamic";

function maskName(name?: string | null): string {
  const clean = (name || "Khách").trim();
  if (clean.length <= 2) return `${clean.charAt(0)}***`;
  return `${clean.slice(0, 2)}***${clean.slice(-1)}`;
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
       ORDER BY COALESCE(paid_at, created_at) DESC
       LIMIT 8`
    );

    const items = (res?.rows ?? []).map((r) => ({
      buyer: maskName(r.customer_name || r.telegram_username),
      productName: r.product_name,
      time: new Date(r.paid_at || r.created_at).toLocaleTimeString("vi-VN", {
        hour: "2-digit",
        minute: "2-digit",
      }),
    }));

    return NextResponse.json({ success: true, items });
  } catch {
    return NextResponse.json({ success: true, items: [] });
  }
}
