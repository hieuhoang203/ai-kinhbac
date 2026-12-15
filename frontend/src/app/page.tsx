import { StorefrontSwitch } from "@/components/layout/StorefrontSwitch";
import { getPricedCatalogCached } from "@/lib/catalog-cache";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const initialCatalog = await getPricedCatalogCached(false).catch(() => ({
    success: false,
    categories: [],
    products: [],
  }));

  // Strip internal supplier metadata before sending to browser HTML
  const sanitizedProducts = initialCatalog.products.map(
    ({ sourceCode: _s, rawProductId: _r, ...rest }) => rest
  );

  return (
    <StorefrontSwitch
      initialCategories={initialCatalog.categories}
      initialProducts={sanitizedProducts}
    />
  );
}
