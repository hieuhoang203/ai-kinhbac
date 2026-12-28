import { callAltivox } from "@/lib/altivox-server";
import { normalizeSupplierDelivery } from "@/lib/delivery-normalizer";
import {
  classifyLehaiProductCategory,
  fetchLehaiRawProducts,
  isLehaiConfigured,
  placeLehaiOrder,
  sanitizeLehaiDescription,
} from "@/lib/lehai-server";
import { redisGetJson, redisSetJson } from "@/lib/redis";
import { logSourceApiCall, safeHeaders } from "@/lib/source-api-log";
import {
  buildScopedCategoryKey,
  buildTargetGroupOverride,
  getSourceCategoryFilterMap,
  isDefaultAltivoxProductAllowed,
  normalizeAltivoxProductCategory,
} from "@/lib/source-category-filters";
import { parseWarrantySpec } from "@/lib/warranty";
import type { SourceCategory, SourceCode, SourceProduct } from "@/types";

const LAST_GOOD_TTL_SEC = 24 * 60 * 60; // 24 hours resilience fallback per supplier

declare global {
  // eslint-disable-next-line no-var
  var __aishopSourceLastGood: Partial<Record<SourceCode, SourceProduct[]>> | undefined;
}

async function saveSourceLastGood(source: SourceCode, products: SourceProduct[]) {
  if (!products.length) return;
  if (!globalThis.__aishopSourceLastGood) {
    globalThis.__aishopSourceLastGood = {};
  }
  globalThis.__aishopSourceLastGood[source] = products;
  void redisSetJson(`aishop:source:lastgood:v1:${source}`, products, LAST_GOOD_TTL_SEC);
}

async function loadSourceLastGood(source: SourceCode): Promise<SourceProduct[]> {
  const fromRam = globalThis.__aishopSourceLastGood?.[source];
  if (fromRam && fromRam.length > 0) return fromRam;
  const fromRedis = await redisGetJson<SourceProduct[]>(`aishop:source:lastgood:v1:${source}`);
  if (Array.isArray(fromRedis) && fromRedis.length > 0) {
    if (!globalThis.__aishopSourceLastGood) {
      globalThis.__aishopSourceLastGood = {};
    }
    globalThis.__aishopSourceLastGood[source] = fromRedis;
    return fromRedis;
  }
  return [];
}

async function fetchWithRetry(
  url: string,
  init: RequestInit,
  retries = 1,
  timeoutMs = 9000
): Promise<Response> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, {
        ...init,
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.ok || (res.status >= 400 && res.status < 500 && res.status !== 429)) {
        return res;
      }
      lastErr = new Error(`HTTP ${res.status}`);
    } catch (err) {
      lastErr = err;
    }
    if (attempt < retries) {
      await new Promise((r) => setTimeout(r, 400));
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error("Upstream fetch failed");
}

const CATAI_BASE_URL = (
  process.env.CATAI_BASE_URL || "https://cms.cataishop.shop/api/v1/telehub"
).replace(/\/+$/, "");
const CATAI_API_KEY = (process.env.CATAI_API_KEY || "").trim();

const MATRIX_BASE_URL = (
  process.env.MATRIX_BASE_URL || "https://matrix-dasboard.shop/api/telegram-buyer"
).replace(/\/+$/, "");
const MATRIX_API_KEY = (process.env.MATRIX_API_KEY || "").trim();

const YUMIKO_BASE_URL = (
  process.env.YUMIKO_BASE_URL || "https://canboso.com/api/v2/telegram-buyer"
).replace(/\/+$/, "");
const YUMIKO_API_KEY = (process.env.YUMIKO_API_KEY || "").trim();

// Unified single-source product filters (100% ALTIVOX)
const ALTIVOX_ALLOWED_PATTERNS = [
  /chat\s*gpt|\bgpt\b|gpt[-\s]?\d|openai|open\s*ai|sora/i,
  /claude/i,
  /gemini/i,
  /figma/i,
  /notion/i,
  /spotify/i,
  /eleven\s*labs?/i,
  /grok/i,
  /muse\s*ai/i,
  /cap\s*cut/i,
  /you\s*tube|\bytb\b/i,
  /canva/i,
  /net\s*flix/i,
];

const CATAI_ALLOWED_PATTERNS = [/cap\s*cut/i];

const YUMIKO_ALLOWED_PATTERNS = [/you\s*tube|\bytb\b/i, /canva/i];

function matchesAny(text: string, patterns: RegExp[]): boolean {
  return patterns.some((rx) => rx.test(text));
}

