import {
  ensureCategoriesExistAsync,
  getCategoriesMapAsync,
  normalizeCategorySlug,
} from "@/lib/categories";
import {
  applyMarkupToCatalog,
  getPricingConfigAsync,
  syncCatalogProductsToDb,
  type PricingConfig,
} from "@/lib/pricing";
import { redisDel, redisGetJson, redisSetJson } from "@/lib/redis";
import { clearSourceLastGoodCache, fetchAllSourcesCatalog } from "@/lib/sources";
import { clearSourceCategoryFilterCache } from "@/lib/source-category-filters";
import type { SourceCategory, SourceProduct } from "@/types";

const REDIS_CATALOG_KEY = "aishop:catalog:multi:v10";
const REDIS_CATALOG_VERSION_KEY = "aishop:catalog:version:v1";
const REDIS_CATALOG_TTL_SEC = 120;

interface RawCatalogCache {
  data: {
    success: boolean;
    categories: SourceCategory[];
    products: SourceProduct[];
  };
  fetchedAt: number;
  version?: string | null;
}

const CATALOG_TTL_MS = 60_000; // Fresh for 60s
const CATALOG_STALE_MS = 5 * 60_000; // Serve stale up to 5m while revalidating
const DB_SYNC_INTERVAL_MS = 5 * 60_000; // Sync catalog snapshot to DB at most every 5m

declare global {
  // eslint-disable-next-line no-var
  var __aishopRawCatalogCache: RawCatalogCache | undefined;
  // eslint-disable-next-line no-var
  var __aishopCatalogInflight: Promise<RawCatalogCache | null> | undefined;
  // eslint-disable-next-line no-var
  var __aishopLastDbSyncAt: number | undefined;
}

async function fetchRawCatalogFromSources(): Promise<RawCatalogCache | null> {
  if (globalThis.__aishopCatalogInflight) {
    return globalThis.__aishopCatalogInflight;
  }

  globalThis.__aishopCatalogInflight = (async () => {
    try {
      const [merged, currentVersion] = await Promise.all([
        fetchAllSourcesCatalog(),
        redisGetJson<string>(REDIS_CATALOG_VERSION_KEY).catch(() => null),
      ]);
      if (merged.success) {
        const entry: RawCatalogCache = {
          data: {
            success: true,
            categories: merged.categories,
            products: merged.products,
          },
          fetchedAt: Date.now(),
          version: currentVersion ?? null,
        };
        globalThis.__aishopRawCatalogCache = entry;
        void redisSetJson(REDIS_CATALOG_KEY, entry, REDIS_CATALOG_TTL_SEC);

        // Throttled background DB sync (never blocks request)
        const now = Date.now();
        if (
          !globalThis.__aishopLastDbSyncAt ||
          now - globalThis.__aishopLastDbSyncAt > DB_SYNC_INTERVAL_MS
        ) {
          globalThis.__aishopLastDbSyncAt = now;
          void syncCatalogProductsToDb(
            entry.data.products as unknown as Array<Record<string, unknown>>
          );
        }

        return entry;
      }
      return null;
    } finally {
      globalThis.__aishopCatalogInflight = undefined;
    }
  })();

  return globalThis.__aishopCatalogInflight;
}

export async function getRawCatalogCached(forceRefresh = false): Promise<{
  success: boolean;
  categories: SourceCategory[];
  products: SourceProduct[];
} | null> {
  let cached = globalThis.__aishopRawCatalogCache;

  // Cross-instance invalidation check: if Admin toggled/merged categories on another
  // serverless instance, REDIS_CATALOG_VERSION_KEY will have advanced -> drop stale L1 RAM immediately.
  if (!forceRefresh && cached) {
    const sharedVersion = await redisGetJson<string>(REDIS_CATALOG_VERSION_KEY).catch(() => null);
    if (sharedVersion && sharedVersion !== (cached.version ?? null)) {
      globalThis.__aishopRawCatalogCache = undefined;
      clearSourceCategoryFilterCache();
      cached = undefined;
    }
  }

  const age = cached ? Date.now() - cached.fetchedAt : Infinity;

  // L1 RAM fresh hit -> instant (<1ms)
  if (!forceRefresh && cached && age < CATALOG_TTL_MS) {
    return cached.data;
  }

  // L1 RAM stale-while-revalidate
  if (!forceRefresh && cached && age < CATALOG_STALE_MS) {
    void fetchRawCatalogFromSources();
    return cached.data;
  }

  // L2 Upstash Redis shared cache (shared across all Vercel Serverless instances)
  if (!forceRefresh) {
    const fromRedis = await redisGetJson<RawCatalogCache>(REDIS_CATALOG_KEY);
    if (fromRedis && fromRedis.data?.success) {
      globalThis.__aishopRawCatalogCache = fromRedis;
      if (Date.now() - fromRedis.fetchedAt >= CATALOG_TTL_MS) {
        void fetchRawCatalogFromSources();
      }
      return fromRedis.data;
    }
  }

  // Cold cache or forced refresh
  const fresh = await fetchRawCatalogFromSources();
  return fresh?.data ?? cached?.data ?? null;
}

