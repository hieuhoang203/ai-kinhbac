/**
 * Universal Delivery Normalizer — AI Kinh Bắc
 *
 * Chuyển đổi mọi kiểu response trả về từ nhiều nguồn cung cấp khác nhau
 * (ALTIVOX, CAT_AI, YUMIKO_SHOP, MATRIX_DIGITAL, hoặc cấu trúc mới)
 * về một format chuẩn, thống nhất của AI Kinh Bắc để:
 *  - Luôn hiển thị đầy đủ Username / Password / 2FA / Email / Code / Ghi chú
 *  - Không bao giờ mất dữ liệu tài khoản khi nhà cung cấp đổi tên trường
 *  - Lọc sạch cảnh báo nội bộ của nhà cung cấp mà không làm mất dòng tài khoản thật
 */

const INTERNAL_WARNING_PATTERNS = [
  /s[oô]\s*d[ưu]\s*k[ếe]\t?n[oô]i\s*b[ăa]ng\s*0[^.]*(?:n[ạa]p\s*ti[ềe]n\s+v[àa]o\s*bot\s*ngu[ồo]n\s*PRO\s*tr[ưu]ớc\s*khi\s*đ[ặa]t\s*h[àa]ng)?/gi,
  /vui\s*l[òo]ng\s*n[ạa]p\s*ti[ềe]n\s+v[àa]o\s*bot\s*ngu[ồo]n\s*PRO\s*tr[ưu]ớc\s*khi\s*đ[ặa]t\s*h[àa]ng/gi,
  /n[ạa]p\s*ti[ềe]n\s+v[àa]o\s*bot\s*ngu[ồo]n/gi,
  /top\s*up\s*(?:your\s+)?(?:source\s+)?(?:wallet|balance)/gi,
  /wallet\s+balance\s+is\s+0/gi,
  /v[ìi]\s+(?:s[ốo]|s[ốố])\s*d[ưu]\s*k[ếe]\t?n[oô]i/gi,
];

const METADATA_IGNORE_KEYS = new Set([
  "success",
  "ok",
  "status",
  "code",
  "lang",
  "currency",
  "balance",
  "amount",
  "price",
  "totalprice",
  "total_price",
  "unitprice",
  "unit_price",
  "quantity",
  "bonusquantity",
  "finalquantity",
  "ordercode",
  "order_code",
  "clientordercode",
  "client_order_code",
  "productid",
  "product_id",
  "productname",
  "product_name",
  "producttype",
  "product_type",
  "refunded",
  "autocompleted",
  "createdat",
  "created_at",
  "updatedat",
  "updated_at",
  "paidat",
  "paid_at",
  "deliveredat",
  "delivered_at",
  "id",
  "connectionid",
  "payment",
  "requestid",
  "fulfillmentstatus",
  "fulfillment_status",
  "slotmonths",
  "discountamount",
  "discountpercent",
  "originalamount",
]);