function stripHtml(html?: string | null): string | null {
  if (!html) return null;
  return html
    .replace(/\{\{emoji_id:\d+\|([^}]+)\}\}/g, "$1")
    .replace(/\*\*/g, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function inferWarrantyPolicyFromName(name: string, warrantyDays?: number | null): string | null {
  return parseWarrantySpec({ productName: name, storedWarrantyDays: warrantyDays }).code;
}

export function parseSourceFromProductId(productId: string): {
  sourceCode: SourceCode;
  rawProductId: string;
} {
  if (productId.startsWith("lehai:")) {
    return { sourceCode: "LEHAI", rawProductId: productId.slice("lehai:".length) };
  }
  if (productId.startsWith("catai:")) {
    return { sourceCode: "CAT_AI", rawProductId: productId.slice("catai:".length) };
  }
  if (productId.startsWith("yumiko:")) {
    return { sourceCode: "YUMIKO_SHOP", rawProductId: productId.slice("yumiko:".length) };
  }
  if (productId.startsWith("matrix:")) {
    return { sourceCode: "MATRIX_DIGITAL", rawProductId: productId.slice("matrix:".length) };
  }
  if (productId.startsWith("altivox:")) {
    return { sourceCode: "ALTIVOX", rawProductId: productId.slice("altivox:".length) };
  }
  return { sourceCode: "ALTIVOX", rawProductId: productId };
}

export function clearSourceLastGoodCache(): void {
  globalThis.__aishopSourceLastGood = undefined;
}

/**
 * 1. ALTIVOX — Unified single source for ALL products (dynamically filtered via Admin toggles)
 */
async function fetchAltivoxProducts(): Promise<SourceProduct[]> {
  try {
    const [{ status, data }, filterOverrides] = await Promise.all([
      callAltivox("/catalog", { method: "GET" }),
      getSourceCategoryFilterMap(true),
    ]);
    if (status < 200 || status >= 300 || !data || typeof data !== "object") {
      return loadSourceLastGood("ALTIVOX");
    }
    const parsed = data as { success?: boolean; products?: SourceProduct[] };
    if (!parsed.success || !Array.isArray(parsed.products)) {
      return loadSourceLastGood("ALTIVOX");
    }

    const list = parsed.products
      .filter((p) => {
        const norm = normalizeAltivoxProductCategory(p);
        const rule = filterOverrides.get(norm.key);
        if (rule !== undefined) {
          return rule.enabled === true;
        }
        return isDefaultAltivoxProductAllowed(p);
      })
      .map((p) => {
        const norm = normalizeAltivoxProductCategory(p);
        const rule = filterOverrides.get(norm.key);
        const categoryFields = rule?.targetGroupName
          ? buildTargetGroupOverride(rule.targetGroupName)
          : norm.overrideFields;
        const warrantySpec = parseWarrantySpec({
          productName: p.name || p.nameRaw,
          warrantyPolicy: p.warrantyPolicy,
          durationType: p.durationType,
          storedWarrantyDays: p.warrantyDays,
        });
        return {
          ...p,
          ...categoryFields,
          warrantyPolicy: warrantySpec.code,
          warrantyDays: warrantySpec.warrantyDays,
          sourceCode: "ALTIVOX" as const,
          rawProductId: p.id,
        };
      });
    if (list.length > 0) await saveSourceLastGood("ALTIVOX", list);
    return list;
  } catch (err) {
    console.warn("fetchAltivoxProducts error:", err instanceof Error ? err.message : err);
    return loadSourceLastGood("ALTIVOX");
  }
}

/**
 * 2. CAT_AI (https://cms.cataishop.shop) — ONLY Capcut
 */
async function fetchCatAiProducts(): Promise<SourceProduct[]> {
  if (!CATAI_API_KEY) return [];
  try {
    const res = await fetchWithRetry(`${CATAI_BASE_URL}/products`, {
      method: "GET",
      headers: {
        "X-API-KEY": CATAI_API_KEY,
        Accept: "application/json",
        "User-Agent": "AiShop-MiniApp/1.0",
      },
      cache: "no-store",
    });
    const json = (await res.json().catch(() => null)) as {
      success?: boolean;
      data?: Array<{
        id: number;
        name: string;
        description?: string | null;
        price: number | string;
        stock?: number | null;
      }>;
    } | null;

    if (!res.ok || !json?.success || !Array.isArray(json.data)) {
      return loadSourceLastGood("CAT_AI");
    }

    const list = json.data
      .filter((item) => matchesAny(item.name || "", CATAI_ALLOWED_PATTERNS))
      .map((item, idx) => {
        const cleanDesc = stripHtml(item.description);
        return {
          id: `catai:${item.id}`,
          sourceCode: "CAT_AI" as const,
          rawProductId: String(item.id),
          name: item.name,
          nameRaw: item.name,
          description:
            cleanDesc || "Tài khoản CapCut Pro giao tự động ngay sau khi thanh toán thành công.",
          price: Math.round(Number(item.price || 0)),
          available: item.stock != null ? Number(item.stock) : null,
          categoryId: "cat_capcut",
          category: "CapCut",
          categoryName: "CapCut",
          parentCategoryId: null,
          parentCategoryName: null,
          categoryPath: ["CapCut"],
          position: 100 + idx,
          deliveryMode: "auto_stock",
          warrantyPolicy: inferWarrantyPolicyFromName(item.name),
          isUpgradeAccount: false,
          requiresCustomerEmail: false,
        } satisfies SourceProduct;
      });
    if (list.length > 0) await saveSourceLastGood("CAT_AI", list);
    return list;
  } catch (err) {
    console.warn("fetchCatAiProducts error:", err instanceof Error ? err.message : err);
    return loadSourceLastGood("CAT_AI");
  }
}

/**
 * 3. YUMIKO_SHOP (https://canboso.com/api/v2/telegram-buyer) — ONLY YouTube & Canva
 */
async function fetchYumikoProducts(): Promise<SourceProduct[]> {
  if (!YUMIKO_API_KEY) return [];
  try {
    const res = await fetchWithRetry(
      `${YUMIKO_BASE_URL}/products?key=${encodeURIComponent(YUMIKO_API_KEY)}`,
      {
        method: "GET",
        headers: {
          Accept: "application/json",
          "User-Agent": "AiShop-MiniApp/1.0",
        },
        cache: "no-store",
      }
    );
    const json = (await res.json().catch(() => null)) as {
      success?: boolean;
      walletCurrency?: string;
      products?: Array<{
        productId: string;
        name: string;
        description?: string | null;
        productType?: "account" | "slot" | "upgrade_account" | string;
        price?: { amount?: number; currency?: string };
        availability?: { available?: number | null; sold?: number };
        purchaseRequirements?: {
          customerEmail?: boolean;
          customerAccounts?: boolean;
          slotMonths?: boolean;
          quantityFixed?: number;
          allowedMonths?: number[];
        };
      }>;
    } | null;

    if (!res.ok || !json?.success || !Array.isArray(json.products)) {
      return loadSourceLastGood("YUMIKO_SHOP");
    }

    const list = json.products
      .filter((item) => matchesAny(item.name || "", YUMIKO_ALLOWED_PATTERNS))
      .map((item, idx) => {
        const isCanva = /canva/i.test(item.name || "");
        const catName = isCanva ? "Canva" : "YouTube";
        const catId = isCanva ? "cat_canva" : "cat_youtube";
        const req = item.purchaseRequirements || {};
        const pType = item.productType || "account";
        const requiresInput = Boolean(
          req.customerEmail ||
            req.customerAccounts ||
            pType === "slot" ||
            pType === "upgrade_account"
        );
        const isUpgrade = pType === "upgrade_account" || Boolean(req.customerAccounts);
        const cleanDesc = stripHtml(item.description);

        return {
          id: `yumiko:${item.productId}`,
          sourceCode: "YUMIKO_SHOP" as const,
          rawProductId: item.productId,
          productType: pType,
          quantityFixed:
            typeof req.quantityFixed === "number" && req.quantityFixed > 0
              ? req.quantityFixed
              : pType === "slot"
                ? 1
                : null,
          name: item.name,
          nameRaw: item.name,
          description:
            cleanDesc ||
            `${item.name} — Giao tự động ngay sau khi thanh toán thành công.`,
          price: Math.round(Number(item.price?.amount ?? 0)),
          available:
            item.availability?.available != null
              ? Number(item.availability.available)
              : null,
          categoryId: catId,
          category: catName,
          categoryName: catName,
          parentCategoryId: null,
          parentCategoryName: null,
          categoryPath: [catName],
          position: 200 + idx,
          deliveryMode: requiresInput ? "add_mail" : "auto_stock",
          warrantyPolicy: inferWarrantyPolicyFromName(item.name),
          isUpgradeAccount: isUpgrade,
          requiresCustomerEmail: requiresInput,
        } satisfies SourceProduct;
      });
    if (list.length > 0) await saveSourceLastGood("YUMIKO_SHOP", list);
    return list;
  } catch (err) {
    console.warn("fetchYumikoProducts error:", err instanceof Error ? err.message : err);
    return loadSourceLastGood("YUMIKO_SHOP");
  }
}

/**
 * Formats Yumiko Shop delivery.accounts array into readable credential text.
 */
function formatYumikoDelivery(
  accounts: Array<{
    user?: string;
    password?: string;
    verifyEmail?: string | null;
    expiryText?: string | null;
    otherInfo?: string | null;
  }>
): string {
  return accounts
    .map((acc, i) => {
      const lines: string[] = [];
      if (accounts.length > 1) {
        lines.push(`--- Tài khoản #${i + 1} ---`);
      }
      if (acc.user) lines.push(`Username: ${acc.user}`);
      if (acc.password) lines.push(`Password: ${acc.password}`);
      if (acc.verifyEmail) lines.push(`Email xác minh: ${acc.verifyEmail}`);
      if (acc.expiryText) lines.push(`Hạn sử dụng: ${acc.expiryText}`);
      if (acc.otherInfo) lines.push(`Thông tin khác: ${acc.otherInfo}`);
      return lines.join("\n");
    })
    .filter(Boolean)
    .join("\n\n");
}

/**
 * 1b. LEHAI PREMIUM (https://api.lehaipremium.me) — Parallel multi-source supplier
 * Flat products from LeHai are auto-classified into clean categories and controlled
 * via `source_category_filters` (scoped key `lehai:<slug>`, default OFF until Admin enables).
 */
async function fetchLehaiProducts(): Promise<SourceProduct[]> {
  if (!isLehaiConfigured()) return [];
  try {
    const [rawRes, filterOverrides] = await Promise.all([
      fetchLehaiRawProducts(),
      getSourceCategoryFilterMap(true),
    ]);

    if (!rawRes.ok) {
      return loadSourceLastGood("LEHAI");
    }

    const list: SourceProduct[] = rawRes.products
      .filter((raw) => {
        const cat = classifyLehaiProductCategory(raw);
        const scopedKey = buildScopedCategoryKey("LEHAI", cat.slug);
        const rule = filterOverrides.get(scopedKey);
        return rule !== undefined ? rule.enabled === true : false;
      })
      .map((raw, idx) => {
        const cat = classifyLehaiProductCategory(raw);
        const scopedKey = buildScopedCategoryKey("LEHAI", cat.slug);
        const rule = filterOverrides.get(scopedKey);
        const categoryFields = buildTargetGroupOverride(
          rule?.targetGroupName || cat.displayName
        );
        const isBusiness = raw.purchaseType === "chatgpt_business";
        const requiresEmail = Boolean(
          raw.requiresCustomerEmail || raw.requiresCustomerEmails || isBusiness
        );
        const warrantySpec = parseWarrantySpec({
          productName: raw.product_name || raw.product_name_raw,
        });
        const cleanDesc = sanitizeLehaiDescription(raw.description || raw.description_raw);

        return {
          id: `lehai:${raw._id}`,
          sourceCode: "LEHAI" as const,
          rawProductId: raw._id,
          productType: isBusiness ? "slot" : raw.isSlotProduct ? "slot" : "account",
          purchaseType: raw.purchaseType || "instant",
          quantityFixed:
            typeof raw.quantityFixed === "number" && raw.quantityFixed > 0
              ? raw.quantityFixed
              : null,
          maxQuantityPerOrder:
            typeof raw.maxQuantityPerOrder === "number" && raw.maxQuantityPerOrder > 0
              ? raw.maxQuantityPerOrder
              : null,
          name: raw.product_name,
          nameRaw: raw.product_name_raw || raw.product_name,
          description:
            cleanDesc ||
            `${raw.product_name} — Giao tự động ngay sau khi thanh toán thành công.`,
          price: Math.round(Number(raw.walletPricing ?? raw.pricing ?? 0)),
          available: raw.stats?.available != null ? Number(raw.stats.available) : 0,
          categoryId: categoryFields.categoryId ?? `cat_${cat.slug}`,
          category: categoryFields.category ?? cat.displayName,
          categoryName: categoryFields.categoryName ?? cat.displayName,
          parentCategoryId: null,
          parentCategoryName: null,
          categoryPath: categoryFields.categoryPath ?? [cat.displayName],
          position: 500 + idx,
          deliveryMode: requiresEmail ? "add_mail" : "auto_stock",
          warrantyPolicy: warrantySpec.code,
          warrantyDays: warrantySpec.warrantyDays,
          isUpgradeAccount: false,
          requiresCustomerEmail: requiresEmail,
        } satisfies SourceProduct;
      });

    if (list.length > 0) {
      await saveSourceLastGood("LEHAI", list);
    }
    return list;
  } catch (err) {
    console.warn("fetchLehaiProducts error:", err instanceof Error ? err.message : err);
    return loadSourceLastGood("LEHAI");
  }
}

/**
 * Fetches live products in parallel from active suppliers: ALTIVOX + LEHAI.
 * Each supplier's categories are toggled & optionally merged via `source_category_filters`.
 */
export async function fetchAllSourcesCatalog(): Promise<{
  success: boolean;
  categories: SourceCategory[];
  products: SourceProduct[];
}> {
  const [altivoxList, lehaiList] = await Promise.all([
    fetchAltivoxProducts(),
    fetchLehaiProducts(),
  ]);
  const products: SourceProduct[] = [...altivoxList, ...lehaiList].filter(
    (p) => p.available == null || Number(p.available) > 0
  );

  // Build clean category list directly from active merged products
  const catMap = new Map<string, SourceCategory>();
  for (const p of products) {
    const catName = p.category || p.categoryName || "Khác";
    const catId = p.categoryId || `cat_${catName.toLowerCase().replace(/\s+/g, "_")}`;
    const existing = catMap.get(catName);
    if (existing) {
      existing.productCount += 1;
    } else {
      catMap.set(catName, {
        id: catId,
        name: catName,
        parentId: null,
        parentName: null,
        path: [catName],
        description: null,
        icon: catName,
        position: catMap.size,
        productCount: 1,
      });
    }
  }

  return {
    success: products.length > 0,
    categories: Array.from(catMap.values()),
    products,
  };
}

export interface UnifiedOrderResult {
  success: boolean;
  sourceCode: SourceCode;
  orderCode?: string;
  deliveredText?: string;
  refunded?: boolean;
  requiresManualReview?: boolean;
  message?: string;
}

const SOURCE_BUY_MAX_ATTEMPTS = 3;

class ObjectDefinitiveError extends Error {}

/**
 * CAT_AI /buy has NO idempotency key — each POST is a REAL purchase. Before
 * ever re-attempting after an ambiguous failure (timeout / 5xx / connection
 * error), we check the dealer's own /orders history for evidence the buy
 * actually landed (recent order for this product created after the attempt
 * window started). Only when there is NO evidence do we retry, so a retry can
 * never double-charge the source wallet.
 */
async function findRecentCatAiOrderEvidence(
  productIdNum: number,
  windowStartIso: string,
  orderCode?: string
): Promise<{ orderCode?: string; accountsText?: string } | null> {
  const url = `${CATAI_BASE_URL}/orders?limit=10`;
  const headers = {
    "X-API-KEY": CATAI_API_KEY,
    Accept: "application/json",
    "User-Agent": "AiShop-MiniApp/1.0",
  };
  const startedAt = Date.now();
  try {
    const res = await fetch(url, {
      method: "GET",
      headers,
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
    const responseText = await res.text();
    logSourceApiCall({
      sourceCode: "CAT_AI",
      method: "GET",
      url,
      requestHeaders: safeHeaders(headers),
      responseStatus: res.status,
      responseBody: responseText,
      durationMs: Date.now() - startedAt,
      attempt: 1,
      orderCode,
      error: res.ok ? null : `HTTP ${res.status}`,
    });
    if (!res.ok) return null;
    const json = JSON.parse(responseText) as unknown;
    const arr = Array.isArray(json)
      ? json
      : Array.isArray((json as { data?: unknown[] })?.data)
        ? (json as { data: unknown[] }).data
        : Array.isArray((json as { orders?: unknown[] })?.orders)
          ? (json as { orders: unknown[] }).orders
          : null;
    if (!arr) return null;

    const startMs = new Date(windowStartIso).getTime();
    // This API key is used ONLY by this shop, so ANY order created at CAT_AI
    // after the buy attempt started is almost certainly ours. Prefer a product
    // match, but fall back to recency alone — a false "no evidence" would
    // trigger a retry and DOUBLE-CHARGE the wallet, which is the one thing we
    // must never do.
    let recentAny: { orderCode?: string; accountsText?: string } | null = null;
    for (const raw of arr) {
      const o = raw as {
        code?: string;
        created_at?: string;
        createdAt?: string;
        details?: unknown;
        accounts?: unknown;
      };
      const createdMs = new Date(o?.created_at || o?.createdAt || 0).getTime();
      if (!Number.isFinite(createdMs) || createdMs < startMs - 60_000) continue;
      const accounts = Array.isArray(o?.accounts)
        ? (o.accounts as unknown[]).map(String).join("\n")
        : typeof o?.accounts === "string"
          ? o.accounts
          : undefined;
      const candidate = {
        orderCode: o?.code ? String(o.code) : undefined,
        accountsText: accounts,
      };
      const haystack = JSON.stringify({ d: o?.details ?? null, a: o?.accounts ?? null });
      if (new RegExp(`\\b${productIdNum}\\b`).test(haystack)) return candidate;
      if (!recentAny) recentAny = candidate;
    }
    return recentAny;
  } catch (err) {
    logSourceApiCall({
      sourceCode: "CAT_AI",
      method: "GET",
      url,
      requestHeaders: safeHeaders(headers),
      durationMs: Date.now() - startedAt,
      attempt: 1,
      orderCode,
      error: err instanceof Error ? err.message : String(err),
    });
    return null;
  }
}

interface CatAiAttemptOutcome {
  kind: "success" | "definitive" | "ambiguous";
  orderCode?: string;
  accountsText?: string;
  message?: string;
}

async function catAiBuyAttempt(
  productIdNum: number,
  quantity: number,
  orderCode?: string,
  attempt = 1
): Promise<CatAiAttemptOutcome> {
  const url = `${CATAI_BASE_URL}/buy`;
  const headers = {
    "X-API-KEY": CATAI_API_KEY,
    "Content-Type": "application/json",
    Accept: "application/json",
    "User-Agent": "AiShop-MiniApp/1.0",
  };
  const body = JSON.stringify({ product_id: productIdNum, quantity });
  const startedAt = Date.now();
  try {
    const res = await fetch(url, {
      method: "POST",
      headers,
      body,
      cache: "no-store",
      // Hard timeout: a hung request must never leave the DB row stuck in
      // PROCESSING forever (and must not outlive the fulfill lock TTL).
      signal: AbortSignal.timeout(25000),
    });
    const durationMs = Date.now() - startedAt;
    const responseText = await res.text();

    await logSourceApiCall({
      sourceCode: "CAT_AI",
      method: "POST",
      url,
      requestBody: body,
      requestHeaders: safeHeaders(headers),
      responseStatus: res.status,
      responseBody: responseText,
      durationMs,
      attempt,
      orderCode,
    });

    interface CatAiBuyJson {
      success?: boolean;
      message?: string;
      data?: {
        order_code?: string;
        accounts?: string[];
      };
    }
    let json: CatAiBuyJson | null = null;
    try {
      json = JSON.parse(responseText) as CatAiBuyJson | null;
    } catch {
      json = null;
    }

    if (res.ok && json?.success && json.data) {
      const normalized =
        normalizeSupplierDelivery(json) ||
        (Array.isArray(json.data.accounts) ? json.data.accounts.join("\n") : "") ||
        json.message ||
        "Mua hàng thành công";
      return {
        kind: "success",
        orderCode: json.data.order_code,
        accountsText: normalized,
      };
    }

    const msg = json?.message || `CAT_AI trả lỗi HTTP ${res.status}`;
    // 400 = insufficient balance / out of stock (NOTHING was purchased),
    // 401/403 = auth problems, 404 = product missing. Retrying these is
    // pointless — fail fast.
    if (res.status === 400 || res.status === 401 || res.status === 403 || res.status === 404) {
      return { kind: "definitive", message: msg };
    }
    return { kind: "ambiguous", message: msg };
  } catch (err) {
    logSourceApiCall({
      sourceCode: "CAT_AI",
      method: "POST",
      url,
      requestBody: body,
      requestHeaders: safeHeaders(headers),
      durationMs: Date.now() - startedAt,
      attempt,
      orderCode,
      error: err instanceof Error ? err.message : String(err),
    });
    return {
      kind: "ambiguous",
      message: `Lỗi kết nối CAT_AI: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

/**
 * Routes an order to the EXACT supplier API based on productId prefix:
 * - catai:<id>  -> POST https://cms.cataishop.shop/api/v1/telehub/buy
 * - matrix:<id> -> POST https://matrix-dasboard.shop/api/telegram-buyer/purchase (202) + poll /orders
 * - default     -> POST https://api.altivoxai.com/api/v1/internal-source/v1/orders
 *
 * Every route retries up to SOURCE_BUY_MAX_ATTEMPTS on retryable failures
 * (network/timeout/5xx), with idempotency or evidence-verification guarding
 * against duplicate purchases at the source.
 */
export async function placeOrderAtExactSource(input: {
  productId: string;
  quantity: number;
  clientOrderCode: string;
  customerEmail?: string;
  expectedCostUnitPrice?: number;
}): Promise<UnifiedOrderResult> {
  const { sourceCode, rawProductId } = parseSourceFromProductId(input.productId);

  // === ROUTE 0: LEHAI PREMIUM (https://api.lehaipremium.me) ===
  if (sourceCode === "LEHAI") {
    const cachedLehai = await loadSourceLastGood("LEHAI");
    const matched = cachedLehai.find((p) => p.rawProductId === rawProductId);
    return placeLehaiOrder({
      rawProductId,
      quantity: input.quantity,
      clientOrderCode: input.clientOrderCode,
      customerEmail: input.customerEmail,
      purchaseType: matched?.purchaseType ?? null,
    });
  }

  // === ROUTE 1: CAT_AI ===
  if (sourceCode === "CAT_AI") {
    if (!CATAI_API_KEY) {
      return { success: false, sourceCode, message: "Thiếu cấu hình CATAI_API_KEY" };
    }
    const productIdNum = Number(rawProductId);
    const windowStartIso = new Date().toISOString();
    let lastFailure: CatAiAttemptOutcome | null = null;

    for (let attempt = 1; attempt <= SOURCE_BUY_MAX_ATTEMPTS; attempt++) {
      const outcome = await catAiBuyAttempt(
        productIdNum,
        input.quantity,
        input.clientOrderCode,
        attempt
      );
      if (outcome.kind === "success") {
        return {
          success: true,
          sourceCode,
          // White-label: customer always sees the AI Kinh Bắc order code, never
          // the supplier's internal one (which stays in DB/admin Telegram only).
          orderCode: input.clientOrderCode,
          deliveredText: outcome.accountsText,
        };
      }
      if (outcome.kind === "definitive") {
        return { success: false, sourceCode, message: outcome.message };
      }
      lastFailure = outcome;

      // Ambiguous failure (timeout / 5xx / connection): verify via /orders
      // whether the buy actually landed before deciding to retry.
      const evidence = await findRecentCatAiOrderEvidence(
        productIdNum,
        windowStartIso,
        input.clientOrderCode
      );
      if (evidence) {
        return {
          success: true,
          sourceCode,
          orderCode: input.clientOrderCode,
          deliveredText: evidence.accountsText || "Mua hàng thành công",
        };
      }
      if (attempt < SOURCE_BUY_MAX_ATTEMPTS) {
        await new Promise((r) => setTimeout(r, 1200));
      }
    }

    return { success: false, sourceCode, message: lastFailure?.message };
  }

  // === ROUTE 2: YUMIKO_SHOP (https://canboso.com/api/v2/telegram-buyer/purchase) ===
  if (sourceCode === "YUMIKO_SHOP") {
    if (!YUMIKO_API_KEY) {
      return { success: false, sourceCode, message: "Thiếu cấu hình YUMIKO_API_KEY" };
    }
    const rawIdem = input.clientOrderCode.replace(/[^A-Za-z0-9_-]/g, "_");
    const idempotencyKey = (rawIdem.length >= 8 ? rawIdem : `akb_order_${rawIdem}`).slice(0, 128);

    const cachedYumiko = await loadSourceLastGood("YUMIKO_SHOP");
    const matchedProduct = cachedYumiko.find((p) => p.rawProductId === rawProductId);
    const productType = matchedProduct?.productType || "account";

    const purchaseBody: Record<string, unknown> = {
      key: YUMIKO_API_KEY,
      product_id: rawProductId,
      quantity: productType === "slot" ? 1 : input.quantity,
    };

    const inputLines = (input.customerEmail || "")
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    if (productType === "upgrade_account" && inputLines.length > 0) {
      purchaseBody.customer_accounts = inputLines;
      purchaseBody.quantity = inputLines.length;
    } else if (productType === "slot" && inputLines.length > 0) {
      purchaseBody.customer_email = inputLines[0];
      purchaseBody.quantity = 1;
    } else if (inputLines.length > 1) {
      purchaseBody.customer_accounts = inputLines;
      purchaseBody.quantity = inputLines.length;
    } else if (inputLines.length === 1) {
      purchaseBody.customer_email = inputLines[0];
    }

    const url = `${YUMIKO_BASE_URL}/purchase`;
    const headers = {
      "Content-Type": "application/json",
      Accept: "application/json",
      "Idempotency-Key": idempotencyKey,
      "User-Agent": "AiShop-MiniApp/1.0",
    };
    const loggedBody = JSON.stringify({ ...purchaseBody, key: "***" });
    let lastError = "YUMIKO_SHOP purchase failed";

    for (let attempt = 1; attempt <= SOURCE_BUY_MAX_ATTEMPTS; attempt++) {
      const startedAt = Date.now();
      try {
        const res = await fetch(url, {
          method: "POST",
          headers,
          body: JSON.stringify(purchaseBody),
          cache: "no-store",
          signal: AbortSignal.timeout(25000),
        });
        const durationMs = Date.now() - startedAt;
        const responseText = await res.text();

        await logSourceApiCall({
          sourceCode: "YUMIKO_SHOP",
          method: "POST",
          url,
          requestBody: loggedBody,
          requestHeaders: safeHeaders(headers),
          responseStatus: res.status,
          responseBody: responseText,
          durationMs,
          attempt,
          orderCode: input.clientOrderCode,
        });

        let json: {
          success?: boolean;
          message?: string;
          order?: {
            orderCode?: string;
            status?: string;
            productName?: string;
            productType?: string;
            customerEmail?: string;
            fulfillmentStatus?: string;
          };
          delivery?: {
            accounts?: Array<{
              user?: string;
              password?: string;
              verifyEmail?: string | null;
              expiryText?: string | null;
              otherInfo?: string | null;
            }>;
          };
        } | null = null;
        try {
          json = JSON.parse(responseText);
        } catch {
          json = null;
        }

        if (res.ok && json?.success && json.order) {
          const accounts = Array.isArray(json.delivery?.accounts) ? json.delivery.accounts : [];
          const deliveredText =
            (accounts.length > 0 ? formatYumikoDelivery(accounts) : "") ||
            normalizeSupplierDelivery(json, inputLines.join(", ")) ||
            `Trạng thái đơn: ${json.order.status || "completed"}`;

          return {
            success: true,
            sourceCode,
            orderCode: input.clientOrderCode,
            deliveredText,
          };
        }

        lastError = json?.message || `YUMIKO_SHOP trả lỗi HTTP ${res.status}`;
        // Fail fast on 400/401/403/404/409 (insufficient balance, invalid key, out of stock)
        if ([400, 401, 403, 404, 409].includes(res.status)) {
          return { success: false, sourceCode, message: lastError };
        }
      } catch (err) {
        lastError = `Lỗi kết nối YUMIKO_SHOP: ${err instanceof Error ? err.message : String(err)}`;
        await logSourceApiCall({
          sourceCode: "YUMIKO_SHOP",
          method: "POST",
          url,
          requestBody: loggedBody,
          requestHeaders: safeHeaders(headers),
          durationMs: Date.now() - startedAt,
          attempt,
          orderCode: input.clientOrderCode,
          error: lastError,
        });
      }

      if (attempt < SOURCE_BUY_MAX_ATTEMPTS) {
        await new Promise((r) => setTimeout(r, 1200));
      }
    }

    return { success: false, sourceCode, message: lastError };
  }

  // === ROUTE 3 (Legacy fallback): MATRIX_DIGITAL ===
  if (sourceCode === "MATRIX_DIGITAL") {
    if (!MATRIX_API_KEY) {
      return { success: false, sourceCode, message: "Thiếu cấu hình MATRIX_API_KEY" };
    }
    const idempotencyKey = input.clientOrderCode.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 80);
    // Declared outside the try block so the catch-side logger can reference it.
    const purchaseBody: Record<string, unknown> = {
      product_id: rawProductId,
      quantity: input.quantity,
    };
    if (input.expectedCostUnitPrice && input.expectedCostUnitPrice > 0) {
      purchaseBody.expected_unit_price = Math.round(input.expectedCostUnitPrice);
    }

    try {

      // Idempotency-Key makes retries safe: MATRIX dedupes by this key and
      // returns the SAME order, never a second purchase.
      const matrixOrderCode = await (async (): Promise<string> => {
        let lastErrMessage = "";
        for (let attempt = 1; attempt <= SOURCE_BUY_MAX_ATTEMPTS; attempt++) {
          const purchaseUrl = `${MATRIX_BASE_URL}/purchase`;
          const purchaseHeaders = {
            Authorization: `Bearer ${MATRIX_API_KEY}`,
            "Idempotency-Key": idempotencyKey,
            "Content-Type": "application/json",
            Accept: "application/json",
            "User-Agent": "AiShop-MiniApp/1.0",
          };
          const purchaseBodyText = JSON.stringify(purchaseBody);
          const startedAt = Date.now();
          try {
            const res = await fetch(purchaseUrl, {
              method: "POST",
              headers: purchaseHeaders,
              body: purchaseBodyText,
              cache: "no-store",
              signal: AbortSignal.timeout(25000),
            });
            const responseText = await res.text();
            logSourceApiCall({
              sourceCode: "MATRIX_DIGITAL",
              method: "POST",
              url: purchaseUrl,
              requestBody: purchaseBodyText,
              requestHeaders: safeHeaders(purchaseHeaders),
              responseStatus: res.status,
              responseBody: responseText,
              durationMs: Date.now() - startedAt,
              attempt,
              orderCode: input.clientOrderCode,
            });

            interface MatrixPurchaseJson {
              order_code?: string;
              status?: string;
              error?: string;
              detail?: string;
            }
            let json: MatrixPurchaseJson | null = null;
            try {
              json = JSON.parse(responseText) as MatrixPurchaseJson | null;
            } catch {
              json = null;
            }

            if ((res.status !== 202 && !res.ok) || !json?.order_code) {
              // Definitive rejection from MATRIX: no retry.
              throw new ObjectDefinitiveError(
                json?.detail || json?.error || `MATRIX_DIGITAL trả lỗi HTTP ${res.status}`
              );
            }
            return json.order_code;
          } catch (err) {
            if (err instanceof ObjectDefinitiveError) throw err;
            lastErrMessage = err instanceof Error ? err.message : String(err);
            logSourceApiCall({
              sourceCode: "MATRIX_DIGITAL",
              method: "POST",
              url: purchaseUrl,
              requestBody: purchaseBodyText,
              requestHeaders: safeHeaders(purchaseHeaders),
              durationMs: Date.now() - startedAt,
              attempt,
              orderCode: input.clientOrderCode,
              error: lastErrMessage,
            });
            if (attempt < SOURCE_BUY_MAX_ATTEMPTS) {
              await new Promise((r) => setTimeout(r, 1200));
            }
          }
        }
        throw new Error(lastErrMessage || "MATRIX_DIGITAL không phản hồi sau nhiều lần thử");
      })();

      // Poll GET /orders?order_code=... up to 20 times (~30s) waiting for bot
      // fulfillment. The purchase itself is already confirmed at this point —
      // polling timeout still means the order EXISTS and will complete, so it
      // must report success-with-pending, never failure.
      for (let attempt = 0; attempt < 20; attempt++) {
        await new Promise((r) => setTimeout(r, 1500));
        try {
        const pollUrl = `${MATRIX_BASE_URL}/orders?order_code=${encodeURIComponent(matrixOrderCode)}`;
        const pollHeaders = {
          Authorization: `Bearer ${MATRIX_API_KEY}`,
          Accept: "application/json",
        };
        const pollStartedAt = Date.now();
        const pollRes = await fetch(pollUrl, {
          method: "GET",
          headers: pollHeaders,
          cache: "no-store",
          signal: AbortSignal.timeout(8000),
        });
        const pollText = await pollRes.text();
        // Log only the final / pivotal polls to avoid 20 rows per order —
        // log every poll but with truncated body (logger already truncates).
        logSourceApiCall({
          sourceCode: "MATRIX_DIGITAL",
          method: "GET",
          url: pollUrl,
          requestHeaders: safeHeaders(pollHeaders),
          responseStatus: pollRes.status,
          responseBody: pollText,
          durationMs: Date.now() - pollStartedAt,
          attempt: attempt + 1,
          orderCode: input.clientOrderCode,
        });
        const pollJson = JSON.parse(pollText) as {
          orders?: Array<{
            order_code: string;
            status: string;
            detail?: string;
            items?: string[];
          }>;
        } | null;

        const orderItem = pollJson?.orders?.[0];
        if (!orderItem) continue;

        if (orderItem.status === "completed") {
          return {
            success: true,
            sourceCode,
            orderCode: input.clientOrderCode,
            deliveredText: Array.isArray(orderItem.items)
              ? orderItem.items.join("\n")
              : "Đơn hàng đã hoàn thành",
          };
        }
        if (orderItem.status === "rejected") {
          return {
            success: false,
            sourceCode,
            orderCode: matrixOrderCode,
            refunded: true,
            message: `MATRIX_DIGITAL từ chối đơn (${orderItem.detail || "rejected"})`,
          };
        }
        } catch {
          // Poll network errors are transient — keep polling.
        }
      }

      // Still processing in Matrix queue — the purchase IS confirmed; return
      // orderCode so user/admin can check status. AI Kinh Bạc client code so
      // the customer never sees the supplier's own order code.
      return {
        success: true,
        sourceCode,
        orderCode: input.clientOrderCode,
        deliveredText: `Đơn hàng đang được hệ thống xử lý giao hàng. Vui lòng kiểm tra lại sau ít giây trong tab Đơn hàng.`,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      logSourceApiCall({
        sourceCode: "MATRIX_DIGITAL",
        method: "POST",
        url: `${MATRIX_BASE_URL}/purchase`,
        requestBody: JSON.stringify(purchaseBody),
        attempt: SOURCE_BUY_MAX_ATTEMPTS,
        orderCode: input.clientOrderCode,
        error: msg,
      });
      return {
        success: false,
        sourceCode,
        message: `Lỗi kết nối MATRIX_DIGITAL: ${msg}`,
      };
    }
  }

  // === ROUTE 3: ALTIVOX ===
  // clientOrderCode is Altivox's own idempotency reference — safe to retry:
  // Altivox dedupes repeated orders with the same clientOrderCode.
  let altivoxLastMessage = "";
  let altivoxLastRefunded = false;
  for (let attempt = 1; attempt <= SOURCE_BUY_MAX_ATTEMPTS; attempt++) {
    const altivoxBody = JSON.stringify({
      productId: rawProductId,
      quantity: input.quantity,
      clientOrderCode: input.clientOrderCode,
      customerEmail: input.customerEmail || undefined,
    });
    const altivoxStartedAt = Date.now();
    const { status, data } = await callAltivox("/orders", {
      method: "POST",
      body: altivoxBody,
    });
    const rawRespJson = JSON.stringify(data ?? null);
    await logSourceApiCall({
      sourceCode: "ALTIVOX",
      method: "POST",
      url: "https://api.altivoxai.com/api/v1/internal-source/v1/orders",
      requestBody: altivoxBody,
      requestHeaders: JSON.stringify({
        "Content-Type": "application/json",
        "X-Source-Api-Key": "***",
      }),
      responseStatus: status,
      responseBody: rawRespJson,
      durationMs: Date.now() - altivoxStartedAt,
      attempt,
      orderCode: input.clientOrderCode,
      error: status >= 400 ? `HTTP ${status}` : null,
    });

    const d = (data || {}) as Record<string, unknown>;
    const ok = status >= 200 && status < 300 && d.success === true;
    if (ok) {
      let deliveredText = normalizeSupplierDelivery(d, input.customerEmail);

      // Some Altivox products (e.g. Muse AI / async stock) return { success: true, orderCode }
      // before deliveredText is populated. Query GET /orders/{supplierOrderCode} to fetch it!
      const supplierOrderCode =
        typeof d.orderCode === "string" && d.orderCode.trim()
          ? d.orderCode.trim()
          : typeof (d.data as Record<string, unknown> | undefined)?.orderCode === "string"
            ? String((d.data as Record<string, unknown>).orderCode).trim()
            : "";

      if (!deliveredText && supplierOrderCode) {
        for (let pollIdx = 1; pollIdx <= 2; pollIdx++) {
          await new Promise((r) => setTimeout(r, 1200));
          const pollStart = Date.now();
          try {
            const lookup = await callAltivox(`/orders/${encodeURIComponent(supplierOrderCode)}`, {
              method: "GET",
            });
            await logSourceApiCall({
              sourceCode: "ALTIVOX",
              method: "GET",
              url: `https://api.altivoxai.com/api/v1/internal-source/v1/orders/${supplierOrderCode}`,
              responseStatus: lookup.status,
              responseBody: JSON.stringify(lookup.data ?? null),
              durationMs: Date.now() - pollStart,
              attempt: pollIdx,
              orderCode: input.clientOrderCode,
              error: lookup.status >= 400 ? `HTTP ${lookup.status}` : null,
            });
            const extracted = normalizeSupplierDelivery(lookup.data, input.customerEmail);
            if (extracted) {
              deliveredText = extracted;
              break;
            }
          } catch (pollErr) {
            await logSourceApiCall({
              sourceCode: "ALTIVOX",
              method: "GET",
              url: `https://api.altivoxai.com/api/v1/internal-source/v1/orders/${supplierOrderCode}`,
              durationMs: Date.now() - pollStart,
              attempt: pollIdx,
              orderCode: input.clientOrderCode,
              error: pollErr instanceof Error ? pollErr.message : String(pollErr),
            });
          }
        }
      }

      // Ultimate fallback: if Altivox returned success:true with customerEmail (upgrade order)
      // or an unknown field name, never leave deliveredText blank!
      if (!deliveredText) {
        if (input.customerEmail) {
          deliveredText = `Tài khoản/Email nâng cấp: ${input.customerEmail}\nTrạng thái: Đã gửi yêu cầu nâng cấp thành công.`;
        } else {
          const fallbackLines: string[] = [];
          for (const [k, v] of Object.entries(d)) {
            if (
              ["success", "orderCode", "status", "refunded", "totalPrice", "price", "quantity", "createdAt", "updatedAt"].includes(k)
            ) {
              continue;
            }
            if (typeof v === "string" && v.trim()) {
              fallbackLines.push(`${k}: ${v.trim()}`);
            } else if (v && typeof v === "object") {
              fallbackLines.push(`${k}: ${JSON.stringify(v)}`);
            }
          }
          if (fallbackLines.length > 0) {
            deliveredText = fallbackLines.join("\n");
          }
        }
      }

      return {
        success: true,
        sourceCode: "ALTIVOX",
        // White-label: the customer-facing order code is ALWAYS the AI Kinh Bắc
        // code, never the supplier's internal one.
        orderCode: input.clientOrderCode,
        deliveredText,
      };
    }

    altivoxLastMessage =
      typeof d.message === "string" ? d.message : `ALTIVOX trả lỗi HTTP ${status}`;
    altivoxLastRefunded = Boolean(d.refunded);
    // 400/401/403/404 are definitive rejections (no retry); everything else
    // (429/5xx/timeout) is transient and retried — Altivox dedupes by
    // clientOrderCode so a retried call cannot double-purchase.
    const definitive =
      status === 400 || status === 401 || status === 403 || status === 404;
    if (definitive || attempt >= SOURCE_BUY_MAX_ATTEMPTS) break;
    await new Promise((r) => setTimeout(r, 1200));
  }

  return {
    success: false,
    sourceCode: "ALTIVOX",
    refunded: altivoxLastRefunded,
    message: altivoxLastMessage,
  };
}
