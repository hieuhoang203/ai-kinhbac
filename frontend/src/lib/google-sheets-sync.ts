export interface GoogleSheetOrderPayload {
  sheetMonth: string;
  customerName: string;
  orderCode: string;
  sourceOrderCode?: string;
  telegramUsername?: string;
  telegramUserId?: number | string;
  productName: string;
  purchaseDate: string;
  totalAmount: number;
  warrantyDays: number;
  warrantyStatus?: string;
  note?: string;
}

export async function appendOrderToGoogleSheet(
  payload: GoogleSheetOrderPayload
): Promise<boolean> {
  const webhookUrl = (process.env.GOOGLE_SHEETS_WEBHOOK_URL || "").trim();
  if (!webhookUrl) return false;

  try {
    const res = await fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      redirect: "follow",
      cache: "no-store",
    });
    return res.ok;
  } catch (err) {
    console.warn("Google Sheets sync warning:", err instanceof Error ? err.message : err);
    return false;
  }
}
