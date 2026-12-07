import { NextRequest, NextResponse } from "next/server";
import { callAltivox } from "@/lib/altivox-server";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ code: string }> }
) {
  const { code } = await context.params;
  const { status, data } = await callAltivox(`/orders/${encodeURIComponent(code)}`, {
    method: "GET",
  });
  return NextResponse.json(data, { status });
}
