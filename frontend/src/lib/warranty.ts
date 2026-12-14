export type WarrantyUnit = "NONE" | "H" | "D" | "W" | "M" | "Y";

export interface ParsedWarrantySpec {
  hasWarranty: boolean;
  unit: WarrantyUnit;
  /** Numeric value in `unit` (e.g. 24 for 24H, 7 for 7D, 2 for 2W, 1 for 1M, 1 for 1Y, 0 for NONE) */
  value: number;
  /** Exact total duration in hours */
  totalHours: number;
  /** Total days (0 when no warranty; >= 1 for any warranted item including hourly ones) */
  warrantyDays: number;
  /** Clean Vietnamese label, e.g. "Không bảo hành", "24 giờ", "7 ngày", "1 tuần", "1 tháng", "1 năm" */
  label: string;
  /** Canonical policy code, e.g. "NW", "BH24H", "BH7D", "BH1W", "BH1M", "BH1Y" */
  code: string;
}

const NO_WARRANTY_SPEC: ParsedWarrantySpec = {
  hasWarranty: false,
  unit: "NONE",
  value: 0,
  totalHours: 0,
  warrantyDays: 0,
  label: "Không bảo hành",
  code: "NW",
};

// Matches standalone NW / KBH tokens or explicit no-warranty phrases
const NO_WARRANTY_PATTERNS: RegExp[] = [
  /(?:^|[\s(\[{\/\\\-_,|+.:])n\.?w\.?(?:$|[\s)\]}\/\\\-_,|+.:])/i,
  /(?:^|[\s(\[{\/\\\-_,|+.:])k\.?b\.?h\.?(?:$|[\s)\]}\/\\\-_,|+.:])/i,
  /kh[oô]ng\s*(?:b[aả]o\s*h[aà]nh|bh)/i,
  /\bko\s*(?:b[aả]o\s*h[aà]nh|bh)\b/i,
  /\bno\s*warranty\b/i,
  /(?:^|[\s(\[{\/\\\-_,|+.:])(?:bh|w)\s*[:\-]?\s*0\s*[hdwmy]?(?:$|[\s)\]}\/\\\-_,|+.:])/i,
];

// Explicit warranty tag: W or BH (or "bảo hành") + {value} + suffix (H/D/W/M/Y or Vietnamese unit)
const EXPLICIT_WARRANTY_TAG_REGEX =
  /(?:^|[\s(\[{\/\\\-_,|+.:])(?:bh|b[aả]o\s*h[aà]nh|bao\s*hanh|w)\s*[:\-]?\s*(\d+)\s*(h|gi[oờ]|gio|hr|hrs|hour|hours|d|ng[aà]y|ngay|day|days|w|tu[aầ]n|tuan|week|weeks|m|th[aá]ng|thang|th|month|months|y|n[aă]m|nam|year|years)(?:$|[\s)\]}\/\\\-_,|+.:])/i;

// Standalone duration token: {value} + suffix (H/D/W/M/Y or Vietnamese unit)
const STANDALONE_DURATION_REGEX =
  /(?:^|[\s(\[{\/\\\-_,|+.:])(\d+)\s*(h|gi[oờ]|gio|hr|hrs|hour|hours|d|ng[aà]y|ngay|day|days|w|tu[aầ]n|tuan|week|weeks|m|th[aá]ng|thang|th|month|months|y|n[aă]m|nam|year|years)(?:$|[\s)\]}\/\\\-_,|+.:])/i;

// Structured enum style: MONTH_1, MONTH_12, YEAR_1, DAY_7, WEEK_2, HOUR_24
const ENUM_DURATION_REGEX = /\b(hour|day|week|month|year)[_\-\s]?(\d+)\b/i;

function normalizeUnit(rawUnit: string): Exclude<WarrantyUnit, "NONE"> | null {
  const u = rawUnit.toLowerCase().trim();
  if (/^(h|gi[oờ]|gio|hr|hrs|hour|hours)$/.test(u)) return "H";
  if (/^(d|ng[aà]y|ngay|day|days)$/.test(u)) return "D";
  if (/^(w|tu[aầ]n|tuan|week|weeks)$/.test(u)) return "W";
  if (/^(m|th[aá]ng|thang|th|month|months)$/.test(u)) return "M";
  if (/^(y|n[aă]m|nam|year|years)$/.test(u)) return "Y";
  return null;
}

