import { NextRequest, NextResponse } from "next/server";
import { dbQuery } from "@/lib/db";
import {
  attachWebSessionCookie,
  buildWebReferralCode,
  ensureWebUserSchema,
  hashWebPassword,
  isValidEmail,
} from "@/lib/web-auth";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    await ensureWebUserSchema();

    const body = (await req.json().catch(() => null)) as {
      email?: string;
      password?: string;
      fullName?: string;
      referralCode?: string;
    } | null;

    const email = String(body?.email || "").trim().toLowerCase();
    const password = String(body?.password || "");
    const fullName = String(body?.fullName || "").trim() || email.split("@")[0];
    const referralCodeInput = String(body?.referralCode || "").trim().toUpperCase();

    if (!isValidEmail(email)) {
      return NextResponse.json(
        { success: false, message: "Vui lòng nhập địa chỉ Email hợp lệ" },
        { status: 400 }
      );
    }
    if (password.length < 6) {
      return NextResponse.json(
        { success: false, message: "Mật khẩu phải có ít nhất 6 ký tự" },
        { status: 400 }
      );
    }

    const existing = await dbQuery<{ id: number }>(
      `SELECT id FROM web_users WHERE LOWER(email) = $1 LIMIT 1`,
      [email]
    );
    if (existing && existing.rows.length > 0) {
      return NextResponse.json(
        { success: false, message: "Email này đã được đăng ký. Vui lòng đăng nhập!" },
        { status: 409 }
      );
    }

    // Resolve optional referrer (strictly prevent self-referral)
    let referredByWebId: number | null = null;
    if (referralCodeInput && /^WEB\d+$/i.test(referralCodeInput)) {
      const refRes = await dbQuery<{ id: number; email: string }>(
        `SELECT id, email FROM web_users WHERE LOWER(referral_code) = LOWER($1) LIMIT 1`,
        [referralCodeInput]
      );
      const refRow = refRes?.rows[0];
      if (refRow && refRow.email.toLowerCase() !== email) {
        referredByWebId = Number(refRow.id);
      }
    }

    const passwordHash = hashWebPassword(password);
    const inserted = await dbQuery<{ id: number; email: string; full_name: string | null }>(
      `INSERT INTO web_users (email, password_hash, full_name, referred_by_web_id)
       VALUES ($1, $2, $3, $4)
       RETURNING id, email, full_name`,
      [email, passwordHash, fullName.slice(0, 120), referredByWebId]
    );

    const row = inserted?.rows[0];
    if (!row) {
      return NextResponse.json(
        { success: false, message: "Không thể tạo tài khoản, vui lòng thử lại" },
        { status: 500 }
      );
    }

    const ownReferralCode = buildWebReferralCode(Number(row.id));
    await dbQuery(`UPDATE web_users SET referral_code = $2 WHERE id = $1`, [
      row.id,
      ownReferralCode,
    ]).catch(() => {});

    // Auto-link any prior guest orders purchased with this same email
    await dbQuery(
      `UPDATE orders
       SET web_user_id = $1
       WHERE web_user_id IS NULL AND LOWER(buyer_email) = $2`,
      [row.id, email]
    ).catch(() => {});

    const user = {
      id: Number(row.id),
      email: row.email,
      fullName: row.full_name || fullName,
    };

    const res = NextResponse.json({ success: true, user }, { status: 201 });
    attachWebSessionCookie(res, user);
    return res;
  } catch (err) {
    const message = err instanceof Error ? err.message : "Lỗi đăng ký tài khoản";
    return NextResponse.json({ success: false, message }, { status: 500 });
  }
}
