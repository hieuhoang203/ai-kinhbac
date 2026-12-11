import { callAltivox } from "@/lib/altivox-server";
import { redisGetJson, redisSetJson } from "@/lib/redis";
import { logSourceApiCall, safeHeaders } from "@/lib/source-api-log";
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

// Strict per-source product filters as specified by shop owner
const ALTIVOX_ALLOWED_PATTERNS = [
  /chat\s*gpt/i,
  /claude/i,
  /figma/i,
  /notion/i,
  /spotify/i,
  /eleven\s*labs?/i,
  /grok/i,
  /muse\s*ai/i,
];

const CATAI_ALLOWED_PATTERNS = [/cap\s*cut/i];

const MATRIX_ALLOWED_PATTERNS = [/you\s*tube|\bytb\b/i, /canva/i];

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
  if (warrantyDays && warrantyDays > 0) {
    if (warrantyDays >= 360) return "bh12m";
    if (warrantyDays >= 175) return "bh6m";
    if (warrantyDays >= 85) return "bh3m";
    if (warrantyDays >= 28) return "bh1m";
    return `${warrantyDays}d`;
  }
  const lower = name.toLowerCase();
  if (/12\s*th|1\s*n[ăa]m/.test(lower)) return "bh12m";
  if (/6\s*th/.test(lower)) return "bh6m";
  if (/3\s*th/.test(lower)) return "bh3m";
  if (/1\s*th|30\s*d/.test(lower)) return "bh1m";
  if (/7\s*d|7\s*ng/.test(lower)) return "7d";
  return null;
}

export function parseSourceFromProductId(productId: string): {
  sourceCode: SourceCode;
  rawProductId: string;
} {
  if (productId.startsWith("catai:")) {
    return { sourceCode: "CAT_AI", rawProductId: productId.slice("catai:".length) };
  }
  if (productId.startsWith("matrix:")) {
    return { sourceCode: "MATRIX_DIGITAL", rawProductId: productId.slice("matrix:".length) };
  }
  if (productId.startsWith("altivox:")) {
    return { sourceCode: "ALTIVOX", rawProductId: productId.slice("altivox:".length) };
  }
  return { sourceCode: "ALTIVOX", rawProductId: productId };
}

/**
 * 1. ALTIVOX — ONLY ChatGPT, API Claude, Figma, Notion, Spotify, ElevenLabs
 */
