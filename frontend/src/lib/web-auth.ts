import crypto from "crypto";
import type { NextRequest, NextResponse } from "next/server";
import { dbQuery } from "@/lib/db";

export const WEB_SESSION_COOKIE = "aishop_web_session";
const SESSION_MAX_AGE_SEC = 30 * 24 * 60 * 60; // 30 days

function getSessionSecret(): string {
  return (
    process.env.ADMIN_SESSION_SECRET ||
    process.env.SEPAY_SECRET_KEY ||
    process.env.PAYLOAD_CRYPTO_KEY ||
    "aishop-web-session-secret-v1"
  );
}

declare global {
  // eslint-disable-next-line no-var
  var __aishopWebSchemaReady: boolean | undefined;
}

/**
 * Auto-migrates `web_users` table and adds nullable `web_user_id` & `buyer_email`
 * columns to `orders` (idempotent, zero downtime, zero impact on Telegram Mini App).
 */
export async function ensureWebUserSchema(): Promise<void> {
  if (globalThis.__aishopWebSchemaReady) return;
  try {
    await dbQuery(`
      CREATE TABLE IF NOT EXISTS web_users (
        id                 BIGSERIAL PRIMARY KEY,
        email              VARCHAR(255) NOT NULL UNIQUE,
        password_hash      TEXT NOT NULL,
        full_name          VARCHAR(255),
        referral_code      VARCHAR(32) UNIQUE,
        referred_by_web_id BIGINT,
        referral_count     INTEGER NOT NULL DEFAULT 0,
        reward_balance     BIGINT NOT NULL DEFAULT 0,
        qr_image_url       TEXT,
        bank_note          VARCHAR(255),
        total_orders       INTEGER NOT NULL DEFAULT 0,
        total_spent        BIGINT NOT NULL DEFAULT 0,
        created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        last_login_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
    await dbQuery(`ALTER TABLE web_users ADD COLUMN IF NOT EXISTS referral_code VARCHAR(32)`);
    await dbQuery(`ALTER TABLE web_users ADD COLUMN IF NOT EXISTS referred_by_web_id BIGINT`);
    await dbQuery(`ALTER TABLE web_users ADD COLUMN IF NOT EXISTS referral_count INTEGER NOT NULL DEFAULT 0`);
    await dbQuery(`ALTER TABLE web_users ADD COLUMN IF NOT EXISTS reward_balance BIGINT NOT NULL DEFAULT 0`);
    await dbQuery(`ALTER TABLE web_users ADD COLUMN IF NOT EXISTS qr_image_url TEXT`);
    await dbQuery(`ALTER TABLE web_users ADD COLUMN IF NOT EXISTS bank_note VARCHAR(255)`);
    await dbQuery(`ALTER TABLE web_users ADD COLUMN IF NOT EXISTS total_orders INTEGER NOT NULL DEFAULT 0`);
    await dbQuery(`ALTER TABLE web_users ADD COLUMN IF NOT EXISTS total_spent BIGINT NOT NULL DEFAULT 0`);
    await dbQuery(`
      CREATE UNIQUE INDEX IF NOT EXISTS idx_web_users_referral_code
      ON web_users (LOWER(referral_code))
      WHERE referral_code IS NOT NULL
    `);

    await dbQuery(`ALTER TABLE orders ADD COLUMN IF NOT EXISTS web_user_id BIGINT`);
    await dbQuery(`ALTER TABLE orders ADD COLUMN IF NOT EXISTS buyer_email VARCHAR(255)`);
    await dbQuery(`ALTER TABLE orders ADD COLUMN IF NOT EXISTS web_referrer_id BIGINT`);
    await dbQuery(`
      CREATE INDEX IF NOT EXISTS idx_orders_web_user
      ON orders (web_user_id, created_at DESC)
    `);
    await dbQuery(`
      CREATE INDEX IF NOT EXISTS idx_orders_buyer_email
      ON orders (LOWER(buyer_email), created_at DESC)
    `);

    // Allow withdrawal_requests to serve both Telegram Mini App users and Web users
    await dbQuery(`ALTER TABLE withdrawal_requests ALTER COLUMN telegram_user_id DROP NOT NULL`);
    await dbQuery(`ALTER TABLE withdrawal_requests ADD COLUMN IF NOT EXISTS web_user_id BIGINT`);
    await dbQuery(`ALTER TABLE withdrawal_requests ADD COLUMN IF NOT EXISTS buyer_email VARCHAR(255)`);
    await dbQuery(`
      CREATE INDEX IF NOT EXISTS idx_withdrawals_web_user_created
      ON withdrawal_requests (web_user_id, created_at DESC)
    `);

    globalThis.__aishopWebSchemaReady = true;
  } catch (err) {
    console.warn("ensureWebUserSchema warning:", err instanceof Error ? err.message : err);
  }
}

export function buildWebReferralCode(webUserId: number): string {
  return `WEB${1000 + Number(webUserId)}`;
}

export function hashWebPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `scrypt:${salt}:${derived}`;
}

export function verifyWebPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(":");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const [, salt, expectedHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, "hex");
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export interface WebSessionUser {
  id: number;
  email: string;
  fullName: string;
}

function signSession(user: WebSessionUser): string {
  const exp = Math.floor(Date.now() / 1000) + SESSION_MAX_AGE_SEC;
  const payload = Buffer.from(
    JSON.stringify({ id: user.id, email: user.email, fullName: user.fullName, exp }),
    "utf8"
  ).toString("base64url");
  const sig = crypto
    .createHmac("sha256", getSessionSecret())
    .update(payload, "utf8")
    .digest("base64url");
  return `${payload}.${sig}`;
}

export function verifyWebSessionToken(token?: string | null): WebSessionUser | null {
  if (!token || !token.includes(".")) return null;
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return null;
  const expected = crypto
    .createHmac("sha256", getSessionSecret())
    .update(payload, "utf8")
    .digest("base64url");

  const sigBuf = Buffer.from(sig, "utf8");
  const expBuf = Buffer.from(expected, "utf8");
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
      id?: number;
      email?: string;
      fullName?: string;
      exp?: number;
    };
    if (!parsed.id || !parsed.email) return null;
    if (parsed.exp && parsed.exp < Math.floor(Date.now() / 1000)) return null;
    return {
      id: Number(parsed.id),
      email: String(parsed.email),
      fullName: String(parsed.fullName || parsed.email.split("@")[0]),
    };
  } catch {
    return null;
  }
}

export function getWebSessionUser(req: NextRequest): WebSessionUser | null {
  const token = req.cookies.get(WEB_SESSION_COOKIE)?.value;
  return verifyWebSessionToken(token);
}

export function attachWebSessionCookie(res: NextResponse, user: WebSessionUser): void {
  const token = signSession(user);
  res.cookies.set(WEB_SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_MAX_AGE_SEC,
  });
}

export function clearWebSessionCookie(res: NextResponse): void {
  res.cookies.set(WEB_SESSION_COOKIE, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
}

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim());
}
