export function parseWarrantyDays(
  warrantyPolicy?: string | null,
  durationType?: string | null
): number {
  const candidates = [warrantyPolicy, durationType]
    .filter(Boolean)
    .map((s) => String(s).toLowerCase().trim());

  for (const raw of candidates) {
    if (raw.includes("12m") || raw.includes("month_12") || raw.includes("1y") || raw.includes("year_1")) {
      return 365;
    }
    if (raw.includes("6m") || raw.includes("month_6")) {
      return 180;
    }
    if (raw.includes("3m") || raw.includes("month_3")) {
      return 90;
    }
    if (raw.includes("1m") || raw.includes("month_1")) {
      return 30;
    }
    const dayMatch = raw.match(/(\d+)\s*d/);
    if (dayMatch) {
      return Math.max(1, Number(dayMatch[1]));
    }
    const monthMatch = raw.match(/(\d+)\s*m/);
    if (monthMatch) {
      return Math.max(1, Number(monthMatch[1]) * 30);
    }
  }
  return 30;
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

export interface WarrantyMetrics {
  warrantyDays: number;
  daysUsed: number;
  remainingDays: number;
  dailyPrice: number;
  warrantyRefundValue: number;
  pricePerRemainingDay: number;
  effectiveWarrantyStatus: "ACTIVE" | "CLAIMED" | "EXPIRED";
}

export function computeWarrantyMetrics(input: {
  totalAmount: number;
  warrantyDays: number;
  purchaseDate: Date | string;
  warrantyStatus?: string | null;
}): WarrantyMetrics {
  const totalAmount = Math.max(0, Number(input.totalAmount || 0));
  const warrantyDays = Math.max(1, Number(input.warrantyDays || 30));
  const start =
    typeof input.purchaseDate === "string"
      ? new Date(input.purchaseDate).getTime()
      : input.purchaseDate.getTime();
  const elapsedMs = Math.max(0, Date.now() - start);
  const daysUsed = Math.floor(elapsedMs / 86_400_000);
  const remainingDays = Math.max(0, warrantyDays - daysUsed);

  const dailyPrice = Math.round(totalAmount / warrantyDays);
  // Pro-rated value for unused warranty days
  const warrantyRefundValue =
    remainingDays > 0 ? Math.round((totalAmount / warrantyDays) * remainingDays) : 0;
  // Literal ratio: product price / remaining warranty days
  const pricePerRemainingDay =
    remainingDays > 0 ? Math.round(totalAmount / remainingDays) : 0;

  let effectiveWarrantyStatus: "ACTIVE" | "CLAIMED" | "EXPIRED" = "ACTIVE";
  if (input.warrantyStatus === "CLAIMED") {
    effectiveWarrantyStatus = "CLAIMED";
  } else if (remainingDays === 0) {
    effectiveWarrantyStatus = "EXPIRED";
  }

  return {
    warrantyDays,
    daysUsed,
    remainingDays,
    dailyPrice,
    warrantyRefundValue,
    pricePerRemainingDay,
    effectiveWarrantyStatus,
  };
}
