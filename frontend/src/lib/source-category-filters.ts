import { dbQuery } from "@/lib/db";
import type { SourceCode, SourceProduct } from "@/types";

export const DEFAULT_ALTIVOX_ALLOWED_PATTERNS: RegExp[] = [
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

export function buildAltivoxProductHaystack(p: Partial<SourceProduct>): string {
  return [
    p.category,
    p.categoryName,
    p.parentCategoryName,
    Array.isArray(p.categoryPath) ? p.categoryPath.join(" ") : "",
    p.name,
    p.nameRaw,
  ]
    .filter(Boolean)
    .join(" ");
}

export function normalizeCategoryKey(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "khac";
}

export interface NormalizedAltivoxCategory {
  key: string;
  displayName: string;
  overrideFields: Partial<SourceProduct>;
}

/**
 * Normalizes Altivox product category consistently across both live catalog
 * fetching (`sources.ts`) and Admin category toggles (`api/admin/source-categories`).
 */
export function normalizeAltivoxProductCategory(
  p: Partial<SourceProduct>
): NormalizedAltivoxCategory {
  const hay = buildAltivoxProductHaystack(p);

  if (/gemini/i.test(hay)) {
    return {
      key: "gemini",
      displayName: "Gemini",
      overrideFields: {
        categoryId: "cat_gemini",
        category: "Gemini",
        categoryName: "Gemini",
        parentCategoryId: null,
        parentCategoryName: null,
        categoryPath: ["Gemini"],
      },
    };
  }
  if (/grok/i.test(hay)) {
    return {
      key: "grok",
      displayName: "Grok",
      overrideFields: {
        categoryId: "cat_grok",
        category: "Grok",
        categoryName: "Grok",
        parentCategoryId: null,
        parentCategoryName: null,
        categoryPath: ["Grok"],
      },
    };
  }
  if (/cap\s*cut/i.test(hay)) {
    return {
      key: "capcut",
      displayName: "CapCut",
      overrideFields: {
        categoryId: "cat_capcut",
        category: "CapCut",
        categoryName: "CapCut",
        parentCategoryId: null,
        parentCategoryName: null,
        categoryPath: ["CapCut"],
      },
    };
  }
  if (/canva/i.test(hay)) {
    return {
      key: "canva",
      displayName: "Canva",
      overrideFields: {
        categoryId: "cat_canva",
        category: "Canva",
        categoryName: "Canva",
        parentCategoryId: null,
        parentCategoryName: null,
        categoryPath: ["Canva"],
      },
    };
  }
  if (/you\s*tube|\bytb\b/i.test(hay)) {
    return {
      key: "youtube",
      displayName: "YouTube",
      overrideFields: {
        categoryId: "cat_youtube",
        category: "YouTube",
        categoryName: "YouTube",
        parentCategoryId: null,
        parentCategoryName: null,
        categoryPath: ["YouTube"],
      },
    };
  }
  if (/net\s*flix/i.test(hay)) {
    return {
      key: "netflix",
      displayName: "Netflix",
      overrideFields: {
        categoryId: "cat_netflix",
        category: "Netflix",
        categoryName: "Netflix",
        parentCategoryId: null,
        parentCategoryName: null,
        categoryPath: ["Netflix"],
      },
    };
  }

  const rawName = String(
    p.category || p.categoryName || p.parentCategoryName || "Khác"
  ).trim();
  return {
    key: normalizeCategoryKey(rawName),
    displayName: rawName || "Khác",
    overrideFields: {},
  };
}

export function isDefaultAltivoxProductAllowed(p: Partial<SourceProduct>): boolean {
  const hay = buildAltivoxProductHaystack(p);
  return DEFAULT_ALTIVOX_ALLOWED_PATTERNS.some((rx) => rx.test(hay));
}

export function buildScopedCategoryKey(sourceCode: SourceCode, slug: string): string {
  const cleanSlug = normalizeCategoryKey(slug);
  // Preserve unprefixed keys for ALTIVOX so all existing DB toggle/merge rules remain 100% intact
  if (sourceCode === "ALTIVOX") {
    return cleanSlug;
  }
  return `${sourceCode.toLowerCase()}:${cleanSlug}`;
}

export interface SourceCategoryFilterRule {
  sourceCode: SourceCode;
  enabled: boolean;
  targetGroupName: string | null;
}

export function buildTargetGroupOverride(targetGroupName: string): Partial<SourceProduct> {
  const clean = targetGroupName.trim();
  const slug = normalizeCategoryKey(clean);
  return {
    categoryId: `cat_${slug}`,
    category: clean,
    categoryName: clean,
    parentCategoryId: null,
    parentCategoryName: null,
    categoryPath: [clean],
  };
}

declare global {
  // eslint-disable-next-line no-var
  var __aishopSourceCatFiltersReady: boolean | undefined;
  // eslint-disable-next-line no-var
  var __aishopSourceCatFilterCache:
    | { map: Map<string, SourceCategoryFilterRule>; fetchedAt: number }
    | undefined;
}

export async function ensureSourceCategoryFiltersTable(): Promise<void> {
  if (globalThis.__aishopSourceCatFiltersReady) return;
  try {
    await dbQuery(`
      CREATE TABLE IF NOT EXISTS source_category_filters (
        category_key      VARCHAR(128) PRIMARY KEY,
        source_code       VARCHAR(32) NOT NULL DEFAULT 'ALTIVOX',
        display_name      VARCHAR(255) NOT NULL,
        enabled           BOOLEAN NOT NULL DEFAULT TRUE,
        target_group_name VARCHAR(255),
        updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
    await dbQuery(
      `ALTER TABLE source_category_filters ADD COLUMN IF NOT EXISTS target_group_name VARCHAR(255)`
    );
    await dbQuery(
      `ALTER TABLE source_category_filters ADD COLUMN IF NOT EXISTS source_code VARCHAR(32) NOT NULL DEFAULT 'ALTIVOX'`
    );
    globalThis.__aishopSourceCatFiltersReady = true;
  } catch (err) {
    console.warn(
      "ensureSourceCategoryFiltersTable warning:",
      err instanceof Error ? err.message : err
    );
  }
}

export function clearSourceCategoryFilterCache(): void {
  globalThis.__aishopSourceCatFilterCache = undefined;
}

export async function getSourceCategoryFilterMap(
  forceRefresh = false
): Promise<Map<string, SourceCategoryFilterRule>> {
  const now = Date.now();
  if (
    !forceRefresh &&
    globalThis.__aishopSourceCatFilterCache &&
    now - globalThis.__aishopSourceCatFilterCache.fetchedAt < 15_000
  ) {
    return globalThis.__aishopSourceCatFilterCache.map;
  }

  await ensureSourceCategoryFiltersTable();
  const map = new Map<string, SourceCategoryFilterRule>();
  try {
    const res = await dbQuery<{
      category_key: string;
      source_code: string | null;
      enabled: boolean;
      target_group_name: string | null;
    }>(`SELECT category_key, source_code, enabled, target_group_name FROM source_category_filters`);
    for (const row of res?.rows ?? []) {
      const key = String(row.category_key);
      const inferredSource: SourceCode = row.source_code
        ? (String(row.source_code).toUpperCase() as SourceCode)
        : key.startsWith("lehai:")
          ? "LEHAI"
          : "ALTIVOX";
      map.set(key, {
        sourceCode: inferredSource,
        enabled: Boolean(row.enabled),
        targetGroupName: row.target_group_name ? String(row.target_group_name).trim() || null : null,
      });
    }
    globalThis.__aishopSourceCatFilterCache = { map, fetchedAt: now };
  } catch {
    // non-fatal: fall back to defaults
  }
  return map;
}

export async function upsertSourceCategoryFilter(input: {
  sourceCode?: SourceCode;
  categoryKey: string;
  displayName: string;
  enabled: boolean;
  targetGroupName?: string | null;
}): Promise<void> {
  await ensureSourceCategoryFiltersTable();
  const sourceCode: SourceCode =
    input.sourceCode ||
    (input.categoryKey.startsWith("lehai:") ? "LEHAI" : "ALTIVOX");
  const hasTarget = input.targetGroupName !== undefined;
  const cleanTarget = hasTarget ? String(input.targetGroupName || "").trim() || null : null;

  if (hasTarget) {
    await dbQuery(
      `INSERT INTO source_category_filters (category_key, source_code, display_name, enabled, target_group_name, updated_at)
       VALUES ($1, $2, $3, $4, $5, NOW())
       ON CONFLICT (category_key) DO UPDATE SET
         source_code = EXCLUDED.source_code,
         display_name = EXCLUDED.display_name,
         enabled = EXCLUDED.enabled,
         target_group_name = EXCLUDED.target_group_name,
         updated_at = NOW()`,
      [input.categoryKey, sourceCode, input.displayName, Boolean(input.enabled), cleanTarget]
    );
  } else {
    await dbQuery(
      `INSERT INTO source_category_filters (category_key, source_code, display_name, enabled, updated_at)
       VALUES ($1, $2, $3, $4, NOW())
       ON CONFLICT (category_key) DO UPDATE SET
         source_code = EXCLUDED.source_code,
         display_name = EXCLUDED.display_name,
         enabled = EXCLUDED.enabled,
         updated_at = NOW()`,
      [input.categoryKey, sourceCode, input.displayName, Boolean(input.enabled)]
    );
  }
  clearSourceCategoryFilterCache();
}
