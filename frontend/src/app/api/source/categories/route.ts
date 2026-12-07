import { NextResponse } from "next/server";
import { callAltivox } from "@/lib/altivox-server";

export async function GET() {
  const { status, data } = await callAltivox("/categories", { method: "GET" });
  return NextResponse.json(data, { status });
}
