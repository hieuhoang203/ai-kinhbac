import { NextRequest, NextResponse } from "next/server";
import { isAdminRequest } from "@/lib/admin-auth";
import { getRawCatalogCached } from "@/lib/catalog-cache";
import { getCategoriesMapAsync, normalizeCategorySlug } from "@/lib/categories";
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

  const [config, rawCatalog, categoriesMap] = await Promise.all([
    getPricingConfigAsync(true),
    getRawCatalogCached(true),
    getCategoriesMapAsync(true),
  ]);

  if (!rawCatalog || !rawCatalog.products.length) {
    return NextResponse.json(
      { success: false, message: "Không thể tải danh sách sản phẩm từ các nguồn", config },
      { status: 502 }
    );
  }

  const rawProducts = rawCatalog.products;
  void syncCatalogProductsToDb(rawProducts as unknown as Array<Record<string, unknown>>);

  const products = rawProducts.map((p) => {
    const id = String(p.id ?? "");
    const costPrice = Number(p.price ?? 0);
    const formulaPrice = calculateFormulaPrice(costPrice, config);
    const overridePrice = config.overrides[id] ?? null;
    const sellingPrice = calculateSellingPrice(id, costPrice, config);
    const rawCat = String(p.category ?? p.categoryName ?? "Khác");
    const catSlug = normalizeCategorySlug(rawCat);
    const catRecord = categoriesMap.get(catSlug);
    return {
      id,
      sourceCode: p.sourceCode ?? "ALTIVOX",
      name: String(p.name ?? ""),
      category: catRecord?.name ?? rawCat,
      categorySlug: catSlug,
      available: p.available ?? null,
      costPrice,
      formulaPrice,
      overridePrice,
      sellingPrice,
      profit: sellingPrice - costPrice,
      imageUrl: config.images?.[id] ?? null,
      categoryImageUrl: catRecord?.imageUrl ?? null,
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
  const { config, persistedToDb, dbError } = await savePricingConfigAsync({
    markupPercent: body.markupPercent ?? current.markupPercent,
    markupFixed: body.markupFixed ?? current.markupFixed,
    roundStep: body.roundStep ?? current.roundStep,
    overrides: body.overrides ?? current.overrides,
    images: body.images ?? current.images ?? {},
  });

  if (process.env.DATABASE_URL && !persistedToDb) {
    return NextResponse.json(
      {
        success: false,
        message: `Không thể lưu bảng giá vào PostgreSQL: ${dbError || "Lỗi kết nối DB"}`,
        persistedToDb: false,
      },
      { status: 500 }
    );
  }

  return NextResponse.json({
    success: true,
    config,
    persistedToDb,
  });
}
