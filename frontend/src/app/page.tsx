import { MiniAppStore } from "@/components/layout/MiniAppStore";
import { getPricedCatalogCached } from "@/lib/catalog-cache";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const initialCatalog = await getPricedCatalogCached(false).catch(() => ({
    success: false,
    categories: [],
    products: [],
  }));

  return (
    <MiniAppStore
      initialCategories={initialCatalog.categories}
      initialProducts={initialCatalog.products}
    />
  );
}
