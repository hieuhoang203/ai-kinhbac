import { NextRequest, NextResponse } from "next/server";
import { isAdminRequest } from "@/lib/admin-auth";
import {
  ensureCouponsSchema,
  normalizeCouponCode,
  type CouponRow,
} from "@/lib/coupons";
import { dbQuery } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  if (!isAdminRequest(req)) {
    return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
  }
  try {
    await ensureCouponsSchema();
    const res = await dbQuery<CouponRow>(
      `SELECT * FROM coupons ORDER BY is_active DESC, created_at DESC LIMIT 200`
    );
    return NextResponse.json({ success: true, coupons: res?.rows ?? [] });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Lỗi tải danh sách mã giảm giá";
    return NextResponse.json({ success: false, message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  if (!isAdminRequest(req)) {
    return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
  }
  try {
    await ensureCouponsSchema();
    const body = (await req.json().catch(() => null)) as {
      code?: string;
      description?: string;
      discountType?: "FIXED" | "PERCENT";
      discountValue?: number;
      maxDiscountAmount?: number | null;
      minOrderAmount?: number;
      maxUses?: number | null;
      perUserLimit?: number;
      firstOrderOnly?: boolean;
      expiresAt?: string | null;
    } | null;

    const code = normalizeCouponCode(body?.code);
    if (!code || !/^[A-Z0-9_-]{2,32}$/.test(code)) {
      return NextResponse.json(
        {
          success: false,
          message: "Mã giảm giá chỉ gồm chữ cái, số, dấu - hoặc _ (2–32 ký tự)",
        },
        { status: 400 }
      );
    }

    const discountType = body?.discountType === "PERCENT" ? "PERCENT" : "FIXED";
    const discountValue = Math.round(Number(body?.discountValue || 0));
    if (discountType === "PERCENT" && (discountValue < 1 || discountValue > 50)) {
      return NextResponse.json(
        { success: false, message: "Phần trăm giảm phải từ 1% đến 50%" },
        { status: 400 }
      );
    }
    if (discountType === "FIXED" && discountValue < 1000) {
      return NextResponse.json(
        { success: false, message: "Số tiền giảm trực tiếp tối thiểu 1.000₫" },
        { status: 400 }
      );
    }

    const maxDiscountAmount =
      discountType === "PERCENT" && body?.maxDiscountAmount && Number(body.maxDiscountAmount) > 0
        ? Math.round(Number(body.maxDiscountAmount))
        : null;
    if (discountType === "PERCENT" && !maxDiscountAmount) {
      return NextResponse.json(
        {
          success: false,
          message: "Khi giảm theo %, vui lòng đặt trần Giảm tối đa (VNĐ) để chống bán lỗ!",
        },
        { status: 400 }
      );
    }

    const minOrderAmount = Math.max(0, Math.round(Number(body?.minOrderAmount || 0)));
    const maxUses =
      body?.maxUses != null && String(body.maxUses).trim() !== "" && Number(body.maxUses) > 0
        ? Math.round(Number(body.maxUses))
        : null;
    const perUserLimit = Math.max(0, Math.round(Number(body?.perUserLimit ?? 1)));
    const firstOrderOnly = Boolean(body?.firstOrderOnly);
    const expiresAt =
      body?.expiresAt && String(body.expiresAt).trim()
        ? new Date(String(body.expiresAt)).toISOString()
        : null;

    const existing = await dbQuery<{ id: number }>(
      `SELECT id FROM coupons WHERE UPPER(code) = $1 LIMIT 1`,
      [code]
    );
    if (existing && existing.rows.length > 0) {
      return NextResponse.json(
        { success: false, message: `Mã giảm giá "${code}" đã tồn tại` },
        { status: 409 }
      );
    }

    const inserted = await dbQuery<CouponRow>(
      `INSERT INTO coupons (
        code, description, discount_type, discount_value, max_discount_amount,
        min_order_amount, max_uses, per_user_limit, first_order_only, expires_at, is_active
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,TRUE)
      RETURNING *`,
      [
        code,
        body?.description?.trim() || null,
        discountType,
        discountValue,
        maxDiscountAmount,
        minOrderAmount,
        maxUses,
        perUserLimit,
        firstOrderOnly,
        expiresAt,
      ]
    );

    return NextResponse.json(
      {
        success: true,
        coupon: inserted?.rows[0] ?? null,
        message: `Đã tạo mã giảm giá ${code}!`,
      },
      { status: 201 }
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : "Không thể tạo mã giảm giá";
    return NextResponse.json({ success: false, message }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  if (!isAdminRequest(req)) {
    return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
  }
  try {
    await ensureCouponsSchema();
    const body = (await req.json().catch(() => null)) as {
      id?: number;
      isActive?: boolean;
    } | null;

    if (!body?.id) {
      return NextResponse.json({ success: false, message: "Thiếu id mã giảm giá" }, { status: 400 });
    }

    await dbQuery(`UPDATE coupons SET is_active = $2 WHERE id = $1`, [
      Number(body.id),
      Boolean(body.isActive),
    ]);
    return NextResponse.json({ success: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Không thể cập nhật mã giảm giá";
    return NextResponse.json({ success: false, message }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  if (!isAdminRequest(req)) {
    return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
  }
  try {
    await ensureCouponsSchema();
    const id = Number(req.nextUrl.searchParams.get("id") || 0);
    if (!id) {
      return NextResponse.json({ success: false, message: "Thiếu id" }, { status: 400 });
    }
    await dbQuery(`DELETE FROM coupons WHERE id = $1`, [id]);
    return NextResponse.json({ success: true, message: "Đã xóa mã giảm giá" });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Không thể xóa mã giảm giá";
    return NextResponse.json({ success: false, message }, { status: 500 });
  }
}
