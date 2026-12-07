import crypto from "crypto";
import fs from "fs";
import path from "path";
import { NextRequest } from "next/server";

export const ADMIN_COOKIE_NAME = "aishop_admin_session";

function readLocalEnvSecret(): string | null {
  try {
    const envPath = path.join(process.cwd(), ".env.local");
    if (!fs.existsSync(envPath)) return null;
    const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (trimmed.startsWith("ADMIN_SECRET=")) {
        return trimmed.slice("ADMIN_SECRET=".length).trim().replace(/^["']|["']$/g, "");
      }
    }
  } catch {
    // ignore on read-only / serverless
  }
  return null;
}

function getAdminSecret(): string {
  // Prefer live .env.local in local dev so editing password works even without restarting `next dev`
  if (process.env.NODE_ENV !== "production") {
    const localSecret = readLocalEnvSecret();
    if (localSecret) return localSecret;
  }
  return (process.env.ADMIN_SECRET || "aikinhbac_admin_2026").trim();
}

export function createAdminSessionToken(): string {
  const secret = getAdminSecret();
  return crypto
    .createHmac("sha256", secret)
    .update("aishop-admin-authenticated")
    .digest("hex");
}

export function verifyAdminPassword(password: string): boolean {
  const expected = getAdminSecret();
  const input = password.trim();
  if (!input || input.length !== expected.length) return false;
  return crypto.timingSafeEqual(Buffer.from(input), Buffer.from(expected));
}

export function isAdminRequest(req: NextRequest): boolean {
  const headerSecret = req.headers.get("x-admin-secret");
  if (headerSecret && verifyAdminPassword(headerSecret)) {
    return true;
  }

  const expectedToken = createAdminSessionToken();

  const headerToken = req.headers.get("x-admin-token");
  if (
    headerToken &&
    headerToken.length === expectedToken.length &&
    crypto.timingSafeEqual(Buffer.from(headerToken), Buffer.from(expectedToken))
  ) {
    return true;
  }

  const cookieToken = req.cookies.get(ADMIN_COOKIE_NAME)?.value;
  if (!cookieToken || cookieToken.length !== expectedToken.length) return false;
  return crypto.timingSafeEqual(
    Buffer.from(cookieToken),
    Buffer.from(expectedToken)
  );
}
