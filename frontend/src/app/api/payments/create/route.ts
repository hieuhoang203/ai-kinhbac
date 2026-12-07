import { NextRequest, NextResponse } from "next/server";
import { callAltivox } from "@/lib/altivox-server";
import { createPayOsPayment } from "@/lib/payos-server";
import { calculateSellingPrice, getPricingConfigAsync } from "@/lib/pricing";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const productId = String(body?.productId || "").trim();
    const quantity = Number(body?.quantity || 0);

    if (!productId || !Number.isInteger(quantity) || quantity < 1) {
      return NextResponse.json(
        { success: false, message: "Thiếu productId hoặc số lượng không hợp lệ" },
        { status: 400 }
      );
    }

    const [{ status: catStatus, data: catData }, pricingConfig] = await Promise.all([
      callAltivox("/catalog", { method: "GET" }),
      getPricingConfigAsync(),
    ]);

    const catalog = catData as {
      success?: boolean;
      products?: Array<{
        id: string;
        name: string;
        price: number;
        available?: number | null;
        warrantyPolicy?: string | null;
        durationType?: string | null;
      }>;
    };

    if (catStatus < 200 || catStatus >= 300 || !catalog?.products) {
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

    const result = await createPayOsPayment({
      productId: product.id,
      productName: product.name,
      quantity,
      costUnitPrice,
      sellingUnitPrice,
      amount: authoritativeAmount,
      warrantyPolicy: product.warrantyPolicy,
      durationType: product.durationType,
      customerEmail: body.customerEmail ? String(body.customerEmail) : undefined,
      telegramUserId: body.telegramUserId ? Number(body.telegramUserId) : undefined,
      telegramUsername: body.telegramUsername ? String(body.telegramUsername) : undefined,
      customerFullName: body.customerFullName ? String(body.customerFullName) : undefined,
      returnUrl: body.returnUrl ? String(body.returnUrl) : undefined,
      cancelUrl: body.cancelUrl ? String(body.cancelUrl) : undefined,
    });

    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Không thể tạo mã QR thanh toán payOS";
    return NextResponse.json({ success: false, message }, { status: 500 });
  }
}
