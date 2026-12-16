import { NextRequest, NextResponse } from "next/server";
import { getRawCatalogCached } from "@/lib/catalog-cache";
import { evaluateCouponForOrder } from "@/lib/coupons";
import { calculateSellingPrice, getPricingConfigAsync } from "@/lib/pricing";
import { getWebSessionUser } from "@/lib/web-auth";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => null)) as {
      code?: string;
      productId?: string;
      quantity?: number;
      telegramUserId?: number;
      buyerEmail?: string;
    } | null;

    const code = String(body?.code || "").trim();
    const productId = String(body?.productId || "").trim();
    const quantity = Math.max(1, Math.round(Number(body?.quantity || 1)));

    if (!code || !productId) {
      return NextResponse.json(
        { success: false, valid: false, message: "Thiếu mã giảm giá hoặc sản phẩm" },
        { status: 400 }
      );
    }

    const [catalog, pricingConfig] = await Promise.all([
      getRawCatalogCached(false),
      getPricingConfigAsync(),
    ]);

    const product = catalog?.products?.find((p) => p.id === productId);
    if (!product) {
      return NextResponse.json(
        { success: false, valid: false, message: "Không tìm thấy sản phẩm" },
        { status: 404 }
      );
    }

    const costUnitPrice = Number(product.price);
    const sellingUnitPrice = calculateSellingPrice(product.id, costUnitPrice, pricingConfig);
    const subtotal = sellingUnitPrice * quantity;
    const totalCost = costUnitPrice * quantity;

    const webUser = getWebSessionUser(req);
    const result = await evaluateCouponForOrder({
      rawCode: code,
      subtotal,
      totalCost,
      telegramUserId: body?.telegramUserId ? Number(body.telegramUserId) : undefined,
      webUserId: webUser?.id,
      buyerEmail: webUser?.email || (body?.buyerEmail ? String(body.buyerEmail) : undefined),
    });

    return NextResponse.json({
      success: true,
      ...result,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Lỗi kiểm tra mã giảm giá";
    return NextResponse.json({ success: false, valid: false, message }, { status: 500 });
  }
}
