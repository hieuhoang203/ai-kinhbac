import { NextResponse } from "next/server";
import { fetchAllSourceBalances, formatBalanceSummary } from "@/lib/payos-server";

export async function GET() {
  try {
    const balances = await fetchAllSourceBalances();
    const summary = formatBalanceSummary(balances);
    // Return first successful balance as primary + all for detail
    const primary = balances.find((b) => b.status === "ok");
    return NextResponse.json({
      success: true,
      balance: primary?.balance ?? 0,
      currency: primary?.currency ?? "VND",
      updatedAt: new Date().toISOString(),
      sources: balances,
      summary,
    });
  } catch {
    const { status, data } = await import("@/lib/altivox-server").then((m) =>
      m.callAltivox("/balance", { method: "GET" })
    );
    return NextResponse.json(data, { status });
  }
}
