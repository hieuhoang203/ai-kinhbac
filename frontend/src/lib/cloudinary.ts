import crypto from "crypto";

const CLOUD_NAME = (process.env.CLOUDINARY_CLOUD_NAME || "").trim();
const API_KEY = (process.env.CLOUDINARY_API_KEY || "").trim();
const API_SECRET = (process.env.CLOUDINARY_API_SECRET || "").trim();

export async function uploadImageToCloudinary(input: {
  file: File;
  folder: string;
  publicId?: string;
}): Promise<{ url: string; publicId: string }> {
  if (!CLOUD_NAME || !API_KEY || !API_SECRET) {
    throw new Error("Thiếu cấu hình CLOUDINARY trong biến môi trường");
  }

  const timestamp = Math.floor(Date.now() / 1000);
  const paramsToSign: Record<string, string | number> = {
    folder: input.folder,
    timestamp,
  };
  if (input.publicId) {
    paramsToSign.public_id = input.publicId;
  }

  const signString =
    Object.keys(paramsToSign)
      .sort()
      .map((k) => `${k}=${paramsToSign[k]}`)
      .join("&") + API_SECRET;

  const signature = crypto.createHash("sha1").update(signString).digest("hex");

  const uploadForm = new FormData();
  uploadForm.append("file", input.file);
  uploadForm.append("api_key", API_KEY);
  uploadForm.append("timestamp", String(timestamp));
  uploadForm.append("folder", input.folder);
  if (input.publicId) {
    uploadForm.append("public_id", input.publicId);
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
    throw new Error(cloudJson?.error?.message || `Cloudinary HTTP ${cloudRes.status}`);
  }

  const optimizedUrl = cloudJson.secure_url.replace(
    "/image/upload/",
    "/image/upload/f_auto,q_auto/"
  );

  return {
    url: optimizedUrl,
    publicId: cloudJson.public_id || "",
  };
}
