import { EventEmitter } from "events";
import fs from "fs";
import path from "path";
import { dbQuery } from "@/lib/db";
import { redisGetJson, redisSetJson } from "@/lib/redis";

const REDIS_PRICING_KEY = "aishop:pricing:config";
const REDIS_PRICING_TTL_SEC = 600;

export interface PricingConfig {
  markupPercent: number;
  markupFixed: number;
  roundStep: number;
  overrides: Record<string, number>;
  images: Record<string, string>;
  updatedAt?: string;
}

const CONFIG_FILE = path.join(process.cwd(), "data", "pricing-config.json");

const PRICING_CACHE_TTL_MS = 5 * 60_000;

declare global {
  // eslint-disable-next-line no-var
  var __aishopPricingConfig: PricingConfig | undefined;
  // eslint-disable-next-line no-var
  var __aishopPricingFetchedAt: number | undefined;
  // eslint-disable-next-line no-var
  var __aishopPricingEvents: EventEmitter | undefined;
}

function getPricingEmitter(): EventEmitter {
  if (!globalThis.__aishopPricingEvents) {
    const emitter = new EventEmitter();
    emitter.setMaxListeners(500);
    globalThis.__aishopPricingEvents = emitter;
  }
  return globalThis.__aishopPricingEvents;
}

export function subscribePricingUpdate(listener: (updatedAt: string) => void): () => void {
  const emitter = getPricingEmitter();
  emitter.on("updated", listener);
  return () => {
    emitter.off("updated", listener);
  };
}

function parseEnvOverrides(): Record<string, number> {
  const raw = process.env.PRICE_OVERRIDES_JSON;
  if (!raw || !raw.trim()) return {};
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(parsed)) {
      const n = Number(v);
      if (Number.isFinite(n) && n > 0) {
        out[k] = Math.round(n);
      }
    }
    return out;
  } catch {
    return {};
  }
}

function getDefaultConfig(): PricingConfig {
  return {
    markupPercent: Number(process.env.PRICE_MARKUP_PERCENT ?? "20"),
    markupFixed: Number(process.env.PRICE_MARKUP_FIXED ?? "0"),
    roundStep: Number(process.env.PRICE_ROUND_STEP ?? "1000"),
    overrides: parseEnvOverrides(),
    images: {},
  };
}

export function getPricingConfig(): PricingConfig {
  if (globalThis.__aishopPricingConfig) {
    return globalThis.__aishopPricingConfig;
  }
  return getDefaultConfig();
}

export async function getPricingConfigAsync(forceRefresh = false): Promise<PricingConfig> {
  // L1 RAM cache
  if (
    !forceRefresh &&
    globalThis.__aishopPricingConfig &&
    globalThis.__aishopPricingFetchedAt &&
    Date.now() - globalThis.__aishopPricingFetchedAt < PRICING_CACHE_TTL_MS
  ) {
    return globalThis.__aishopPricingConfig;
  }

  // L2 Upstash Redis cache (shared across all Vercel Serverless instances)
  if (!forceRefresh) {
    const fromRedis = await redisGetJson<PricingConfig>(REDIS_PRICING_KEY);
    if (fromRedis && typeof fromRedis.markupPercent === "number") {
      globalThis.__aishopPricingConfig = fromRedis;
      globalThis.__aishopPricingFetchedAt = Date.now();
      return fromRedis;
    }
  }

  try {
    const settingsRes = await dbQuery<{
      markup_percent: string;
      markup_fixed: string;
      round_step: string;
      updated_at: Date;
    }>("SELECT markup_percent, markup_fixed, round_step, updated_at FROM pricing_settings WHERE id = 1");

    const overridesRes = await dbQuery<{
      product_id: string;
      override_price: string | null;
      image_url: string | null;
    }>(
      "SELECT product_id, override_price, image_url FROM product_pricing WHERE override_price IS NOT NULL OR image_url IS NOT NULL"
    );

    if (settingsRes && settingsRes.rows.length > 0) {
      const row = settingsRes.rows[0];
      const overrides: Record<string, number> = {};
      const images: Record<string, string> = {};
      if (overridesRes) {
        for (const r of overridesRes.rows) {
          if (r.override_price !== null) {
            overrides[r.product_id] = Number(r.override_price);
          }
          if (r.image_url) {
            images[r.product_id] = r.image_url;
          }
        }
      }
      const config: PricingConfig = {
        markupPercent: Number(row.markup_percent),
        markupFixed: Number(row.markup_fixed),
        roundStep: Number(row.round_step),
        overrides,
        images,
        updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : undefined,
      };
      globalThis.__aishopPricingConfig = config;
      globalThis.__aishopPricingFetchedAt = Date.now();
      await redisSetJson(REDIS_PRICING_KEY, config, REDIS_PRICING_TTL_SEC);
      return config;
    }
  } catch (err) {
    console.warn("DB read pricing fallback:", err instanceof Error ? err.message : err);
  }

  // Fallback to local file or env
  try {
    if (fs.existsSync(CONFIG_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(CONFIG_FILE, "utf8")) as PricingConfig;
      globalThis.__aishopPricingConfig = parsed;
      return parsed;
    }
  } catch {
    // ignore
  }

  const fallback = getDefaultConfig();
  globalThis.__aishopPricingConfig = fallback;
  return fallback;
}

