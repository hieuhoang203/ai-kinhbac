export const VN_TIME_ZONE = "Asia/Ho_Chi_Minh";

export function formatVnd(amount: number): string {
  return new Intl.NumberFormat("vi-VN").format(amount) + "₫";
}

export function formatVnDateTime(input: Date | string | number): string {
  return new Date(input).toLocaleString("vi-VN", {
    timeZone: VN_TIME_ZONE,
  });
}

export function formatVnTime(input: Date | string | number): string {
  return new Date(input).toLocaleTimeString("vi-VN", {
    timeZone: VN_TIME_ZONE,
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatVnDate(input: Date | string | number): string {
  return new Date(input).toLocaleDateString("vi-VN", {
    timeZone: VN_TIME_ZONE,
  });
}
