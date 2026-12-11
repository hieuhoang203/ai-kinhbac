import { callAltivox } from "@/lib/altivox-server";
import { redisGetJson, redisSetJson } from "@/lib/redis";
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

/**
 * Routes an order to the EXACT supplier API based on productId prefix:
 * - catai:<id>  -> POST https://cms.cataishop.shop/api/v1/telehub/buy
 * - matrix:<id> -> POST https://matrix-dasboard.shop/api/telegram-buyer/purchase (202) + poll /orders
 * - default     -> POST https://api.altivoxai.com/api/v1/internal-source/v1/orders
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
    try {
      const res = await fetch(`${CATAI_BASE_URL}/buy`, {
        method: "POST",
        headers: {
          "X-API-KEY": CATAI_API_KEY,
          "Content-Type": "application/json",
          Accept: "application/json",
          "User-Agent": "AiShop-MiniApp/1.0",
        },
        body: JSON.stringify({
          product_id: Number(rawProductId),
          quantity: input.quantity,
        }),
        cache: "no-store",
      });

      const json = (await res.json().catch(() => null)) as {
        success?: boolean;
        message?: string;
        data?: {
          order_code?: string;
          accounts?: string[];
        };
      } | null;

      if (res.ok && json?.success && json.data) {
        const accountsText = Array.isArray(json.data.accounts)
          ? json.data.accounts.join("\n")
          : "";
        return {
          success: true,
          sourceCode,
          orderCode: json.data.order_code || input.clientOrderCode,
          deliveredText: accountsText || json.message || "Mua hàng thành công",
        };
      }

      return {
        success: false,
        sourceCode,
        message: json?.message || `CAT_AI trả lỗi HTTP ${res.status}`,
      };
    } catch (err) {
      return {
        success: false,
        sourceCode,
        message: `Lỗi kết nối CAT_AI: ${err instanceof Error ? err.message : String(err)}`,
      };
    }
  }

  // === ROUTE 2: MATRIX_DIGITAL (Async HTTP 202 + Poll /orders) ===
  if (sourceCode === "MATRIX_DIGITAL") {
    if (!MATRIX_API_KEY) {
      return { success: false, sourceCode, message: "Thiếu cấu hình MATRIX_API_KEY" };
    }
    try {
      const idempotencyKey = input.clientOrderCode.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 80);
      const purchaseBody: Record<string, unknown> = {
        product_id: rawProductId,
        quantity: input.quantity,
      };
      if (input.expectedCostUnitPrice && input.expectedCostUnitPrice > 0) {
        purchaseBody.expected_unit_price = Math.round(input.expectedCostUnitPrice);
      }

      const res = await fetch(`${MATRIX_BASE_URL}/purchase`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${MATRIX_API_KEY}`,
          "Idempotency-Key": idempotencyKey,
          "Content-Type": "application/json",
          Accept: "application/json",
          "User-Agent": "AiShop-MiniApp/1.0",
        },
        body: JSON.stringify(purchaseBody),
        cache: "no-store",
      });

      const json = (await res.json().catch(() => null)) as {
        order_code?: string;
        status?: string;
        error?: string;
        detail?: string;
      } | null;

      if ((res.status !== 202 && !res.ok) || !json?.order_code) {
        return {
          success: false,
          sourceCode,
          message:
            json?.detail || json?.error || `MATRIX_DIGITAL trả lỗi HTTP ${res.status}`,
        };
      }

      const matrixOrderCode = json.order_code;

      // Poll GET /orders?order_code=... up to 10 times (~15s) waiting for bot fulfillment
      for (let attempt = 0; attempt < 10; attempt++) {
        await new Promise((r) => setTimeout(r, 1500));
        const pollRes = await fetch(
          `${MATRIX_BASE_URL}/orders?order_code=${encodeURIComponent(matrixOrderCode)}`,
          {
            method: "GET",
            headers: {
              Authorization: `Bearer ${MATRIX_API_KEY}`,
              Accept: "application/json",
            },
            cache: "no-store",
          }
        );
        const pollJson = (await pollRes.json().catch(() => null)) as {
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
            orderCode: matrixOrderCode,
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
      }

      // Still processing in Matrix queue — return orderCode so user/admin can check status
      return {
        success: true,
        sourceCode,
        orderCode: matrixOrderCode,
        deliveredText: `Đơn hàng ${matrixOrderCode} đang được hệ thống xử lý giao hàng. Vui lòng kiểm tra lại sau ít giây trong tab Đơn hàng.`,
      };
    } catch (err) {
      return {
        success: false,
        sourceCode,
        message: `Lỗi kết nối MATRIX_DIGITAL: ${err instanceof Error ? err.message : String(err)}`,
      };
    }
  }

  // === ROUTE 3: ALTIVOX ===
  const { status, data } = await callAltivox("/orders", {
    method: "POST",
    body: JSON.stringify({
      productId: rawProductId,
      quantity: input.quantity,
      clientOrderCode: input.clientOrderCode,
      customerEmail: input.customerEmail || undefined,
    }),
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
      orderCode: String(d.orderCode || input.clientOrderCode),
      deliveredText,
    };
  }

  const errorMessage =
    typeof d.message === "string"
      ? d.message
      : `ALTIVOX trả lỗi HTTP ${status}`;

  return {
    success: false,
    sourceCode: "ALTIVOX",
    refunded: Boolean(d.refunded),
    message: errorMessage,
  };
}
