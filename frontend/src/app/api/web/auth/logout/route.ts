import { NextResponse } from "next/server";
import { clearWebSessionCookie } from "@/lib/web-auth";

export const dynamic = "force-dynamic";

export async function POST() {
  const res = NextResponse.json({ success: true });
  clearWebSessionCookie(res);
  return res;
}
