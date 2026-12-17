"use client";

import { useEffect } from "react";
import { AlertTriangle, CheckCircle2, Trash2, X } from "lucide-react";

export type ConfirmTone = "danger" | "warning" | "primary";

export interface ConfirmModalProps {
  open: boolean;
  title: string;
  description?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: ConfirmTone;
  isLoading?: boolean;
  onConfirm: () => void | Promise<void>;
  onCancel: () => void;
}

export function ConfirmModal({
  open,
  title,
  description,
  confirmLabel = "Xác nhận",
  cancelLabel = "Hủy",
  tone = "danger",
  isLoading = false,
  onConfirm,
  onCancel,
}: ConfirmModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !isLoading) {
        onCancel();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, isLoading, onCancel]);

  if (!open) return null;

  const palette =
    tone === "danger"
      ? {
          border: "rgba(239, 68, 68, 0.34)",
          iconBg: "rgba(239, 68, 68, 0.14)",
          iconBorder: "rgba(239, 68, 68, 0.32)",
          iconColor: "#f87171",
          btnBg: "linear-gradient(135deg, #ef4444 0%, #dc2626 100%)",
          btnColor: "#ffffff",
          btnShadow: "0 8px 22px rgba(239, 68, 68, 0.3)",
          Icon: Trash2,
        }
      : tone === "warning"
        ? {
            border: "rgba(245, 158, 11, 0.36)",
            iconBg: "rgba(245, 158, 11, 0.14)",
            iconBorder: "rgba(245, 158, 11, 0.34)",
            iconColor: "#fbbf24",
            btnBg: "linear-gradient(135deg, #f59e0b 0%, #d97706 100%)",
            btnColor: "#0a0f0c",
            btnShadow: "0 8px 22px rgba(245, 158, 11, 0.28)",
            Icon: AlertTriangle,
          }
        : {
            border: "rgba(34, 197, 94, 0.34)",
            iconBg: "rgba(34, 197, 94, 0.14)",
            iconBorder: "rgba(34, 197, 94, 0.34)",
            iconColor: "#4ade80",
            btnBg: "linear-gradient(135deg, #22c55e 0%, #16a34a 100%)",
            btnColor: "#052e16",
            btnShadow: "0 8px 22px rgba(34, 197, 94, 0.28)",
            Icon: CheckCircle2,
          };

  const IconComp = palette.Icon;

  return (
    <div
      className="web-modal-backdrop"
      style={{ zIndex: 1200 }}
      onClick={(e) => {
        if (e.target === e.currentTarget && !isLoading) {
          onCancel();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        style={{
          width: "100%",
          maxWidth: 440,
          background: "linear-gradient(180deg, #101915 0%, #0a110e 100%)",
          border: `1px solid ${palette.border}`,
          borderRadius: 18,
          boxShadow: "0 24px 64px rgba(0, 0, 0, 0.78)",
          padding: "20px 22px",
          display: "flex",
          flexDirection: "column",
          gap: 16,
        }}
      >
        {/* Header */}
        <div
          style={{
            display: "flex",
            alignItems: "flex-start",
            justifyContent: "space-between",
            gap: 12,
          }}
        >
          <div style={{ display: "flex", alignItems: "flex-start", gap: 12 }}>
            <div
              style={{
                width: 40,
                height: 40,
                borderRadius: 12,
                background: palette.iconBg,
                border: `1px solid ${palette.iconBorder}`,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                color: palette.iconColor,
                flexShrink: 0,
              }}
            >
              <IconComp size={19} />
            </div>
            <div>
              <h3
                style={{
                  fontSize: 15.5,
                  fontWeight: 800,
                  margin: 0,
                  color: "var(--text-primary)",
                  lineHeight: 1.35,
                }}
              >
                {title}
              </h3>
              {description && (
                <p
                  style={{
                    fontSize: 13,
                    color: "var(--text-secondary)",
                    marginTop: 6,
                    lineHeight: 1.55,
                    whiteSpace: "pre-line",
                  }}
                >
                  {description}
                </p>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={() => !isLoading && onCancel()}
            aria-label="Đóng"
            style={{
              width: 30,
              height: 30,
              borderRadius: 9,
              border: "1px solid rgba(255,255,255,0.1)",
              background: "rgba(255,255,255,0.04)",
              color: "var(--text-secondary)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              cursor: "pointer",
              flexShrink: 0,
            }}
          >
            <X size={15} />
          </button>
        </div>

        {/* Footer Actions */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "flex-end",
            gap: 10,
            paddingTop: 10,
            borderTop: "1px solid rgba(255,255,255,0.07)",
          }}
        >
          <button
            type="button"
            className="btn-secondary"
            style={{ width: "auto", height: 38, padding: "0 16px", fontSize: 13 }}
            disabled={isLoading}
            onClick={onCancel}
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={isLoading}
            onClick={onConfirm}
            style={{
              height: 38,
              padding: "0 18px",
              borderRadius: 10,
              border: "none",
              background: palette.btnBg,
              color: palette.btnColor,
              fontWeight: 700,
              fontSize: 13,
              cursor: isLoading ? "not-allowed" : "pointer",
              opacity: isLoading ? 0.65 : 1,
              boxShadow: palette.btnShadow,
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
            }}
          >
            {isLoading ? "Đang xử lý..." : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