export function sanitizeSupplierText(raw: string): string {
  let cleaned = raw;
  for (const rx of INTERNAL_WARNING_PATTERNS) {
    cleaned = cleaned.replace(rx, "");
  }
  return cleaned
    .replace(/\(\s*\)/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function asNonEmptyString(val: unknown): string | null {
  if (typeof val === "string") {
    const t = val.trim();
    return t.length > 0 ? t : null;
  }
  if (typeof val === "number" && Number.isFinite(val)) {
    return String(val);
  }
  return null;
}

/**
 * Formats a single structured account object (from any supplier) into AI Kinh Bắc format.
 */
function formatAccountObject(obj: Record<string, unknown>, index?: number, total?: number): string {
  const get = (...keys: string[]): string | null => {
    for (const k of keys) {
      if (k in obj) {
        const v = asNonEmptyString(obj[k]);
        if (v) return v;
      }
      // Case-insensitive fallback
      const lower = k.toLowerCase();
      for (const [ek, ev] of Object.entries(obj)) {
        if (ek.toLowerCase() === lower) {
          const v = asNonEmptyString(ev);
          if (v) return v;
        }
      }
    }
    return null;
  };

  const user = get("user", "username", "email", "mail", "account", "login", "tk", "tai_khoan");
  const password = get("password", "pass", "pwd", "mk", "mat_khau");
  const twoFa = get("2fa", "twoFactor", "two_factor", "totp", "otp", "secret2fa", "fa2", "secret");
  const verifyEmail = get("verifyEmail", "verify_email", "recoveryEmail", "recovery_email", "mail_khoi_phuc");
  const redeemCode = get("redeemCode", "redeem_code", "cdk", "coupon", "voucher", "license", "licenseKey", "key", "token");
  const link = get("link", "url", "inviteUrl", "invite_url", "joinLink", "join_link", "redeemUrl");
  const expiry = get("expiryText", "expiry_text", "expiry", "expireAt", "expires_at", "expired_at", "duration");
  const other = get("otherInfo", "other_info", "note", "notes", "extra", "info", "guide", "instruction", "description");

  const lines: string[] = [];
  if (total && total > 1 && index !== undefined) {
    lines.push(`--- Tài khoản #${index + 1} ---`);
  }
  if (user) lines.push(`Username: ${user}`);
  if (password) lines.push(`Password: ${password}`);
  if (twoFa) lines.push(`2FA: ${twoFa}`);
  if (verifyEmail) lines.push(`Email xác minh: ${verifyEmail}`);
  if (redeemCode) lines.push(`Mã kích hoạt: ${redeemCode}`);
  if (link) lines.push(`Link: ${link}`);
  if (expiry) lines.push(`Hạn sử dụng: ${expiry}`);
  if (other) lines.push(`Thông tin khác: ${other}`);

  // If the object had credential-like keys we didn't explicitly map above, preserve them too!
  if (lines.length === 0 || (total && total > 1 && lines.length === 1)) {
    const rawStr = get("deliveredText", "delivered_text", "content", "text", "value", "raw", "data");
    if (rawStr) {
      lines.push(formatPlainAccountLine(rawStr));
    } else {
      for (const [k, v] of Object.entries(obj)) {
        if (METADATA_IGNORE_KEYS.has(k.toLowerCase())) continue;
        const sv = asNonEmptyString(v);
        if (sv) lines.push(`${k}: ${sv}`);
      }
    }
  }

  return lines.join("\n").trim();
}

/**
 * Normalizes a single string account line (e.g. "user@mail.com|pass|2fa" or "user@mail.com:pass")
 * into AI Kinh Bắc's labeled format while preserving non-credential instructions verbatim.
 */
function formatPlainAccountLine(line: string): string {
  const trimmed = line.trim();
  if (!trimmed) return "";

  // Pipe-separated credential: email|pass|2fa|extra (skip URLs)
  if (trimmed.includes("|") && !/^https?:\/\//i.test(trimmed)) {
    const parts = trimmed
      .split("|")
      .map((p) => p.trim())
      .filter(Boolean);
    if (parts.length >= 2 && !parts[0].includes(" ") && parts[0].length <= 120) {
      const out = [`Username: ${parts[0]}`, `Password: ${parts[1]}`];
      if (parts[2]) out.push(`2FA: ${parts[2]}`);
      if (parts.length > 3) out.push(`Thông tin khác: ${parts.slice(3).join(" | ")}`);
      return out.join("\n");
    }
  }

  // Colon-separated credential: user@domain.com:pass (avoid URLs and already-labeled lines like "Username: foo")
  if (
    trimmed.includes(":") &&
    !/^https?:\/\//i.test(trimmed) &&
    !/^(username|user|email|mail|password|pass|2fa|otp|link|mã|hạn|thông tin|ghi chú|trạng thái|tài khoản)\s*:/i.test(
      trimmed
    )
  ) {
    const idx = trimmed.indexOf(":");
    const left = trimmed.slice(0, idx).trim();
    const right = trimmed.slice(idx + 1).trim();
    if (
      left &&
      right &&
      !left.includes(" ") &&
      !right.includes(" ") &&
      (left.includes("@") || /^[a-zA-Z0-9._-]{3,64}$/.test(left))
    ) {
      return `Username: ${left}\nPassword: ${right}`;
    }
  }

  return trimmed;
}

function formatTextBlock(rawText: string): string {
  const sanitized = sanitizeSupplierText(rawText);
  if (!sanitized) return "";

  const lines = sanitized.split(/\r?\n/);
  const formatted = lines.map((l) => formatPlainAccountLine(l));
  return formatted.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

function formatAccountArray(arr: unknown[]): string {
  const blocks: string[] = [];
  for (let i = 0; i < arr.length; i++) {
    const item = arr[i];
    if (typeof item === "string") {
      const f = formatTextBlock(item);
      if (f) {
        blocks.push(arr.length > 1 ? `--- Tài khoản #${i + 1} ---\n${f}` : f);
      }
    } else if (item && typeof item === "object" && !Array.isArray(item)) {
      const f = formatAccountObject(item as Record<string, unknown>, i, arr.length);
      if (f) blocks.push(f);
    }
  }
  return blocks.join("\n\n").trim();
}

/**
 * Recursively extracts & normalizes delivery credentials from ANY supplier API response
 * into AI Kinh Bắc's standardized format.
 */
export function normalizeSupplierDelivery(
  payload: unknown,
  fallbackCustomerInput?: string
): string | undefined {
  if (!payload) return undefined;

  if (typeof payload === "string") {
    const t = formatTextBlock(payload);
    return t || undefined;
  }

  if (Array.isArray(payload)) {
    const t = formatAccountArray(payload);
    return t || undefined;
  }

  if (typeof payload !== "object") return undefined;
  const root = payload as Record<string, unknown>;

  // Gather candidate containers: root + nested data / order / delivery / result
  const containers: Record<string, unknown>[] = [root];
  for (const nestedKey of ["delivery", "data", "order", "result"]) {
    const sub = root[nestedKey];
    if (sub && typeof sub === "object" && !Array.isArray(sub)) {
      containers.push(sub as Record<string, unknown>);
      // One level deeper (e.g. data.delivery, data.order)
      const subObj = sub as Record<string, unknown>;
      for (const deepKey of ["delivery", "order", "data"]) {
        const deep = subObj[deepKey];
        if (deep && typeof deep === "object" && !Array.isArray(deep)) {
          containers.push(deep as Record<string, unknown>);
        }
      }
    }
  }

  // 1. Check explicit text delivery fields first (e.g. Altivox deliveredText)
  const textKeys = [
    "deliveredText",
    "delivered_text",
    "deliveryText",
    "delivery_text",
    "accountText",
    "account_text",
    "credentialsText",
    "content",
    "deliveredContent",
    "delivered_content",
  ];
  for (const c of containers) {
    for (const k of textKeys) {
      const v = c[k];
      if (typeof v === "string" && v.trim()) {
        const formatted = formatTextBlock(v);
        if (formatted) return formatted;
      }
    }
  }

  // 2. Check structured array fields (Yumiko delivery.accounts, CatAI data.accounts, Matrix items, Altivox accounts/items/keys)
  const arrayKeys = [
    "accounts",
    "items",
    "credentials",
    "deliveredItems",
    "delivered_items",
    "keys",
    "codes",
    "licenses",
    "lines",
    "stocks",
  ];
  for (const c of containers) {
    for (const k of arrayKeys) {
      const v = c[k];
      if (Array.isArray(v) && v.length > 0) {
        const formatted = formatAccountArray(v);
        if (formatted) return formatted;
      }
    }
  }

  // 3. Check single structured account object (e.g. data.account, root.credential)
  const objKeys = ["account", "credential", "item", "license", "redeem"];
  for (const c of containers) {
    for (const k of objKeys) {
      const v = c[k];
      if (typeof v === "string" && v.trim()) {
        const formatted = formatTextBlock(v);
        if (formatted) return formatted;
      }
      if (v && typeof v === "object" && !Array.isArray(v)) {
        const formatted = formatAccountObject(v as Record<string, unknown>);
        if (formatted) return formatted;
      }
    }
  }

  // 4. Check if any container itself directly holds username/password/redeemCode/link fields
  for (const c of containers) {
    if (
      "username" in c ||
      "user" in c ||
      "password" in c ||
      "pass" in c ||
      "redeemCode" in c ||
      "redeem_code" in c ||
      "cdk" in c ||
      "licenseKey" in c ||
      "inviteUrl" in c ||
      "joinLink" in c
    ) {
      const formatted = formatAccountObject(c);
      if (formatted) return formatted;
    }
  }

  // 5. Upgrade / slot order with customerEmail + fulfillmentStatus (no account credentials generated)
  for (const c of containers) {
    const custEmail = asNonEmptyString(c.customerEmail) || asNonEmptyString(c.customer_email);
    const fStatus = asNonEmptyString(c.fulfillmentStatus) || asNonEmptyString(c.fulfillment_status);
    if (custEmail || fStatus) {
      const parts: string[] = [];
      if (custEmail || fallbackCustomerInput) {
        parts.push(`Tài khoản/Email đăng ký: ${custEmail || fallbackCustomerInput}`);
      }
      if (fStatus === "invited") {
        parts.push("Trạng thái: Đã gửi lời mời nâng cấp (vui lòng kiểm tra email để chấp nhận).");
      } else if (fStatus === "waiting_seller" || fStatus === "processing" || fStatus === "pending") {
        parts.push("Trạng thái: Đã thanh toán thành công, hệ thống đang nâng cấp tài khoản cho bạn.");
      } else if (fStatus) {
        parts.push(`Trạng thái bàn giao: ${fStatus}`);
      }
      if (parts.length > 0) return parts.join("\n");
    }
  }

  // 6. Fallback: if supplier returned a helpful message alongside success (and not generic "OK")
  for (const c of containers) {
    const msg = asNonEmptyString(c.message) || asNonEmptyString(c.detail);
    if (msg && !/^(ok|success|created|thành công|đặt hàng thành công)$/i.test(msg)) {
      const cleaned = sanitizeSupplierText(msg);
      if (cleaned) return cleaned;
    }
  }

  return undefined;
}
