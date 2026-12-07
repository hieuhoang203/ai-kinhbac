import { NextRequest, NextResponse } from "next/server";
import { getPricedCatalogCached } from "@/lib/catalog-cache";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const forceRefresh = req.nextUrl.searchParams.get("refresh") === "1";
  const result = await getPricedCatalogCached(forceRefresh);
  if (!result.success) {
    return NextResponse.json(
      { success: false, message: "Không thể tải danh mục từ nguồn Altivox" },
      { status: 502 }
    );
  }
  return NextResponse.json(result, {
    status: 200,
    headers: {
      "Cache-Control": "no-store",
    },
  });
}
