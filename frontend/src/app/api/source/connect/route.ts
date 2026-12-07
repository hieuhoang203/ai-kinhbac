import { NextRequest, NextResponse } from "next/server";
import { callAltivox } from "@/lib/altivox-server";

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const { status, data } = await callAltivox("/connect", {
    method: "POST",
    body: JSON.stringify({
      clientName: body.clientName || "AI Kinh Bắc",
      botUsername: body.botUsername || "aikinhbac_bot",
    }),
  });
  return NextResponse.json(data, { status });
}
