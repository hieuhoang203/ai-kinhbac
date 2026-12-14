"use client";

import { Copy, KeyRound, Mail } from "lucide-react";

interface AccountCredentialsBoxProps {
  deliveredText?: string | null;
  customerEmail?: string | null;
  paymentStatus?: string | null;
  fulfillmentStatus?: string | null;
  onCopy?: (text: string, label?: string) => void;
}

interface ParsedField {
  label: string;
  value: string;
}

/**
 * Extracts structured credential fields (Username/Email, Password, 2FA, Verify Email, Expiry, Note)
 * from common supplier text formats:
 *  - "Username: foo\nPassword: bar" (YUMIKO_SHOP / formatted)
 *  - "TK: foo | MK: bar" or "Email: foo / Pass: bar"
 *  - "user@example.com|pass123|2fa_key" or "user@example.com:pass123"
 */
function parseCredentialFields(raw: string): ParsedField[] {
  const fields: ParsedField[] = [];
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  for (const line of lines) {
    // Skip section dividers like "--- Tài khoản #1 ---"
    if (/^-{2,}.*-{2,}$/.test(line)) continue;

    // 1. Key-value lines: "Username: ...", "Password: ...", "Mật khẩu: ...", "2FA: ...", "Email: ..."
    const kv = line.match(
      /^(username|user|tài khoản|tai khoan|tk|email|mail|password|pass|mật khẩu|mat khau|mk|2fa|otp|khóa 2fa|khoa 2fa|email xác minh|verify\s*email|hạn sử dụng|expiry|thông tin khác|other\s*info|ghi chú)\s*[:：=]\s*(.+)$/i
    );
    if (kv) {
      const k = kv[1].toLowerCase().trim();
      const v = kv[2].trim();
      if (!v) continue;
      if (/^(username|user|tài khoản|tai khoan|tk|email|mail)$/.test(k)) {
        fields.push({ label: "Username / Email", value: v });
      } else if (/^(password|pass|mật khẩu|mat khau|mk)$/.test(k)) {
        fields.push({ label: "Password", value: v });
      } else if (/^(2fa|otp|khóa 2fa|khoa 2fa)$/.test(k)) {
        fields.push({ label: "2FA / OTP", value: v });
      } else if (/^(email xác minh|verify\s*email)$/.test(k)) {
        fields.push({ label: "Email xác minh", value: v });
      } else if (/^(hạn sử dụng|expiry)$/.test(k)) {
        fields.push({ label: "Hạn sử dụng", value: v });
      } else {
        fields.push({ label: "Thông tin thêm", value: v });
      }
      continue;
    }

    // 2. Pipe-delimited credential line: "email|password|2fa|extra"
    if (line.includes("|") && !line.startsWith("http")) {
      const parts = line
        .split("|")
        .map((p) => p.trim())
        .filter(Boolean);
      if (parts.length >= 2 && parts[0].length <= 120 && !parts[0].includes(" ")) {
        fields.push({ label: "Username / Email", value: parts[0] });
        fields.push({ label: "Password", value: parts[1] });
        if (parts[2]) fields.push({ label: "2FA / Mã phụ", value: parts[2] });
        if (parts.length > 3) {
          fields.push({ label: "Thông tin thêm", value: parts.slice(3).join(" | ") });
        }
        continue;
      }
    }

    // 3. Colon-delimited credential line: "user@domain.com:password" (avoid URLs like https://)
    if (line.includes(":") && !/^https?:\/\//i.test(line)) {
      const colonIdx = line.indexOf(":");
      const left = line.slice(0, colonIdx).trim();
      const right = line.slice(colonIdx + 1).trim();
      if (
        left &&
        right &&
        !left.includes(" ") &&
        !right.includes(" ") &&
        (left.includes("@") || /^[a-zA-Z0-9._-]{3,64}$/.test(left))
      ) {
        fields.push({ label: "Username / Email", value: left });
        fields.push({ label: "Password", value: right });
      }
    }
  }

  return fields;
}

