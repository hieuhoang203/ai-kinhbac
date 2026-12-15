import { NextRequest, NextResponse } from "next/server";
import { uploadImageToCloudinary } from "@/lib/cloudinary";
import { dbQuery } from "@/lib/db";
import { ensureWebUserSchema, getWebSessionUser } from "@/lib/web-auth";

const BASE_FOLDER = (process.env.CLOUDINARY_FOLDER || "ai-store").trim();

export async function POST(req: NextRequest) {
  try {
    const formData = await req.formData();
    const userIdRaw = String(formData.get("telegramUserId") || "").trim();
    const username = String(formData.get("telegramUsername") || "").trim() || null;
    const fullName = String(formData.get("fullName") || "").trim() || null;
    const bankNote = String(formData.get("bankNote") || "").trim() || null;
    const file = formData.get("file");

    // 1. Telegram Mini App mode (unchanged)
    if (userIdRaw && /^\d+$/.test(userIdRaw)) {
      const userId = Number(userIdRaw);
      let qrImageUrl: string | null = null;

      if (file instanceof File && file.size > 0) {
        if (file.size > 5 * 1024 * 1024) {
          return NextResponse.json(
            { success: false, message: "Ảnh mã QR tối đa 5MB" },
            { status: 400 }
          );
        }
        const uploaded = await uploadImageToCloudinary({
          file,
          folder: `${BASE_FOLDER}/user-qr`,
          publicId: `qr_user_${userId}_${Math.floor(Date.now() / 1000)}`,
        });
        qrImageUrl = uploaded.url;
      }

      await dbQuery(
        `INSERT INTO customers (telegram_user_id, telegram_username, full_name, qr_image_url, bank_note, last_seen_at)
         VALUES ($1, $2, $3, $4, $5, NOW())
         ON CONFLICT (telegram_user_id) DO UPDATE SET
           telegram_username = COALESCE(EXCLUDED.telegram_username, customers.telegram_username),
           full_name = COALESCE(EXCLUDED.full_name, customers.full_name),
           qr_image_url = COALESCE(EXCLUDED.qr_image_url, customers.qr_image_url),
           bank_note = COALESCE(EXCLUDED.bank_note, customers.bank_note),
           last_seen_at = NOW()`,
        [userId, username, fullName, qrImageUrl, bankNote]
      );

      const cur = await dbQuery<{ qr_image_url: string | null; bank_note: string | null }>(
        "SELECT qr_image_url, bank_note FROM customers WHERE telegram_user_id = $1",
        [userId]
      );

      return NextResponse.json({
        success: true,
        qrImageUrl: cur?.rows[0]?.qr_image_url ?? qrImageUrl,
        bankNote: cur?.rows[0]?.bank_note ?? bankNote ?? "",
      });
    }

    // 2. Web User mode
    const webUser = getWebSessionUser(req);
    if (!webUser) {
      return NextResponse.json(
        { success: false, message: "Vui lòng đăng nhập để lưu mã QR nhận tiền" },
        { status: 401 }
      );
    }

    await ensureWebUserSchema();
    let qrImageUrl: string | null = null;
    if (file instanceof File && file.size > 0) {
      if (file.size > 5 * 1024 * 1024) {
        return NextResponse.json(
          { success: false, message: "Ảnh mã QR tối đa 5MB" },
          { status: 400 }
        );
      }
      const uploaded = await uploadImageToCloudinary({
        file,
        folder: `${BASE_FOLDER}/user-qr`,
        publicId: `qr_web_${webUser.id}_${Math.floor(Date.now() / 1000)}`,
      });
      qrImageUrl = uploaded.url;
    }

    await dbQuery(
      `UPDATE web_users
       SET qr_image_url = COALESCE($2, qr_image_url),
           bank_note = COALESCE($3, bank_note)
       WHERE id = $1`,
      [webUser.id, qrImageUrl, bankNote]
    );

    const cur = await dbQuery<{ qr_image_url: string | null; bank_note: string | null }>(
      "SELECT qr_image_url, bank_note FROM web_users WHERE id = $1",
      [webUser.id]
    );

    return NextResponse.json({
      success: true,
      qrImageUrl: cur?.rows[0]?.qr_image_url ?? qrImageUrl,
      bankNote: cur?.rows[0]?.bank_note ?? bankNote ?? "",
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Không thể tải mã QR lên";
    return NextResponse.json({ success: false, message }, { status: 500 });
  }
}
