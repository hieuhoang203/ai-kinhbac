import { NextRequest, NextResponse } from "next/server";
import { dbQuery } from "@/lib/db";
import { formatVnDateTime } from "@/lib/format";

export const dynamic = "force-dynamic";

const MIN_WITHDRAW_VND = 50_000;

export async function GET(req: NextRequest) {
  const userIdRaw = req.nextUrl.searchParams.get("telegramUserId");
  if (!userIdRaw || !/^\d+$/.test(userIdRaw)) {
    return NextResponse.json({
      success: true,
      minWithdraw: MIN_WITHDRAW_VND,
      rewardBalance: 0,
      referralCount: 0,
      qrImageUrl: null,
      bankNote: "",
      withdrawals: [],
    });
  }

  const userId = Number(userIdRaw);
  try {
    const [custRes, wdRes] = await Promise.all([
      dbQuery<{
        reward_balance: string;
        referral_count: number;
        qr_image_url: string | null;
        bank_note: string | null;
      }>(
        `SELECT reward_balance, referral_count, qr_image_url, bank_note
         FROM customers WHERE telegram_user_id = $1`,
        [userId]
      ),
      dbQuery<{
        id: number;
        request_code: string;
        amount: string;
        status: string;
        admin_note: string | null;
        created_at: Date;
        processed_at: Date | null;
      }>(
        `SELECT id, request_code, amount, status, admin_note, created_at, processed_at
         FROM withdrawal_requests
         WHERE telegram_user_id = $1
         ORDER BY created_at DESC
         LIMIT 20`,
        [userId]
      ),
    ]);

    const c = custRes?.rows[0];
    return NextResponse.json({
      success: true,
      minWithdraw: MIN_WITHDRAW_VND,
      rewardBalance: Number(c?.reward_balance ?? 0),
      referralCount: c?.referral_count ?? 0,
      qrImageUrl: c?.qr_image_url ?? null,
      bankNote: c?.bank_note ?? "",
      withdrawals: (wdRes?.rows ?? []).map((w) => ({
        id: w.id,
        requestCode: w.request_code,
        amount: Number(w.amount),
        status: w.status,
        adminNote: w.admin_note,
        createdAt: formatVnDateTime(w.created_at),
        processedAt: w.processed_at ? formatVnDateTime(w.processed_at) : null,
      })),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Lỗi đọc thông tin ví";
    return NextResponse.json({ success: false, message }, { status: 500 });
  }
}
