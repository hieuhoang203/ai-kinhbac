import { NextRequest, NextResponse } from "next/server";
import { dbQuery } from "@/lib/db";
import {
  attachWebSessionCookie,
  ensureWebUserSchema,
  isValidEmail,
  verifyWebPassword,
} from "@/lib/web-auth";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    await ensureWebUserSchema();

    const body = (await req.json().catch(() => null)) as {
      email?: string;
      password?: string;
    } | null;

    const email = String(body?.email || "").trim().toLowerCase();
    const password = String(body?.password || "");

    if (!isValidEmail(email) || !password) {
      return NextResponse.json(
        { success: false, message: "Vui lòng nhập đầy đủ Email và mật khẩu" },
        { status: 400 }
      );
    }

    const found = await dbQuery<{
      id: number;
      email: string;
      password_hash: string;
      full_name: string | null;
    }>(
      `SELECT id, email, password_hash, full_name
       FROM web_users
       WHERE LOWER(email) = $1
       LIMIT 1`,
      [email]
    );

    const row = found?.rows[0];
    if (!row || !verifyWebPassword(password, row.password_hash)) {
      return NextResponse.json(
        { success: false, message: "Email hoặc mật khẩu không chính xác" },
        { status: 401 }
      );
    }

    await dbQuery(`UPDATE web_users SET last_login_at = NOW() WHERE id = $1`, [row.id]).catch(
      () => {}
    );

    const user = {
      id: Number(row.id),
      email: row.email,
      fullName: row.full_name || row.email.split("@")[0],
    };

    const res = NextResponse.json({ success: true, user });
    attachWebSessionCookie(res, user);
    return res;
  } catch (err) {
    const message = err instanceof Error ? err.message : "Lỗi đăng nhập";
    return NextResponse.json({ success: false, message }, { status: 500 });
  }
}