export function AccountCredentialsBox({
  deliveredText,
  customerEmail,
  paymentStatus,
  fulfillmentStatus,
  onCopy,
}: AccountCredentialsBoxProps) {
  const cleanDelivered = (deliveredText || "").trim();
  const cleanCustomerEmail = (customerEmail || "").trim();
  const parsedFields = cleanDelivered ? parseCredentialFields(cleanDelivered) : [];

  const copy = (text: string, label?: string) => {
    if (onCopy) {
      onCopy(text, label);
    } else if (typeof navigator !== "undefined") {
      navigator.clipboard?.writeText(text);
    }
  };

  if (!cleanDelivered && !cleanCustomerEmail) {
    const emptyMsg =
      paymentStatus === "PENDING"
        ? "Chưa có thông tin tài khoản — đơn hàng đang chờ thanh toán."
        : fulfillmentStatus === "FAILED"
          ? "Chưa có thông tin tài khoản — đơn gặp lỗi từ nguồn, vui lòng liên hệ hỗ trợ."
          : "Chưa có thông tin tài khoản bàn giao (đang chờ hệ thống / Admin cập nhật).";

    return (
      <div
        style={{
          background: "rgba(148, 163, 184, 0.06)",
          border: "1px dashed var(--border-subtle)",
          borderRadius: 10,
          padding: "9px 12px",
          display: "flex",
          alignItems: "center",
          gap: 8,
          fontSize: 12,
          color: "var(--text-muted)",
        }}
      >
        <KeyRound size={14} style={{ flexShrink: 0, opacity: 0.7 }} />
        <span>{emptyMsg}</span>
      </div>
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      {cleanDelivered && (
        <div
          style={{
            background: "#08120c",
            padding: 11,
            borderRadius: 10,
            border: "1px solid var(--border-strong)",
            display: "flex",
            flexDirection: "column",
            gap: 8,
          }}
        >
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              gap: 8,
              flexWrap: "wrap",
            }}
          >
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                fontSize: 12,
                color: "var(--green-bright)",
                fontWeight: 700,
              }}
            >
              <KeyRound size={13} /> Thông tin tài khoản (Username / Password)
            </span>
            <button
              type="button"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 4,
                color: "var(--green-neon)",
                fontSize: 11.5,
                fontWeight: 700,
              }}
              onClick={() => copy(cleanDelivered, "Đã sao chép thông tin tài khoản!")}
            >
              <Copy size={12} /> Sao chép tất cả
            </button>
          </div>

          {parsedFields.length > 0 && (
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
                gap: 6,
              }}
            >
              {parsedFields.map((f, idx) => (
                <div
                  key={`${f.label}-${idx}`}
                  style={{
                    background: "rgba(34, 197, 94, 0.06)",
                    border: "1px solid var(--border-subtle)",
                    borderRadius: 8,
                    padding: "6px 9px",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 8,
                    minWidth: 0,
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 10.5, color: "var(--text-muted)" }}>{f.label}</div>
                    <div
                      style={{
                        fontSize: 12.5,
                        fontWeight: 700,
                        color: "var(--text-primary)",
                        wordBreak: "break-all",
                      }}
                    >
                      {f.value}
                    </div>
                  </div>
                  <button
                    type="button"
                    title={`Sao chép ${f.label}`}
                    style={{
                      color: "var(--green-bright)",
                      padding: 4,
                      flexShrink: 0,
                    }}
                    onClick={() => copy(f.value, `Đã sao chép ${f.label}!`)}
                  >
                    <Copy size={13} />
                  </button>
                </div>
              ))}
            </div>
          )}

          <pre
            style={{
              whiteSpace: "pre-wrap",
              wordBreak: "break-word",
              fontSize: 12,
              color: "var(--green-bright)",
              background: "rgba(0, 0, 0, 0.25)",
              padding: "8px 10px",
              borderRadius: 8,
              margin: 0,
            }}
          >
            {cleanDelivered}
          </pre>
        </div>
      )}

      {cleanCustomerEmail && (
        <div
          style={{
            background: "#08120c",
            padding: 10,
            borderRadius: 10,
            border: "1px solid var(--border-subtle)",
            display: "flex",
            flexDirection: "column",
            gap: 6,
          }}
        >
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              gap: 8,
              fontSize: 11.5,
              color: "var(--text-secondary)",
            }}
          >
            <span style={{ display: "inline-flex", alignItems: "center", gap: 5, fontWeight: 700 }}>
              <Mail size={12} color="#60a5fa" /> Tài khoản / Email nâng cấp đã cung cấp:
            </span>
            <button
              type="button"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 4,
                color: "var(--green-bright)",
                fontSize: 11.5,
                fontWeight: 700,
              }}
              onClick={() => copy(cleanCustomerEmail, "Đã sao chép tài khoản nâng cấp!")}
            >
              <Copy size={12} /> Sao chép
            </button>
          </div>
          <pre
            style={{
              whiteSpace: "pre-wrap",
              wordBreak: "break-word",
              fontSize: 12,
              color: "var(--text-primary)",
              margin: 0,
            }}
          >
            {cleanCustomerEmail}
          </pre>
        </div>
      )}
    </div>
  );
}