export async function syncCatalogProductsToDb(
  products: Array<Record<string, unknown>>
): Promise<void> {
  if (!products.length) return;
  try {
    for (const p of products) {
      const id = String(p.id ?? "");
      if (!id) continue;
      await dbQuery(
        `INSERT INTO product_pricing (
          product_id, product_name, category_id, category_name, cost_price,
          available, warranty_policy, delivery_mode, is_upgrade_account,
          requires_customer_email, last_synced_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,NOW())
        ON CONFLICT (product_id) DO UPDATE SET
          product_name = EXCLUDED.product_name,
          category_id = EXCLUDED.category_id,
          category_name = EXCLUDED.category_name,
          cost_price = EXCLUDED.cost_price,
          available = EXCLUDED.available,
          warranty_policy = EXCLUDED.warranty_policy,
          delivery_mode = EXCLUDED.delivery_mode,
          is_upgrade_account = EXCLUDED.is_upgrade_account,
          requires_customer_email = EXCLUDED.requires_customer_email,
          last_synced_at = NOW()`,
        [
          id,
          String(p.name ?? ""),
          p.categoryId ? String(p.categoryId) : null,
          p.category || p.categoryName ? String(p.category ?? p.categoryName) : null,
          Number(p.price ?? 0),
          p.available !== undefined && p.available !== null ? Number(p.available) : null,
          p.warrantyPolicy ? String(p.warrantyPolicy) : null,
          p.deliveryMode ? String(p.deliveryMode) : null,
          Boolean(p.isUpgradeAccount),
          Boolean(p.requiresCustomerEmail),
        ]
      );
    }
  } catch (err) {
    console.warn("syncCatalogProductsToDb warning:", err instanceof Error ? err.message : err);
  }
}

