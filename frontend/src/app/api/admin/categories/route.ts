import { NextRequest, NextResponse } from "next/server";
import { isAdminRequest } from "@/lib/admin-auth";
import { getRawCatalogCached } from "@/lib/catalog-cache";
import {
  deleteCategoryAsync,
  ensureCategoriesExistAsync,
  getCategoriesListAsync,
  normalizeCategorySlug,
  upsertCategoryAsync,
} from "@/lib/categories";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  if (!isAdminRequest(req)) {
    return NextResponse.json(
      { success: false, message: "Bạn không có quyền truy cập" },
      { status: 401 }
    );
  }

  const rawCatalog = await getRawCatalogCached(false);
  const countsBySlug = new Map<string, number>();
  const discoveredNames: string[] = [];

  if (rawCatalog?.products) {
    for (const p of rawCatalog.products) {
      const catName = String(p.category || p.categoryName || "Khác").trim() || "Khác";
      discoveredNames.push(catName);
      const slug = normalizeCategorySlug(catName);
      countsBySlug.set(slug, (countsBySlug.get(slug) ?? 0) + 1);
    }
  }

  await ensureCategoriesExistAsync(discoveredNames);
  const categories = await getCategoriesListAsync(true);

  return NextResponse.json({
    success: true,
    categories: categories.map((c) => ({
      ...c,
      productCount: countsBySlug.get(c.slug) ?? 0,
    })),
  });
}

export async function POST(req: NextRequest) {
  if (!isAdminRequest(req)) {
    return NextResponse.json(
      { success: false, message: "Bạn không có quyền chỉnh sửa loại sản phẩm" },
      { status: 401 }
    );
  }

  const body = (await req.json().catch(() => null)) as {
    id?: number;
    slug?: string;
    name?: string;
    description?: string | null;
    imageUrl?: string | null;
    sortOrder?: number;
    isActive?: boolean;
  } | null;

  if (!body || !body.name?.trim()) {
    return NextResponse.json(
      { success: false, message: "Tên loại sản phẩm không được để trống" },
      { status: 400 }
    );
  }

  const saved = await upsertCategoryAsync({
    id: body.id,
    slug: body.slug,
    name: body.name,
    description: body.description,
    imageUrl: body.imageUrl,
    sortOrder: body.sortOrder,
    isActive: body.isActive,
  });

  if (!saved) {
    return NextResponse.json(
      { success: false, message: "Không thể lưu loại sản phẩm vào database" },
      { status: 500 }
    );
  }

  return NextResponse.json({ success: true, category: saved });
}

export async function PUT(req: NextRequest) {
  return POST(req);
}

export async function DELETE(req: NextRequest) {
  if (!isAdminRequest(req)) {
    return NextResponse.json(
      { success: false, message: "Bạn không có quyền xóa loại sản phẩm" },
      { status: 401 }
    );
  }

  const idParam = req.nextUrl.searchParams.get("id");
  const id = Number(idParam);
  if (!Number.isFinite(id) || id <= 0) {
    return NextResponse.json(
      { success: false, message: "ID loại sản phẩm không hợp lệ" },
      { status: 400 }
    );
  }

  const ok = await deleteCategoryAsync(id);
  return NextResponse.json({ success: ok });
}
