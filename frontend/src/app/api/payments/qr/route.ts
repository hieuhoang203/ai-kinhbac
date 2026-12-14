import { NextRequest, NextResponse } from "next/server";
import QRCode from "qrcode";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const data = req.nextUrl.searchParams.get("data")?.trim() || "";
  const rawOrderCode = req.nextUrl.searchParams.get("orderCode") || "VietQR";
  const safeOrderCode = rawOrderCode.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 32) || "VietQR";

  if (!data || data.length > 1024) {
    return NextResponse.json(
      { success: false, message: "Thiếu dữ liệu mã QR hợp lệ" },
      { status: 400 }
    );
  }

  try {
    const pngBuffer = await QRCode.toBuffer(data, {
      type: "png",
      width: 512,
      margin: 3,
      color: { dark: "#060908", light: "#ffffff" },
    });

    return new NextResponse(new Uint8Array(pngBuffer), {
      status: 200,
      headers: {
        "Content-Type": "image/png",
        "Content-Disposition": `attachment; filename="AI_KinhBAC_QR_${safeOrderCode}.png"`,
        "Cache-Control": "public, max-age=3600",
      },
    });
  } catch {
    return NextResponse.json(
      { success: false, message: "Không thể tạo ảnh QR" },
      { status: 500 }
    );
  }
}
