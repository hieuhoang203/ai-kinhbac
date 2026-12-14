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

const PAYMENT_LABELS: Record<string, string> = {
  PAID: "Đã thanh toán",
  PENDING: "Chờ thanh toán",
  CANCELLED: "Đã hủy",
  EXPIRED: "Hết hạn TT",
};

const FULFILLMENT_LABELS: Record<string, string> = {
  FULFILLED: "Đã giao hàng",
  PROCESSING: "Đang xử lý",
  FAILED: "Lỗi nguồn",
  PENDING: "Chưa giao",
};

const WARRANTY_LABELS: Record<"NONE" | "ACTIVE" | "CLAIMED" | "EXPIRED", string> = {
  NONE: "Không bảo hành",
  ACTIVE: "Đang bảo hành",
  CLAIMED: "Đã bảo hành",
  EXPIRED: "Hết hạn BH",
};

export async function GET(req: NextRequest) {
  if (!isAdminRequest(req)) {
    return NextResponse.json(
      { success: false, message: "Bạn không có quyền xuất file Excel" },
      { status: 401 }
    );
  }

  try {
    // Lọc theo trạng thái đang chọn trên Admin (cùng logic lọc với giao diện):
    // khớp payment_status, fulfillment_status hoặc trạng thái bảo hành thực tế.
    const statusFilter = (req.nextUrl.searchParams.get("status") || "ALL").trim().toUpperCase();

    const res = await dbQuery<{
      order_code: string;
      source_order_code: string | null;
      customer_name: string | null;
      telegram_username: string | null;
      telegram_user_id: string | null;
      product_name: string;
      quantity: number;
      total_amount: string;
      warranty_policy: string | null;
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
              warranty_policy, warranty_days, warranty_status, warranty_note, sheet_month,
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
        warrantyDays: row.warranty_days,
        purchaseDate,
        warrantyStatus: row.warranty_status,
        productName: row.product_name,
        warrantyPolicy: row.warranty_policy,
      });

      if (
        statusFilter !== "ALL" &&
        row.payment_status !== statusFilter &&
        row.fulfillment_status !== statusFilter &&
        warranty.effectiveWarrantyStatus !== statusFilter
      ) {
        continue;
      }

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
        "BH còn lại": warranty.remainingDisplay,
        "Giá bảo hành": warranty.hasWarranty ? warranty.pricePerRemainingDay : 0,
        "Thanh toán": PAYMENT_LABELS[row.payment_status] ?? row.payment_status,
        "Giao hàng": FULFILLMENT_LABELS[row.fulfillment_status] ?? row.fulfillment_status,
        "Bảo hành": WARRANTY_LABELS[warranty.effectiveWarrantyStatus],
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
          "Tele ID": "",
          "Username Tele": "",
          "Sản phẩm": "",
          "Thời gian mua": "",
          "Giá sản phẩm": 0,
          "BH còn lại (ngày)": 0,
          "Giá bảo hành": 0,
          "Thanh toán": "",
          "Giao hàng": "",
          "Bảo hành": "",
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

    const fileName =
      statusFilter === "ALL"
        ? "AI_KinhBAC_BaoHanh_TheoThang.xlsx"
        : `AI_KinhBAC_BaoHanh_${statusFilter.replace(/[^A-Z_]/g, "")}.xlsx`;

    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${fileName}"`,
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Lỗi xuất Excel";
    return NextResponse.json({ success: false, message }, { status: 500 });
  }
}
