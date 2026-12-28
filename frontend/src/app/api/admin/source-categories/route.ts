import { NextRequest, NextResponse } from "next/server";
import { isAdminRequest } from "@/lib/admin-auth";
import { callAltivox } from "@/lib/altivox-server";
import { invalidateCatalogCache } from "@/lib/catalog-cache";
import {
  classifyLehaiProductCategory,
  fetchLehaiRawProducts,
  isLehaiConfigured,
} from "@/lib/lehai-server";
import {
  buildScopedCategoryKey,
  getSourceCategoryFilterMap,
  isDefaultAltivoxProductAllowed,
  normalizeAltivoxProductCategory,
  upsertSourceCategoryFilter,
} from "@/lib/source-category-filters";
import type { SourceCode, SourceProduct } from "@/types";

export const dynamic = "force-dynamic";

export interface SourceCategoryToggleItem {
  sourceCode: SourceCode;
  categoryKey: string;
  displayName: string;
  productCount: number;
  inStockCount: number;
  enabled: boolean;
  targetGroupName: string;
  isCustomOverride: boolean;
  sampleProducts: string[];
}

export interface SourceScanStatus {
  sourceCode: SourceCode;
  label: string;
  configured: boolean;
  ok: boolean;
  totalProducts: number;
  error?: string;
}

