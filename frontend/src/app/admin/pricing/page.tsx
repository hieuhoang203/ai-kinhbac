"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  Bell,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  Copy,
  CreditCard,
  Download,
  Lock,
  LogOut,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Shield,
  ShieldCheck,
  Tag,
  Trash2,
  TrendingUp,
} from "lucide-react";
import { formatVnd } from "@/lib/format";

type AdminTab = "pricing" | "orders" | "transactions" | "notifications";

interface AdminNotificationRow {
  id: number;
  title: string;
  body: string;
  type: "ADMIN" | "RESTOCK" | "PROMO" | "SYSTEM";
  is_active: boolean;
  created_at: string;
}

interface AdminPricingProduct {
  id: string;
  name: string;
  category: string;
  available: number | null;
  costPrice: number;
  formulaPrice: number;
  overridePrice: number | null;
  sellingPrice: number;
  profit: number;
}

interface PricingConfig {
  markupPercent: number;
  markupFixed: number;
  roundStep: number;
  overrides: Record<string, number>;
  updatedAt?: string;
}

interface AdminSummary {
  total_orders: number;
  paid_orders: number;
  total_revenue: string | number;
  total_cost: string | number;
  total_profit: string | number;
}

interface AdminOrderRow {
  id: number;
  order_code: string;
  payos_order_code: string | number | null;
  source_order_code: string | null;
  telegram_user_id: string | number | null;
  telegram_username: string | null;
  customer_name: string | null;
  product_id: string;
  product_name: string;
  quantity: number;
  cost_unit_price: string | number;
  selling_unit_price: string | number;
  total_cost: string | number;
  total_amount: string | number;
  profit_amount: string | number;
  warranty_policy: string | null;
  warranty_days: number;
  days_used: number;
  remaining_days: number;
  daily_price: number;
  warranty_refund_value: number;
  price_per_remaining_day: number;
  effective_warranty_status: "ACTIVE" | "CLAIMED" | "EXPIRED";
  warranty_note: string | null;
  sheet_month: string;
  payment_status: string;
  fulfillment_status: string;
  delivered_text: string | null;
  error_message: string | null;
  created_at: string;
  paid_at: string | null;
  fulfilled_at: string | null;
}

interface AdminTransactionRow {
  id: number;
  payos_order_code: string | number;
  payment_link_id: string | null;
  description: string;
  amount: string | number;
  amount_paid: string | number;
  status: string;
  account_number: string | null;
  account_name: string | null;
  created_at: string;
  updated_at: string;
}

function formatDateTime(iso?: string | null): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString("vi-VN");
  } catch {
    return iso;
  }
}

