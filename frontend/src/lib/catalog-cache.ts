import { callAltivox } from "@/lib/altivox-server";
import {
  applyMarkupToCatalog,
  getPricingConfigAsync,
  syncCatalogProductsToDb,
  type PricingConfig,
} from "@/lib/pricing";
import { redisGetJson, redisSetJson } from "@/lib/redis";
import type { SourceCategory, SourceProduct } from "@/types";

const REDIS_CATALOG_KEY = "aishop:catalog:raw";
const REDIS_CATALOG_TTL_SEC = 120;

interface RawCatalogCache {
  data: {
    success: boolean;
    categories: SourceCategory[];
    products: SourceProduct[];
  };
  fetchedAt: number;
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

async function fetchRawCatalogFromAltivox(): Promise<RawCatalogCache | null> {
  if (globalThis.__aishopCatalogInflight) {
    return globalThis.__aishopCatalogInflight;
  }

  globalThis.__aishopCatalogInflight = (async () => {
    try {
      const { status, data } = await callAltivox("/catalog", { method: "GET" });
      if (status >= 200 && status < 300 && data && typeof data === "object") {
        const parsed = data as {
          success?: boolean;
          categories?: SourceCategory[];
          products?: SourceProduct[];
        };
        if (parsed.success) {
          const entry: RawCatalogCache = {
            data: {
              success: true,
              categories: parsed.categories ?? [],
              products: parsed.products ?? [],
            },
            fetchedAt: Date.now(),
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
  const cached = globalThis.__aishopRawCatalogCache;
  const age = cached ? Date.now() - cached.fetchedAt : Infinity;

  // L1 RAM fresh hit -> instant (<1ms)
  if (!forceRefresh && cached && age < CATALOG_TTL_MS) {
    return cached.data;
  }

  // L1 RAM stale-while-revalidate
  if (!forceRefresh && cached && age < CATALOG_STALE_MS) {
    void fetchRawCatalogFromAltivox();
    return cached.data;
  }

  // L2 Upstash Redis shared cache (shared across all Vercel Serverless instances)
  if (!forceRefresh) {
    const fromRedis = await redisGetJson<RawCatalogCache>(REDIS_CATALOG_KEY);
    if (fromRedis && fromRedis.data?.success) {
      globalThis.__aishopRawCatalogCache = fromRedis;
      if (Date.now() - fromRedis.fetchedAt >= CATALOG_TTL_MS) {
        void fetchRawCatalogFromAltivox();
      }
      return fromRedis.data;
    }
  }

  // Cold cache or forced refresh
  const fresh = await fetchRawCatalogFromAltivox();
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
  const [raw, config] = await Promise.all([
    getRawCatalogCached(forceRefresh),
    overrideConfig ? Promise.resolve(overrideConfig) : getPricingConfigAsync(),
  ]);

  if (!raw) {
    return { success: false, categories: [], products: [] };
  }

  return applyMarkupToCatalog(
    raw as unknown as Record<string, unknown>,
    config
  ) as unknown as {
    success: boolean;
    categories: SourceCategory[];
    products: SourceProduct[];
  };
}
