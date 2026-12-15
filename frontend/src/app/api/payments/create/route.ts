import { NextRequest, NextResponse } from "next/server";
import { getRawCatalogCached } from "@/lib/catalog-cache";
import { encryptPayload, parseEncryptedOrPlainJson } from "@/lib/payload-crypto";
import {
  createPayOsPayment,
  getAltivoxBalanceCached,
  notifyAdminInsufficientBalancePreOrder,
} from "@/lib/payos-server";
import { calculateSellingPrice, getPricingConfigAsync } from "@/lib/pricing";
import { getWebSessionUser } from "@/lib/web-auth";

export const maxDuration = 30;

export async function POST(req: NextRequest) {
  try {
    const body = await parseEncryptedOrPlainJson<Record<string, unknown>>(req);
    const productId = String(body?.productId || "").trim();
    const quantity = Number(body?.quantity || 0);

    if (!productId || !Number.isInteger(quantity) || quantity < 1) {
      return NextResponse.json(
        { success: false, message: "Thiếu productId hoặc số lượng không hợp lệ" },
        { status: 400 }
      );
    }

    const [catalog, pricingConfig] = await Promise.all([
      getRawCatalogCached(false),
      getPricingConfigAsync(),
    ]);

    if (!catalog || !catalog.products.length) {
      return NextResponse.json(
        { success: false, message: "Không thể xác thực giá sản phẩm từ kho nguồn" },
        { status: 502 }
      );
    }

    const product = catalog.products.find((p) => p.id === productId);
    if (!product) {
      return NextResponse.json(
        { success: false, message: "Sản phẩm không tồn tại hoặc đã ngừng bán" },
        { status: 404 }
      );
    }

    if (product.available !== null && product.available !== undefined && product.available < quantity) {
      return NextResponse.json(
        { success: false, message: `Sản phẩm chỉ còn ${product.available} suất trong kho` },
        { status: 400 }
      );
    }

    const costUnitPrice = Number(product.price);
    const sellingUnitPrice = calculateSellingPrice(product.id, costUnitPrice, pricingConfig);
    const authoritativeAmount = sellingUnitPrice * quantity;
    const totalCost = costUnitPrice * quantity;

    // Layer 1: Check Altivox wallet balance BEFORE creating QR so customers never pay into an empty source wallet
    if (totalCost > 0) {
      const balInfo = await getAltivoxBalanceCached(25);
      if (balInfo.status === "ok" && balInfo.balance !== null && balInfo.balance < totalCost) {
        await notifyAdminInsufficientBalancePreOrder({
          productId: product.id,
          productName: product.name,
          quantity,
          totalCost,
          currentBalance: balInfo.balance,
          customerName: body?.customerFullName ? String(body.customerFullName) : undefined,
          telegramUsername: body?.telegramUsername ? String(body.telegramUsername) : undefined,
          telegramUserId: body?.telegramUserId ? Number(body.telegramUserId) : undefined,
        });
        return NextResponse.json(
          {
            success: false,
            message:
              "Sản phẩm tạm thời đang bảo trì kho, vui lòng thử lại sau ít phút hoặc liên hệ hỗ trợ!",
          },
          { status: 400 }
        );
      }
    }

    const webUser = getWebSessionUser(req);
    const rawBuyerEmail = body?.buyerEmail ? String(body.buyerEmail).trim().toLowerCase() : "";
    const effectiveBuyerEmail = webUser?.email || rawBuyerEmail || undefined;
    const effectiveCustomerName =
      (body?.customerFullName ? String(body.customerFullName).trim() : "") ||
      webUser?.fullName ||
      effectiveBuyerEmail ||
      undefined;

    const result = await createPayOsPayment({
      productId: product.id,
      productName: product.name,
      quantity,
      costUnitPrice,
      sellingUnitPrice,
      amount: authoritativeAmount,
      warrantyPolicy: product.warrantyPolicy,
      durationType: product.durationType,
      warrantyDays: product.warrantyDays ?? undefined,
      customerEmail: body?.customerEmail ? String(body.customerEmail) : undefined,
      buyerEmail: effectiveBuyerEmail,
      webUserId: webUser?.id,
      telegramUserId: body?.telegramUserId ? Number(body.telegramUserId) : undefined,
      telegramUsername: body?.telegramUsername ? String(body.telegramUsername) : undefined,
      customerFullName: effectiveCustomerName,
      returnUrl: body?.returnUrl ? String(body.returnUrl) : undefined,
      cancelUrl: body?.cancelUrl ? String(body.cancelUrl) : undefined,
    });

    const encrypted = await encryptPayload(result);
    return NextResponse.json({ d: encrypted }, { status: 201 });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Không thể tạo mã QR thanh toán payOS";
    return NextResponse.json({ success: false, message }, { status: 500 });
  }
}
