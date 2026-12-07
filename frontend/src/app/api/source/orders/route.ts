import { NextRequest, NextResponse } from "next/server";
import { callAltivox } from "@/lib/altivox-server";

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  if (!body || !body.productId || !body.quantity) {
    return NextResponse.json(
      { success: false, message: "Thiếu productId hoặc quantity" },
      { status: 400 }
    );
  }

  const { status, data } = await callAltivox("/orders", {
    method: "POST",
    body: JSON.stringify({
      productId: body.productId,
      quantity: Number(body.quantity),
      clientOrderCode: body.clientOrderCode,
      customerEmail: body.customerEmail,
    }),
  });

  return NextResponse.json(data, { status });
}
