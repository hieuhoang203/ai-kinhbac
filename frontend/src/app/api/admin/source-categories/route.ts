import { NextRequest, NextResponse } from "next/server";
import { isAdminRequest } from "@/lib/admin-auth";
import { callAltivox } from "@/lib/altivox-server";
import { invalidateCatalogCache } from "@/lib/catalog-cache";
import {
  getSourceCategoryFilterMap,
  isDefaultAltivoxProductAllowed,
  normalizeAltivoxProductCategory,
  upsertSourceCategoryFilter,
} from "@/lib/source-category-filters";
import type { SourceProduct } from "@/types";

export const dynamic = "force-dynamic";

export interface AltivoxCategoryToggleItem {
  categoryKey: string;
  displayName: string;
  productCount: number;
  inStockCount: number;
  enabled: boolean;
  isCustomOverride: boolean;
}

export async function GET(req: NextRequest) {
  if (!isAdminRequest(req)) {
    return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
  }

  try {
    const [{ status, data }, overrides] = await Promise.all([
      callAltivox("/catalog", { method: "GET" }),
      getSourceCategoryFilterMap(true),
    ]);

    if (status < 200 || status >= 300 || !data || typeof data !== "object") {
      return NextResponse.json(
        { success: false, message: "Không thể tải danh mục từ kho Altivox" },
        { status: 502 }
      );
    }

    const parsed = data as { success?: boolean; products?: SourceProduct[] };
    const products = Array.isArray(parsed.products) ? parsed.products : [];

    const grouped = new Map<
      string,
      {
        categoryKey: string;
        displayName: string;
        productCount: number;
        inStockCount: number;
        defaultAllowedCount: number;
      }
    >();

    for (const p of products) {
      const norm = normalizeAltivoxProductCategory(p);
      const inStock = p.available == null || Number(p.available) > 0;
      const defaultAllowed = isDefaultAltivoxProductAllowed(p);

      const cur = grouped.get(norm.key);
      if (cur) {
        cur.productCount += 1;
        if (inStock) cur.inStockCount += 1;
        if (defaultAllowed) cur.defaultAllowedCount += 1;
      } else {
        grouped.set(norm.key, {
          categoryKey: norm.key,
          displayName: norm.displayName,
          productCount: 1,
          inStockCount: inStock ? 1 : 0,
          defaultAllowedCount: defaultAllowed ? 1 : 0,
        });
      }
    }

    const categories: AltivoxCategoryToggleItem[] = Array.from(grouped.values())
      .map((g) => {
        const hasOverride = overrides.has(g.categoryKey);
        const enabled = hasOverride
          ? Boolean(overrides.get(g.categoryKey))
          : g.defaultAllowedCount > 0;
        return {
          categoryKey: g.categoryKey,
          displayName: g.displayName,
          productCount: g.productCount,
          inStockCount: g.inStockCount,
          enabled,
          isCustomOverride: hasOverride,
        };
      })
      .sort((a, b) => {
        if (a.enabled !== b.enabled) return a.enabled ? -1 : 1;
        return b.productCount - a.productCount || a.displayName.localeCompare(b.displayName);
      });

    return NextResponse.json({
      success: true,
      totalAltivoxProducts: products.length,
      categories,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Lỗi đọc danh mục kho Altivox";
    return NextResponse.json({ success: false, message }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  if (!isAdminRequest(req)) {
    return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = (await req.json().catch(() => null)) as {
      categoryKey?: string;
      displayName?: string;
      enabled?: boolean;
    } | null;

    const categoryKey = String(body?.categoryKey || "").trim();
    const displayName = String(body?.displayName || categoryKey).trim();
    const enabled = Boolean(body?.enabled);

    if (!categoryKey) {
      return NextResponse.json(
        { success: false, message: "Thiếu categoryKey" },
        { status: 400 }
      );
    }

    await upsertSourceCategoryFilter({ categoryKey, displayName, enabled });
    await invalidateCatalogCache();

    return NextResponse.json({
      success: true,
      categoryKey,
      displayName,
      enabled,
      message: enabled
        ? `Đã BẬT lấy danh mục "${displayName}" từ Altivox!`
        : `Đã TẮT danh mục "${displayName}" khỏi cửa hàng!`,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Không thể cập nhật trạng thái danh mục";
    return NextResponse.json({ success: false, message }, { status: 500 });
  }
}
