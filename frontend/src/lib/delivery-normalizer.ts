/**
 * Trích xuất CHỈ phần thông tin tài khoản / mã kích hoạt / link bàn giao từ response nguồn,
 * bỏ các dòng rác/quảng cáo/header-footer/thông tin shop nguồn (Altivox),
 * KHÔNG ép đổi định dạng sang Username/Password để dùng được cho mọi loại sản phẩm.
 */

const INLINE_WARNING_PATTERNS = [
  /s[oô]\s*d[ưu]\s*k[ếe]\t?n[oô]i\s*b[ăa]ng\s*0[^.\n]*(?:n[ạa]p\s*ti[ềe]n\s+v[àa]o\s*bot\s*ngu[ồo]n\s*PRO\s*tr[ưu]ớc\s*khi\s*đ[ặa]t\s*h[àa]ng)?/gi,
  /vui\s*l[òo]ng\s*n[ạa]p\s*ti[ềe]n\s+v[àa]o\s*bot\s*ngu[ồo]n\s*PRO\s*tr[ưu]ớc\s*khi\s*đ[ặa]t\s*h[àa]ng/gi,
  /n[ạa]p\s*ti[ềe]n\s+v[àa]o\s*bot\s*ngu[ồo]n/gi,
  /top\s*up\s*(?:your\s+)?(?:source\s+)?(?:wallet|balance)/gi,
  /wallet\s+balance\s+is\s+0/gi,
  /v[ìi]\s+(?:s[ốo]|s[ốố])\s*d[ưu]\s*k[ếe]\t?n[oô]i/gi,
];

// Các dòng thừa/rác của shop nguồn (branding, lời chào, mã đơn nguồn, liên hệ nguồn...)
const NOISE_LINE_PATTERNS = [
  /^[-=_━─•*#]{3,}$/,
  /altivox|lehaipremium|lehaipreshopnoti|@arjso1612sp/i,
  /https?:\/\/t\.me\//i,
  /(?:li[eê]n\s*h[ệe]|h[ỗo]\s*tr[ợơ]|cskh|support|channel|nh[oó]m|group)\s*[:：]?\s*[@h]/i,
  /^(?:🎉|✅|✨|🔥|📌|🛒|📦)?\s*(?:đ[ặa]t\s*h[àa]ng\s*th[àa]nh\s*c[oô]ng|thanh\s*to[aá]n\s*th[àa]nh\s*c[oô]ng|giao\s*h[àa]ng\s*th[àa]nh\s*c[oô]ng|c[aả]m\s*[ơo]n|ch[uú]c\s*b[ạa]n)/i,
  /^(?:m[aã]\s*đ[ơo]n(?:\s*h[àa]ng|\s*ngu[ồo]n)?|order\s*code|s[aả]n\s*ph[ẩa]m|product|s[ốo]\s*l[ưu][ợơ]ng|quantity|t[ổo]ng\s*ti[ềe]n|s[ốo]\s*ti[ềe]n|th[àa]nh\s*ti[ềe]n|gi[aá]|th[ờo]i\s*gian)\s*[:：]/i,
];

export function extractAccountInfoOnly(raw: string): string {
  let cleaned = raw;
  for (const rx of INLINE_WARNING_PATTERNS) {
    cleaned = cleaned.replace(rx, "");
  }

  const keptLines = cleaned
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => {
      if (!line) return false;
      return !NOISE_LINE_PATTERNS.some((rx) => rx.test(line));
    });

  const result = keptLines.join("\n").trim();
  // Safety net: không bao giờ trả rỗng nếu toàn bộ bị lọc nhầm
  return result || cleaned.replace(/\n{3,}/g, "\n\n").trim() || raw.trim();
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

function stringifyArrayItems(arr: unknown[]): string {
  return arr
    .map((item) => {
      if (typeof item === "string") return extractAccountInfoOnly(item);
      if (item && typeof item === "object") {
        const vals = Object.values(item as Record<string, unknown>)
          .map(asNonEmptyString)
          .filter(Boolean);
        return vals.join(" | ");
      }
      return asNonEmptyString(item) || "";
    })
    .filter(Boolean)
    .join("\n")
    .trim();
}

/**
 * Lấy ra đúng phần thông tin tài khoản / mã / link bàn giao từ mọi cấu trúc response nguồn.
 */
export function normalizeSupplierDelivery(
  payload: unknown,
  fallbackCustomerInput?: string
): string | undefined {
  if (!payload) return undefined;
  if (typeof payload === "string") {
    const s = extractAccountInfoOnly(payload);
    return s || undefined;
  }
  if (Array.isArray(payload)) {
    const s = stringifyArrayItems(payload);
    return s || undefined;
  }
  if (typeof payload !== "object") return undefined;

  const root = payload as Record<string, unknown>;
  const containers: Record<string, unknown>[] = [root];
  for (const nestedKey of ["delivery", "data", "order", "result"]) {
    const sub = root[nestedKey];
    if (sub && typeof sub === "object" && !Array.isArray(sub)) {
      containers.push(sub as Record<string, unknown>);
      const subObj = sub as Record<string, unknown>;
      for (const deepKey of ["delivery", "order", "data"]) {
        const deep = subObj[deepKey];
        if (deep && typeof deep === "object" && !Array.isArray(deep)) {
          containers.push(deep as Record<string, unknown>);
        }
      }
    }
  }

  // 1. Trường text bàn giao (vd: Altivox `deliveredText`) -> lọc bỏ rác/wrapper, chỉ giữ phần tài khoản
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
        return extractAccountInfoOnly(v);
      }
    }
  }

  // 2. Trường mảng (accounts, items, keys, codes, credentials)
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
        const joined = stringifyArrayItems(v);
        if (joined) return joined;
      }
    }
  }

  // 3. Trường đơn lẻ
  const singleKeys = ["account", "credential", "item", "license", "redeem", "redeemCode", "key", "link"];
  for (const c of containers) {
    for (const k of singleKeys) {
      const v = c[k];
      if (typeof v === "string" && v.trim()) {
        return extractAccountInfoOnly(v);
      }
      if (v && typeof v === "object" && !Array.isArray(v)) {
        const joined = stringifyArrayItems([v]);
        if (joined) return joined;
      }
    }
  }

  // 4. Đơn nâng cấp / slot
  for (const c of containers) {
    const custEmail = asNonEmptyString(c.customerEmail) || asNonEmptyString(c.customer_email);
    const fStatus = asNonEmptyString(c.fulfillmentStatus) || asNonEmptyString(c.fulfillment_status);
    if (custEmail || fStatus) {
      const parts: string[] = [];
      if (custEmail || fallbackCustomerInput) {
        parts.push(custEmail || fallbackCustomerInput || "");
      }
      if (parts.length > 0) return parts.join("\n");
    }
  }

  return undefined;
}
