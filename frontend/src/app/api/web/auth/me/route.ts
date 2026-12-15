import { NextRequest, NextResponse } from "next/server";
import { getWebSessionUser } from "@/lib/web-auth";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const user = getWebSessionUser(req);
  return NextResponse.json({
    success: true,
    authenticated: Boolean(user),
    user,
  });
}
