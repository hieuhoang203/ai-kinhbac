import { NextRequest, NextResponse } from "next/server";
import { getPricedCatalogCached } from "@/lib/catalog-cache";
import { encryptPayload } from "@/lib/payload-crypto";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const forceRefresh = req.nextUrl.searchParams.get("refresh") === "1";
  const result = await getPricedCatalogCached(forceRefresh);
  if (!result.success) {
    return NextResponse.json(
      { success: false, message: "Không thể tải danh mục sản phẩm" },
      { status: 502 }
    );
  }

  // Strip internal supplier identifiers before sending to client
  const sanitized = {
    success: result.success,
    categories: result.categories,
    products: result.products.map(({ sourceCode: _s, rawProductId: _r, ...rest }) => rest),
  };

  const encrypted = await encryptPayload(sanitized);
  return NextResponse.json(
    { d: encrypted },
    {
      status: 200,
      headers: {
        "Cache-Control": "no-store",
      },
    }
  );
}
