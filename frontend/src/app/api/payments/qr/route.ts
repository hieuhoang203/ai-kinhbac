import { NextRequest, NextResponse } from "next/server";
import QRCode from "qrcode";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const sepayUrlRaw = req.nextUrl.searchParams.get("sepayUrl")?.trim() || "";
  const data = req.nextUrl.searchParams.get("data")?.trim() || "";
  const rawOrderCode = req.nextUrl.searchParams.get("orderCode") || "VietQR";
  const safeOrderCode = rawOrderCode.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 32) || "VietQR";

  // 1. Proxy official SePay VietQR PNG image (strictly locked to https://qr.sepay.vn/)
  if (sepayUrlRaw) {
    try {
      const parsed = new URL(sepayUrlRaw);
      if (parsed.protocol !== "https:" || parsed.hostname !== "qr.sepay.vn") {
        return NextResponse.json(
          { success: false, message: "URL QR không hợp lệ" },
          { status: 400 }
        );
      }

      const upstream = await fetch(parsed.toString(), {
        method: "GET",
        cache: "no-store",
        signal: AbortSignal.timeout(10_000),
      });
      if (!upstream.ok) {
        return NextResponse.json(
          { success: false, message: "Không thể tải ảnh QR từ SePay" },
          { status: 502 }
        );
      }
      const bytes = await upstream.arrayBuffer();
      const contentType = upstream.headers.get("content-type") || "image/png";
      return new NextResponse(bytes, {
        status: 200,
        headers: {
          "Content-Type": contentType,
          "Content-Disposition": `attachment; filename="AI_KinhBAC_QR_${safeOrderCode}.png"`,
          "Cache-Control": "public, max-age=3600",
        },
      });
    } catch {
      return NextResponse.json(
        { success: false, message: "Không thể tải ảnh QR từ SePay" },
        { status: 500 }
      );
    }
  }

  // 2. Fallback: render QR directly from raw EMVCo string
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
