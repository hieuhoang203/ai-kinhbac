/**
 * AI Kinh Bắc — Google Apps Script Web App (9 cột tinh gọn — lưu đủ Tele ID & Username Tele)
 * Tự động tạo Sheet theo tháng ("Tháng 12/2026", "Tháng 1/2027", ...)
 * và ghi đơn hàng kèm công thức tự động tính ngày BH còn lại + Giá bảo hành.
 */

const HEADERS = [
  "Tên khách",
  "Mã đơn hàng",
  "Tele ID",
  "Username Tele",
  "Sản phẩm",
  "Thời gian mua",
  "Giá sản phẩm",
  "BH còn lại (ngày)",
  "Giá bảo hành",
];

const COL_WIDTHS = [180, 190, 140, 170, 260, 170, 155, 155, 155];

function getOrCreateMonthSheet(ss, sheetName) {
  let sheet = ss.getSheetByName(sheetName);
  if (!sheet) {
    sheet = ss.insertSheet(sheetName);
    const headerRange = sheet.getRange(1, 1, 1, HEADERS.length);
    headerRange.setValues([HEADERS]);
    headerRange
      .setFontWeight("bold")
      .setFontSize(11)
      .setHorizontalAlignment("center")
      .setVerticalAlignment("middle")
      .setBackground("#10B981")
      .setFontColor("#FFFFFF")
      .setWrap(true);
    sheet.setRowHeight(1, 42);
    sheet.setFrozenRows(1);
    for (let i = 0; i < COL_WIDTHS.length; i++) {
      sheet.setColumnWidth(i + 1, COL_WIDTHS[i]);
    }
  }
  return sheet;
}

function doPost(e) {
  try {
    const data = JSON.parse(e.postData.contents);
    const ss = SpreadsheetApp.getActiveSpreadsheet();

    const now = data.purchaseDate ? new Date(data.purchaseDate) : new Date();
    const vnMonth = Utilities.formatDate(now, "Asia/Ho_Chi_Minh", "M");
    const vnYear = Utilities.formatDate(now, "Asia/Ho_Chi_Minh", "yyyy");
    const sheetName = data.sheetMonth || ("Tháng " + vnMonth + "/" + vnYear);

    const sheet = getOrCreateMonthSheet(ss, sheetName);
    const nextRow = sheet.getLastRow() + 1;
    const warrantyDays = Number(data.warrantyDays || 30);

    // H: Số ngày BH còn lại (F = Thời gian mua)
    const remainingFormula = "=MAX(0, " + warrantyDays + " - INT(NOW() - F" + nextRow + "))";
    // I: Giá bảo hành = Giá sản phẩm (G) / Số ngày BH còn lại (H)
    const warrantyPriceFormula = "=IF(H" + nextRow + ">0, ROUND(G" + nextRow + " / H" + nextRow + ", 0), 0)";

    const rowValues = [
      data.customerName || "Khách hàng",
      data.sourceOrderCode || data.orderCode || "",
      data.telegramUserId ? String(data.telegramUserId) : "",
      data.telegramUsername ? "@" + data.telegramUsername : "",
      data.productName || "",
      now,
      Number(data.totalAmount || 0),
      remainingFormula,
      warrantyPriceFormula,
    ];

    sheet.getRange(nextRow, 1, 1, rowValues.length).setValues([rowValues]);
    sheet.getRange(nextRow, 3).setNumberFormat("@"); // Giữ nguyên Tele ID dạng text không bị rút gọn E+
    sheet.getRange(nextRow, 6).setNumberFormat("dd/MM/yyyy HH:mm");
    sheet.getRange(nextRow, 7).setNumberFormat("#,##0");
    sheet.getRange(nextRow, 9).setNumberFormat("#,##0");

    return ContentService.createTextOutput(
      JSON.stringify({ success: true, sheet: sheetName, row: nextRow })
    ).setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(
      JSON.stringify({ success: false, message: String(err) })
    ).setMimeType(ContentService.MimeType.JSON);
  }
}