async function fetchAltivoxProducts(): Promise<SourceProduct[]> {
  try {
    const { status, data } = await callAltivox("/catalog", { method: "GET" });
    if (status < 200 || status >= 300 || !data || typeof data !== "object") {
      return loadSourceLastGood("ALTIVOX");
    }
    const parsed = data as { success?: boolean; products?: SourceProduct[] };
    if (!parsed.success || !Array.isArray(parsed.products)) {
      return loadSourceLastGood("ALTIVOX");
    }

    const list = parsed.products
      .filter((p) => {
        const hay = `${p.category || ""} ${p.categoryName || ""} ${p.name || ""}`;
        return matchesAny(hay, ALTIVOX_ALLOWED_PATTERNS);
      })
      .map((p) => ({
        ...p,
        sourceCode: "ALTIVOX" as const,
        rawProductId: p.id,
      }));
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
 * 3. MATRIX_DIGITAL (https://matrix-dasboard.shop) — ONLY YouTube & Canva
 */
async function fetchMatrixProducts(): Promise<SourceProduct[]> {
  if (!MATRIX_API_KEY) return [];
  try {
    const res = await fetchWithRetry(`${MATRIX_BASE_URL}/products`, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${MATRIX_API_KEY}`,
        Accept: "application/json",
        "User-Agent": "AiShop-MiniApp/1.0",
      },
      cache: "no-store",
    });
    const json = (await res.json().catch(() => null)) as {
      products?: Array<{
        id: string;
        name: string;
        price: number;
        stock?: number | null;
        category?: string | null;
        description?: string | null;
        usage_guide?: string | null;
        product_type?: string | null;
        warranty_days?: number | null;
        warranty?: string | null;
      }>;
    } | null;

    if (!res.ok || !Array.isArray(json?.products)) {
      return loadSourceLastGood("MATRIX_DIGITAL");
    }

    const list = json.products
      .filter((item) => {
        const hay = `${item.category || ""} ${item.name || ""}`;
        return matchesAny(hay, MATRIX_ALLOWED_PATTERNS);
      })
      .map((item, idx) => {
        const isCanva = /canva/i.test(`${item.category || ""} ${item.name || ""}`);
        const catName = isCanva ? "Canva" : "YouTube";
        const catId = isCanva ? "cat_canva" : "cat_youtube";
        const descParts = [stripHtml(item.description), stripHtml(item.usage_guide)].filter(Boolean);
        // stock === -1 in Matrix API means Google Sheet in-stock
        const normalizedStock =
          item.stock === -1 ? 99 : item.stock != null ? Number(item.stock) : null;

        return {
          id: `matrix:${item.id}`,
          sourceCode: "MATRIX_DIGITAL" as const,
          rawProductId: item.id,
          name: item.name,
          nameRaw: item.name,
          description:
            descParts.join("\n\n") ||
            `${item.name}${item.warranty ? ` — ${item.warranty}` : ""}`,
          price: Math.round(Number(item.price || 0)),
          available: normalizedStock,
          categoryId: catId,
          category: catName,
          categoryName: catName,
          parentCategoryId: null,
          parentCategoryName: null,
          categoryPath: [catName],
          position: 200 + idx,
          deliveryMode: "auto_stock",
          warrantyPolicy: inferWarrantyPolicyFromName(item.name, item.warranty_days),
          warrantyDays: item.warranty_days ?? null,
          isUpgradeAccount: false,
          requiresCustomerEmail: false,
        } satisfies SourceProduct;
      });
    if (list.length > 0) await saveSourceLastGood("MATRIX_DIGITAL", list);
    return list;
  } catch (err) {
    console.warn("fetchMatrixProducts error:", err instanceof Error ? err.message : err);
    return loadSourceLastGood("MATRIX_DIGITAL");
  }
}

/**
 * Fetches & merges live products from ALL 3 sources in parallel with strict per-source filtering.
 */
export async function fetchAllSourcesCatalog(): Promise<{
  success: boolean;
  categories: SourceCategory[];
  products: SourceProduct[];
}> {
  const [altivoxRes, catAiRes, matrixRes] = await Promise.allSettled([
    fetchAltivoxProducts(),
    fetchCatAiProducts(),
    fetchMatrixProducts(),
  ]);

  const products: SourceProduct[] = [
    ...(altivoxRes.status === "fulfilled" ? altivoxRes.value : []),
    ...(catAiRes.status === "fulfilled" ? catAiRes.value : []),
    ...(matrixRes.status === "fulfilled" ? matrixRes.value : []),
  ].filter((p) => p.available == null || Number(p.available) > 0);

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

    logSourceApiCall({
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
      const accountsText = Array.isArray(json.data.accounts)
        ? json.data.accounts.join("\n")
        : "";
      return {
        kind: "success",
        orderCode: json.data.order_code,
        accountsText: accountsText || json.message || "Mua hàng thành công",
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

  // === ROUTE 2: MATRIX_DIGITAL (Async HTTP 202 + Poll /orders) ===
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
    logSourceApiCall({
      sourceCode: "ALTIVOX",
      method: "POST",
      url: "callAltivox:/internal-source/v1/orders",
      requestBody: altivoxBody,
      responseStatus: status,
      responseBody: JSON.stringify(data ?? null),
      durationMs: Date.now() - altivoxStartedAt,
      attempt,
      orderCode: input.clientOrderCode,
      error: status >= 400 ? `HTTP ${status}` : null,
    });

    const d = (data || {}) as Record<string, unknown>;
    const ok = status >= 200 && status < 300 && d.success === true;
    if (ok) {
      let deliveredText = typeof d.deliveredText === "string" ? d.deliveredText : undefined;
      // Strip only Altivox internal system warning sentences from deliveredText
      // (preserve account/credential lines that may share the same line)
      if (deliveredText) {
        const warningPatterns = [
          /s[oô]\s*d[ưu]\s*k[ếe]\t?n[oô]i\s*b[ăa]ng\s*0[^.]*(?:n[ạa]p\s*ti[ềe]n\s+v[àa]o\s*bot\s*ngu[ồo]n\s*PRO\s*tr[ưu]ớc\s*khi\s*đ[ặa]t\s*h[àa]ng)?/i,
          /vui\s*l[òo]ng\s*n[ạa]p\s*ti[ềe]n\s+v[àa]o\s*bot\s*ngu[ồo]n\s*PRO\s*tr[ưu]ớc\s*khi\s*đ[ặa]t\s*h[àa]ng/i,
          /n[ạa]p\s*ti[ềe]n\s+v[àa]o\s*bot\s*ngu[ồo]n/i,
          /top\s*up\s*(?:your\s+)?(?:source\s+)?(?:wallet|balance)/i,
          /wallet\s+balance\s+is\s+0/i,
          /insufficient\s+balance/i,
          /v[ìi]\s+(?:s[ốo]|s[ốố])\s+d[ưu]\s+k[ếe]\t?n[oô]i/i,
        ];
        let cleaned = deliveredText;
        for (const pattern of warningPatterns) {
          cleaned = cleaned.replace(pattern, "");
        }
        // Remove leftover orphaned separators / empty parentheticals
        cleaned = cleaned
          .replace(/[\.\;]\s*[\.\;]/g, ".")
          .replace(/\(\s*\)/g, "")
          .replace(/\n{3,}/g, "\n\n")
          .trim();
        deliveredText = cleaned || undefined;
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
