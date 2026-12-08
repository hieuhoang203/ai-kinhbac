import { dbQuery } from "@/lib/db";

export interface ProductCategoryRecord {
  id: number;
  slug: string;
  name: string;
  description: string | null;
  imageUrl: string | null;
  sortOrder: number;
  isActive: boolean;
  updatedAt?: string;
}

export function normalizeCategorySlug(name?: string | null): string {
  const cleaned = String(name || "khac")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return cleaned || "khac";
}

interface CategoriesCache {
  list: ProductCategoryRecord[];
  bySlug: Map<string, ProductCategoryRecord>;
  fetchedAt: number;
}

const CATEGORIES_TTL_MS = 60_000;

declare global {
  // eslint-disable-next-line no-var
  var __aishopCategoriesCache: CategoriesCache | undefined;
}

export function invalidateCategoriesCache() {
  globalThis.__aishopCategoriesCache = undefined;
}

export async function getCategoriesListAsync(
  forceRefresh = false
): Promise<ProductCategoryRecord[]> {
  const cached = globalThis.__aishopCategoriesCache;
  if (!forceRefresh && cached && Date.now() - cached.fetchedAt < CATEGORIES_TTL_MS) {
    return cached.list;
  }

  try {
    const res = await dbQuery<{
      id: number;
      slug: string;
      name: string;
      description: string | null;
      image_url: string | null;
      sort_order: number;
      is_active: boolean;
      updated_at: string;
    }>(
      `SELECT id, slug, name, description, image_url, sort_order, is_active, updated_at
       FROM product_categories
       ORDER BY sort_order ASC, name ASC`
    );

    if (!res) return cached?.list ?? [];

    const list: ProductCategoryRecord[] = res.rows.map((r) => ({
      id: Number(r.id),
      slug: r.slug,
      name: r.name,
      description: r.description,
      imageUrl: r.image_url,
      sortOrder: Number(r.sort_order ?? 0),
      isActive: r.is_active !== false,
      updatedAt: r.updated_at,
    }));

    const bySlug = new Map<string, ProductCategoryRecord>();
    for (const item of list) {
      bySlug.set(item.slug, item);
    }

    globalThis.__aishopCategoriesCache = {
      list,
      bySlug,
      fetchedAt: Date.now(),
    };
    return list;
  } catch (err) {
    console.warn("getCategoriesListAsync error:", err instanceof Error ? err.message : err);
    return cached?.list ?? [];
  }
}

export async function getCategoriesMapAsync(
  forceRefresh = false
): Promise<Map<string, ProductCategoryRecord>> {
  const list = await getCategoriesListAsync(forceRefresh);
  const map = new Map<string, ProductCategoryRecord>();
  for (const item of list) {
    map.set(item.slug, item);
  }
  return map;
}

/**
 * Auto-registers any category names discovered from upstream sources
 * so Admin immediately sees them in the "Loại sản phẩm" table.
 */
export async function ensureCategoriesExistAsync(names: string[]): Promise<void> {
  if (names.length === 0) return;

  const existing = await getCategoriesMapAsync(false);
  const missing: Array<{ slug: string; name: string }> = [];
  const seen = new Set<string>();

  for (const rawName of names) {
    const trimmed = String(rawName || "").trim();
    if (!trimmed) continue;
    const slug = normalizeCategorySlug(trimmed);
    if (seen.has(slug) || existing.has(slug)) continue;
    seen.add(slug);
    missing.push({ slug, name: trimmed });
  }

  if (missing.length === 0) return;

  try {
    for (let i = 0; i < missing.length; i++) {
      const item = missing[i];
      await dbQuery(
        `INSERT INTO product_categories (slug, name, sort_order, is_active)
         VALUES ($1, $2, $3, TRUE)
         ON CONFLICT (slug) DO NOTHING`,
        [item.slug, item.name, 50 + i * 10]
      );
    }
    invalidateCategoriesCache();
  } catch (err) {
    console.warn("ensureCategoriesExistAsync error:", err instanceof Error ? err.message : err);
  }
}

export async function upsertCategoryAsync(input: {
  id?: number;
  slug?: string;
  name: string;
  description?: string | null;
  imageUrl?: string | null;
  sortOrder?: number;
  isActive?: boolean;
}): Promise<ProductCategoryRecord | null> {
  const cleanName = input.name.trim();
  if (!cleanName) return null;

  const slug = input.slug?.trim()
    ? normalizeCategorySlug(input.slug)
    : normalizeCategorySlug(cleanName);
  const description = input.description?.trim() || null;
  const imageUrl = input.imageUrl?.trim() || null;
  const sortOrder = Number.isFinite(Number(input.sortOrder)) ? Math.round(Number(input.sortOrder)) : 0;
  const isActive = input.isActive !== false;

  const res = input.id
    ? await dbQuery<{
        id: number;
        slug: string;
        name: string;
        description: string | null;
        image_url: string | null;
        sort_order: number;
        is_active: boolean;
        updated_at: string;
      }>(
        `UPDATE product_categories
         SET name = $1,
             description = $2,
             image_url = $3,
             sort_order = $4,
             is_active = $5,
             updated_at = NOW()
         WHERE id = $6
         RETURNING id, slug, name, description, image_url, sort_order, is_active, updated_at`,
        [cleanName, description, imageUrl, sortOrder, isActive, input.id]
      )
    : await dbQuery<{
        id: number;
        slug: string;
        name: string;
        description: string | null;
        image_url: string | null;
        sort_order: number;
        is_active: boolean;
        updated_at: string;
      }>(
        `INSERT INTO product_categories (slug, name, description, image_url, sort_order, is_active)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (slug) DO UPDATE SET
           name = EXCLUDED.name,
           description = EXCLUDED.description,
           image_url = EXCLUDED.image_url,
           sort_order = EXCLUDED.sort_order,
           is_active = EXCLUDED.is_active,
           updated_at = NOW()
         RETURNING id, slug, name, description, image_url, sort_order, is_active, updated_at`,
        [slug, cleanName, description, imageUrl, sortOrder, isActive]
      );

  invalidateCategoriesCache();

  const r = res?.rows[0];
  if (!r) return null;
  return {
    id: Number(r.id),
    slug: r.slug,
    name: r.name,
    description: r.description,
    imageUrl: r.image_url,
    sortOrder: Number(r.sort_order ?? 0),
    isActive: r.is_active !== false,
    updatedAt: r.updated_at,
  };
}

export async function deleteCategoryAsync(id: number): Promise<boolean> {
  const res = await dbQuery(`DELETE FROM product_categories WHERE id = $1`, [id]);
  invalidateCategoriesCache();
  return (res?.rowCount ?? 0) > 0;
}