export async function savePricingConfigAsync(next: PricingConfig): Promise<{
  config: PricingConfig;
  persistedToDb: boolean;
  dbError?: string;
}> {
  const sanitizedOverrides: Record<string, number> = {};
  for (const [k, v] of Object.entries(next.overrides || {})) {
    const n = Number(v);
    if (k && Number.isFinite(n) && n > 0) {
      sanitizedOverrides[k] = Math.round(n);
    }
  }

  const sanitizedImages: Record<string, string> = {};
  for (const [k, v] of Object.entries(next.images || {})) {
    const trimmed = String(v || "").trim();
    if (k && trimmed) {
      sanitizedImages[k] = trimmed;
    }
  }

  const config: PricingConfig = {
    markupPercent: Number.isFinite(Number(next.markupPercent))
      ? Number(next.markupPercent)
      : 0,
    markupFixed: Number.isFinite(Number(next.markupFixed))
      ? Math.round(Number(next.markupFixed))
      : 0,
    roundStep:
      Number.isFinite(Number(next.roundStep)) && Number(next.roundStep) >= 1
        ? Math.round(Number(next.roundStep))
        : 1000,
    overrides: sanitizedOverrides,
    images: sanitizedImages,
    updatedAt: new Date().toISOString(),
  };

  let persistedToDb = false;
  let dbError: string | undefined;
  try {
    const res = await dbQuery(
      `INSERT INTO pricing_settings (id, markup_percent, markup_fixed, round_step, updated_at)
       VALUES (1, $1, $2, $3, NOW())
       ON CONFLICT (id) DO UPDATE SET
         markup_percent = EXCLUDED.markup_percent,
         markup_fixed = EXCLUDED.markup_fixed,
         round_step = EXCLUDED.round_step,
         updated_at = NOW()`,
      [config.markupPercent, config.markupFixed, config.roundStep]
    );

    if (res) {
      // Clear removed overrides & images, then bulk-upsert all active ones in 1 round-trip
      await dbQuery(
        "UPDATE product_pricing SET override_price = NULL, image_url = NULL, updated_at = NOW()"
      );
      const allProductIds = Array.from(
        new Set([
          ...Object.keys(sanitizedOverrides),
          ...Object.keys(sanitizedImages),
        ])
      );
      if (allProductIds.length > 0) {
        const overridePrices = allProductIds.map((id) => sanitizedOverrides[id] ?? null);
        const imageUrls = allProductIds.map((id) => sanitizedImages[id] ?? null);
        await dbQuery(
          `INSERT INTO product_pricing (product_id, product_name, cost_price, override_price, image_url, updated_at)
           SELECT u.pid, u.pid, 0, u.oprice, u.img, NOW()
           FROM UNNEST($1::text[], $2::bigint[], $3::text[]) AS u(pid, oprice, img)
           ON CONFLICT (product_id) DO UPDATE SET
             override_price = EXCLUDED.override_price,
             image_url = EXCLUDED.image_url,
             updated_at = NOW()`,
          [allProductIds, overridePrices, imageUrls]
        );
      }
      persistedToDb = true;
    }
  } catch (err) {
    dbError = err instanceof Error ? err.message : String(err);
    console.error("DB save pricing error:", dbError);
  }

  globalThis.__aishopPricingConfig = config;
  globalThis.__aishopPricingFetchedAt = Date.now();
  await redisSetJson(REDIS_PRICING_KEY, config, REDIS_PRICING_TTL_SEC);

  try {
    fs.mkdirSync(path.dirname(CONFIG_FILE), { recursive: true });
    fs.writeFileSync(CONFIG_FILE, JSON.stringify(config, null, 2), "utf8");
  } catch {
    // ignore on read-only fs
  }

  getPricingEmitter().emit("updated", config.updatedAt || new Date().toISOString());
  return { config, persistedToDb, dbError };
}

export function calculateFormulaPrice(
  costPrice: number,
  cfg: PricingConfig = getPricingConfig()
): number {
  const raw = costPrice * (1 + cfg.markupPercent / 100) + cfg.markupFixed;
  if (cfg.roundStep > 1) {
    return Math.ceil(raw / cfg.roundStep) * cfg.roundStep;
  }
  return Math.round(raw);
}

export function calculateSellingPrice(
  productId: string,
  costPrice: number,
  cfg: PricingConfig = getPricingConfig()
): number {
  const override = cfg.overrides[productId];
  // Anti-Loss Guard: never sell at or below upstream cost price if source raises prices
  if (override !== undefined && override > costPrice) {
    return override;
  }
  return calculateFormulaPrice(costPrice, cfg);
}

export function applyMarkupToCatalog<T extends Record<string, unknown>>(
  catalog: T,
  cfg: PricingConfig = getPricingConfig()
): T {
  if (!catalog || !Array.isArray(catalog.products)) {
    return catalog;
  }

  const pricedProducts = catalog.products.map((item) => {
    if (!item || typeof item !== "object") return item;
    const prod = item as Record<string, unknown>;
    const id = String(prod.id ?? "");
    const costPrice = Number(prod.price ?? 0);
    const sellingPrice = calculateSellingPrice(id, costPrice, cfg);
    const imageUrl = cfg.images?.[id] ?? null;
    return {
      ...prod,
      price: sellingPrice,
      imageUrl,
    };
  });

  return {
    ...catalog,
    products: pricedProducts,
  };
}