function buildSpec(value: number, unit: Exclude<WarrantyUnit, "NONE">): ParsedWarrantySpec {
  if (!Number.isFinite(value) || value <= 0) {
    return NO_WARRANTY_SPEC;
  }
  const n = Math.round(value);
  switch (unit) {
    case "H":
      return {
        hasWarranty: true,
        unit: "H",
        value: n,
        totalHours: n,
        warrantyDays: Math.max(1, Math.ceil(n / 24)),
        label: `${n} giờ`,
        code: `BH${n}H`,
      };
    case "D":
      return {
        hasWarranty: true,
        unit: "D",
        value: n,
        totalHours: n * 24,
        warrantyDays: n,
        label: `${n} ngày`,
        code: `BH${n}D`,
      };
    case "W":
      return {
        hasWarranty: true,
        unit: "W",
        value: n,
        totalHours: n * 7 * 24,
        warrantyDays: n * 7,
        label: `${n} tuần`,
        code: `BH${n}W`,
      };
    case "M": {
      const days = n === 12 ? 365 : n * 30;
      return {
        hasWarranty: true,
        unit: "M",
        value: n,
        totalHours: days * 24,
        warrantyDays: days,
        label: `${n} tháng`,
        code: `BH${n}M`,
      };
    }
    case "Y":
      return {
        hasWarranty: true,
        unit: "Y",
        value: n,
        totalHours: n * 365 * 24,
        warrantyDays: n * 365,
        label: `${n} năm`,
        code: `BH${n}Y`,
      };
  }
}

export function isNoWarrantyText(text?: string | null): boolean {
  if (!text) return false;
  const trimmed = String(text).trim();
  if (!trimmed) return false;
  return NO_WARRANTY_PATTERNS.some((re) => re.test(trimmed));
}

/**
 * Parses flexible warranty duration from productName, warrantyPolicy, durationType, or stored DB days.
 *
 * Priority:
 * 1. Explicit no-warranty markers (`NW`, `KBH`, "Không bảo hành", `BH0D`, `W0H`, ...) -> NONE (0)
 * 2. Explicit warranty prefix + value + suffix (`BH` or `W` + `{value}` + `H|D|W|M|Y`) in productName or warrantyPolicy
 * 3. Standalone duration in `warrantyPolicy` (e.g. `24h`, `7d`, `2w`, `1m`, `1y`, `MONTH_1`)
 * 4. Duration in `productName` or `durationType` (e.g. `1 Tháng`, `7 ngày`, `1 Năm`, `MONTH_3`)
 * 5. Stored DB `warrantyDays` (0 -> NONE, >0 -> D)
 * 6. Default fallback: 30 days (1 tháng)
 */
