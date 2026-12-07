import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { isAdminRequest } from "@/lib/admin-auth";

const CLOUD_NAME = (process.env.CLOUDINARY_CLOUD_NAME || "").trim();
const API_KEY = (process.env.CLOUDINARY_API_KEY || "").trim();
const API_SECRET = (process.env.CLOUDINARY_API_SECRET || "").trim();
const FOLDER = (process.env.CLOUDINARY_FOLDER || "ai-store").trim();

export async function POST(req: NextRequest) {
  if (!isAdminRequest(req)) {
    return NextResponse.json(
      { success: false, message: "Bạn không có quyền tải ảnh lên" },
      { status: 401 }
    );
  }

  if (!CLOUD_NAME || !API_KEY || !API_SECRET) {
    return NextResponse.json(
      { success: false, message: "Thiếu cấu hình CLOUDINARY trong biến môi trường" },
      { status: 500 }
    );
  }

  try {
    const formData = await req.formData();
    const file = formData.get("file");
    const productId = String(formData.get("productId") || "").replace(/[^a-zA-Z0-9_-]/g, "");

    if (!(file instanceof File)) {
      return NextResponse.json(
        { success: false, message: "Không tìm thấy file ảnh hợp lệ" },
        { status: 400 }
      );
    }

    const timestamp = Math.floor(Date.now() / 1000);
    const publicId = productId ? `product_${productId}_${timestamp}` : undefined;

    // Cloudinary signed upload params (sorted alphabetically)
    const paramsToSign: Record<string, string | number> = {
      folder: FOLDER,
      timestamp,
    };
    if (publicId) {
      paramsToSign.public_id = publicId;
    }

    const signString =
      Object.keys(paramsToSign)
        .sort()
        .map((k) => `${k}=${paramsToSign[k]}`)
        .join("&") + API_SECRET;

    const signature = crypto.createHash("sha1").update(signString).digest("hex");

    const uploadForm = new FormData();
    uploadForm.append("file", file);
    uploadForm.append("api_key", API_KEY);
    uploadForm.append("timestamp", String(timestamp));
    uploadForm.append("folder", FOLDER);
    if (publicId) {
      uploadForm.append("public_id", publicId);
    }
    uploadForm.append("signature", signature);

    const cloudRes = await fetch(
      `https://api.cloudinary.com/v1_1/${CLOUD_NAME}/image/upload`,
      {
        method: "POST",
        body: uploadForm,
        cache: "no-store",
      }
    );

    const cloudJson = (await cloudRes.json().catch(() => null)) as {
      secure_url?: string;
      public_id?: string;
      error?: { message?: string };
    } | null;

    if (!cloudRes.ok || !cloudJson?.secure_url) {
      return NextResponse.json(
        {
          success: false,
          message: cloudJson?.error?.message || `Cloudinary HTTP ${cloudRes.status}`,
        },
        { status: 502 }
      );
    }

    // Inject f_auto,q_auto for automatic WebP/AVIF & optimal CDN compression
    const optimizedUrl = cloudJson.secure_url.replace(
      "/image/upload/",
      "/image/upload/f_auto,q_auto/"
    );

    return NextResponse.json({
      success: true,
      url: optimizedUrl,
      publicId: cloudJson.public_id,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Lỗi upload ảnh lên Cloudinary";
    return NextResponse.json({ success: false, message }, { status: 500 });
  }
}
