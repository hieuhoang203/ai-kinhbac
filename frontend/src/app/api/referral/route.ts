import { NextRequest, NextResponse } from "next/server";
import { dbQuery } from "@/lib/db";

export const dynamic = "force-dynamic";

const BOT_USERNAME = process.env.TELEGRAM_BOT_USERNAME || "aikinhbac_bot";
const REFERRER_REWARD_VND = 10_000;
const NEW_USER_DISCOUNT_VND = 5_000;

export async function GET(req: NextRequest) {
  const userIdRaw = req.nextUrl.searchParams.get("telegramUserId");
  const username = req.nextUrl.searchParams.get("telegramUsername") || null;
  const fullName = req.nextUrl.searchParams.get("fullName") || null;
  const startParam = req.nextUrl.searchParams.get("startParam") || "";

  if (!userIdRaw || !/^\d+$/.test(userIdRaw)) {
    return NextResponse.json({
      success: true,
      referralLink: `https://t.me/${BOT_USERNAME}?startapp`,
      referralCount: 0,
      rewardBalance: 0,
      referrerReward: REFERRER_REWARD_VND,
      newUserDiscount: NEW_USER_DISCOUNT_VND,
    });
  }

  const userId = Number(userIdRaw);
  let referredBy: number | null = null;
  const refMatch = startParam.match(/^ref_(\d+)$/i);
  if (refMatch) {
    const candidate = Number(refMatch[1]);
    if (candidate > 0 && candidate !== userId) {
      referredBy = candidate;
    }
  }

  try {
    await dbQuery(
      `INSERT INTO customers (telegram_user_id, telegram_username, full_name, referred_by, last_seen_at)
       VALUES ($1, $2, $3, $4, NOW())
       ON CONFLICT (telegram_user_id) DO UPDATE SET
         telegram_username = COALESCE(EXCLUDED.telegram_username, customers.telegram_username),
         full_name = COALESCE(EXCLUDED.full_name, customers.full_name),
         referred_by = COALESCE(customers.referred_by, EXCLUDED.referred_by),
         last_seen_at = NOW()`,
      [userId, username, fullName, referredBy]
    );

    const res = await dbQuery<{
      referral_count: number;
      reward_balance: string;
      referred_by: string | null;
    }>(
      `SELECT referral_count, reward_balance, referred_by
       FROM customers WHERE telegram_user_id = $1`,
      [userId]
    );

    const row = res?.rows[0];
    return NextResponse.json({
      success: true,
      referralLink: `https://t.me/${BOT_USERNAME}?startapp=ref_${userId}`,
      referralCount: row?.referral_count ?? 0,
      rewardBalance: Number(row?.reward_balance ?? 0),
      referredBy: row?.referred_by ? Number(row.referred_by) : null,
      referrerReward: REFERRER_REWARD_VND,
      newUserDiscount: NEW_USER_DISCOUNT_VND,
    });
  } catch {
    return NextResponse.json({
      success: true,
      referralLink: `https://t.me/${BOT_USERNAME}?startapp=ref_${userId}`,
      referralCount: 0,
      rewardBalance: 0,
      referrerReward: REFERRER_REWARD_VND,
      newUserDiscount: NEW_USER_DISCOUNT_VND,
    });
  }
}