export function parseWarrantySpec(input: {
  productName?: string | null;
  warrantyPolicy?: string | null;
  durationType?: string | null;
  storedWarrantyDays?: number | null;
}): ParsedWarrantySpec {
  const productName = input.productName ? String(input.productName).trim() : "";
  const warrantyPolicy = input.warrantyPolicy ? String(input.warrantyPolicy).trim() : "";
  const durationType = input.durationType ? String(input.durationType).trim() : "";

  // 1. Explicit NW / KBH check (highest priority)
  if (isNoWarrantyText(productName) || isNoWarrantyText(warrantyPolicy)) {
    return NO_WARRANTY_SPEC;
  }

  // 2. Explicit BH / W + value + suffix (e.g. W7D, BH24H, W1W, BH1M, W1Y, BH 7 ngày)
  for (const candidate of [productName, warrantyPolicy]) {
    if (!candidate) continue;
    const m = candidate.match(EXPLICIT_WARRANTY_TAG_REGEX);
    if (m) {
      const unit = normalizeUnit(m[2]);
      if (unit) return buildSpec(Number(m[1]), unit);
    }
  }

  // 3. Standalone duration inside warrantyPolicy (e.g. "24h", "7d", "2w", "1m", "12m", "1y", "MONTH_1")
  if (warrantyPolicy) {
    const enumMatch = warrantyPolicy.match(ENUM_DURATION_REGEX);
    if (enumMatch) {
      const unit = normalizeUnit(enumMatch[1]);
      if (unit) return buildSpec(Number(enumMatch[2]), unit);
    }
    const durMatch = warrantyPolicy.match(STANDALONE_DURATION_REGEX);
    if (durMatch) {
      const unit = normalizeUnit(durMatch[2]);
      if (unit) return buildSpec(Number(durMatch[1]), unit);
    }
  }

  // 4. Fallback to duration mentioned in productName or durationType (e.g. "Capcut Pro 1Tháng", "MONTH_1")
  for (const candidate of [productName, durationType]) {
    if (!candidate) continue;
    const enumMatch = candidate.match(ENUM_DURATION_REGEX);
    if (enumMatch) {
      const unit = normalizeUnit(enumMatch[1]);
      if (unit) return buildSpec(Number(enumMatch[2]), unit);
    }
    const durMatch = candidate.match(STANDALONE_DURATION_REGEX);
    if (durMatch) {
      const unit = normalizeUnit(durMatch[2]);
      if (unit) return buildSpec(Number(durMatch[1]), unit);
    }
  }

  // 5. Explicit stored warrantyDays (0 means no warranty)
  if (input.storedWarrantyDays !== undefined && input.storedWarrantyDays !== null) {
    const stored = Number(input.storedWarrantyDays);
    if (Number.isFinite(stored)) {
      if (stored <= 0) return NO_WARRANTY_SPEC;
      return buildSpec(stored, "D");
    }
  }

  // 6. Default fallback
  return buildSpec(30, "D");
}

export function parseWarrantyDays(
  warrantyPolicy?: string | null,
  durationType?: string | null,
  productName?: string | null
): number {
  return parseWarrantySpec({ productName, warrantyPolicy, durationType }).warrantyDays;
}

/**
 * Returns Vietnamese month sheet label in Vietnam timezone, e.g. "Tháng 12/2026"
 */
export function getSheetMonthLabel(dateInput: Date | string = new Date()): string {
  const d = typeof dateInput === "string" ? new Date(dateInput) : dateInput;
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Ho_Chi_Minh",
    month: "numeric",
    year: "numeric",
  }).formatToParts(d);

  const month = parts.find((p) => p.type === "month")?.value ?? String(d.getMonth() + 1);
  const year = parts.find((p) => p.type === "year")?.value ?? String(d.getFullYear());
  return `Tháng ${month}/${year}`;
}

/**
 * Excel forbids / \ ? * [ ] in worksheet names (max 31 chars).
 */
export function toExcelSheetName(sheetMonth: string): string {
  return sheetMonth.replace(/[\\/?*[\]:]/g, "-").slice(0, 31);
}

export type EffectiveWarrantyStatus = "NONE" | "ACTIVE" | "CLAIMED" | "EXPIRED";

export interface WarrantyMetrics {
  hasWarranty: boolean;
  warrantyUnit: WarrantyUnit;
  warrantyValue: number;
  warrantyLabel: string;
  warrantyCode: string;
  warrantyTotalHours: number;
  hoursUsed: number;
  remainingHours: number;
  warrantyDays: number;
  daysUsed: number;
  remainingDays: number;
  remainingDisplay: string;
  usedDisplay: string;
  remainingPercent: number;
  unitLabel: "giờ" | "ngày";
  dailyPrice: number;
  warrantyRefundValue: number;
  pricePerRemainingDay: number;
  effectiveWarrantyStatus: EffectiveWarrantyStatus;
}