export async function GET(req: NextRequest) {
  if (!isAdminRequest(req)) {
    return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
  }

  try {
    const lehaiConfigured = isLehaiConfigured();

    const [altivoxRes, lehaiRes, overrides] = await Promise.all([
      callAltivox("/catalog", { method: "GET" }).catch((err) => ({
        status: 500,
        data: { success: false, message: err instanceof Error ? err.message : String(err) },
      })),
      lehaiConfigured
        ? fetchLehaiRawProducts()
        : Promise.resolve({ ok: false, products: [], error: "Chưa cấu hình LEHAI_API_KEY" }),
      getSourceCategoryFilterMap(true),
    ]);

    const sources: SourceScanStatus[] = [];
    const categories: SourceCategoryToggleItem[] = [];

    // 1. Process ALTIVOX categories
    const altivoxParsed =
      altivoxRes.status >= 200 &&
      altivoxRes.status < 300 &&
      altivoxRes.data &&
      typeof altivoxRes.data === "object"
        ? (altivoxRes.data as { success?: boolean; products?: SourceProduct[]; message?: string })
        : null;
    const altivoxProducts =
      altivoxParsed?.success && Array.isArray(altivoxParsed.products)
        ? altivoxParsed.products
        : [];
    const altivoxOk = Boolean(altivoxParsed?.success && Array.isArray(altivoxParsed.products));

    sources.push({
      sourceCode: "ALTIVOX",
      label: "Altivox",
      configured: Boolean((process.env.ALTIVOX_API_KEY || process.env.BACKEND_API_URL || "").trim()),
      ok: altivoxOk,
      totalProducts: altivoxProducts.length,
      error: altivoxOk ? undefined : altivoxParsed?.message || `HTTP ${altivoxRes.status}`,
    });

    if (altivoxProducts.length > 0) {
      const grouped = new Map<
        string,
        {
          categoryKey: string;
          displayName: string;
          productCount: number;
          inStockCount: number;
          defaultAllowedCount: number;
          sampleProducts: string[];
        }
      >();

      for (const p of altivoxProducts) {
        const norm = normalizeAltivoxProductCategory(p);
        const inStock = p.available == null || Number(p.available) > 0;
        const defaultAllowed = isDefaultAltivoxProductAllowed(p);
        const cur = grouped.get(norm.key);
        if (cur) {
          cur.productCount += 1;
          if (inStock) cur.inStockCount += 1;
          if (defaultAllowed) cur.defaultAllowedCount += 1;
          if (cur.sampleProducts.length < 3 && p.name) {
            cur.sampleProducts.push(p.name);
          }
        } else {
          grouped.set(norm.key, {
            categoryKey: norm.key,
            displayName: norm.displayName,
            productCount: 1,
            inStockCount: inStock ? 1 : 0,
            defaultAllowedCount: defaultAllowed ? 1 : 0,
            sampleProducts: p.name ? [p.name] : [],
          });
        }
      }

      for (const g of grouped.values()) {
        const rule = overrides.get(g.categoryKey);
        const hasOverride = rule !== undefined;
        const enabled = hasOverride ? rule.enabled : g.defaultAllowedCount > 0;
        categories.push({
          sourceCode: "ALTIVOX",
          categoryKey: g.categoryKey,
          displayName: g.displayName,
          productCount: g.productCount,
          inStockCount: g.inStockCount,
          enabled,
          targetGroupName: rule?.targetGroupName || "",
          isCustomOverride: hasOverride,
          sampleProducts: g.sampleProducts,
        });
      }
    }

    // 2. Process LEHAI categories (auto-classified from flat product list)
    sources.push({
      sourceCode: "LEHAI",
      label: "LeHai Premium",
      configured: lehaiConfigured,
      ok: lehaiRes.ok,
      totalProducts: lehaiRes.products.length,
      error: lehaiRes.ok ? undefined : lehaiRes.error,
    });

    if (lehaiRes.ok && lehaiRes.products.length > 0) {
      const groupedLehai = new Map<
        string,
        {
          categoryKey: string;
          displayName: string;
          productCount: number;
          inStockCount: number;
          sampleProducts: string[];
        }
      >();

      for (const p of lehaiRes.products) {
        const cat = classifyLehaiProductCategory(p);
        const scopedKey = buildScopedCategoryKey("LEHAI", cat.slug);
        const inStock = Number(p.stats?.available ?? 0) > 0;
        const cur = groupedLehai.get(scopedKey);
        if (cur) {
          cur.productCount += 1;
          if (inStock) cur.inStockCount += 1;
          if (cur.sampleProducts.length < 3 && p.product_name) {
            cur.sampleProducts.push(p.product_name);
          }
        } else {
          groupedLehai.set(scopedKey, {
            categoryKey: scopedKey,
            displayName: cat.displayName,
            productCount: 1,
            inStockCount: inStock ? 1 : 0,
            sampleProducts: p.product_name ? [p.product_name] : [],
          });
        }
      }

      for (const g of groupedLehai.values()) {
        const rule = overrides.get(g.categoryKey);
        const hasOverride = rule !== undefined;
        // LeHai categories default to OFF until Admin explicitly toggles ON
        const enabled = hasOverride ? rule.enabled : false;
        categories.push({
          sourceCode: "LEHAI",
          categoryKey: g.categoryKey,
          displayName: g.displayName,
          productCount: g.productCount,
          inStockCount: g.inStockCount,
          enabled,
          targetGroupName: rule?.targetGroupName || "",
          isCustomOverride: hasOverride,
          sampleProducts: g.sampleProducts,
        });
      }
    }

    if (!altivoxOk && !lehaiRes.ok) {
      return NextResponse.json(
        {
          success: false,
          message: "Không thể tải danh mục từ các kho nguồn (Altivox / LeHai)",
          sources,
        },
        { status: 502 }
      );
    }

    categories.sort((a, b) => {
      if (a.enabled !== b.enabled) return a.enabled ? -1 : 1;
      if (a.sourceCode !== b.sourceCode) return a.sourceCode.localeCompare(b.sourceCode);
      return b.productCount - a.productCount || a.displayName.localeCompare(b.displayName);
    });

    return NextResponse.json({
      success: true,
      totalAltivoxProducts: altivoxProducts.length,
      totalLehaiProducts: lehaiRes.products.length,
      sources,
      categories,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Lỗi đọc danh mục kho nguồn";
    return NextResponse.json({ success: false, message }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  if (!isAdminRequest(req)) {
    return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = (await req.json().catch(() => null)) as {
      sourceCode?: SourceCode;
      categoryKey?: string;
      displayName?: string;
      enabled?: boolean;
      targetGroupName?: string | null;
    } | null;

    const categoryKey = String(body?.categoryKey || "").trim();
    const displayName = String(body?.displayName || categoryKey).trim();
    const sourceCode: SourceCode =
      body?.sourceCode || (categoryKey.startsWith("lehai:") ? "LEHAI" : "ALTIVOX");
    const hasTargetField = body !== null && "targetGroupName" in body;
    const cleanTarget = hasTargetField ? String(body?.targetGroupName || "").trim() : undefined;
    // If Admin explicitly merges a category into a target group, auto-enable it so products appear immediately
    const enabled = hasTargetField && cleanTarget ? true : Boolean(body?.enabled);

    if (!categoryKey) {
      return NextResponse.json(
        { success: false, message: "Thiếu categoryKey" },
        { status: 400 }
      );
    }

    await upsertSourceCategoryFilter({
      sourceCode,
      categoryKey,
      displayName,
      enabled,
      targetGroupName: hasTargetField ? cleanTarget || null : undefined,
    });
    await invalidateCatalogCache();

    const sourceLabel = sourceCode === "LEHAI" ? "LeHai" : "Altivox";
    const message = hasTargetField
      ? cleanTarget
        ? `Đã gộp "${displayName}" (${sourceLabel}) vào nhóm "${cleanTarget}"!`
        : `Đã tách "${displayName}" (${sourceLabel}) về nhóm gốc!`
      : enabled
        ? `Đã BẬT lấy danh mục "${displayName}" từ nguồn ${sourceLabel}!`
        : `Đã TẮT danh mục "${displayName}" (${sourceLabel}) khỏi cửa hàng!`;

    return NextResponse.json({
      success: true,
      sourceCode,
      categoryKey,
      displayName,
      enabled,
      targetGroupName: cleanTarget ?? "",
      message,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Không thể cập nhật trạng thái danh mục";
    return NextResponse.json({ success: false, message }, { status: 500 });
  }
}
