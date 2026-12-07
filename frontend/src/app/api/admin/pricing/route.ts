import { NextRequest, NextResponse } from "next/server";
import { isAdminRequest } from "@/lib/admin-auth";
import { callAltivox } from "@/lib/altivox-server";
import {
  calculateFormulaPrice,
  calculateSellingPrice,
  getPricingConfigAsync,
  savePricingConfigAsync,
  syncCatalogProductsToDb,
  type PricingConfig,
} from "@/lib/pricing";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  if (!isAdminRequest(req)) {
    return NextResponse.json(
      { success: false, message: "Bạn không có quyền truy cập trang quản trị" },
      { status: 401 }
    );
  }

  const [config, catalogRes] = await Promise.all([
    getPricingConfigAsync(),
    callAltivox("/catalog", { method: "GET" }),
  ]);

  const { status, data } = catalogRes;
  if (status < 200 || status >= 300 || !data || typeof data !== "object") {
    return NextResponse.json(
      { success: false, message: "Không thể tải danh sách sản phẩm từ Altivox", config },
      { status: 502 }
    );
  }

  const rawProducts = Array.isArray((data as { products?: unknown[] }).products)
    ? ((data as { products: Array<Record<string, unknown>> }).products)
    : [];

  void syncCatalogProductsToDb(rawProducts);

  const products = rawProducts.map((p) => {
    const id = String(p.id ?? "");
    const costPrice = Number(p.price ?? 0);
    const formulaPrice = calculateFormulaPrice(costPrice, config);
    const overridePrice = config.overrides[id] ?? null;
    const sellingPrice = calculateSellingPrice(id, costPrice, config);
    return {
      id,
      name: String(p.name ?? ""),
      category: String(p.category ?? p.categoryName ?? "Khác"),
      available: p.available ?? null,
      costPrice,
      formulaPrice,
      overridePrice,
      sellingPrice,
      profit: sellingPrice - costPrice,
      imageUrl: config.images?.[id] ?? null,
    };
  });

  return NextResponse.json({
    success: true,
    config,
    products,
  });
}

export async function PUT(req: NextRequest) {
  if (!isAdminRequest(req)) {
    return NextResponse.json(
      { success: false, message: "Bạn không có quyền chỉnh sửa bảng giá" },
      { status: 401 }
    );
  }

  const body = (await req.json().catch(() => null)) as Partial<PricingConfig> | null;
  if (!body) {
    return NextResponse.json(
      { success: false, message: "Dữ liệu bảng giá không hợp lệ" },
      { status: 400 }
    );
  }

  const current = await getPricingConfigAsync();
  const { config, persistedToDb } = await savePricingConfigAsync({
    markupPercent: body.markupPercent ?? current.markupPercent,
    markupFixed: body.markupFixed ?? current.markupFixed,
    roundStep: body.roundStep ?? current.roundStep,
    overrides: body.overrides ?? current.overrides,
    images: body.images ?? current.images ?? {},
  });

  return NextResponse.json({
    success: true,
    config,
    persistedToDb,
  });
}