export function computeWarrantyMetrics(input: {
  totalAmount: number;
  warrantyDays?: number | null;
  purchaseDate: Date | string;
  warrantyStatus?: string | null;
  productName?: string | null;
  warrantyPolicy?: string | null;
  durationType?: string | null;
}): WarrantyMetrics {
  const totalAmount = Math.max(0, Number(input.totalAmount || 0));

  const spec = parseWarrantySpec({
    productName: input.productName,
    warrantyPolicy: input.warrantyPolicy,
    durationType: input.durationType,
    storedWarrantyDays: input.warrantyDays,
  });

  if (!spec.hasWarranty || input.warrantyStatus === "NONE") {
    return {
      hasWarranty: false,
      warrantyUnit: "NONE",
      warrantyValue: 0,
      warrantyLabel: "Không bảo hành",
      warrantyCode: "NW",
      warrantyTotalHours: 0,
      hoursUsed: 0,
      remainingHours: 0,
      warrantyDays: 0,
      daysUsed: 0,
      remainingDays: 0,
      remainingDisplay: "Không bảo hành",
      usedDisplay: "Không áp dụng bảo hành",
      remainingPercent: 0,
      unitLabel: "ngày",
      dailyPrice: 0,
      warrantyRefundValue: 0,
      pricePerRemainingDay: 0,
      effectiveWarrantyStatus: "NONE",
    };
  }

  const start =
    typeof input.purchaseDate === "string"
      ? new Date(input.purchaseDate).getTime()
      : input.purchaseDate.getTime();
  const elapsedMs = Math.max(0, Date.now() - start);

  const totalHours = Math.max(1, spec.totalHours);
  const hoursUsed = Math.floor(elapsedMs / 3_600_000);
  const remainingHours = Math.max(0, totalHours - hoursUsed);

  const warrantyDays = Math.max(1, spec.warrantyDays);
  const daysUsed = Math.floor(elapsedMs / 86_400_000);
  const remainingDays = Math.max(0, warrantyDays - daysUsed);

  if (spec.unit === "H") {
    const remainingPercent = Math.max(
      0,
      Math.min(100, Math.round((remainingHours / totalHours) * 100))
    );
    const hourlyPrice = Math.round(totalAmount / totalHours);
    const warrantyRefundValue =
      remainingHours > 0 ? Math.round((totalAmount / totalHours) * remainingHours) : 0;
    const pricePerRemainingHour =
      remainingHours > 0 ? Math.round(totalAmount / remainingHours) : 0;

    let effectiveWarrantyStatus: EffectiveWarrantyStatus = "ACTIVE";
    if (input.warrantyStatus === "CLAIMED") {
      effectiveWarrantyStatus = "CLAIMED";
    } else if (remainingHours === 0) {
      effectiveWarrantyStatus = "EXPIRED";
    }

    return {
      hasWarranty: true,
      warrantyUnit: "H",
      warrantyValue: spec.value,
      warrantyLabel: spec.label,
      warrantyCode: spec.code,
      warrantyTotalHours: totalHours,
      hoursUsed,
      remainingHours,
      warrantyDays,
      daysUsed,
      remainingDays: remainingHours > 0 ? Math.max(1, Math.ceil(remainingHours / 24)) : 0,
      remainingDisplay: `${remainingHours} / ${totalHours} giờ`,
      usedDisplay: `Đã dùng ${hoursUsed} giờ`,
      remainingPercent,
      unitLabel: "giờ",
      dailyPrice: hourlyPrice,
      warrantyRefundValue,
      pricePerRemainingDay: pricePerRemainingHour,
      effectiveWarrantyStatus,
    };
  }

  const remainingPercent = Math.max(
    0,
    Math.min(100, Math.round((remainingDays / warrantyDays) * 100))
  );
  const dailyPrice = Math.round(totalAmount / warrantyDays);
  const warrantyRefundValue =
    remainingDays > 0 ? Math.round((totalAmount / warrantyDays) * remainingDays) : 0;
  const pricePerRemainingDay =
    remainingDays > 0 ? Math.round(totalAmount / remainingDays) : 0;

  let effectiveWarrantyStatus: EffectiveWarrantyStatus = "ACTIVE";
  if (input.warrantyStatus === "CLAIMED") {
    effectiveWarrantyStatus = "CLAIMED";
  } else if (remainingDays === 0) {
    effectiveWarrantyStatus = "EXPIRED";
  }

  return {
    hasWarranty: true,
    warrantyUnit: spec.unit,
    warrantyValue: spec.value,
    warrantyLabel: spec.label,
    warrantyCode: spec.code,
    warrantyTotalHours: totalHours,
    hoursUsed,
    remainingHours,
    warrantyDays,
    daysUsed,
    remainingDays,
    remainingDisplay: `${remainingDays} / ${warrantyDays} ngày`,
    usedDisplay: `Đã dùng ${daysUsed} ngày`,
    remainingPercent,
    unitLabel: "ngày",
    dailyPrice,
    warrantyRefundValue,
    pricePerRemainingDay,
    effectiveWarrantyStatus,
  };
}