export async function getPricedCatalogCached(
  forceRefresh = false,
  overrideConfig?: PricingConfig
): Promise<{
  success: boolean;
  categories: SourceCategory[];
  products: SourceProduct[];
}> {
  const [raw, config, categoriesMap] = await Promise.all([
    getRawCatalogCached(forceRefresh),
    overrideConfig ? Promise.resolve(overrideConfig) : getPricingConfigAsync(),
    getCategoriesMapAsync(forceRefresh),
  ]);

  if (!raw) {
    return { success: false, categories: [], products: [] };
  }

  const priced = applyMarkupToCatalog(
    raw as unknown as Record<string, unknown>,
    config
  ) as unknown as {
    success: boolean;
    categories: SourceCategory[];
    products: SourceProduct[];
  };

  // Auto-register any newly discovered upstream categories in background
  const discoveredNames = Array.from(
    new Set(
      priced.products
        .map((p) => String(p.category || p.categoryName || "").trim())
        .filter(Boolean)
    )
  );
  void ensureCategoriesExistAsync(discoveredNames);

  // Enrich products with categorySlug & inherit category imageUrl if product has no custom image
  const grouped = new Map<
    string,
    {
      slug: string;
      name: string;
      description: string | null;
      imageUrl: string | null;
      sortOrder: number;
      productCount: number;
      minPrice: number | null;
    }
  >();

  const enrichedProducts: SourceProduct[] = priced.products.map((p) => {
    const rawCatName = String(p.category || p.categoryName || "Khác").trim() || "Khác";
    const slug = normalizeCategorySlug(rawCatName);
    const catRecord = categoriesMap.get(slug);
    const displayCatName = catRecord?.name || rawCatName;
    const inheritedImage = p.imageUrl || catRecord?.imageUrl || null;

    const existingGroup = grouped.get(slug);
    const unitPrice = Number(p.price || 0);
    if (existingGroup) {
      existingGroup.productCount += 1;
      if (unitPrice > 0 && (existingGroup.minPrice == null || unitPrice < existingGroup.minPrice)) {
        existingGroup.minPrice = unitPrice;
      }
      if (!existingGroup.imageUrl && inheritedImage) {
        existingGroup.imageUrl = inheritedImage;
      }
    } else {
      grouped.set(slug, {
        slug,
        name: displayCatName,
        description: catRecord?.description ?? null,
        imageUrl: catRecord?.imageUrl || inheritedImage || null,
        sortOrder: catRecord?.sortOrder ?? 100,
        productCount: 1,
        minPrice: unitPrice > 0 ? unitPrice : null,
      });
    }

    return {
      ...p,
      categoryId: `cat_${slug}`,
      categorySlug: slug,
      category: displayCatName,
      categoryName: displayCatName,
      imageUrl: inheritedImage,
    };
  });

  const enrichedCategories: SourceCategory[] = Array.from(grouped.values())
    .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name))
    .map((g, idx) => ({
      id: `cat_${g.slug}`,
      slug: g.slug,
      name: g.name,
      parentId: null,
      parentName: null,
      path: [g.name],
      description: g.description,
      imageUrl: g.imageUrl,
      minPrice: g.minPrice,
      position: idx,
      productCount: g.productCount,
    }));

  return {
    success: priced.success,
    categories: enrichedCategories,
    products: enrichedProducts,
  };
}

export async function invalidateCatalogCache(): Promise<void> {
  globalThis.__aishopRawCatalogCache = undefined;
  clearSourceLastGoodCache();
  clearSourceCategoryFilterCache();
  const nextVersion = String(Date.now());
  await Promise.allSettled([
    redisSetJson(REDIS_CATALOG_VERSION_KEY, nextVersion, 86_400),
    redisDel(REDIS_CATALOG_KEY),
    redisDel("aishop:source:lastgood:v1:ALTIVOX"),
    redisDel("aishop:source:lastgood:v1:LEHAI"),
  ]);
}