export default function AdminPricingPage() {
  const [authenticated, setAuthenticated] = useState<boolean | null>(null);
  const [password, setPassword] = useState("");
  const [authError, setAuthError] = useState<string | null>(null);
  const [isLoggingIn, setIsLoggingIn] = useState(false);

  const [activeTab, setActiveTab] = useState<AdminTab>("pricing");

  // Pricing state
  const [products, setProducts] = useState<AdminPricingProduct[]>([]);
  const [markupPercent, setMarkupPercent] = useState<number>(20);
  const [markupFixed, setMarkupFixed] = useState<number>(0);
  const [roundStep, setRoundStep] = useState<number>(1000);
  const [overrideInputs, setOverrideInputs] = useState<Record<string, string>>({});

  // Orders & Transactions state
  const [summary, setSummary] = useState<AdminSummary | null>(null);
  const [monthlySheets, setMonthlySheets] = useState<string[]>([]);
  const [selectedSheet, setSelectedSheet] = useState<string>("ALL");
  const [orders, setOrders] = useState<AdminOrderRow[]>([]);
  const [transactions, setTransactions] = useState<AdminTransactionRow[]>([]);
  const [orderStatusFilter, setOrderStatusFilter] = useState<string>("ALL");
  const [isExporting, setIsExporting] = useState(false);

  // Notifications admin state
  const [notifications, setNotifications] = useState<AdminNotificationRow[]>([]);
  const [notifTitle, setNotifTitle] = useState("");
  const [notifBody, setNotifBody] = useState("");
  const [notifType, setNotifType] = useState<"ADMIN" | "RESTOCK" | "PROMO" | "SYSTEM">("ADMIN");
  const [restockProductId, setRestockProductId] = useState("");
  const [restockProductName, setRestockProductName] = useState("");
  const [restockAddedQty, setRestockAddedQty] = useState("10");
  const [restockStockQty, setRestockStockQty] = useState("");
  const [restockPriceVnd, setRestockPriceVnd] = useState("");
  const [isCreatingNotif, setIsCreatingNotif] = useState(false);

  const [searchQuery, setSearchQuery] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2800);
  };

  const getAuthHeaders = (): HeadersInit => {
    const token =
      typeof window !== "undefined" ? sessionStorage.getItem("aishop_admin_token") : null;
    return token ? { "x-admin-token": token } : {};
  };

  const loadAllAdminData = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const headers = getAuthHeaders();
      const [pricingRes, ordersRes, notifsRes] = await Promise.all([
        fetch("/api/admin/pricing", { cache: "no-store", headers }),
        fetch("/api/admin/orders", { cache: "no-store", headers }),
        fetch("/api/admin/notifications", { cache: "no-store", headers }),
      ]);

      if (pricingRes.status === 401 || ordersRes.status === 401) {
        setAuthenticated(false);
        return;
      }

      const pricingJson = (await pricingRes.json()) as {
        success: boolean;
        config?: PricingConfig;
        products?: AdminPricingProduct[];
        message?: string;
      };
      if (pricingRes.ok && pricingJson.success) {
        if (pricingJson.config) {
          setMarkupPercent(pricingJson.config.markupPercent);
          setMarkupFixed(pricingJson.config.markupFixed);
          setRoundStep(pricingJson.config.roundStep);
          const map: Record<string, string> = {};
          for (const [id, val] of Object.entries(pricingJson.config.overrides || {})) {
            map[id] = String(val);
          }
          setOverrideInputs(map);
        }
        setProducts(pricingJson.products || []);
      } else {
        setLoadError(pricingJson.message || "Không thể tải bảng giá");
      }

      const ordersJson = (await ordersRes.json()) as {
        success: boolean;
        summary?: AdminSummary | null;
        monthlySheets?: string[];
        orders?: AdminOrderRow[];
        transactions?: AdminTransactionRow[];
      };
      if (ordersRes.ok && ordersJson.success) {
        setSummary(ordersJson.summary ?? null);
        const sheets = ordersJson.monthlySheets ?? [];
        setMonthlySheets(sheets);
        setSelectedSheet((prev) =>
          prev === "ALL" && sheets.length > 0 ? sheets[0] : prev
        );
        setOrders(ordersJson.orders ?? []);
        setTransactions(ordersJson.transactions ?? []);
      }

      const notifsJson = (await notifsRes.json()) as {
        success?: boolean;
        notifications?: AdminNotificationRow[];
      };
      if (notifsRes.ok && notifsJson.success) {
        setNotifications(notifsJson.notifications ?? []);
      }

      setAuthenticated(true);
    } catch {
      setLoadError("Lỗi kết nối server");
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetch("/api/admin/auth", { cache: "no-store", headers: getAuthHeaders() })
      .then((r) => r.json())
      .then((d: { authenticated?: boolean }) => {
        if (d.authenticated) {
          setAuthenticated(true);
          loadAllAdminData();
        } else {
          setAuthenticated(false);
        }
      })
      .catch(() => setAuthenticated(false));
  }, [loadAllAdminData]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setIsLoggingIn(true);
    try {
      const res = await fetch("/api/admin/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      const json = (await res.json()) as {
        success?: boolean;
        token?: string;
        message?: string;
      };
      if (!res.ok || !json.success) {
        setAuthError(json.message || "Sai mật khẩu quản trị");
        return;
      }
      if (json.token && typeof window !== "undefined") {
        sessionStorage.setItem("aishop_admin_token", json.token);
      }
      setPassword("");
      setAuthenticated(true);
      await loadAllAdminData();
    } catch {
      setAuthError("Lỗi kết nối khi đăng nhập");
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleLogout = async () => {
    if (typeof window !== "undefined") {
      sessionStorage.removeItem("aishop_admin_token");
    }
    await fetch("/api/admin/auth", { method: "DELETE" });
    setAuthenticated(false);
    setProducts([]);
    setOrders([]);
    setTransactions([]);
  };

  const computeFormula = useCallback(
    (costPrice: number) => {
      const raw = costPrice * (1 + markupPercent / 100) + markupFixed;
      if (roundStep > 1) {
        return Math.ceil(raw / roundStep) * roundStep;
      }
      return Math.round(raw);
    },
    [markupPercent, markupFixed, roundStep]
  );

  const buildOverridesObject = useCallback((): Record<string, number> => {
    const out: Record<string, number> = {};
    for (const [id, rawVal] of Object.entries(overrideInputs)) {
      const trimmed = rawVal.trim();
      if (!trimmed) continue;
      const num = Number(trimmed);
      if (Number.isFinite(num) && num > 0) {
        out[id] = Math.round(num);
      }
    }
    return out;
  }, [overrideInputs]);

  const handleSave = async () => {
    setIsSaving(true);
    try {
      const overrides = buildOverridesObject();
      const res = await fetch("/api/admin/pricing", {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          ...getAuthHeaders(),
        },
        body: JSON.stringify({
          markupPercent,
          markupFixed,
          roundStep,
          overrides,
        }),
      });
      const json = (await res.json()) as {
        success?: boolean;
        persistedToDb?: boolean;
        message?: string;
      };
      if (!res.ok || !json.success) {
        showToast(json.message || "Lưu bảng giá thất bại");
        return;
      }
      showToast(
        json.persistedToDb
          ? "Đã lưu vào PostgreSQL! Mini App đã cập nhật giá mới."
          : "Đã lưu bảng giá! Mini App đã cập nhật giá mới."
      );
      await loadAllAdminData();
    } catch {
      showToast("Lỗi kết nối khi lưu bảng giá");
    } finally {
      setIsSaving(false);
    }
  };

  const copyText = (text: string, label = "Đã sao chép!") => {
    navigator.clipboard?.writeText(text);
    showToast(label);
  };

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return products;
    return products.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        p.id.toLowerCase().includes(q)
    );
  }, [products, searchQuery]);

  const handleToggleWarranty = async (order: AdminOrderRow) => {
    const nextStatus =
      order.effective_warranty_status === "CLAIMED" ? "ACTIVE" : "CLAIMED";
    try {
      const res = await fetch("/api/admin/orders", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          ...getAuthHeaders(),
        },
        body: JSON.stringify({ id: order.id, warrantyStatus: nextStatus }),
      });
      if (res.ok) {
        showToast(
          nextStatus === "CLAIMED"
            ? `Đã đánh dấu bảo hành đơn ${order.order_code}`
            : `Đã khôi phục trạng thái đang bảo hành`
        );
        await loadAllAdminData();
      }
    } catch {
      showToast("Không thể cập nhật trạng thái bảo hành");
    }
  };

  const handleCreateNotification = async (e: React.FormEvent) => {
    e.preventDefault();
    const isRestock = notifType === "RESTOCK";
    if (!isRestock && (!notifTitle.trim() || !notifBody.trim())) {
      showToast("Vui lòng nhập đầy đủ Tiêu đề và Nội dung");
      return;
    }
    if (isRestock && !restockProductName.trim()) {
      showToast("Vui lòng chọn hoặc nhập tên sản phẩm hàng về");
      return;
    }
    setIsCreatingNotif(true);
    try {
      const payload = isRestock
        ? {
            type: "RESTOCK",
            title: notifTitle.trim() || "Hàng về",
            body:
              notifBody.trim() ||
              `${restockProductName.trim()} • Thêm: +${restockAddedQty || 1} • Tồn kho: ${restockStockQty || "Sẵn hàng"}`,
            metadata: {
              productId: restockProductId || undefined,
              productName: restockProductName.trim(),
              addedQty: Number(restockAddedQty || 1),
              stockQty: restockStockQty ? Number(restockStockQty) : undefined,
              priceVnd: restockPriceVnd ? Number(restockPriceVnd) : undefined,
            },
          }
        : {
            title: notifTitle.trim(),
            body: notifBody.trim(),
            type: notifType,
          };

      const res = await fetch("/api/admin/notifications", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...getAuthHeaders(),
        },
        body: JSON.stringify(payload),
      });
      const json = (await res.json()) as { success?: boolean; message?: string };
      if (!res.ok || !json.success) {
        showToast(json.message || "Tạo thông báo thất bại");
        return;
      }
      setNotifTitle("");
      setNotifBody("");
      setRestockProductId("");
      setRestockProductName("");
      setRestockAddedQty("10");
      setRestockStockQty("");
      setRestockPriceVnd("");
      showToast("Đã phát thông báo lên chuông Mini App!");
      await loadAllAdminData();
    } catch {
      showToast("Lỗi kết nối khi tạo thông báo");
    } finally {
      setIsCreatingNotif(false);
    }
  };

  const handleDeleteNotification = async (id: number) => {
    try {
      const res = await fetch(`/api/admin/notifications?id=${id}`, {
        method: "DELETE",
        headers: getAuthHeaders(),
      });
      if (res.ok) {
        setNotifications((prev) => prev.filter((n) => n.id !== id));
        showToast("Đã xóa thông báo");
      }
    } catch {
      showToast("Không thể xóa thông báo");
    }
  };

  const handleExportExcel = async () => {
    setIsExporting(true);
    try {
      const res = await fetch("/api/admin/orders/export", {
        headers: getAuthHeaders(),
      });
      if (!res.ok) {
        showToast("Xuất file Excel thất bại");
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "AI_KinhBAC_BaoHanh_TheoThang.xlsx";
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showToast("Đã tải file Excel chia theo từng sheet tháng!");
    } catch {
      showToast("Lỗi khi xuất file Excel");
    } finally {
      setIsExporting(false);
    }
  };

  const filteredOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return orders.filter((o) => {
      const matchSheet = selectedSheet === "ALL" || o.sheet_month === selectedSheet;
      const matchStatus =
        orderStatusFilter === "ALL" ||
        o.payment_status === orderStatusFilter ||
        o.fulfillment_status === orderStatusFilter ||
        o.effective_warranty_status === orderStatusFilter;
      const matchQ =
        !q ||
        o.order_code.toLowerCase().includes(q) ||
        (o.source_order_code ?? "").toLowerCase().includes(q) ||
        o.product_name.toLowerCase().includes(q) ||
        (o.customer_name ?? "").toLowerCase().includes(q) ||
        (o.telegram_username ?? "").toLowerCase().includes(q) ||
        String(o.telegram_user_id ?? "").includes(q);
      return matchSheet && matchStatus && matchQ;
    });
  }, [orders, selectedSheet, orderStatusFilter, searchQuery]);

  const filteredTransactions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return transactions;
    return transactions.filter(
      (t) =>
        t.description.toLowerCase().includes(q) ||
        String(t.payos_order_code).includes(q) ||
        t.status.toLowerCase().includes(q)
    );
  }, [transactions, searchQuery]);

  if (authenticated === null) {
    return (
      <div
        className="app-shell"
        style={{ justifyContent: "center", alignItems: "center", padding: 24 }}
      >
        <p style={{ color: "var(--text-secondary)", fontSize: 14 }}>
          Đang kiểm tra quyền quản trị...
        </p>
      </div>
    );
  }

  if (!authenticated) {
    return (
      <div
        className="app-shell"
        style={{
          justifyContent: "center",
          alignItems: "center",
          padding: 20,
          paddingBottom: 20,
        }}
      >
        <form
          onSubmit={handleLogin}
          className="panel-card"
          style={{ width: "100%", maxWidth: 400, padding: 24, gap: 16 }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <div className="brand-mark">
              <Shield size={20} />
            </div>
            <div>
              <h1 style={{ fontSize: 18, fontWeight: 800 }}>Admin Portal — AI Kinh Bắc</h1>
              <p style={{ fontSize: 12, color: "var(--green-bright)" }}>
                Quản lý giá bán, đơn hàng &amp; giao dịch payOS
              </p>
            </div>
          </div>

          <div className="field">
            <label htmlFor="admin-password">Mật khẩu quản trị (ADMIN_SECRET)</label>
            <input
              id="admin-password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Nhập mật khẩu admin..."
              autoFocus
            />
          </div>

          {authError && (
            <div
              style={{
                padding: "10px 12px",
                borderRadius: 10,
                background: "rgba(239,68,68,0.12)",
                border: "1px solid rgba(239,68,68,0.35)",
                color: "#fca5a5",
                fontSize: 12.5,
              }}
            >
              {authError}
            </div>
          )}

          <button type="submit" className="btn-primary" disabled={isLoggingIn || !password}>
            <Lock size={16} />
            {isLoggingIn ? "Đang xác thực..." : "Đăng nhập Admin"}
          </button>

          <Link
            href="/"
            style={{
              textAlign: "center",
              fontSize: 13,
              color: "var(--text-secondary)",
              textDecoration: "none",
            }}
          >
            ← Quay lại cửa hàng Mini App
          </Link>
        </form>
      </div>
    );
  }

  return (
    <div className="app-shell" style={{ paddingBottom: 40 }}>
      {toast && <div className="toast">{toast}</div>}

      {/* Admin Header */}
      <header className="top-header">
        <div className="top-header-inner">
          <div className="brand">
            <div className="brand-mark">
              <TrendingUp size={19} />
            </div>
            <div>
              <div className="brand-title">AI KINH BẮC ADMIN</div>
              <div className="brand-subtitle">PostgreSQL Live Dashboard</div>
            </div>
          </div>

          <div className="header-actions">
            <Link
              href="/"
              className="btn-secondary"
              style={{ height: 38, padding: "0 12px", textDecoration: "none" }}
            >
              <ArrowLeft size={15} /> Cửa hàng
            </Link>
            <button
              className="icon-btn"
              aria-label="Tải lại"
              onClick={loadAllAdminData}
              title="Đồng bộ dữ liệu mới nhất"
            >
              <RefreshCw size={17} color="#4ade80" />
            </button>
            <button
              className="icon-btn"
              aria-label="Đăng xuất"
              onClick={handleLogout}
              title="Đăng xuất Admin"
            >
              <LogOut size={17} color="#f87171" />
            </button>
          </div>
        </div>
      </header>

      <main className="main-content">
        {/* Top KPI Summary */}
        <section
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))",
            gap: 12,
          }}
        >
          <div className="panel-card" style={{ gap: 4 }}>
            <span style={{ fontSize: 12, color: "var(--text-muted)" }}>Tổng đơn hàng</span>
            <strong style={{ fontSize: 22 }}>
              {summary ? summary.total_orders : orders.length}
            </strong>
            <span style={{ fontSize: 11.5, color: "var(--green-bright)" }}>
              {summary ? `${summary.paid_orders} đơn đã thanh toán` : "—"}
            </span>
          </div>
          <div className="panel-card" style={{ gap: 4 }}>
            <span style={{ fontSize: 12, color: "var(--text-muted)" }}>Tổng doanh thu</span>
            <strong style={{ fontSize: 22 }}>
              {formatVnd(Number(summary?.total_revenue ?? 0))}
            </strong>
            <span style={{ fontSize: 11.5, color: "var(--text-secondary)" }}>
              Thu qua payOS VietQR
            </span>
          </div>
          <div className="panel-card" style={{ gap: 4 }}>
            <span style={{ fontSize: 12, color: "var(--text-muted)" }}>Tổng giá vốn nguồn</span>
            <strong style={{ fontSize: 22 }}>
              {formatVnd(Number(summary?.total_cost ?? 0))}
            </strong>
            <span style={{ fontSize: 11.5, color: "var(--text-secondary)" }}>
              Trừ từ ví Altivox
            </span>
          </div>
          <div
            className="panel-card"
            style={{ gap: 4, borderColor: "var(--border-strong)" }}
          >
            <span style={{ fontSize: 12, color: "var(--green-bright)" }}>
              Lợi nhuận thực nhận
            </span>
            <strong style={{ fontSize: 22, color: "var(--green-neon)" }}>
              +{formatVnd(Number(summary?.total_profit ?? 0))}
            </strong>
            <span style={{ fontSize: 11.5, color: "var(--text-secondary)" }}>
              Chênh lệch giá bán - giá gốc
            </span>
          </div>
        </section>

        {/* Admin Navigation Tabs */}
        <div className="category-strip no-scrollbar">
          <button
            className={`cat-pill ${activeTab === "pricing" ? "active" : ""}`}
            style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
            onClick={() => {
              setActiveTab("pricing");
              setSearchQuery("");
            }}
          >
            <Tag size={14} /> Bảng giá sản phẩm ({products.length})
          </button>
          <button
            className={`cat-pill ${activeTab === "orders" ? "active" : ""}`}
            style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
            onClick={() => {
              setActiveTab("orders");
              setSearchQuery("");
            }}
          >
            <ClipboardList size={14} /> Lịch sử đơn hàng ({orders.length})
          </button>
          <button
            className={`cat-pill ${activeTab === "transactions" ? "active" : ""}`}
            style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
            onClick={() => {
              setActiveTab("transactions");
              setSearchQuery("");
            }}
          >
            <CreditCard size={14} /> Giao dịch payOS ({transactions.length})
          </button>
          <button
            className={`cat-pill ${activeTab === "notifications" ? "active" : ""}`}
            style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
            onClick={() => {
              setActiveTab("notifications");
              setSearchQuery("");
            }}
          >
            <Bell size={14} /> Thông báo ({notifications.length})
          </button>
        </div>

        {/* Search */}
        <div className="search-wrap">
          <Search size={18} className="search-icon" />
          <input
            type="text"
            className="search-input"
            placeholder={
              activeTab === "pricing"
                ? "Tìm sản phẩm để chỉnh giá bán riêng..."
                : activeTab === "orders"
                  ? "Tìm theo mã đơn, mã nguồn, tên sản phẩm, @username..."
                  : "Tìm theo nội dung AI_KinhBAC, mã payOS, trạng thái..."
            }
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </div>

        {loadError && (
          <div
            className="panel-card"
            style={{ borderColor: "rgba(239,68,68,0.4)", color: "#fca5a5" }}
          >
            {loadError}
          </div>
        )}

        {/* TAB 1: PRICING */}
        {activeTab === "pricing" && (
          <>
            <section className="panel-card" style={{ gap: 14 }}>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  flexWrap: "wrap",
                  gap: 10,
                }}
              >
                <div>
                  <h2 style={{ fontSize: 16, fontWeight: 800 }}>Công thức lợi nhuận chung</h2>
                  <p style={{ fontSize: 12.5, color: "var(--text-secondary)", marginTop: 2 }}>
                    Lưu trực tiếp vào PostgreSQL — áp dụng cho mọi sản phẩm chưa đặt giá riêng.
                  </p>
                </div>
                <div style={{ display: "flex", gap: 8 }}>
                  <button
                    className="btn-secondary"
                    style={{ height: 40 }}
                    onClick={() =>
                      copyText(JSON.stringify(buildOverridesObject()), "Đã sao chép JSON!")
                    }
                  >
                    <Copy size={14} /> Copy JSON
                  </button>
                  <button
                    className="btn-primary"
                    style={{ width: "auto", height: 40, padding: "0 18px" }}
                    disabled={isSaving}
                    onClick={handleSave}
                  >
                    <Save size={15} />
                    {isSaving ? "Đang lưu..." : "Lưu bảng giá"}
                  </button>
                </div>
              </div>

              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
                  gap: 12,
                }}
              >
                <div className="field">
                  <label>Cộng thêm theo % (Markup %)</label>
                  <input
                    type="number"
                    min={0}
                    step={1}
                    value={markupPercent}
                    onChange={(e) => setMarkupPercent(Number(e.target.value || 0))}
                  />
                </div>
                <div className="field">
                  <label>Cộng thêm cố định (VNĐ)</label>
                  <input
                    type="number"
                    min={0}
                    step={1000}
                    value={markupFixed}
                    onChange={(e) => setMarkupFixed(Number(e.target.value || 0))}
                  />
                </div>
                <div className="field">
                  <label>Làm tròn lên bội số (VNĐ)</label>
                  <input
                    type="number"
                    min={1}
                    step={1000}
                    value={roundStep}
                    onChange={(e) => setRoundStep(Number(e.target.value || 1000))}
                  />
                </div>
              </div>
            </section>

            <section style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              {isLoading ? (
                <div className="panel-card" style={{ textAlign: "center", padding: 32 }}>
                  <p style={{ color: "var(--text-secondary)", fontSize: 13 }}>
                    Đang tải bảng giá từ PostgreSQL &amp; Altivox...
                  </p>
                </div>
              ) : (
                filteredProducts.map((p) => {
                  const formula = computeFormula(p.costPrice);
                  const rawOverride = (overrideInputs[p.id] ?? "").trim();
                  const hasOverride = rawOverride !== "" && Number(rawOverride) > 0;
                  const effectivePrice = hasOverride ? Math.round(Number(rawOverride)) : formula;
                  const profit = effectivePrice - p.costPrice;
                  const marginPct =
                    p.costPrice > 0 ? ((profit / p.costPrice) * 100).toFixed(1) : "0";
                  const isLoss = profit <= 0;

                  return (
                    <div key={p.id} className="panel-card" style={{ gap: 12 }}>
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "flex-start",
                          gap: 12,
                          flexWrap: "wrap",
                        }}
                      >
                        <div>
                          <span className="product-cat">{p.category}</span>
                          <h3 style={{ fontSize: 15.5, fontWeight: 800, marginTop: 2 }}>
                            {p.name}
                          </h3>
                          <div style={{ fontSize: 11.5, color: "var(--text-muted)", marginTop: 2 }}>
                            ID: {p.id} • Kho: {p.available ?? "—"}
                          </div>
                        </div>

                        <span
                          className="status-chip"
                          style={
                            isLoss
                              ? {
                                  background: "rgba(239,68,68,0.14)",
                                  color: "#f87171",
                                  borderColor: "rgba(239,68,68,0.35)",
                                }
                              : undefined
                          }
                        >
                          {isLoss ? <AlertTriangle size={12} /> : <CheckCircle2 size={12} />}
                          Lời: {profit >= 0 ? "+" : ""}
                          {formatVnd(profit)} ({marginPct}%)
                        </span>
                      </div>

                      <div
                        style={{
                          display: "grid",
                          gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
                          gap: 10,
                          alignItems: "end",
                        }}
                      >
                        <div className="hero-stat-box">
                          <div style={{ fontSize: 11, color: "var(--text-muted)" }}>
                            Giá gốc Altivox
                          </div>
                          <div style={{ fontSize: 16, fontWeight: 800, marginTop: 2 }}>
                            {formatVnd(p.costPrice)}
                          </div>
                        </div>

                        <div className="hero-stat-box">
                          <div style={{ fontSize: 11, color: "var(--text-muted)" }}>
                            Theo công thức chung
                          </div>
                          <div
                            style={{
                              fontSize: 16,
                              fontWeight: 800,
                              color: "var(--text-secondary)",
                              marginTop: 2,
                            }}
                          >
                            {formatVnd(formula)}
                          </div>
                        </div>

                        <div className="field">
                          <label>Giá bán riêng (bỏ trống = công thức)</label>
                          <div style={{ display: "flex", gap: 6 }}>
                            <input
                              type="number"
                              min={0}
                              step={1000}
                              placeholder={String(formula)}
                              value={overrideInputs[p.id] ?? ""}
                              onChange={(e) =>
                                setOverrideInputs((prev) => ({
                                  ...prev,
                                  [p.id]: e.target.value,
                                }))
                              }
                            />
                            {hasOverride && (
                              <button
                                type="button"
                                className="icon-btn"
                                title="Đặt lại về công thức chung"
                                onClick={() =>
                                  setOverrideInputs((prev) => {
                                    const next = { ...prev };
                                    delete next[p.id];
                                    return next;
                                  })
                                }
                              >
                                <RotateCcw size={15} />
                              </button>
                            )}
                          </div>
                        </div>

                        <div
                          className="hero-stat-box"
                          style={{ borderColor: "var(--border-strong)" }}
                        >
                          <div style={{ fontSize: 11, color: "var(--green-bright)" }}>
                            Giá hiển thị khách
                          </div>
                          <div
                            style={{
                              fontSize: 17,
                              fontWeight: 800,
                              color: "var(--green-neon)",
                              marginTop: 2,
                            }}
                          >
                            {formatVnd(effectivePrice)}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </section>

            {products.length > 0 && (
              <button className="btn-primary" disabled={isSaving} onClick={handleSave}>
                <Save size={18} />
                {isSaving ? "Đang lưu bảng giá..." : "Lưu toàn bộ thay đổi bảng giá"}
              </button>
            )}
          </>
        )}

        {/* TAB 2: ORDERS & WARRANTY MONTHLY SHEETS */}
        {activeTab === "orders" && (
          <section style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            {/* Monthly Sheet Tabs + Export Excel */}
            <div
              className="panel-card"
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                flexWrap: "wrap",
                gap: 10,
              }}
            >
              <div className="category-strip no-scrollbar" style={{ flex: 1 }}>
                {monthlySheets.map((sheet) => {
                  const count = orders.filter((o) => o.sheet_month === sheet).length;
                  return (
                    <button
                      key={sheet}
                      className={`cat-pill ${selectedSheet === sheet ? "active" : ""}`}
                      style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
                      onClick={() => setSelectedSheet(sheet)}
                    >
                      <CalendarDays size={13} /> {sheet} ({count})
                    </button>
                  );
                })}
                <button
                  className={`cat-pill ${selectedSheet === "ALL" ? "active" : ""}`}
                  onClick={() => setSelectedSheet("ALL")}
                >
                  Tất cả tháng ({orders.length})
                </button>
              </div>

              <button
                className="btn-primary"
                style={{ width: "auto", height: 40, padding: "0 16px" }}
                disabled={isExporting}
                onClick={handleExportExcel}
              >
                <Download size={15} />
                {isExporting ? "Đang xuất..." : "Xuất Excel (.xlsx) theo tháng"}
              </button>
            </div>

            {/* Status Filter */}
            <div className="category-strip no-scrollbar">
              {[
                { key: "ALL", label: "Tất cả trạng thái" },
                { key: "ACTIVE", label: "Đang bảo hành" },
                { key: "CLAIMED", label: "Đã bảo hành" },
                { key: "EXPIRED", label: "Hết hạn BH" },
                { key: "PAID", label: "Đã thanh toán" },
                { key: "PENDING", label: "Chờ thanh toán" },
              ].map((st) => (
                <button
                  key={st.key}
                  className={`cat-pill ${orderStatusFilter === st.key ? "active" : ""}`}
                  onClick={() => setOrderStatusFilter(st.key)}
                >
                  {st.label}
                </button>
              ))}
            </div>

            {filteredOrders.length === 0 ? (
              <div className="panel-card" style={{ textAlign: "center", padding: 36 }}>
                <p style={{ color: "var(--text-secondary)", fontSize: 14 }}>
                  Chưa có đơn hàng nào trong sheet <strong>{selectedSheet}</strong>. Khi có
                  khách mua hàng, hệ thống tự động tạo &amp; lưu vào đúng sheet tháng mua!
                </p>
              </div>
            ) : (
              filteredOrders.map((o) => {
                const customerLabel =
                  o.customer_name ||
                  (o.telegram_username ? `@${o.telegram_username}` : "Khách hàng");
                const teleLabel = o.telegram_username
                  ? `@${o.telegram_username}`
                  : o.telegram_user_id
                    ? `ID: ${o.telegram_user_id}`
                    : "—";

                return (
                  <div key={o.id} className="panel-card" style={{ gap: 12 }}>
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "flex-start",
                        flexWrap: "wrap",
                        gap: 8,
                      }}
                    >
                      <div>
                        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                          <strong style={{ fontSize: 15 }}>{o.order_code}</strong>
                          <span className="status-chip">{o.sheet_month}</span>
                          {o.source_order_code && (
                            <span style={{ fontSize: 12, color: "var(--green-bright)" }}>
                              Nguồn: {o.source_order_code}
                            </span>
                          )}
                        </div>
                        <div style={{ fontSize: 13.5, fontWeight: 700, marginTop: 4 }}>
                          {o.quantity}x {o.product_name}
                        </div>
                      </div>

                      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                        <span className="status-chip">TT: {o.payment_status}</span>
                        <span
                          className="status-chip"
                          style={
                            o.effective_warranty_status === "EXPIRED"
                              ? {
                                  background: "rgba(239,68,68,0.14)",
                                  color: "#f87171",
                                  borderColor: "rgba(239,68,68,0.35)",
                                }
                              : o.effective_warranty_status === "CLAIMED"
                                ? {
                                    background: "rgba(245,158,11,0.14)",
                                    color: "#fbbf24",
                                    borderColor: "rgba(245,158,11,0.35)",
                                  }
                                : undefined
                          }
                        >
                          <ShieldCheck size={12} />
                          {o.effective_warranty_status === "ACTIVE"
                            ? "Đang bảo hành"
                            : o.effective_warranty_status === "CLAIMED"
                              ? "Đã bảo hành"
                              : "Hết hạn BH"}
                        </span>
                      </div>
                    </div>

                    {/* Customer & Warranty Details Grid */}
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: "repeat(auto-fit, minmax(155px, 1fr))",
                        gap: 8,
                      }}
                    >
                      <div className="hero-stat-box">
                        <div style={{ fontSize: 11, color: "var(--text-muted)" }}>Khách hàng</div>
                        <div style={{ fontSize: 13.5, fontWeight: 700, marginTop: 2 }}>
                          {customerLabel}
                        </div>
                        <div style={{ fontSize: 11.5, color: "var(--green-bright)" }}>
                          {teleLabel}
                        </div>
                      </div>

                      <div className="hero-stat-box">
                        <div style={{ fontSize: 11, color: "var(--text-muted)" }}>
                          Thời gian mua hàng
                        </div>
                        <div style={{ fontSize: 13, fontWeight: 700, marginTop: 2 }}>
                          {formatDateTime(o.paid_at || o.created_at)}
                        </div>
                        <div style={{ fontSize: 11.5, color: "var(--text-secondary)" }}>
                          Giá SP: {formatVnd(Number(o.total_amount))}
                        </div>
                      </div>

                      <div className="hero-stat-box">
                        <div style={{ fontSize: 11, color: "var(--text-muted)" }}>
                          Thời gian BH còn lại
                        </div>
                        <div
                          style={{
                            fontSize: 16,
                            fontWeight: 800,
                            color: o.remaining_days > 0 ? "var(--green-neon)" : "#f87171",
                            marginTop: 2,
                          }}
                        >
                          {o.remaining_days} / {o.warranty_days} ngày
                        </div>
                        <div style={{ fontSize: 11, color: "var(--text-secondary)" }}>
                          Đã dùng {o.days_used} ngày
                        </div>
                      </div>

                      <div className="hero-stat-box" style={{ borderColor: "var(--border-strong)" }}>
                        <div style={{ fontSize: 11, color: "var(--green-bright)" }}>
                          Giá bảo hành / hoàn lại
                        </div>
                        <div style={{ fontSize: 15.5, fontWeight: 800, marginTop: 2 }}>
                          {formatVnd(o.warranty_refund_value)}
                        </div>
                        <div style={{ fontSize: 11, color: "var(--text-muted)" }}>
                          Giá / ngày còn lại: {formatVnd(o.price_per_remaining_day)}
                        </div>
                      </div>
                    </div>

                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        flexWrap: "wrap",
                        gap: 8,
                        borderTop: "1px solid var(--border-subtle)",
                        paddingTop: 8,
                        fontSize: 12.5,
                        color: "var(--text-secondary)",
                      }}
                    >
                      <span>
                        Vốn: {formatVnd(Number(o.total_cost))} • Lãi:{" "}
                        <strong style={{ color: "var(--green-neon)" }}>
                          +{formatVnd(Number(o.profit_amount))}
                        </strong>
                      </span>
                      <button
                        className="btn-secondary"
                        style={{ height: 32, padding: "0 12px", fontSize: 12 }}
                        onClick={() => handleToggleWarranty(o)}
                      >
                        {o.effective_warranty_status === "CLAIMED"
                          ? "Đặt lại Đang BH"
                          : "Đánh dấu Đã bảo hành"}
                      </button>
                    </div>

                    {o.delivered_text && (
                      <pre
                        style={{
                          whiteSpace: "pre-wrap",
                          fontSize: 12,
                          color: "var(--green-bright)",
                          background: "#08120c",
                          padding: 10,
                          borderRadius: 10,
                          border: "1px solid var(--border-subtle)",
                        }}
                      >
                        {o.delivered_text}
                      </pre>
                    )}

                    {o.error_message && (
                      <div
                        style={{
                          fontSize: 12,
                          color: "#fca5a5",
                          background: "rgba(239,68,68,0.1)",
                          padding: "8px 10px",
                          borderRadius: 8,
                        }}
                      >
                        Lỗi nguồn: {o.error_message}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </section>
        )}

        {/* TAB 3: PAYOS TRANSACTIONS */}
        {activeTab === "transactions" && (
          <section style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            {filteredTransactions.length === 0 ? (
              <div className="panel-card" style={{ textAlign: "center", padding: 36 }}>
                <p style={{ color: "var(--text-secondary)", fontSize: 14 }}>
                  Chưa có giao dịch payOS nào được ghi nhận trong database.
                </p>
              </div>
            ) : (
              filteredTransactions.map((tx) => (
                <div key={tx.id} className="panel-card" style={{ gap: 8 }}>
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      flexWrap: "wrap",
                      gap: 8,
                    }}
                  >
                    <strong style={{ fontSize: 15 }}>{tx.description}</strong>
                    <span className="status-chip">{tx.status}</span>
                  </div>
                  <div
                    style={{
                      display: "flex",
                      gap: 16,
                      flexWrap: "wrap",
                      fontSize: 12.5,
                      color: "var(--text-secondary)",
                    }}
                  >
                    <span>Mã payOS: {tx.payos_order_code}</span>
                    <span>
                      Số tiền:{" "}
                      <strong style={{ color: "var(--green-neon)" }}>
                        {formatVnd(Number(tx.amount))}
                      </strong>
                    </span>
                    <span>Đã nhận: {formatVnd(Number(tx.amount_paid))}</span>
                    {tx.account_number && <span>STK: {tx.account_number}</span>}
                    <span>Tạo lúc: {formatDateTime(tx.created_at)}</span>
                  </div>
                </div>
              ))
            )}
          </section>
        )}
        {/* TAB 4: NOTIFICATIONS MANAGER */}
        {activeTab === "notifications" && (
          <section style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <form onSubmit={handleCreateNotification} className="panel-card" style={{ gap: 12 }}>
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  flexWrap: "wrap",
                  gap: 8,
                }}
              >
                <div>
                  <h2 style={{ fontSize: 16, fontWeight: 800 }}>Tạo thông báo mới lên Chuông</h2>
                  <p style={{ fontSize: 12.5, color: "var(--text-secondary)", marginTop: 2 }}>
                    Hiển thị trực tiếp trên biểu tượng Chuông của toàn bộ khách hàng Mini App.
                  </p>
                </div>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  <button
                    type="button"
                    className="btn-secondary"
                    style={{ height: 32, padding: "0 10px", fontSize: 11.5 }}
                    onClick={() => {
                      setNotifType("ADMIN");
                      setNotifTitle("Thông báo lịch hỗ trợ CSKH");
                      setNotifBody(
                        "Hiện Admin đang bận xử lý đơn lớn. Hệ thống thanh toán VietQR & giao tự động vẫn chạy 24/7, tin nhắn CSKH sẽ được phản hồi sau ít phút!"
                      );
                    }}
                  >
                    Mẫu: Shop tạm bận
                  </button>
                  <button
                    type="button"
                    className="btn-secondary"
                    style={{ height: 32, padding: "0 10px", fontSize: 11.5 }}
                    onClick={() => {
                      setNotifType("RESTOCK");
                      setNotifTitle("Đã bổ sung thêm kho tài khoản mới!");
                      setNotifBody(
                        "Shop vừa cập nhật thêm số lượng lớn gói nâng cấp chính chủ. Mời bạn vào Cửa hàng đặt ngay nhé!"
                      );
                    }}
                  >
                    Mẫu: Bổ sung kho
                  </button>
                </div>
              </div>

              <div className="category-strip no-scrollbar">
                {(
                  [
                    { key: "ADMIN", label: "Thông báo Shop" },
                    { key: "RESTOCK", label: "Bổ sung kho" },
                    { key: "PROMO", label: "Ưu đãi" },
                    { key: "SYSTEM", label: "Hệ thống" },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.key}
                    type="button"
                    className={`cat-pill ${notifType === t.key ? "active" : ""}`}
                    onClick={() => setNotifType(t.key)}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              {notifType === "RESTOCK" ? (
                <>
                  {products.length > 0 && (
                    <div className="field">
                      <label>Chọn nhanh sản phẩm đang bán (tự điền tồn kho &amp; giá bán)</label>
                      <select
                        value={restockProductId}
                        onChange={(e) => {
                          const id = e.target.value;
                          setRestockProductId(id);
                          const p = products.find((item) => item.id === id);
                          if (p) {
                            setRestockProductName(p.name);
                            setRestockStockQty(p.available != null ? String(p.available) : "");
                            setRestockPriceVnd(String(p.sellingPrice));
                            setNotifTitle("Hàng về");
                          }
                        }}
                        style={{
                          width: "100%",
                          padding: "12px 14px",
                          borderRadius: 10,
                          background: "var(--bg-card)",
                          border: "1px solid var(--border-subtle)",
                          fontSize: 14,
                        }}
                      >
                        <option value="">-- Chọn sản phẩm hoặc nhập tay bên dưới --</option>
                        {products.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} (Kho: {p.available ?? "—"} • Giá bán: {formatVnd(p.sellingPrice)})
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <div className="field">
                    <label>Tên sản phẩm hàng về *</label>
                    <input
                      value={restockProductName}
                      onChange={(e) => setRestockProductName(e.target.value)}
                      placeholder="Ví dụ: ElevenLabs Redeem 131K Credit"
                    />
                  </div>

                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))",
                      gap: 10,
                    }}
                  >
                    <div className="field">
                      <label>Thêm mới (+)</label>
                      <input
                        type="number"
                        min={1}
                        value={restockAddedQty}
                        onChange={(e) => setRestockAddedQty(e.target.value)}
                      />
                    </div>
                    <div className="field">
                      <label>Tồn kho hiện tại</label>
                      <input
                        type="number"
                        min={0}
                        value={restockStockQty}
                        onChange={(e) => setRestockStockQty(e.target.value)}
                        placeholder="1445"
                      />
                    </div>
                    <div className="field">
                      <label>Giá bán hiển thị (VNĐ)</label>
                      <input
                        type="number"
                        min={0}
                        step={1000}
                        value={restockPriceVnd}
                        onChange={(e) => setRestockPriceVnd(e.target.value)}
                        placeholder="84000"
                      />
                    </div>
                  </div>
                </>
              ) : (
                <>
                  <div className="field">
                    <label>Tiêu đề thông báo *</label>
                    <input
                      value={notifTitle}
                      onChange={(e) => setNotifTitle(e.target.value)}
                      placeholder="Ví dụ: Shop tạm nghỉ CSKH từ 22h - 7h sáng..."
                    />
                  </div>

                  <div className="field">
                    <label>Nội dung chi tiết *</label>
                    <textarea
                      rows={3}
                      value={notifBody}
                      onChange={(e) => setNotifBody(e.target.value)}
                      placeholder="Nhập nội dung thông báo gửi tới khách hàng..."
                    />
                  </div>
                </>
              )}

              <button type="submit" className="btn-primary" disabled={isCreatingNotif}>
                <Plus size={17} />
                {isCreatingNotif ? "Đang phát thông báo..." : "Đăng thông báo lên Mini App"}
              </button>
            </form>

            <div className="section-head" style={{ marginBottom: 0 }}>
              <h2 className="section-title">Thông báo đã đăng ({notifications.length})</h2>
            </div>

            {notifications.length === 0 ? (
              <div className="panel-card" style={{ textAlign: "center", padding: 32 }}>
                <p style={{ color: "var(--text-secondary)", fontSize: 13.5 }}>
                  Chưa có thông báo nào được tạo.
                </p>
              </div>
            ) : (
              notifications.map((n) => (
                <div key={n.id} className="panel-card" style={{ gap: 8 }}>
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: 8,
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <span className="status-chip">{n.type}</span>
                      <strong style={{ fontSize: 14.5 }}>{n.title}</strong>
                    </div>
                    <button
                      className="icon-btn"
                      style={{ width: 32, height: 32 }}
                      title="Xóa thông báo"
                      onClick={() => handleDeleteNotification(n.id)}
                    >
                      <Trash2 size={14} color="#f87171" />
                    </button>
                  </div>
                  <p
                    style={{
                      fontSize: 13,
                      color: "var(--text-secondary)",
                      whiteSpace: "pre-line",
                      lineHeight: 1.5,
                    }}
                  >
                    {n.body}
                  </p>
                  <span style={{ fontSize: 11.5, color: "var(--text-muted)" }}>
                    Đăng lúc: {formatDateTime(n.created_at)}
                  </span>
                </div>
              ))
            )}
          </section>
        )}
      </main>
    </div>
  );
}
