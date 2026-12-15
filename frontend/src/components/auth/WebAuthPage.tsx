"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle, ArrowLeft, Eye, EyeOff, LogIn, ShieldCheck, Sparkles, UserPlus } from "lucide-react";

interface WebAuthPageProps {
  initialMode: "login" | "register";
}

export function WebAuthPage({ initialMode }: WebAuthPageProps) {
  const router = useRouter();
  const [mode, setMode] = useState<"login" | "register">(initialMode);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [referralCode, setReferralCode] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const urlRef = (params.get("ref") || "").trim().toUpperCase();
    if (urlRef && /^WEB\d+$/i.test(urlRef)) {
      setReferralCode(urlRef);
      try {
        localStorage.setItem("aishop_web_ref_code", urlRef);
      } catch {
        // ignore
      }
      return;
    }
    try {
      const savedRef = (localStorage.getItem("aishop_web_ref_code") || "").trim().toUpperCase();
      if (savedRef && /^WEB\d+$/i.test(savedRef)) {
        setReferralCode(savedRef);
      }
    } catch {
      // ignore
    }
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsSubmitting(true);
    try {
      const endpoint = mode === "register" ? "/api/web/auth/register" : "/api/web/auth/login";
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: email.trim(),
          password,
          fullName: mode === "register" ? fullName.trim() || undefined : undefined,
          referralCode: mode === "register" ? referralCode.trim() || undefined : undefined,
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        success?: boolean;
        message?: string;
      } | null;

      if (!res.ok || !json?.success) {
        setError(json?.message || "Không thể xác thực, vui lòng kiểm tra lại thông tin.");
        return;
      }

      router.push("/");
      router.refresh();
    } catch {
      setError("Lỗi kết nối máy chủ, vui lòng thử lại.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="web-shell"
      style={{
        minHeight: "100vh",
        justifyContent: "center",
        alignItems: "center",
        padding: "24px 16px",
      }}
    >
      <div style={{ width: "100%", maxWidth: 440, display: "flex", flexDirection: "column", gap: 16 }}>
        <Link
          href="/"
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 6,
            fontSize: 13,
            color: "var(--text-secondary)",
            textDecoration: "none",
            width: "fit-content",
          }}
        >
          <ArrowLeft size={15} /> Quay lại cửa hàng AI Kinh Bắc
        </Link>

        <div
          className="panel-card"
          style={{
            padding: 26,
            gap: 18,
            borderRadius: 20,
            borderColor: "var(--border-strong)",
            boxShadow: "var(--shadow-glow)",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/logo-aikinhbac.webp"
              alt="AI Kinh Bắc Store"
              width={46}
              height={46}
              style={{
                borderRadius: 12,
                objectFit: "cover",
                border: "1px solid var(--border-strong)",
              }}
            />
            <div>
              <h1 style={{ fontSize: 19, fontWeight: 800, letterSpacing: "-0.02em" }}>
                {mode === "register" ? "Tạo tài khoản mới" : "Đăng nhập AI Kinh Bắc"}
              </h1>
              <p style={{ fontSize: 12.5, color: "var(--text-secondary)", marginTop: 2 }}>
                {mode === "register"
                  ? "Lưu lịch sử đơn hàng & bảo hành điện tử trên mọi thiết bị"
                  : "Xem lại thông tin tài khoản đã mua & thẻ bảo hành"}
              </p>
            </div>
          </div>

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "1fr 1fr",
              gap: 8,
              background: "rgba(255,255,255,0.03)",
              padding: 4,
              borderRadius: 12,
              border: "1px solid var(--border-subtle)",
            }}
          >
            <button
              type="button"
              className={`cat-pill ${mode === "login" ? "active" : ""}`}
              style={{ justifyContent: "center", width: "100%", borderRadius: 9 }}
              onClick={() => {
                setError(null);
                setMode("login");
              }}
            >
              <LogIn size={13} style={{ marginRight: 5 }} /> Đăng nhập
            </button>
            <button
              type="button"
              className={`cat-pill ${mode === "register" ? "active" : ""}`}
              style={{ justifyContent: "center", width: "100%", borderRadius: 9 }}
              onClick={() => {
                setError(null);
                setMode("register");
              }}
            >
              <UserPlus size={13} style={{ marginRight: 5 }} /> Đăng ký
            </button>
          </div>

          <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            {mode === "register" && (
              <>
                <div className="field">
                  <label>Họ tên / Tên hiển thị</label>
                  <input
                    type="text"
                    placeholder="VD: Nguyễn Văn A"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                  />
                </div>
                {referralCode && (
                  <div
                    style={{
                      background: "rgba(0, 230, 118, 0.08)",
                      border: "1px solid var(--border-strong)",
                      borderRadius: 10,
                      padding: "8px 12px",
                      fontSize: 12.5,
                      color: "var(--green-bright)",
                    }}
                  >
                    🎁 Bạn đang đăng ký qua mã giới thiệu: <strong>{referralCode}</strong>
                  </div>
                )}
              </>
            )}

            <div className="field">
              <label>Địa chỉ Email *</label>
              <input
                type="email"
                required
                autoFocus
                placeholder="ban@email.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>

            <div className="field">
              <label>Mật khẩu * (tối thiểu 6 ký tự)</label>
              <div style={{ position: "relative" }}>
                <input
                  type={showPassword ? "text" : "password"}
                  required
                  minLength={6}
                  placeholder="••••••••"
                  style={{ paddingRight: 44 }}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
                <button
                  type="button"
                  aria-label={showPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
                  onClick={() => setShowPassword((v) => !v)}
                  style={{
                    position: "absolute",
                    right: 8,
                    top: "50%",
                    transform: "translateY(-50%)",
                    width: 32,
                    height: 32,
                    borderRadius: 8,
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    color: "var(--text-secondary)",
                    background: "transparent",
                    border: "none",
                    cursor: "pointer",
                  }}
                >
                  {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>

            {error && (
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  padding: "10px 12px",
                  borderRadius: 10,
                  background: "rgba(239, 68, 68, 0.12)",
                  border: "1px solid rgba(239, 68, 68, 0.35)",
                  color: "#fca5a5",
                  fontSize: 13,
                }}
              >
                <AlertCircle size={15} style={{ flexShrink: 0 }} />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              className="btn-primary"
              disabled={isSubmitting}
              style={{ height: 44, marginTop: 4 }}
            >
              {isSubmitting
                ? "Đang xử lý..."
                : mode === "register"
                  ? "Đăng ký & Bắt đầu mua hàng"
                  : "Đăng nhập ngay"}
            </button>
          </form>

          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 10,
              paddingTop: 12,
              borderTop: "1px solid var(--border-subtle)",
              fontSize: 12,
              color: "var(--text-muted)",
              flexWrap: "wrap",
            }}
          >
            <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
              <ShieldCheck size={13} color="var(--green-bright)" /> Bảo mật tuyệt đối
            </span>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
              <Sparkles size={13} color="var(--green-bright)" /> Tự đồng bộ đơn cũ theo Email
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
