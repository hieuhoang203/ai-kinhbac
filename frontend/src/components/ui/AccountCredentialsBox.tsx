"use client";

import { Copy, KeyRound, Mail } from "lucide-react";
import { openExternalUrl } from "@/hooks/useTelegram";

interface AccountCredentialsBoxProps {
  deliveredText?: string | null;
  customerEmail?: string | null;
  paymentStatus?: string | null;
  fulfillmentStatus?: string | null;
  onCopy?: (text: string, label?: string) => void;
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
        ? "Chưa có thông tin bàn giao — đơn hàng đang chờ thanh toán."
        : fulfillmentStatus === "FAILED"
          ? "Chưa có thông tin bàn giao — đơn gặp lỗi từ nguồn, vui lòng liên hệ hỗ trợ."
          : "Chưa có thông tin bàn giao (đang chờ hệ thống / Admin cập nhật).";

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
              <KeyRound size={13} /> Thông tin tài khoản / Bàn giao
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
              onClick={() => copy(cleanDelivered, "Đã sao chép thông tin bàn giao!")}
            >
              <Copy size={12} /> Sao chép
            </button>
          </div>

          <pre
            style={{
              whiteSpace: "pre-wrap",
              overflowWrap: "anywhere",
              wordBreak: "break-word",
              maxWidth: "100%",
              overflowX: "hidden",
              fontSize: 12.5,
              lineHeight: 1.5,
              color: "var(--green-bright)",
              background: "rgba(0, 0, 0, 0.25)",
              padding: "9px 11px",
              borderRadius: 8,
              margin: 0,
            }}
          >
            {cleanDelivered.split(/(https?:\/\/[^\s|]+)/g).map((part, idx) =>
              /^https?:\/\/[^\s|]+$/i.test(part) ? (
                <a
                  key={idx}
                  href={part}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={(e) => {
                    e.preventDefault();
                    openExternalUrl(part);
                  }}
                  style={{
                    color: "#7dd3fc",
                    textDecoration: "underline",
                    cursor: "pointer",
                  }}
                >
                  {part}
                </a>
              ) : (
                <span key={idx}>{part}</span>
              )
            )}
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
