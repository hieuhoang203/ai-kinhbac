import { NextRequest, NextResponse } from "next/server";
import * as XLSX from "xlsx";
import { isAdminRequest } from "@/lib/admin-auth";
import { dbQuery } from "@/lib/db";
import {
  computeWarrantyMetrics,
  getSheetMonthLabel,
  toExcelSheetName,
} from "@/lib/warranty";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  if (!isAdminRequest(req)) {
    return NextResponse.json(
      { success: false, message: "Bạn không có quyền xuất file Excel" },
      { status: 401 }
    );
  }

  try {
    const res = await dbQuery<{
      order_code: string;
      source_order_code: string | null;
      customer_name: string | null;
      telegram_username: string | null;
      telegram_user_id: string | null;
      product_name: string;
      quantity: number;
      total_amount: string;
      warranty_days: number | null;
      warranty_status: string | null;
      warranty_note: string | null;
      sheet_month: string | null;
      payment_status: string;
      fulfillment_status: string;
      created_at: Date;
      paid_at: Date | null;
    }>(
      `SELECT order_code, source_order_code, customer_name, telegram_username,
              telegram_user_id, product_name, quantity, total_amount,
              warranty_days, warranty_status, warranty_note, sheet_month,
              payment_status, fulfillment_status, created_at, paid_at
       FROM orders
       ORDER BY created_at DESC`
    );

    const grouped = new Map<string, Array<Record<string, unknown>>>();

    for (const row of res?.rows ?? []) {
      const purchaseDate = row.paid_at || row.created_at;
      const monthLabel = row.sheet_month || getSheetMonthLabel(purchaseDate);
      const warranty = computeWarrantyMetrics({
        totalAmount: Number(row.total_amount),
        warrantyDays: row.warranty_days ?? 30,
        purchaseDate,
        warrantyStatus: row.warranty_status,
      });

      const list = grouped.get(monthLabel) ?? [];
      list.push({
        "Tên khách": row.customer_name || row.telegram_username || "Khách hàng",
        "Mã đơn hàng": row.source_order_code || row.order_code,
        "Tele ID": row.telegram_user_id ? String(row.telegram_user_id) : "",
        "Username Tele": row.telegram_username ? `@${row.telegram_username}` : "",
        "Sản phẩm": `${row.quantity}x ${row.product_name}`,
        "Thời gian mua": new Date(purchaseDate).toLocaleString("vi-VN", {
          timeZone: "Asia/Ho_Chi_Minh",
        }),
        "Giá sản phẩm": Number(row.total_amount),
        "BH còn lại (ngày)": warranty.remainingDays,
        "Giá bảo hành": warranty.pricePerRemainingDay,
      });
      grouped.set(monthLabel, list);
    }

    const workbook = XLSX.utils.book_new();
    if (grouped.size === 0) {
      const currentMonth = getSheetMonthLabel(new Date());
      const emptySheet = XLSX.utils.json_to_sheet([
        {
          "Tên khách": "",
          "Mã đơn hàng": "",
          "Username Telegram": "",
          "Thời gian mua hàng": "",
          "Giá sản phẩm (VNĐ)": 0,
          "BH còn lại (ngày)": 0,
          "Giá trị hoàn BH (VNĐ)": 0,
          "Giá / ngày BH còn lại (VNĐ)": 0,
        },
      ]);
      XLSX.utils.book_append_sheet(workbook, emptySheet, toExcelSheetName(currentMonth));
    } else {
      for (const [monthLabel, rows] of grouped.entries()) {
        const ws = XLSX.utils.json_to_sheet(rows);
        XLSX.utils.book_append_sheet(workbook, ws, toExcelSheetName(monthLabel));
      }
    }

    const buffer = XLSX.write(workbook, { type: "buffer", bookType: "xlsx" }) as Buffer;

    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": 'attachment; filename="AI_KinhBAC_BaoHanh_TheoThang.xlsx"',
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Lỗi xuất Excel";
    return NextResponse.json({ success: false, message }, { status: 500 });
  }
}
