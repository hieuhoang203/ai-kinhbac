"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  BarChart3,
  Bell,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  Copy,
  CreditCard,
  Download,
  FolderKanban,
  Image as ImageIcon,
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
  Upload,
  Users,
  Wallet,
  X,
  XCircle,
} from "lucide-react";
import { formatVnd } from "@/lib/format";
import { Pagination } from "@/components/ui/Pagination";
import { ClampedText } from "@/components/ui/ClampedText";
import { AccountCredentialsBox } from "@/components/ui/AccountCredentialsBox";
import { ConfirmModal, type ConfirmTone } from "@/components/ui/ConfirmModal";
import { CustomSelect } from "@/components/ui/CustomSelect";
import { AdminAnalyticsDashboard } from "@/components/admin/AdminAnalyticsDashboard";
import { ScheduledNotificationsCard } from "@/components/admin/ScheduledNotificationsCard";

const ADMIN_PAGE_SIZE = 5;
const CUSTOMERS_QR_PAGE_SIZE = 6;
const ORDERS_PAGE_SIZE = ADMIN_PAGE_SIZE;
const NOTIFS_PAGE_SIZE = ADMIN_PAGE_SIZE;

const ORDER_STATUS_FILTERS = [
  { key: "ALL", label: "Tất cả trạng thái" },
  { key: "PAID", label: "Đã thanh toán" },
  { key: "PENDING", label: "Chờ thanh toán" },
  { key: "FAILED", label: "Lỗi nguồn" },
  { key: "ACTIVE", label: "Đang bảo hành" },
  { key: "CLAIMED", label: "Đã bảo hành" },
  { key: "EXPIRED", label: "Hết hạn BH" },
  { key: "NONE", label: "Không BH" },
] as const;

type ChipTone = "success" | "warning" | "danger" | "info" | "purple" | "neutral";

const TONE_ACCENT: Record<ChipTone, string> = {
  success: "#22c55e",
  warning: "#f59e0b",
  danger: "#ef4444",
  info: "#3b82f6",
  purple: "#a855f7",
  neutral: "#64748b",
};

function paymentStatusMeta(status: string): { label: string; tone: ChipTone } {
  switch (String(status || "").toUpperCase()) {
    case "PAID":
      return { label: "Đã thanh toán", tone: "success" };
    case "PENDING":
      return { label: "Chờ thanh toán", tone: "warning" };
    case "PROCESSING":
      return { label: "Đang xử lý", tone: "info" };
    case "CANCELLED":
      return { label: "Đã hủy", tone: "danger" };
    case "FAILED":
      return { label: "Thất bại", tone: "danger" };
    case "REFUNDED":
      return { label: "Đã hoàn tiền", tone: "purple" };
    case "EXPIRED":
      return { label: "Hết hạn TT", tone: "neutral" };
    default:
      return { label: status, tone: "neutral" };
  }
}

function fulfillmentStatusMeta(status: string): { label: string; tone: ChipTone } {
  switch (status) {
    case "FULFILLED":
      return { label: "Đã giao hàng", tone: "success" };
    case "PROCESSING":
      return { label: "Đang xử lý", tone: "info" };
    case "FAILED":
      return { label: "Lỗi nguồn", tone: "danger" };
    default:
      return { label: "Chưa giao", tone: "neutral" };
  }
}

function warrantyStatusMeta(status: string): { label: string; tone: ChipTone } {
  switch (status) {
    case "NONE":
      return { label: "Không bảo hành", tone: "neutral" };
    case "ACTIVE":
      return { label: "Đang bảo hành", tone: "info" };
    case "CLAIMED":
      return { label: "Đã bảo hành", tone: "purple" };
    default:
      return { label: "Hết hạn BH", tone: "neutral" };
  }
}

type AdminTab =
  | "dashboard"
  | "pricing"
  | "categories"
  | "orders"
  | "transactions"
  | "source-logs"
  | "notifications"
  | "withdrawals"
  | "coupons";

interface AdminCategoryRow {
  id: number;
  slug: string;
  name: string;
  description: string | null;
  imageUrl: string | null;
  sortOrder: number;
  isActive: boolean;
  productCount: number;
}

interface AdminWithdrawalRow {
  id: number;
  request_code: string;
  telegram_user_id: string | number;
  telegram_username: string | null;
  customer_name: string | null;
  amount: string | number;
  qr_image_url: string;
  bank_note: string | null;
  status: "PENDING" | "APPROVED" | "REJECTED";
  admin_note: string | null;
  created_at: string;
  processed_at: string | null;
  current_balance: string | number;
  referral_count: number;
  total_orders: number;
}

interface AdminCustomerQrRow {
  telegram_user_id: string | number;
  telegram_username: string | null;
  full_name: string | null;
  total_orders: number;
  total_spent: string | number;
  referral_count: number;
  reward_balance: string | number;
  qr_image_url: string | null;
  bank_note: string | null;
  last_seen_at: string;
}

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
  sourceCode?: "ALTIVOX" | "LEHAI" | "CAT_AI" | "YUMIKO_SHOP" | "MATRIX_DIGITAL" | string;
  available: number | null;
  costPrice: number;
  formulaPrice: number;
  overridePrice: number | null;
  sellingPrice: number;
  profit: number;
  imageUrl?: string | null;
  categoryImageUrl?: string | null;
}

interface PricingConfig {
  markupPercent: number;
  markupFixed: number;
  roundStep: number;
  overrides: Record<string, number>;
  images?: Record<string, string>;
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
  has_warranty?: boolean;
  warranty_label?: string;
  warranty_unit?: "NONE" | "H" | "D" | "W" | "M" | "Y";
  remaining_display?: string;
  used_display?: string;
  remaining_percent?: number;
  unit_label?: "giờ" | "ngày";
  warranty_days: number;
  days_used: number;
  remaining_days: number;
  daily_price: number;
  warranty_refund_value: number;
  price_per_remaining_day: number;
  effective_warranty_status: "NONE" | "ACTIVE" | "CLAIMED" | "EXPIRED";
  warranty_note: string | null;
  sheet_month: string;
  customer_email: string | null;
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

interface AdminSourceLogRow {
  id: number;
  source_code: string;
  method: string;
  url: string;
  request_body: string | null;
  request_headers: string | null;
  response_status: number | null;
  response_body: string | null;
  duration_ms: number | null;
  attempt: number;
  order_code: string | null;
  error: string | null;
  created_at: string;
}

function formatDateTime(iso?: string | null): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString("vi-VN", {
      timeZone: "Asia/Ho_Chi_Minh",
    });
  } catch {
    return iso;
  }
}

export default function AdminPricingPage() {
  const [authenticated, setAuthenticated] = useState<boolean | null>(null);
  const [password, setPassword] = useState("");
  const [authError, setAuthError] = useState<string | null>(null);
  const [isLoggingIn, setIsLoggingIn] = useState(false);

  const [activeTab, setActiveTab] = useState<AdminTab>("dashboard");

  // Pricing state
  const [products, setProducts] = useState<AdminPricingProduct[]>([]);
  const [markupPercent, setMarkupPercent] = useState<number>(20);
  const [markupFixed, setMarkupFixed] = useState<number>(0);
  const [roundStep, setRoundStep] = useState<number>(1000);
  const [overrideInputs, setOverrideInputs] = useState<Record<string, string>>({});
  const [imageInputs, setImageInputs] = useState<Record<string, string>>({});
  const [uploadingProductId, setUploadingProductId] = useState<string | null>(null);

  // Orders & Transactions state
  const [summary, setSummary] = useState<AdminSummary | null>(null);
  const [monthlySheets, setMonthlySheets] = useState<string[]>([]);
  const [selectedSheet, setSelectedSheet] = useState<string>("ALL");
  const [orders, setOrders] = useState<AdminOrderRow[]>([]);
  const [transactions, setTransactions] = useState<AdminTransactionRow[]>([]);
  const [orderStatusFilter, setOrderStatusFilter] = useState<string>("ALL");
  const [orderPage, setOrderPage] = useState(1);
  const [pricingPage, setPricingPage] = useState(1);
  const [catPage, setCatPage] = useState(1);
  const [txPage, setTxPage] = useState(1);
  const [sourceLogPage, setSourceLogPage] = useState(1);
  const [wdPage, setWdPage] = useState(1);
  const [custQrPage, setCustQrPage] = useState(1);
  const [editingCredOrderId, setEditingCredOrderId] = useState<number | null>(null);
  const [editDeliveredText, setEditDeliveredText] = useState("");
  const [editCustomerEmail, setEditCustomerEmail] = useState("");
  const [isSavingCred, setIsSavingCred] = useState(false);
  const [retryingOrderId, setRetryingOrderId] = useState<number | null>(null);
  const [isAutoRetryingAll, setIsAutoRetryingAll] = useState(false);
  const [isExporting, setIsExporting] = useState(false);

  // Notifications admin state
  const [notifications, setNotifications] = useState<AdminNotificationRow[]>([]);
  const [notifPage, setNotifPage] = useState(1);
  const [notifTitle, setNotifTitle] = useState("");
  const [notifBody, setNotifBody] = useState("");
  const [notifType, setNotifType] = useState<"ADMIN" | "RESTOCK" | "PROMO" | "SYSTEM">("ADMIN");
  const [restockProductId, setRestockProductId] = useState("");
  const [restockProductName, setRestockProductName] = useState("");
  const [restockAddedQty, setRestockAddedQty] = useState("10");
  const [restockStockQty, setRestockStockQty] = useState("");
  const [restockPriceVnd, setRestockPriceVnd] = useState("");
  const [broadcastToTelegram, setBroadcastToTelegram] = useState(false);
  const [isCreatingNotif, setIsCreatingNotif] = useState(false);

  // Coupons state
  const [coupons, setCoupons] = useState<
    Array<{
      id: number;
      code: string;
      description: string | null;
      discount_type: "FIXED" | "PERCENT";
      discount_value: string | number;
      max_discount_amount: string | number | null;
      min_order_amount: string | number;
      max_uses: number | null;
      used_count: number;
      per_user_limit: number;
      first_order_only: boolean;
      expires_at: string | null;
      is_active: boolean;
      created_at: string;
    }>
  >([]);
  const [couponPage, setCouponPage] = useState(1);
  const [newCouponCode, setNewCouponCode] = useState("");
  const [newCouponType, setNewCouponType] = useState<"FIXED" | "PERCENT">("FIXED");
  const [newCouponValue, setNewCouponValue] = useState("5000");
  const [newCouponMaxDiscount, setNewCouponMaxDiscount] = useState("10000");
  const [newCouponMinOrder, setNewCouponMinOrder] = useState("50000");
  const [newCouponMaxUses, setNewCouponMaxUses] = useState("100");
  const [newCouponPerUser, setNewCouponPerUser] = useState("1");
  const [newCouponFirstOnly, setNewCouponFirstOnly] = useState(true);
  const [newCouponNotifyInApp, setNewCouponNotifyInApp] = useState(true);
  const [newCouponBroadcastTelegram, setNewCouponBroadcastTelegram] = useState(false);
  const [isCouponModalOpen, setIsCouponModalOpen] = useState(false);
  const [isCategoryModalOpen, setIsCategoryModalOpen] = useState(false);
  const [isNotifModalOpen, setIsNotifModalOpen] = useState(false);
  const [hideUnpaidOrders, setHideUnpaidOrders] = useState(true);
  const [hideUnpaidTx, setHideUnpaidTx] = useState(true);
  const [isCleaningExpired, setIsCleaningExpired] = useState(false);
  const [confirmDialog, setConfirmDialog] = useState<{
    title: string;
    description?: string;
    confirmLabel?: string;
    tone?: ConfirmTone;
    onConfirm: () => Promise<void> | void;
  } | null>(null);
  const [isConfirmBusy, setIsConfirmBusy] = useState(false);
  const [newCouponExpires, setNewCouponExpires] = useState("");
  const [newCouponDesc, setNewCouponDesc] = useState("");
  const [isCreatingCoupon, setIsCreatingCoupon] = useState(false);

  // Withdrawals & Customer QR state
  const [withdrawals, setWithdrawals] = useState<AdminWithdrawalRow[]>([]);
  const [customersWithQr, setCustomersWithQr] = useState<AdminCustomerQrRow[]>([]);
  const [processingWdId, setProcessingWdId] = useState<number | null>(null);
  const [wdNotes, setWdNotes] = useState<Record<number, string>>({});

  // Product Categories state
  const [categories, setCategories] = useState<AdminCategoryRow[]>([]);
  const [altivoxCats, setAltivoxCats] = useState<
    Array<{
      sourceCode: "ALTIVOX" | "LEHAI" | string;
      categoryKey: string;
      displayName: string;
      productCount: number;
      inStockCount: number;
      enabled: boolean;
      targetGroupName: string;
      isCustomOverride: boolean;
      sampleProducts?: string[];
    }>
  >([]);
  const [sourceScanStatuses, setSourceScanStatuses] = useState<
    Array<{
      sourceCode: string;
      label: string;
      configured: boolean;
      ok: boolean;
      totalProducts: number;
      error?: string;
    }>
  >([]);
  const [altivoxGroupDrafts, setAltivoxGroupDrafts] = useState<Record<string, string>>({});
  const [altivoxCatSearch, setAltivoxCatSearch] = useState("");
  const [altivoxCatFilter, setAltivoxCatFilter] = useState<"ALL" | "ENABLED" | "DISABLED">("ALL");
  const [sourceCatProviderFilter, setSourceCatProviderFilter] = useState<"ALL" | "ALTIVOX" | "LEHAI">("ALL");
  const [altivoxCatPage, setAltivoxCatPage] = useState(1);
  const [isAltivoxPanelOpen, setIsAltivoxPanelOpen] = useState(false);
  const [isLoadingAltivoxCats, setIsLoadingAltivoxCats] = useState(false);
  const [togglingAltivoxKey, setTogglingAltivoxKey] = useState<string | null>(null);
  const [sourceLogs, setSourceLogs] = useState<AdminSourceLogRow[]>([]);
  const [sourceLogFilter, setSourceLogFilter] = useState<"ALL" | "ALTIVOX" | "LEHAI">("ALL");
  const [expandedLogId, setExpandedLogId] = useState<number | null>(null);
  const [categoryDrafts, setCategoryDrafts] = useState<
    Record<number, { name: string; description: string; imageUrl: string; sortOrder: number }>
  >({});
  const [uploadingCatId, setUploadingCatId] = useState<number | null>(null);
  const [savingCatId, setSavingCatId] = useState<number | null>(null);
  const [newCatName, setNewCatName] = useState("");
  const [newCatDesc, setNewCatDesc] = useState("");
  const [newCatSort, setNewCatSort] = useState("50");
  const [isCreatingCat, setIsCreatingCat] = useState(false);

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
      const [pricingRes, ordersRes, notifsRes, wdRes, catsRes] = await Promise.all([
        fetch("/api/admin/pricing", { cache: "no-store", headers }),
        fetch("/api/admin/orders", { cache: "no-store", headers }),
        fetch("/api/admin/notifications", { cache: "no-store", headers }),
        fetch("/api/admin/withdrawals", { cache: "no-store", headers }),
        fetch("/api/admin/categories", { cache: "no-store", headers }),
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
          setImageInputs(pricingJson.config.images || {});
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

      const wdJson = (await wdRes.json()) as {
        success?: boolean;
        withdrawals?: AdminWithdrawalRow[];
        customers?: AdminCustomerQrRow[];
      };
      if (wdRes.ok && wdJson.success) {
        setWithdrawals(wdJson.withdrawals ?? []);
        setCustomersWithQr(wdJson.customers ?? []);
      }

      const catsJson = (await catsRes.json()) as {
        success?: boolean;
        categories?: AdminCategoryRow[];
      };
      if (catsRes.ok && catsJson.success) {
        const list = catsJson.categories ?? [];
        setCategories(list);
        const drafts: Record<
          number,
          { name: string; description: string; imageUrl: string; sortOrder: number }
        > = {};
        for (const c of list) {
          drafts[c.id] = {
            name: c.name,
            description: c.description || "",
            imageUrl: c.imageUrl || "",
            sortOrder: c.sortOrder ?? 0,
          };
        }
        setCategoryDrafts(drafts);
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

  // Source API logs are loaded lazily when the tab is opened (and on refresh).
  const loadSourceLogs = useCallback(async () => {
    try {
      const res = await fetch(
        `/api/admin/source-logs?source=${sourceLogFilter}`,
        { cache: "no-store", headers: getAuthHeaders() }
      );
      if (res.status === 401) {
        setAuthenticated(false);
        return;
      }
      const json = (await res.json()) as { success?: boolean; logs?: AdminSourceLogRow[] };
      if (res.ok && json.success) {
        setSourceLogs(json.logs ?? []);
      }
    } catch {
      // keep previous logs on transient failure
    }
  }, [sourceLogFilter]);

  const loadAltivoxCategories = useCallback(async () => {
    setIsLoadingAltivoxCats(true);
    try {
      const res = await fetch("/api/admin/source-categories", {
        cache: "no-store",
        headers: getAuthHeaders(),
      });
      if (res.status === 401) {
        setAuthenticated(false);
        return;
      }
      const json = (await res.json().catch(() => null)) as {
        success?: boolean;
        sources?: Array<{
          sourceCode: string;
          label: string;
          configured: boolean;
          ok: boolean;
          totalProducts: number;
          error?: string;
        }>;
        categories?: Array<{
          sourceCode?: string;
          categoryKey: string;
          displayName: string;
          productCount: number;
          inStockCount: number;
          enabled: boolean;
          targetGroupName: string;
          isCustomOverride: boolean;
          sampleProducts?: string[];
        }>;
      } | null;
      if (res.ok && json?.success && Array.isArray(json.categories)) {
        setAltivoxCats(
          json.categories.map((c) => ({
            ...c,
            sourceCode: c.sourceCode || (c.categoryKey.startsWith("lehai:") ? "LEHAI" : "ALTIVOX"),
          }))
        );
        if (Array.isArray(json.sources)) {
          setSourceScanStatuses(json.sources);
        }
        const drafts: Record<string, string> = {};
        for (const c of json.categories) {
          drafts[c.categoryKey] = c.targetGroupName || "";
        }
        setAltivoxGroupDrafts(drafts);
      }
    } catch {
      // keep previous list on transient error
    } finally {
      setIsLoadingAltivoxCats(false);
    }
  }, []);

  const handleToggleAltivoxCategory = async (item: {
    sourceCode?: string;
    categoryKey: string;
    displayName: string;
    enabled: boolean;
  }) => {
    const nextEnabled = !item.enabled;
    setTogglingAltivoxKey(item.categoryKey);
    try {
      const res = await fetch("/api/admin/source-categories", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          ...getAuthHeaders(),
        },
        body: JSON.stringify({
          sourceCode: item.sourceCode,
          categoryKey: item.categoryKey,
          displayName: item.displayName,
          enabled: nextEnabled,
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        success?: boolean;
        message?: string;
      } | null;
      if (res.ok && json?.success) {
        setAltivoxCats((prev) =>
          prev.map((c) =>
            c.categoryKey === item.categoryKey
              ? { ...c, enabled: nextEnabled, isCustomOverride: true }
              : c
          )
        );
        showToast(
          json.message ||
            (nextEnabled ? `Đã BẬT ${item.displayName}` : `Đã TẮT ${item.displayName}`)
        );
        await loadAllAdminData();
      } else {
        showToast(json?.message || "Không thể cập nhật trạng thái danh mục");
      }
    } catch {
      showToast("Lỗi kết nối khi cập nhật danh mục Altivox");
    } finally {
      setTogglingAltivoxKey(null);
    }
  };

  const handleSaveAltivoxCategoryGroup = async (
    item: {
      sourceCode?: string;
      categoryKey: string;
      displayName: string;
      enabled: boolean;
    },
    explicitGroup?: string
  ) => {
    const targetGroupName = (
      explicitGroup !== undefined ? explicitGroup : (altivoxGroupDrafts[item.categoryKey] ?? "")
    ).trim();
    setTogglingAltivoxKey(item.categoryKey);
    try {
      const res = await fetch("/api/admin/source-categories", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          ...getAuthHeaders(),
        },
        body: JSON.stringify({
          sourceCode: item.sourceCode,
          categoryKey: item.categoryKey,
          displayName: item.displayName,
          enabled: item.enabled,
          targetGroupName,
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        success?: boolean;
        enabled?: boolean;
        message?: string;
      } | null;
      if (res.ok && json?.success) {
        setAltivoxCats((prev) =>
          prev.map((c) =>
            c.categoryKey === item.categoryKey
              ? {
                  ...c,
                  enabled: json.enabled !== undefined ? json.enabled : c.enabled,
                  targetGroupName,
                  isCustomOverride: true,
                }
              : c
          )
        );
        setAltivoxGroupDrafts((prev) => ({ ...prev, [item.categoryKey]: targetGroupName }));
        showToast(json.message || "Đã cập nhật nhóm gộp!");
        await loadAllAdminData();
      } else {
        showToast(json?.message || "Không thể lưu nhóm gộp");
      }
    } catch {
      showToast("Lỗi kết nối khi lưu nhóm gộp");
    } finally {
      setTogglingAltivoxKey(null);
    }
  };

  useEffect(() => {
    if (authenticated && activeTab === "categories") {
      loadAltivoxCategories();
    }
  }, [authenticated, activeTab, loadAltivoxCategories]);

  const loadCoupons = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/coupons", {
        cache: "no-store",
        headers: getAuthHeaders(),
      });
      if (res.status === 401) {
        setAuthenticated(false);
        return;
      }
      const json = (await res.json().catch(() => null)) as {
        success?: boolean;
        coupons?: typeof coupons;
      } | null;
      if (res.ok && json?.success && Array.isArray(json.coupons)) {
        setCoupons(json.coupons);
      }
    } catch {
      // ignore transient error
    }
  }, []);

  const handleCreateCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCouponCode.trim()) {
      showToast("Vui lòng nhập mã giảm giá (vd: NEW5K)");
      return;
    }
    setIsCreatingCoupon(true);
    try {
      const res = await fetch("/api/admin/coupons", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...getAuthHeaders(),
        },
        body: JSON.stringify({
          code: newCouponCode.trim(),
          description: newCouponDesc.trim() || undefined,
          discountType: newCouponType,
          discountValue: Number(newCouponValue || 0),
          maxDiscountAmount:
            newCouponType === "PERCENT" ? Number(newCouponMaxDiscount || 0) : null,
          minOrderAmount: Number(newCouponMinOrder || 0),
          maxUses: newCouponMaxUses.trim() ? Number(newCouponMaxUses) : null,
          perUserLimit: Number(newCouponPerUser || 1),
          firstOrderOnly: newCouponFirstOnly,
          expiresAt: newCouponExpires.trim() || null,
          notifyInApp: newCouponNotifyInApp,
          broadcastToTelegram: newCouponBroadcastTelegram,
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        success?: boolean;
        message?: string;
        notificationCreated?: boolean;
      } | null;
      if (res.ok && json?.success) {
        showToast(json.message || "Đã tạo mã giảm giá!");
        setNewCouponCode("");
        setNewCouponDesc("");
        setIsCouponModalOpen(false);
        await loadCoupons();
        if (json.notificationCreated) {
          const nRes = await fetch("/api/admin/notifications", {
            headers: getAuthHeaders(),
            cache: "no-store",
          });
          const nJson = (await nRes.json().catch(() => null)) as {
            success?: boolean;
            notifications?: AdminNotificationRow[];
          } | null;
          if (nRes.ok && nJson?.success && Array.isArray(nJson.notifications)) {
            setNotifications(nJson.notifications);
          }
        }
      } else {
        showToast(json?.message || "Không thể tạo mã giảm giá");
      }
    } catch {
      showToast("Lỗi kết nối khi tạo mã giảm giá");
    } finally {
      setIsCreatingCoupon(false);
    }
  };

  const handleToggleCoupon = async (id: number, currentActive: boolean) => {
    try {
      const res = await fetch("/api/admin/coupons", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          ...getAuthHeaders(),
        },
        body: JSON.stringify({ id, isActive: !currentActive }),
      });
      if (res.ok) {
        setCoupons((prev) =>
          prev.map((c) => (c.id === id ? { ...c, is_active: !currentActive } : c))
        );
        showToast(!currentActive ? "Đã bật mã giảm giá" : "Đã tạm khóa mã giảm giá");
      }
    } catch {
      showToast("Không thể cập nhật trạng thái mã");
    }
  };

  const handleDeleteCoupon = (id: number, code: string) => {
    setConfirmDialog({
      title: `Xóa mã giảm giá "${code}"?`,
      description: "Mã giảm giá này sẽ bị xóa vĩnh viễn và khách hàng sẽ không thể áp dụng nữa.",
      confirmLabel: "Xóa mã",
      tone: "danger",
      onConfirm: async () => {
        try {
          const res = await fetch(`/api/admin/coupons?id=${id}`, {
            method: "DELETE",
            headers: getAuthHeaders(),
          });
          if (res.ok) {
            setCoupons((prev) => prev.filter((c) => c.id !== id));
            showToast(`Đã xóa mã ${code}`);
          }
        } catch {
          showToast("Không thể xóa mã giảm giá");
        }
      },
    });
  };

  useEffect(() => {
    if (authenticated && activeTab === "coupons") {
      loadCoupons();
    }
  }, [authenticated, activeTab, loadCoupons]);

  useEffect(() => {
    if (authenticated && activeTab === "source-logs") {
      loadSourceLogs();
    }
  }, [authenticated, activeTab, loadSourceLogs]);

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

  const handleUploadProductImage = async (productId: string, file: File) => {
    setUploadingProductId(productId);
    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("productId", productId);

      const res = await fetch("/api/admin/upload", {
        method: "POST",
        headers: getAuthHeaders(),
        body: formData,
      });

      const json = (await res.json()) as {
        success?: boolean;
        url?: string;
        message?: string;
      };

      if (!res.ok || !json.success || !json.url) {
        showToast(json.message || "Upload ảnh lên Cloudinary thất bại");
        return;
      }

      setImageInputs((prev) => ({ ...prev, [productId]: json.url! }));
      showToast("Đã tải ảnh lên Cloudinary (ai-store)! Nhấn 'Lưu bảng giá' để áp dụng.");
    } catch {
      showToast("Lỗi kết nối khi upload ảnh lên Cloudinary");
    } finally {
      setUploadingProductId(null);
    }
  };

  const handleUploadCategoryImage = async (catId: number, slug: string, file: File) => {
    if (!file.type.startsWith("image/")) {
      showToast("Vui lòng chọn file ảnh (PNG, JPG, WebP)");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      showToast("Ảnh quá lớn (tối đa 5MB)");
      return;
    }
    setUploadingCatId(catId);
    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("productId", `cat_${slug}`);
      const res = await fetch("/api/admin/upload", {
        method: "POST",
        headers: getAuthHeaders(),
        body: formData,
      });
      const json = (await res.json()) as {
        success?: boolean;
        url?: string;
        message?: string;
      };
      if (!res.ok || !json.success || !json.url) {
        showToast(json.message || "Tải ảnh loại sản phẩm thất bại");
        return;
      }
      setCategoryDrafts((prev) => {
        const curr = prev[catId] || { name: slug, description: "", imageUrl: "", sortOrder: 0 };
        return { ...prev, [catId]: { ...curr, imageUrl: json.url! } };
      });
      showToast("Đã tải ảnh lên Cloudinary! Bấm 'Lưu loại' để áp dụng cho toàn bộ sản phẩm cùng loại.");
    } catch {
      showToast("Lỗi kết nối khi upload ảnh loại sản phẩm");
    } finally {
      setUploadingCatId(null);
    }
  };

  const handleSaveCategory = async (cat: AdminCategoryRow) => {
    const draft = categoryDrafts[cat.id];
    if (!draft || !draft.name.trim()) {
      showToast("Tên loại sản phẩm không được để trống");
      return;
    }
    setSavingCatId(cat.id);
    try {
      const res = await fetch("/api/admin/categories", {
        method: "PUT",
        headers: { "Content-Type": "application/json", ...getAuthHeaders() },
        body: JSON.stringify({
          id: cat.id,
          slug: cat.slug,
          name: draft.name.trim(),
          description: draft.description.trim() || null,
          imageUrl: draft.imageUrl.trim() || null,
          sortOrder: Number(draft.sortOrder || 0),
          isActive: true,
        }),
      });
      const json = (await res.json()) as { success?: boolean; message?: string };
      if (!res.ok || !json.success) {
        showToast(json.message || "Lưu loại sản phẩm thất bại");
        return;
      }
      showToast(`Đã lưu loại "${draft.name.trim()}"! Tất cả sản phẩm cùng loại đã kế thừa ảnh.`);
      await loadAllAdminData();
    } catch {
      showToast("Lỗi kết nối khi lưu loại sản phẩm");
    } finally {
      setSavingCatId(null);
    }
  };

  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCatName.trim()) {
      showToast("Nhập tên loại sản phẩm mới");
      return;
    }
    setIsCreatingCat(true);
    try {
      const res = await fetch("/api/admin/categories", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...getAuthHeaders() },
        body: JSON.stringify({
          name: newCatName.trim(),
          description: newCatDesc.trim() || null,
          sortOrder: Number(newCatSort || 50),
        }),
      });
      const json = (await res.json()) as { success?: boolean; message?: string };
      if (!res.ok || !json.success) {
        showToast(json.message || "Tạo loại sản phẩm thất bại");
        return;
      }
      setNewCatName("");
      setNewCatDesc("");
      setNewCatSort("50");
      setIsCategoryModalOpen(false);
      showToast("Đã thêm loại sản phẩm mới!");
      await loadAllAdminData();
    } catch {
      showToast("Lỗi kết nối khi tạo loại sản phẩm");
    } finally {
      setIsCreatingCat(false);
    }
  };

  const handleDeleteCategory = (cat: AdminCategoryRow) => {
    setConfirmDialog({
      title: `Xóa loại sản phẩm "${cat.name}"?`,
      description: "Thao tác này sẽ xóa thẻ danh mục và ảnh bìa kế thừa của loại sản phẩm này.",
      confirmLabel: "Xóa loại",
      tone: "danger",
      onConfirm: async () => {
        try {
          const res = await fetch(`/api/admin/categories?id=${cat.id}`, {
            method: "DELETE",
            headers: getAuthHeaders(),
          });
          if (res.ok) {
            showToast(`Đã xóa loại "${cat.name}"`);
            await loadAllAdminData();
          }
        } catch {
          showToast("Không thể xóa loại sản phẩm");
        }
      },
    });
  };

  const handleSave = async () => {
    setIsSaving(true);
    try {
      const overrides = buildOverridesObject();
      const images: Record<string, string> = {};
      for (const [id, url] of Object.entries(imageInputs)) {
        if (url.trim()) images[id] = url.trim();
      }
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
          images,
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

  const handleRetryFailedOrder = (order: AdminOrderRow) => {
    const buyerLabel =
      order.customer_name ||
      (order.telegram_username ? `@${order.telegram_username}` : order.telegram_user_id || "Khách hàng");
    setConfirmDialog({
      title: `Mua & giao lại đơn ${order.order_code}?`,
      description:
        `Xác nhận mua lại nguồn Altivox và giao tài khoản cho ĐÚNG khách:\n\n` +
        `• Sản phẩm: ${order.quantity}x ${order.product_name}\n` +
        `• Khách nhận: ${buyerLabel}\n` +
        `• Giá vốn: ${formatVnd(Number(order.total_cost))}`,
      confirmLabel: "Mua & giao ngay",
      tone: "warning",
      onConfirm: async () => {
        setRetryingOrderId(order.id);
        try {
          const res = await fetch("/api/admin/orders/retry", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              ...getAuthHeaders(),
            },
            body: JSON.stringify({ orderId: order.id }),
          });
          const json = (await res.json().catch(() => null)) as {
            success?: boolean;
            message?: string;
          } | null;
          if (res.ok && json?.success) {
            showToast(json.message || `Đã mua lại & giao thành công đơn ${order.order_code}`);
          } else {
            showToast(json?.message || "Chưa thể mua lại nguồn cho đơn này");
          }
          await loadAllAdminData();
        } catch {
          showToast("Lỗi kết nối khi gọi lại nguồn giao hàng");
        } finally {
          setRetryingOrderId(null);
        }
      },
    });
  };

  const handleAutoRetryAllFailed = async () => {
    setIsAutoRetryingAll(true);
    try {
      const res = await fetch("/api/admin/orders/retry", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...getAuthHeaders(),
        },
        body: JSON.stringify({ autoAll: true }),
      });
      const json = (await res.json().catch(() => null)) as {
        success?: boolean;
        message?: string;
      } | null;
      showToast(json?.message || "Đã chạy Auto-Retry đơn lỗi");
      await loadAllAdminData();
    } catch {
      showToast("Lỗi kết nối khi chạy Auto-Retry");
    } finally {
      setIsAutoRetryingAll(false);
    }
  };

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
            broadcastToTelegram,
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
            broadcastToTelegram,
          };

      const res = await fetch("/api/admin/notifications", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...getAuthHeaders(),
        },
        body: JSON.stringify(payload),
      });
      const json = (await res.json()) as {
        success?: boolean;
        message?: string;
        broadcast?: { total: number; sent: number; failed: number } | null;
      };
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
      setBroadcastToTelegram(false);
      setIsNotifModalOpen(false);
      showToast(
        json.broadcast
          ? `Đã đăng thông báo & gửi Telegram tới ${json.broadcast.sent}/${json.broadcast.total} khách!`
          : "Đã phát thông báo lên chuông Mini App!"
      );
      await loadAllAdminData();
    } catch {
      showToast("Lỗi kết nối khi tạo thông báo");
    } finally {
      setIsCreatingNotif(false);
    }
  };

  const handleDeleteNotification = (id: number) => {
    setConfirmDialog({
      title: "Xóa thông báo này?",
      description: "Thông báo sẽ biến mất khỏi danh sách chuông của khách hàng trên Mini App & Web.",
      confirmLabel: "Xóa thông báo",
      tone: "danger",
      onConfirm: async () => {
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
      },
    });
  };

  const handleProcessWithdrawal = async (
    id: number,
    action: "APPROVE" | "REJECT"
  ) => {
    setProcessingWdId(id);
    try {
      const res = await fetch("/api/admin/withdrawals", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          ...getAuthHeaders(),
        },
        body: JSON.stringify({
          id,
          action,
          adminNote: wdNotes[id] || undefined,
        }),
      });
      const json = (await res.json()) as { success?: boolean; message?: string };
      if (!res.ok || !json.success) {
        showToast(json.message || "Xử lý yêu cầu rút tiền thất bại");
        return;
      }
      showToast(
        action === "APPROVE"
          ? "Đã xác nhận chuyển khoản & gửi thông báo Telegram tới khách!"
          : "Đã từ chối & tự động hoàn tiền về ví khách!"
      );
      await loadAllAdminData();
    } catch {
      showToast("Lỗi kết nối khi xử lý yêu cầu rút tiền");
    } finally {
      setProcessingWdId(null);
    }
  };

  const handleExportExcel = async () => {
    setIsExporting(true);
    try {
      const res = await fetch(
        `/api/admin/orders/export?status=${encodeURIComponent(orderStatusFilter)}`,
        { headers: getAuthHeaders() }
      );
      if (!res.ok) {
        showToast("Xuất file Excel thất bại");
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download =
        orderStatusFilter === "ALL"
          ? "AI_KinhBAC_BaoHanh_TheoThang.xlsx"
          : `AI_KinhBAC_BaoHanh_${orderStatusFilter}.xlsx`;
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

  const handleSaveOrderCredentials = async (orderId: number) => {
    setIsSavingCred(true);
    try {
      const res = await fetch("/api/admin/orders", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          ...getAuthHeaders(),
        },
        body: JSON.stringify({
          id: orderId,
          deliveredText: editDeliveredText,
          customerEmail: editCustomerEmail,
        }),
      });
      const json = (await res.json()) as { success?: boolean; message?: string };
      if (!res.ok || !json.success) {
        showToast(json.message || "Lưu thông tin tài khoản thất bại");
        return;
      }
      showToast("Đã lưu thông tin tài khoản cho đơn hàng!");
      setEditingCredOrderId(null);
      await loadAllAdminData();
    } catch {
      showToast("Lỗi kết nối khi lưu thông tin tài khoản");
    } finally {
      setIsSavingCred(false);
    }
  };

  const handleCleanupExpiredOrders = () => {
    setConfirmDialog({
      title: "Dọn đơn & giao dịch hết hạn?",
      description:
        "Xóa toàn bộ đơn hàng & giao dịch đã hết hạn (chưa thanh toán quá 10 phút).\n\nLưu ý: Các đơn đã thanh toán (PAID) được bảo vệ tuyệt đối, không bị ảnh hưởng.",
      confirmLabel: "Dọn ngay",
      tone: "danger",
      onConfirm: async () => {
        setIsCleaningExpired(true);
        try {
          const res = await fetch("/api/admin/orders?olderThanMinutes=10", {
            method: "DELETE",
            headers: getAuthHeaders(),
          });
          const json = (await res.json().catch(() => null)) as {
            success?: boolean;
            message?: string;
          } | null;
          if (res.ok && json?.success) {
            showToast(json.message || "Đã dọn đơn hết hạn!");
            await loadAllAdminData();
          } else {
            showToast(json?.message || "Không thể dọn đơn hết hạn");
          }
        } catch {
          showToast("Lỗi kết nối khi dọn đơn hết hạn");
        } finally {
          setIsCleaningExpired(false);
        }
      },
    });
  };

  const abandonedOrderCount = useMemo(
    () =>
      orders.filter(
        (o) =>
          (o.payment_status === "PENDING" ||
            o.payment_status === "EXPIRED" ||
            o.payment_status === "CANCELLED") &&
          o.fulfillment_status === "PENDING"
      ).length,
    [orders]
  );

  const expiredOrderCount = useMemo(
    () =>
      orders.filter(
        (o) =>
          (o.payment_status === "EXPIRED" || o.payment_status === "CANCELLED") &&
          o.fulfillment_status === "PENDING"
      ).length,
    [orders]
  );

  const abandonedTxCount = useMemo(
    () =>
      transactions.filter(
        (t) =>
          (t.status === "PENDING" || t.status === "EXPIRED" || t.status === "CANCELLED") &&
          Number(t.amount_paid || 0) === 0
      ).length,
    [transactions]
  );

  const expiredTxCount = useMemo(
    () =>
      transactions.filter(
        (t) =>
          (t.status === "EXPIRED" || t.status === "CANCELLED") &&
          Number(t.amount_paid || 0) === 0
      ).length,
    [transactions]
  );

  const filteredOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return orders.filter((o) => {
      const matchSheet = selectedSheet === "ALL" || o.sheet_month === selectedSheet;
      const isAbandoned =
        (o.payment_status === "PENDING" ||
          o.payment_status === "EXPIRED" ||
          o.payment_status === "CANCELLED") &&
        o.fulfillment_status === "PENDING";
      if (orderStatusFilter === "ALL" && hideUnpaidOrders && isAbandoned) {
        return false;
      }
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
        (o.customer_email ?? "").toLowerCase().includes(q) ||
        (o.delivered_text ?? "").toLowerCase().includes(q) ||
        (o.telegram_username ?? "").toLowerCase().includes(q) ||
        String(o.telegram_user_id ?? "").includes(q);
      return matchSheet && matchStatus && matchQ;
    });
  }, [orders, selectedSheet, orderStatusFilter, hideUnpaidOrders, searchQuery]);

  const filteredTransactions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return transactions.filter((t) => {
      const isAbandoned =
        (t.status === "PENDING" || t.status === "EXPIRED" || t.status === "CANCELLED") &&
        Number(t.amount_paid || 0) === 0;
      if (hideUnpaidTx && isAbandoned) return false;
      if (!q) return true;
      return (
        t.description.toLowerCase().includes(q) ||
        String(t.payos_order_code).includes(q) ||
        t.status.toLowerCase().includes(q)
      );
    });
  }, [transactions, hideUnpaidTx, searchQuery]);

  const filteredCategories = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return categories;
    return categories.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.slug.toLowerCase().includes(q) ||
        (c.description || "").toLowerCase().includes(q)
    );
  }, [categories, searchQuery]);

  const filteredSourceLogs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return sourceLogs;
    return sourceLogs.filter(
      (l) =>
        l.source_code.toLowerCase().includes(q) ||
        l.url.toLowerCase().includes(q) ||
        (l.order_code ?? "").toLowerCase().includes(q) ||
        (l.error ?? "").toLowerCase().includes(q)
    );
  }, [sourceLogs, searchQuery]);

  const filteredWithdrawals = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return withdrawals;
    return withdrawals.filter(
      (w) =>
        w.request_code.toLowerCase().includes(q) ||
        (w.customer_name ?? "").toLowerCase().includes(q) ||
        (w.telegram_username ?? "").toLowerCase().includes(q) ||
        String(w.telegram_user_id).includes(q)
    );
  }, [withdrawals, searchQuery]);

  const filteredCustomersWithQr = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return customersWithQr;
    return customersWithQr.filter(
      (c) =>
        (c.full_name ?? "").toLowerCase().includes(q) ||
        (c.telegram_username ?? "").toLowerCase().includes(q) ||
        String(c.telegram_user_id).includes(q) ||
        (c.bank_note ?? "").toLowerCase().includes(q)
    );
  }, [customersWithQr, searchQuery]);

  // Reset về trang 1 khi đổi bộ lọc / tìm kiếm
  useEffect(() => {
    setOrderPage(1);
  }, [selectedSheet, orderStatusFilter, searchQuery]);

  useEffect(() => {
    setPricingPage(1);
    setCatPage(1);
    setTxPage(1);
    setSourceLogPage(1);
    setWdPage(1);
    setCustQrPage(1);
  }, [searchQuery]);

  const pricingTotalPages = Math.max(1, Math.ceil(filteredProducts.length / ADMIN_PAGE_SIZE));
  const safePricingPage = Math.min(pricingPage, pricingTotalPages);
  const pagedProducts = useMemo(
    () =>
      filteredProducts.slice(
        (safePricingPage - 1) * ADMIN_PAGE_SIZE,
        safePricingPage * ADMIN_PAGE_SIZE
      ),
    [filteredProducts, safePricingPage]
  );

  const catTotalPages = Math.max(1, Math.ceil(filteredCategories.length / ADMIN_PAGE_SIZE));
  const safeCatPage = Math.min(catPage, catTotalPages);
  const pagedCategories = useMemo(
    () =>
      filteredCategories.slice(
        (safeCatPage - 1) * ADMIN_PAGE_SIZE,
        safeCatPage * ADMIN_PAGE_SIZE
      ),
    [filteredCategories, safeCatPage]
  );

  const txTotalPages = Math.max(1, Math.ceil(filteredTransactions.length / ADMIN_PAGE_SIZE));
  const safeTxPage = Math.min(txPage, txTotalPages);
  const pagedTransactions = useMemo(
    () =>
      filteredTransactions.slice(
        (safeTxPage - 1) * ADMIN_PAGE_SIZE,
        safeTxPage * ADMIN_PAGE_SIZE
      ),
    [filteredTransactions, safeTxPage]
  );

  const sourceLogTotalPages = Math.max(
    1,
    Math.ceil(filteredSourceLogs.length / ADMIN_PAGE_SIZE)
  );
  const safeSourceLogPage = Math.min(sourceLogPage, sourceLogTotalPages);
  const pagedSourceLogs = useMemo(
    () =>
      filteredSourceLogs.slice(
        (safeSourceLogPage - 1) * ADMIN_PAGE_SIZE,
        safeSourceLogPage * ADMIN_PAGE_SIZE
      ),
    [filteredSourceLogs, safeSourceLogPage]
  );

  const wdTotalPages = Math.max(1, Math.ceil(filteredWithdrawals.length / ADMIN_PAGE_SIZE));
  const safeWdPage = Math.min(wdPage, wdTotalPages);
  const pagedWithdrawals = useMemo(
    () =>
      filteredWithdrawals.slice(
        (safeWdPage - 1) * ADMIN_PAGE_SIZE,
        safeWdPage * ADMIN_PAGE_SIZE
      ),
    [filteredWithdrawals, safeWdPage]
  );

  const custQrTotalPages = Math.max(
    1,
    Math.ceil(filteredCustomersWithQr.length / CUSTOMERS_QR_PAGE_SIZE)
  );
  const safeCustQrPage = Math.min(custQrPage, custQrTotalPages);
  const pagedCustomersWithQr = useMemo(
    () =>
      filteredCustomersWithQr.slice(
        (safeCustQrPage - 1) * CUSTOMERS_QR_PAGE_SIZE,
        safeCustQrPage * CUSTOMERS_QR_PAGE_SIZE
      ),
    [filteredCustomersWithQr, safeCustQrPage]
  );

  const orderTotalPages = Math.max(1, Math.ceil(filteredOrders.length / ORDERS_PAGE_SIZE));
  const safeOrderPage = Math.min(orderPage, orderTotalPages);
  const pagedOrders = useMemo(
    () =>
      filteredOrders.slice(
        (safeOrderPage - 1) * ORDERS_PAGE_SIZE,
        safeOrderPage * ORDERS_PAGE_SIZE
      ),
    [filteredOrders, safeOrderPage]
  );

  const selectedStatusLabel =
    ORDER_STATUS_FILTERS.find((s) => s.key === orderStatusFilter)?.label ?? orderStatusFilter;

  // Sắp xếp thông báo mới nhất lên đầu + phân trang 10 bản ghi/trang
  const sortedNotifications = useMemo(
    () =>
      [...notifications].sort(
        (a, b) =>
          new Date(b.created_at).getTime() - new Date(a.created_at).getTime() || b.id - a.id
      ),
    [notifications]
  );

  const notifTotalPages = Math.max(1, Math.ceil(sortedNotifications.length / NOTIFS_PAGE_SIZE));
  const safeNotifPage = Math.min(notifPage, notifTotalPages);
  const pagedNotifications = useMemo(
    () =>
      sortedNotifications.slice(
        (safeNotifPage - 1) * NOTIFS_PAGE_SIZE,
        safeNotifPage * NOTIFS_PAGE_SIZE
      ),
    [sortedNotifications, safeNotifPage]
  );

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
        <div className="admin-layout">
          {/* Vertical sidebar (desktop) */}
          <aside className="admin-sidebar">
            <div className="admin-sidebar-group">
              <div className="admin-sidebar-group-title">Tổng quan</div>
              <button
                className={`admin-sidebar-btn ${activeTab === "dashboard" ? "active" : ""}`}
                onClick={() => {
                  setActiveTab("dashboard");
                  setSearchQuery("");
                }}
              >
                <BarChart3 size={16} /> Dashboard
              </button>
            </div>

            <div className="admin-sidebar-group">
              <div className="admin-sidebar-group-title">Sản phẩm</div>
              <button
                className={`admin-sidebar-btn ${activeTab === "pricing" ? "active" : ""}`}
                onClick={() => {
                  setActiveTab("pricing");
                  setSearchQuery("");
                }}
              >
                <Tag size={16} /> Bảng giá
                <span className="admin-sidebar-badge">{products.length}</span>
              </button>
              <button
                className={`admin-sidebar-btn ${activeTab === "categories" ? "active" : ""}`}
                onClick={() => {
                  setActiveTab("categories");
                  setSearchQuery("");
                }}
              >
                <FolderKanban size={16} /> Loại sản phẩm
                <span className="admin-sidebar-badge">{categories.length}</span>
              </button>
            </div>

            <div className="admin-sidebar-group">
              <div className="admin-sidebar-group-title">Bán hàng</div>
              <button
                className={`admin-sidebar-btn ${activeTab === "orders" ? "active" : ""}`}
                onClick={() => {
                  setActiveTab("orders");
                  setSearchQuery("");
                }}
              >
                <ClipboardList size={16} /> Đơn hàng
                <span className="admin-sidebar-badge">{orders.length}</span>
              </button>
              <button
                className={`admin-sidebar-btn ${activeTab === "transactions" ? "active" : ""}`}
                onClick={() => {
                  setActiveTab("transactions");
                  setSearchQuery("");
                }}
              >
                <CreditCard size={16} /> Giao dịch payOS
                <span className="admin-sidebar-badge">{transactions.length}</span>
              </button>
            </div>

            <div className="admin-sidebar-group">
              <div className="admin-sidebar-group-title">Hệ thống</div>
              <button
                className={`admin-sidebar-btn ${activeTab === "source-logs" ? "active" : ""}`}
                onClick={() => {
                  setActiveTab("source-logs");
                  setSearchQuery("");
                }}
              >
                <Shield size={16} /> API Nguồn
              </button>
              <button
                className={`admin-sidebar-btn ${activeTab === "coupons" ? "active" : ""}`}
                onClick={() => {
                  setActiveTab("coupons");
                  setSearchQuery("");
                }}
              >
                <Tag size={16} /> Mã giảm giá
                <span className="admin-sidebar-badge">
                  {coupons.filter((c) => c.is_active).length}
                </span>
              </button>
              <button
                className={`admin-sidebar-btn ${activeTab === "notifications" ? "active" : ""}`}
                onClick={() => {
                  setActiveTab("notifications");
                  setSearchQuery("");
                }}
              >
                <Bell size={16} /> Thông báo
                <span className="admin-sidebar-badge">{notifications.length}</span>
              </button>
              <button
                className={`admin-sidebar-btn ${activeTab === "withdrawals" ? "active" : ""}`}
                onClick={() => {
                  setActiveTab("withdrawals");
                  setSearchQuery("");
                }}
              >
                <Wallet size={16} /> Rút tiền &amp; QR
                <span
                  className={`admin-sidebar-badge ${
                    withdrawals.filter((w) => w.status === "PENDING").length > 0 ? "warn" : ""
                  }`}
                >
                  {withdrawals.filter((w) => w.status === "PENDING").length} chờ
                </span>
              </button>
            </div>
          </aside>

          <div className="admin-main-col">
            {/* Top KPI Summary (shown on operational tabs; Dashboard has its own richer KPI bar) */}
            {activeTab !== "dashboard" && (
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
                  Thu qua SePay VietQR
                </span>
              </div>
              <div className="panel-card" style={{ gap: 4 }}>
                <span style={{ fontSize: 12, color: "var(--text-muted)" }}>Tổng giá vốn nguồn</span>
                <strong style={{ fontSize: 22 }}>
                  {formatVnd(Number(summary?.total_cost ?? 0))}
                </strong>
                <span style={{ fontSize: 11.5, color: "var(--text-secondary)" }}>
                  Giá vốn các nguồn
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
            )}

            {/* Mobile horizontal tabs (compact fallback under 1024px) */}
            <div className="admin-mobile-tabs no-scrollbar">
              <button
                className={`cat-pill ${activeTab === "dashboard" ? "active" : ""}`}
                style={{ display: "inline-flex", alignItems: "center", gap: 6, flexShrink: 0 }}
                onClick={() => {
                  setActiveTab("dashboard");
                  setSearchQuery("");
                }}
              >
                <BarChart3 size={14} /> Dashboard
              </button>
              <button
                className={`cat-pill ${activeTab === "pricing" ? "active" : ""}`}
                style={{ display: "inline-flex", alignItems: "center", gap: 6, flexShrink: 0 }}
                onClick={() => {
                  setActiveTab("pricing");
                  setSearchQuery("");
                }}
              >
                <Tag size={14} /> Bảng giá ({products.length})
              </button>
              <button
                className={`cat-pill ${activeTab === "categories" ? "active" : ""}`}
                style={{ display: "inline-flex", alignItems: "center", gap: 6, flexShrink: 0 }}
                onClick={() => {
                  setActiveTab("categories");
                  setSearchQuery("");
                }}
              >
                <FolderKanban size={14} /> Loại SP ({categories.length})
              </button>
              <button
                className={`cat-pill ${activeTab === "orders" ? "active" : ""}`}
                style={{ display: "inline-flex", alignItems: "center", gap: 6, flexShrink: 0 }}
                onClick={() => {
                  setActiveTab("orders");
                  setSearchQuery("");
                }}
              >
                <ClipboardList size={14} /> Đơn ({orders.length})
              </button>
              <button
                className={`cat-pill ${activeTab === "transactions" ? "active" : ""}`}
                style={{ display: "inline-flex", alignItems: "center", gap: 6, flexShrink: 0 }}
                onClick={() => {
                  setActiveTab("transactions");
                  setSearchQuery("");
                }}
              >
                <CreditCard size={14} /> payOS ({transactions.length})
              </button>
              <button
                className={`cat-pill ${activeTab === "source-logs" ? "active" : ""}`}
                style={{ display: "inline-flex", alignItems: "center", gap: 6, flexShrink: 0 }}
                onClick={() => {
                  setActiveTab("source-logs");
                  setSearchQuery("");
                }}
              >
                <Shield size={14} /> API Nguồn
              </button>
              <button
                className={`cat-pill ${activeTab === "coupons" ? "active" : ""}`}
                style={{ display: "inline-flex", alignItems: "center", gap: 6, flexShrink: 0 }}
                onClick={() => {
                  setActiveTab("coupons");
                  setSearchQuery("");
                }}
              >
                <Tag size={14} /> Mã giảm giá
              </button>
              <button
                className={`cat-pill ${activeTab === "notifications" ? "active" : ""}`}
                style={{ display: "inline-flex", alignItems: "center", gap: 6, flexShrink: 0 }}
                onClick={() => {
                  setActiveTab("notifications");
                  setSearchQuery("");
                }}
              >
                <Bell size={14} /> Thông báo ({notifications.length})
              </button>
              <button
                className={`cat-pill ${activeTab === "withdrawals" ? "active" : ""}`}
                style={{ display: "inline-flex", alignItems: "center", gap: 6, flexShrink: 0 }}
                onClick={() => {
                  setActiveTab("withdrawals");
                  setSearchQuery("");
                }}
              >
                <Wallet size={14} /> Rút tiền (
                {withdrawals.filter((w) => w.status === "PENDING").length})
              </button>
            </div>

            {/* Search (hidden on Dashboard tab for clean executive layout) */}
            {activeTab !== "dashboard" && (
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
                        : activeTab === "coupons"
                          ? "Tìm mã giảm giá..."
                          : activeTab === "source-logs"
                            ? "Lọc log theo bộ lọc phía trên..."
                            : "Tìm theo nội dung AIKB, mã đơn, trạng thái..."
                  }
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
              </div>
            )}

            {activeTab === "dashboard" && (
              <AdminAnalyticsDashboard
                getAuthHeaders={getAuthHeaders}
                onUnauthorized={() => setAuthenticated(false)}
                onJumpToFailedOrders={() => {
                  setActiveTab("orders");
                  setOrderStatusFilter("FAILED");
                  setOrderPage(1);
                }}
              />
            )}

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
                pagedProducts.map((p) => {
                  const formula = computeFormula(p.costPrice);
                  const rawOverride = (overrideInputs[p.id] ?? "").trim();
                  const parsedOverride = rawOverride !== "" ? Math.round(Number(rawOverride)) : 0;
                  const hasOverride = parsedOverride > 0;
                  const antiLossTriggered = hasOverride && parsedOverride <= p.costPrice;
                  const effectivePrice =
                    hasOverride && !antiLossTriggered ? parsedOverride : formula;
                  const profit = effectivePrice - p.costPrice;
                  const marginPct =
                    p.costPrice > 0 ? ((profit / p.costPrice) * 100).toFixed(1) : "0";
                  const isLoss = antiLossTriggered || profit <= 0;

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
                          <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                            <span className="product-cat">{p.category}</span>
                            <span
                              style={{
                                fontSize: 10.5,
                                fontWeight: 700,
                                padding: "2px 7px",
                                borderRadius: 999,
                                letterSpacing: 0.3,
                                background:
                                  p.sourceCode === "LEHAI"
                                    ? "rgba(6, 182, 212, 0.16)"
                                    : p.sourceCode === "CAT_AI"
                                      ? "rgba(245, 158, 11, 0.16)"
                                      : p.sourceCode === "YUMIKO_SHOP"
                                        ? "rgba(168, 85, 247, 0.16)"
                                        : p.sourceCode === "MATRIX_DIGITAL"
                                          ? "rgba(59, 130, 246, 0.16)"
                                          : "rgba(34, 197, 94, 0.14)",
                                color:
                                  p.sourceCode === "LEHAI"
                                    ? "#22d3ee"
                                    : p.sourceCode === "CAT_AI"
                                      ? "#fbbf24"
                                      : p.sourceCode === "YUMIKO_SHOP"
                                        ? "#c084fc"
                                        : p.sourceCode === "MATRIX_DIGITAL"
                                          ? "#60a5fa"
                                          : "#4ade80",
                                border:
                                  p.sourceCode === "LEHAI"
                                    ? "1px solid rgba(6, 182, 212, 0.38)"
                                    : p.sourceCode === "CAT_AI"
                                      ? "1px solid rgba(245, 158, 11, 0.35)"
                                      : p.sourceCode === "YUMIKO_SHOP"
                                        ? "1px solid rgba(168, 85, 247, 0.35)"
                                        : p.sourceCode === "MATRIX_DIGITAL"
                                          ? "1px solid rgba(59, 130, 246, 0.35)"
                                          : "1px solid rgba(34, 197, 94, 0.35)",
                              }}
                            >
                              {p.sourceCode || "ALTIVOX"}
                            </span>
                          </div>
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
                          {antiLossTriggered
                            ? `Chống lỗ bật → dùng công thức (+${formatVnd(profit)})`
                            : `Lời: ${profit >= 0 ? "+" : ""}${formatVnd(profit)} (${marginPct}%)`}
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
                            Giá gốc ({p.sourceCode || "ALTIVOX"})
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

                      {/* Custom Product Image Row */}
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 10,
                          flexWrap: "wrap",
                          borderTop: "1px solid var(--border-subtle)",
                          paddingTop: 10,
                        }}
                      >
                        <div
                          style={{
                            width: 52,
                            height: 40,
                            borderRadius: 8,
                            overflow: "hidden",
                            background: "var(--bg-base)",
                            border: "1px solid var(--border-subtle)",
                            display: "grid",
                            placeItems: "center",
                            flexShrink: 0,
                          }}
                        >
                          {imageInputs[p.id] || p.categoryImageUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={imageInputs[p.id] || p.categoryImageUrl || ""}
                              alt={p.name}
                              style={{ width: "100%", height: "100%", objectFit: "cover" }}
                            />
                          ) : (
                            <ImageIcon size={18} color="#4ade80" />
                          )}
                        </div>

                        <input
                          type="text"
                          className="search-input"
                          style={{ flex: 1, minWidth: 180, height: 38, paddingLeft: 12, fontSize: 12.5 }}
                          placeholder={
                            p.categoryImageUrl
                              ? `Đang kế thừa ảnh loại "${p.category}" (để trống = dùng ảnh loại)`
                              : "Dán link ảnh riêng hoặc up 1 lần trong tab Loại sản phẩm"
                          }
                          value={
                            (imageInputs[p.id] || "").startsWith("data:image/")
                              ? "[Ảnh đã tải lên từ máy]"
                              : imageInputs[p.id] || ""
                          }
                          onChange={(e) =>
                            setImageInputs((prev) => ({ ...prev, [p.id]: e.target.value }))
                          }
                        />

                        <label
                          className="btn-secondary"
                          style={{
                            height: 38,
                            padding: "0 12px",
                            fontSize: 12,
                            cursor: uploadingProductId === p.id ? "wait" : "pointer",
                            opacity: uploadingProductId === p.id ? 0.65 : 1,
                          }}
                        >
                          <Upload size={14} />{" "}
                          {uploadingProductId === p.id ? "Đang tải..." : "Tải ảnh"}
                          <input
                            type="file"
                            accept="image/*"
                            disabled={uploadingProductId === p.id}
                            style={{ display: "none" }}
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              if (file) void handleUploadProductImage(p.id, file);
                              e.target.value = "";
                            }}
                          />
                        </label>

                        {imageInputs[p.id] && (
                          <button
                            type="button"
                            className="icon-btn"
                            style={{ width: 38, height: 38 }}
                            title="Xóa ảnh (dùng lại icon mặc định)"
                            onClick={() =>
                              setImageInputs((prev) => {
                                const next = { ...prev };
                                delete next[p.id];
                                return next;
                              })
                            }
                          >
                            <Trash2 size={14} color="#f87171" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}

              <Pagination
                page={safePricingPage}
                pageSize={ADMIN_PAGE_SIZE}
                totalItems={filteredProducts.length}
                unitLabel="sản phẩm"
                onPageChange={(p) => {
                  setPricingPage(p);
                  if (typeof window !== "undefined") {
                    window.scrollTo({ top: 0, behavior: "smooth" });
                  }
                }}
              />
            </section>

            {products.length > 0 && (
              <button className="btn-primary" disabled={isSaving} onClick={handleSave}>
                <Save size={18} />
                {isSaving ? "Đang lưu bảng giá..." : "Lưu toàn bộ thay đổi bảng giá"}
              </button>
            )}
          </>
        )}

        {/* TAB: PRODUCT CATEGORIES (LOẠI SẢN PHẨM) */}
        {activeTab === "categories" && (
          <section style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            {/* Dynamic Altivox Source Category Toggles (Collapsible) */}
            <div className="panel-card" style={{ gap: isAltivoxPanelOpen ? 12 : 0, borderColor: "var(--border-strong)" }}>
              <div
                role="button"
                tabIndex={0}
                onClick={() => setIsAltivoxPanelOpen((v) => !v)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setIsAltivoxPanelOpen((v) => !v);
                  }
                }}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  flexWrap: "wrap",
                  gap: 10,
                  cursor: "pointer",
                  userSelect: "none",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                  <h2 style={{ fontSize: 16, fontWeight: 800 }}>
                    Bật / Tắt &amp; Gộp danh mục từ các kho nguồn (Altivox &amp; LeHai)
                  </h2>
                  {altivoxCats.length > 0 && (
                    <span className="status-chip" style={{ fontSize: 11.5 }}>
                      Đang bật {altivoxCats.filter((c) => c.enabled).length} / {altivoxCats.length}
                    </span>
                  )}
                </div>

                <div
                  style={{ display: "flex", alignItems: "center", gap: 8 }}
                  onClick={(e) => e.stopPropagation()}
                >
                  {isAltivoxPanelOpen && (
                    <button
                      type="button"
                      className="btn-secondary"
                      style={{ height: 34, padding: "0 12px", fontSize: 12 }}
                      disabled={isLoadingAltivoxCats}
                      onClick={loadAltivoxCategories}
                    >
                      <RefreshCw size={13} />{" "}
                      {isLoadingAltivoxCats ? "Đang quét..." : "Quét lại kho"}
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn-secondary"
                    style={{ height: 34, padding: "0 12px", fontSize: 12 }}
                    onClick={() => setIsAltivoxPanelOpen((v) => !v)}
                  >
                    {isAltivoxPanelOpen ? "Thu gọn ▴" : "Mở rộng ▾"}
                  </button>
                </div>
              </div>

              {isAltivoxPanelOpen && (
                <>
                  <p style={{ fontSize: 12.5, color: "var(--text-secondary)" }}>
                    Bật/tắt độc lập từng danh mục theo từng kho nguồn (<strong>Altivox</strong> &amp;{" "}
                    <strong>LeHai Premium</strong>) để chọn chính xác sản phẩm nào bán từ nguồn nào.
                    Dùng ô <strong>Gộp vào nhóm hiển thị</strong> để gộp về cùng danh mục trên Shop.
                  </p>

                  {sourceScanStatuses.length > 0 && (
                    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                      {sourceScanStatuses.map((s) => (
                        <span
                          key={s.sourceCode}
                          style={{
                            fontSize: 11.5,
                            fontWeight: 700,
                            padding: "4px 10px",
                            borderRadius: 999,
                            background: s.ok
                              ? s.sourceCode === "LEHAI"
                                ? "rgba(6, 182, 212, 0.14)"
                                : "rgba(34, 197, 94, 0.14)"
                              : "rgba(239, 68, 68, 0.12)",
                            color: s.ok
                              ? s.sourceCode === "LEHAI"
                                ? "#22d3ee"
                                : "#4ade80"
                              : "#fca5a5",
                            border: s.ok
                              ? s.sourceCode === "LEHAI"
                                ? "1px solid rgba(6, 182, 212, 0.35)"
                                : "1px solid rgba(34, 197, 94, 0.35)"
                              : "1px solid rgba(239, 68, 68, 0.32)",
                          }}
                          title={s.error || ""}
                        >
                          {s.label}:{" "}
                          {s.ok
                            ? `${s.totalProducts} SP`
                            : !s.configured
                              ? "Chưa cấu hình API Key"
                              : `Lỗi (${s.error || "offline"})`}
                        </span>
                      ))}
                    </div>
                  )}

              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 10,
                  flexWrap: "wrap",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <CustomSelect
                    value={sourceCatProviderFilter}
                    onChange={(val) => {
                      setSourceCatProviderFilter(val as "ALL" | "ALTIVOX" | "LEHAI");
                      setAltivoxCatPage(1);
                    }}
                    style={{ width: 175, height: 36, fontSize: 12.5 }}
                    options={[
                      { value: "ALL", label: `Tất cả nguồn (${altivoxCats.length})` },
                      {
                        value: "ALTIVOX",
                        label: `Altivox (${altivoxCats.filter((c) => c.sourceCode === "ALTIVOX").length})`,
                      },
                      {
                        value: "LEHAI",
                        label: `LeHai (${altivoxCats.filter((c) => c.sourceCode === "LEHAI").length})`,
                      },
                    ]}
                  />
                  <CustomSelect
                    value={altivoxCatFilter}
                    onChange={(val) => {
                      setAltivoxCatFilter(val as "ALL" | "ENABLED" | "DISABLED");
                      setAltivoxCatPage(1);
                    }}
                    style={{ width: 180, height: 36, fontSize: 12.5 }}
                    options={[
                      { value: "ALL", label: `Mọi trạng thái` },
                      {
                        value: "ENABLED",
                        label: `Đang bật (${altivoxCats.filter((c) => c.enabled && (sourceCatProviderFilter === "ALL" || c.sourceCode === sourceCatProviderFilter)).length})`,
                      },
                      {
                        value: "DISABLED",
                        label: `Đang tắt (${altivoxCats.filter((c) => !c.enabled && (sourceCatProviderFilter === "ALL" || c.sourceCode === sourceCatProviderFilter)).length})`,
                      },
                    ]}
                  />
                </div>

                <input
                  type="text"
                  className="search-input"
                  style={{ maxWidth: 260, height: 36, fontSize: 12.5 }}
                  placeholder="Tìm danh mục (Claude, CapCut, Netflix...)"
                  value={altivoxCatSearch}
                  onChange={(e) => {
                    setAltivoxCatSearch(e.target.value);
                    setAltivoxCatPage(1);
                  }}
                />
              </div>

              {(() => {
                const q = altivoxCatSearch.trim().toLowerCase();
                const filteredAltivox = altivoxCats.filter((c) => {
                  if (sourceCatProviderFilter !== "ALL" && c.sourceCode !== sourceCatProviderFilter) {
                    return false;
                  }
                  if (altivoxCatFilter === "ENABLED" && !c.enabled) return false;
                  if (altivoxCatFilter === "DISABLED" && c.enabled) return false;
                  if (
                    q &&
                    !c.displayName.toLowerCase().includes(q) &&
                    !c.categoryKey.toLowerCase().includes(q) &&
                    !(c.sampleProducts || []).some((sp) => sp.toLowerCase().includes(q))
                  ) {
                    return false;
                  }
                  return true;
                });
                const PAGE_SIZE = 8;
                const totalPages = Math.max(1, Math.ceil(filteredAltivox.length / PAGE_SIZE));
                const safePage = Math.min(altivoxCatPage, totalPages);
                const paged = filteredAltivox.slice(
                  (safePage - 1) * PAGE_SIZE,
                  safePage * PAGE_SIZE
                );

                if (isLoadingAltivoxCats && altivoxCats.length === 0) {
                  return (
                    <p style={{ fontSize: 13, color: "var(--text-secondary)", padding: "8px 0" }}>
                      Đang quét danh mục từ các kho nguồn...
                    </p>
                  );
                }
                if (filteredAltivox.length === 0) {
                  return (
                    <p style={{ fontSize: 13, color: "var(--text-secondary)", padding: "8px 0" }}>
                      Không tìm thấy danh mục nào phù hợp.
                    </p>
                  );
                }

                const groupOptions = Array.from(
                  new Set([
                    ...altivoxCats.filter((c) => c.enabled).map((c) => c.targetGroupName || c.displayName),
                    ...categories.map((c) => c.name),
                  ])
                )
                  .filter(Boolean)
                  .sort((a, b) => a.localeCompare(b));

                return (
                  <>
                    <div className="admin-cat-list">
                      <div className="admin-cat-head">
                        <span>Danh mục &amp; Nguồn hàng</span>
                        <span>Gộp vào nhóm hiển thị</span>
                        <span style={{ textAlign: "right" }}>Trạng thái</span>
                      </div>

                      {paged.map((item) => {
                        const isBusy = togglingAltivoxKey === item.categoryKey;
                        const currentGroup = item.targetGroupName || "";
                        const selectOptions =
                          currentGroup && !groupOptions.includes(currentGroup)
                            ? [currentGroup, ...groupOptions]
                            : groupOptions;
                        const isLehai = item.sourceCode === "LEHAI";

                        return (
                          <div
                            key={item.categoryKey}
                            className="admin-cat-row"
                            style={{ opacity: item.enabled ? 1 : 0.74 }}
                          >
                            {/* Col 1: Source badge + Name + stock */}
                            <div style={{ minWidth: 0 }}>
                              <div
                                style={{
                                  display: "flex",
                                  alignItems: "center",
                                  gap: 6,
                                  minWidth: 0,
                                }}
                              >
                                <span
                                  style={{
                                    fontSize: 10,
                                    fontWeight: 800,
                                    padding: "2px 6px",
                                    borderRadius: 999,
                                    flexShrink: 0,
                                    background: isLehai
                                      ? "rgba(6, 182, 212, 0.16)"
                                      : "rgba(34, 197, 94, 0.14)",
                                    color: isLehai ? "#22d3ee" : "#4ade80",
                                    border: isLehai
                                      ? "1px solid rgba(6, 182, 212, 0.38)"
                                      : "1px solid rgba(34, 197, 94, 0.35)",
                                  }}
                                >
                                  {item.sourceCode}
                                </span>
                                <span
                                  style={{
                                    fontSize: 13.5,
                                    fontWeight: 700,
                                    whiteSpace: "nowrap",
                                    overflow: "hidden",
                                    textOverflow: "ellipsis",
                                  }}
                                  title={
                                    item.sampleProducts?.length
                                      ? `${item.displayName} — VD: ${item.sampleProducts.join(", ")}`
                                      : item.displayName
                                  }
                                >
                                  {item.displayName}
                                </span>
                              </div>
                              <div
                                style={{
                                  fontSize: 11.5,
                                  color: "var(--text-secondary)",
                                  marginTop: 2,
                                  whiteSpace: "nowrap",
                                  overflow: "hidden",
                                  textOverflow: "ellipsis",
                                }}
                                title={item.sampleProducts?.join(", ")}
                              >
                                {item.productCount} SP •{" "}
                                <span
                                  style={{
                                    color:
                                      item.inStockCount > 0 ? "var(--green-bright)" : "#f87171",
                                  }}
                                >
                                  {item.inStockCount} còn hàng
                                </span>
                                {item.sampleProducts && item.sampleProducts.length > 0 && (
                                  <span style={{ color: "var(--text-muted)" }}>
                                    {" "}
                                    • {item.sampleProducts[0]}
                                  </span>
                                )}
                              </div>
                            </div>

                            {/* Col 2: Merge Group Select (auto-saves on change) */}
                            <div className="admin-cat-row-merge">
                              <CustomSelect
                                style={{ height: 36, fontSize: 12.5 }}
                                disabled={isBusy}
                                value={currentGroup}
                                onChange={(val) => {
                                  if (val === "__CUSTOM__") {
                                    const custom = window.prompt(
                                      `Nhập tên nhóm mới để gộp "${item.displayName}" vào:`,
                                      currentGroup || item.displayName
                                    );
                                    if (custom !== null) {
                                      handleSaveAltivoxCategoryGroup(item, custom.trim());
                                    }
                                    return;
                                  }
                                  handleSaveAltivoxCategoryGroup(item, val);
                                }}
                                options={[
                                  { value: "", label: `Giữ nguyên (${item.displayName})` },
                                  ...selectOptions
                                    .filter((opt) => opt !== item.displayName)
                                    .map((opt) => ({
                                      value: opt,
                                      label: `→ Gộp vào: ${opt}`,
                                    })),
                                  {
                                    value: "__CUSTOM__",
                                    label: "+ Nhập tên nhóm mới...",
                                    accent: "emerald",
                                  },
                                ]}
                              />
                            </div>

                            {/* Col 3: Clean iOS-style Toggle Switch */}
                            <div
                              style={{
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "flex-end",
                                gap: 8,
                              }}
                            >
                              <span
                                style={{
                                  fontSize: 11.5,
                                  fontWeight: 600,
                                  color: item.enabled
                                    ? "var(--green-bright)"
                                    : "var(--text-muted)",
                                }}
                              >
                                {item.enabled ? "Bật" : "Tắt"}
                              </span>
                              <button
                                type="button"
                                role="switch"
                                aria-checked={item.enabled}
                                aria-label={`Bật hoặc tắt ${item.displayName}`}
                                disabled={isBusy}
                                className={`ui-switch ${item.enabled ? "on" : ""}`}
                                onClick={() => handleToggleAltivoxCategory(item)}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    <Pagination
                      page={safePage}
                      pageSize={PAGE_SIZE}
                      totalItems={filteredAltivox.length}
                      unitLabel="danh mục kho"
                      onPageChange={setAltivoxCatPage}
                    />
                  </>
                );
              })()}
                </>
              )}
            </div>

            {/* Compact Header Bar + Create Category Modal */}
            <div
              className="panel-card"
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                flexWrap: "wrap",
                gap: 12,
                padding: "16px 18px",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                <div
                  style={{
                    width: 40,
                    height: 40,
                    borderRadius: 12,
                    background: "rgba(34, 197, 94, 0.14)",
                    border: "1px solid rgba(34, 197, 94, 0.3)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    color: "var(--green-bright)",
                    flexShrink: 0,
                  }}
                >
                  <FolderKanban size={19} />
                </div>
                <div>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <h2 style={{ fontSize: 16, fontWeight: 800, margin: 0 }}>
                      Quản lý Loại sản phẩm &amp; Ảnh kế thừa
                    </h2>
                    <span className="pill-tag" style={{ fontSize: 11 }}>
                      {categories.length} danh mục
                    </span>
                  </div>
                  <p style={{ fontSize: 12.5, color: "var(--text-secondary)", marginTop: 3 }}>
                    Upload 1 ảnh duy nhất cho mỗi loại — toàn bộ sản phẩm thuộc loại đó tự động kế thừa ảnh.
                  </p>
                </div>
              </div>

              <button
                type="button"
                className="btn-primary"
                style={{ width: "auto", height: 40, padding: "0 18px", fontSize: 13.5 }}
                onClick={() => setIsCategoryModalOpen(true)}
              >
                <Plus size={16} /> Thêm loại sản phẩm
              </button>
            </div>

            {isCategoryModalOpen && (
              <div
                className="web-modal-backdrop"
                onClick={(e) => {
                  if (e.target === e.currentTarget && !isCreatingCat) {
                    setIsCategoryModalOpen(false);
                  }
                }}
              >
                <form
                  onSubmit={handleCreateCategory}
                  style={{
                    width: "100%",
                    maxWidth: 500,
                    maxHeight: "90vh",
                    overflowY: "auto",
                    background: "linear-gradient(180deg, #0f1914 0%, #0a120e 100%)",
                    border: "1px solid rgba(34, 197, 94, 0.28)",
                    borderRadius: 20,
                    boxShadow: "0 24px 64px rgba(0, 0, 0, 0.72)",
                    padding: "20px 22px",
                    display: "flex",
                    flexDirection: "column",
                    gap: 16,
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      alignItems: "flex-start",
                      justifyContent: "space-between",
                      gap: 12,
                      paddingBottom: 12,
                      borderBottom: "1px solid rgba(255,255,255,0.08)",
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                      <div
                        style={{
                          width: 36,
                          height: 36,
                          borderRadius: 10,
                          background: "rgba(34, 197, 94, 0.16)",
                          border: "1px solid rgba(34, 197, 94, 0.3)",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          color: "var(--green-bright)",
                          flexShrink: 0,
                        }}
                      >
                        <FolderKanban size={17} />
                      </div>
                      <div>
                        <h3 style={{ fontSize: 16, fontWeight: 800, margin: 0 }}>
                          Thêm Loại Sản Phẩm Mới
                        </h3>
                        <p style={{ fontSize: 12, color: "var(--text-secondary)", marginTop: 2 }}>
                          Sau khi tạo có thể upload ảnh bìa dùng chung cho cả danh mục
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => !isCreatingCat && setIsCategoryModalOpen(false)}
                      aria-label="Đóng"
                      style={{
                        width: 32,
                        height: 32,
                        borderRadius: 10,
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
                      <X size={16} />
                    </button>
                  </div>

                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "2fr 1fr",
                      gap: 12,
                    }}
                  >
                    <div className="field">
                      <label>Tên loại sản phẩm *</label>
                      <input
                        type="text"
                        placeholder="VD: ChatGPT, Claude, Figma..."
                        value={newCatName}
                        onChange={(e) => setNewCatName(e.target.value)}
                        autoFocus
                      />
                    </div>
                    <div className="field">
                      <label>Thứ tự hiển thị</label>
                      <input
                        type="number"
                        min={0}
                        step={5}
                        value={newCatSort}
                        onChange={(e) => setNewCatSort(e.target.value)}
                      />
                    </div>
                    <div className="field" style={{ gridColumn: "span 2" }}>
                      <label>Mô tả ngắn (hiển thị trên thẻ danh mục)</label>
                      <input
                        type="text"
                        placeholder="VD: Tài khoản bản quyền chính hãng, giao tự động 24/7..."
                        value={newCatDesc}
                        onChange={(e) => setNewCatDesc(e.target.value)}
                      />
                    </div>
                  </div>

                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "flex-end",
                      gap: 10,
                      paddingTop: 4,
                    }}
                  >
                    <button
                      type="button"
                      className="btn-secondary"
                      style={{ width: "auto", height: 42, padding: "0 18px" }}
                      disabled={isCreatingCat}
                      onClick={() => setIsCategoryModalOpen(false)}
                    >
                      Hủy
                    </button>
                    <button
                      type="submit"
                      className="btn-primary"
                      disabled={isCreatingCat}
                      style={{ width: "auto", height: 42, padding: "0 22px" }}
                    >
                      <Plus size={16} /> {isCreatingCat ? "Đang thêm..." : "Thêm loại sản phẩm"}
                    </button>
                  </div>
                </form>
              </div>
            )}

            {/* Category Cards List */}
            {filteredCategories.length === 0 ? (
              <div className="empty-state">Chưa có loại sản phẩm nào.</div>
            ) : (
              pagedCategories.map((cat) => {
                  const draft = categoryDrafts[cat.id] || {
                    name: cat.name,
                    description: cat.description || "",
                    imageUrl: cat.imageUrl || "",
                    sortOrder: cat.sortOrder ?? 0,
                  };
                  return (
                    <div key={cat.id} className="panel-card" style={{ gap: 12 }}>
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          flexWrap: "wrap",
                          gap: 10,
                        }}
                      >
                        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                          <div
                            style={{
                              width: 72,
                              height: 52,
                              borderRadius: 10,
                              overflow: "hidden",
                              background: "var(--bg-base)",
                              border: "1px solid var(--border-subtle)",
                              display: "grid",
                              placeItems: "center",
                              flexShrink: 0,
                            }}
                          >
                            {draft.imageUrl ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={draft.imageUrl}
                                alt={draft.name}
                                style={{ width: "100%", height: "100%", objectFit: "cover" }}
                              />
                            ) : (
                              <ImageIcon size={22} color="#4ade80" />
                            )}
                          </div>
                          <div>
                            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                              <strong style={{ fontSize: 16 }}>{cat.name}</strong>
                              <span
                                className="status-chip"
                                style={{ fontSize: 11, padding: "2px 8px" }}
                              >
                                {cat.productCount} sản phẩm
                              </span>
                            </div>
                            <div style={{ fontSize: 11.5, color: "var(--text-muted)", marginTop: 2 }}>
                              slug: <code>{cat.slug}</code> • thứ tự: {draft.sortOrder}
                            </div>
                          </div>
                        </div>

                        <div style={{ display: "flex", gap: 8 }}>
                          <button
                            type="button"
                            className="btn-primary"
                            style={{ width: "auto", height: 38, padding: "0 14px", fontSize: 13 }}
                            disabled={savingCatId === cat.id}
                            onClick={() => void handleSaveCategory(cat)}
                          >
                            <Save size={14} />{" "}
                            {savingCatId === cat.id ? "Đang lưu..." : "Lưu loại"}
                          </button>
                          {cat.productCount === 0 && (
                            <button
                              type="button"
                              className="icon-btn"
                              style={{ width: 38, height: 38 }}
                              title="Xóa loại sản phẩm trống"
                              onClick={() => void handleDeleteCategory(cat)}
                            >
                              <Trash2 size={14} color="#f87171" />
                            </button>
                          )}
                        </div>
                      </div>

                      <div
                        style={{
                          display: "grid",
                          gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
                          gap: 10,
                        }}
                      >
                        <div className="field">
                          <label>Tên hiển thị</label>
                          <input
                            type="text"
                            value={draft.name}
                            onChange={(e) =>
                              setCategoryDrafts((prev) => ({
                                ...prev,
                                [cat.id]: { ...draft, name: e.target.value },
                              }))
                            }
                          />
                        </div>
                        <div className="field">
                          <label>Mô tả ngắn</label>
                          <input
                            type="text"
                            placeholder="VD: Gói chính hãng, giao tự động 24/7"
                            value={draft.description}
                            onChange={(e) =>
                              setCategoryDrafts((prev) => ({
                                ...prev,
                                [cat.id]: { ...draft, description: e.target.value },
                              }))
                            }
                          />
                        </div>
                        <div className="field" style={{ maxWidth: 140 }}>
                          <label>Thứ tự (nhỏ lên đầu)</label>
                          <input
                            type="number"
                            value={draft.sortOrder}
                            onChange={(e) =>
                              setCategoryDrafts((prev) => ({
                                ...prev,
                                [cat.id]: { ...draft, sortOrder: Number(e.target.value || 0) },
                              }))
                            }
                          />
                        </div>
                      </div>

                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 8,
                          flexWrap: "wrap",
                          borderTop: "1px solid var(--border-subtle)",
                          paddingTop: 10,
                        }}
                      >
                        <input
                          type="text"
                          className="search-input"
                          style={{ flex: 1, minWidth: 200, height: 38, paddingLeft: 12, fontSize: 12.5 }}
                          placeholder="Link ảnh chung cho loại này (https://...) hoặc bấm Tải ảnh"
                          value={draft.imageUrl}
                          onChange={(e) =>
                            setCategoryDrafts((prev) => ({
                              ...prev,
                              [cat.id]: { ...draft, imageUrl: e.target.value },
                            }))
                          }
                        />
                        <label
                          className="btn-secondary"
                          style={{
                            height: 38,
                            padding: "0 12px",
                            fontSize: 12,
                            cursor: uploadingCatId === cat.id ? "wait" : "pointer",
                            opacity: uploadingCatId === cat.id ? 0.65 : 1,
                          }}
                        >
                          <Upload size={14} />{" "}
                          {uploadingCatId === cat.id ? "Đang tải..." : "Tải ảnh loại"}
                          <input
                            type="file"
                            accept="image/*"
                            disabled={uploadingCatId === cat.id}
                            style={{ display: "none" }}
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              if (file) void handleUploadCategoryImage(cat.id, cat.slug, file);
                              e.target.value = "";
                            }}
                          />
                        </label>
                        {draft.imageUrl && (
                          <button
                            type="button"
                            className="icon-btn"
                            style={{ width: 38, height: 38 }}
                            title="Xóa ảnh loại này"
                            onClick={() =>
                              setCategoryDrafts((prev) => ({
                                ...prev,
                                [cat.id]: { ...draft, imageUrl: "" },
                              }))
                            }
                          >
                            <Trash2 size={14} color="#f87171" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
            )}

            <Pagination
              page={safeCatPage}
              pageSize={ADMIN_PAGE_SIZE}
              totalItems={filteredCategories.length}
              unitLabel="loại sản phẩm"
              onPageChange={(p) => {
                setCatPage(p);
                if (typeof window !== "undefined") {
                  window.scrollTo({ top: 0, behavior: "smooth" });
                }
              }}
            />
          </section>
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
                gap: 12,
                padding: "12px 16px",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                <span
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 6,
                    fontSize: 12.5,
                    fontWeight: 600,
                    color: "var(--text-secondary)",
                    whiteSpace: "nowrap",
                  }}
                >
                  <CalendarDays size={14} color="var(--green-bright)" /> Kỳ tháng:
                </span>
                <CustomSelect
                  value={selectedSheet}
                  onChange={(val) => {
                    setSelectedSheet(val);
                    setOrderPage(1);
                  }}
                  style={{ width: 215, height: 38, fontSize: 13 }}
                  options={[
                    ...monthlySheets.map((sheet) => {
                      const count = orders.filter((o) => o.sheet_month === sheet).length;
                      return { value: sheet, label: `${sheet} (${count} đơn)` };
                    }),
                    { value: "ALL", label: `Tất cả tháng (${orders.length} đơn)` },
                  ]}
                />
              </div>

              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                {(() => {
                  const retryableCount = orders.filter(
                    (o) =>
                      o.payment_status === "PAID" &&
                      o.fulfillment_status === "FAILED" &&
                      !o.delivered_text
                  ).length;
                  if (retryableCount === 0) return null;
                  return (
                    <button
                      className="btn-secondary"
                      style={{
                        height: 40,
                        padding: "0 14px",
                        borderColor: "rgba(245, 158, 11, 0.55)",
                        color: "#fcd34d",
                      }}
                      disabled={isAutoRetryingAll}
                      onClick={handleAutoRetryAllFailed}
                    >
                      <RefreshCw size={14} />
                      {isAutoRetryingAll
                        ? "Đang tự động giao..."
                        : `Auto-Retry đơn lỗi (${retryableCount})`}
                    </button>
                  );
                })()}
                <button
                  className="btn-primary"
                  style={{ width: "auto", height: 40, padding: "0 16px" }}
                  disabled={isExporting}
                  onClick={handleExportExcel}
                >
                  <Download size={15} />
                  {isExporting
                    ? "Đang xuất..."
                    : orderStatusFilter === "ALL"
                      ? "Xuất Excel (.xlsx) theo tháng"
                      : `Xuất Excel • ${selectedStatusLabel}`}
                </button>
              </div>
            </div>

            {/* Unified Filter Select + Clean-view Toggle Bar */}
            <div
              className="panel-card"
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                flexWrap: "wrap",
                gap: 12,
                padding: "12px 16px",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                <span
                  style={{
                    fontSize: 12.5,
                    fontWeight: 600,
                    color: "var(--text-secondary)",
                    whiteSpace: "nowrap",
                  }}
                >
                  Trạng thái:
                </span>
                <CustomSelect
                  value={orderStatusFilter}
                  onChange={(val) => {
                    setOrderStatusFilter(val);
                    setOrderPage(1);
                  }}
                  style={{ width: 210, height: 38, fontSize: 13 }}
                  options={ORDER_STATUS_FILTERS.map((st) => ({
                    value: st.key,
                    label: st.label,
                  }))}
                />
                <span className="pill-tag" style={{ fontSize: 11.5 }}>
                  {filteredOrders.length} đơn
                </span>
              </div>

              <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={hideUnpaidOrders}
                    className={`ui-switch ${hideUnpaidOrders ? "on" : ""}`}
                    onClick={() => {
                      setHideUnpaidOrders((v) => !v);
                      setOrderPage(1);
                    }}
                  />
                  <span style={{ fontSize: 12.5, color: "var(--text-secondary)" }}>
                    Ẩn chưa TT / hết hạn{" "}
                    <strong style={{ color: "var(--text-primary)" }}>
                      ({abandonedOrderCount})
                    </strong>
                  </span>
                </div>

                {expiredOrderCount > 0 && (
                  <button
                    type="button"
                    className="btn-secondary"
                    style={{
                      width: "auto",
                      height: 36,
                      padding: "0 12px",
                      fontSize: 12,
                      borderColor: "rgba(239, 68, 68, 0.35)",
                      color: "#fca5a5",
                    }}
                    disabled={isCleaningExpired}
                    onClick={handleCleanupExpiredOrders}
                  >
                    <Trash2 size={13} />
                    {isCleaningExpired
                      ? "Đang dọn..."
                      : `Dọn ${expiredOrderCount} đơn hết hạn`}
                  </button>
                )}
              </div>
            </div>

            {filteredOrders.length === 0 ? (
              <div className="panel-card" style={{ textAlign: "center", padding: 36 }}>
                <p style={{ color: "var(--text-secondary)", fontSize: 14 }}>
                  Chưa có đơn hàng nào trong sheet <strong>{selectedSheet}</strong>. Khi có
                  khách mua hàng, hệ thống tự động tạo &amp; lưu vào đúng sheet tháng mua!
                </p>
              </div>
            ) : (
              pagedOrders.map((o) => {
                const payMeta = paymentStatusMeta(o.payment_status);
                const fulfillMeta = fulfillmentStatusMeta(o.fulfillment_status);
                const warrantyMeta = warrantyStatusMeta(o.effective_warranty_status);
                const accentTone: ChipTone =
                  o.fulfillment_status === "FAILED" ? "danger" : payMeta.tone;
                const customerLabel =
                  o.customer_name ||
                  (o.telegram_username ? `@${o.telegram_username}` : "Khách hàng");
                const teleLabel = o.telegram_username
                  ? `@${o.telegram_username}`
                  : o.telegram_user_id
                    ? `ID: ${o.telegram_user_id}`
                    : "—";

                return (
                  <div
                    key={o.id}
                    className="panel-card"
                    style={{ gap: 12, borderLeft: `4px solid ${TONE_ACCENT[accentTone]}` }}
                  >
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
                        <span className={`status-chip tone-${payMeta.tone}`}>
                          <CreditCard size={12} /> {payMeta.label}
                        </span>
                        {o.payment_status === "PAID" && (
                          <span className={`status-chip tone-${fulfillMeta.tone}`}>
                            {fulfillMeta.tone === "danger" ? (
                              <AlertTriangle size={12} />
                            ) : (
                              <CheckCircle2 size={12} />
                            )}{" "}
                            {fulfillMeta.label}
                          </span>
                        )}
                        <span className={`status-chip tone-${warrantyMeta.tone}`}>
                          <ShieldCheck size={12} /> {warrantyMeta.label}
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
                        {o.has_warranty === false || o.effective_warranty_status === "NONE" ? (
                          <>
                            <div
                              style={{
                                fontSize: 14.5,
                                fontWeight: 800,
                                color: "var(--text-muted)",
                                marginTop: 2,
                              }}
                            >
                              Không bảo hành
                            </div>
                            <div style={{ fontSize: 11, color: "var(--text-secondary)" }}>
                              Sản phẩm không áp dụng BH
                            </div>
                          </>
                        ) : (
                          <>
                            <div
                              style={{
                                fontSize: 16,
                                fontWeight: 800,
                                color:
                                  (o.remaining_percent ?? (o.remaining_days > 0 ? 1 : 0)) > 0
                                    ? "var(--green-neon)"
                                    : "#f87171",
                                marginTop: 2,
                              }}
                            >
                              {o.remaining_display || `${o.remaining_days} / ${o.warranty_days} ngày`}
                            </div>
                            <div style={{ fontSize: 11, color: "var(--text-secondary)" }}>
                              {o.used_display || `Đã dùng ${o.days_used} ngày`}
                              {o.warranty_label ? ` • Gói ${o.warranty_label}` : ""}
                            </div>
                          </>
                        )}
                      </div>

                      <div className="hero-stat-box" style={{ borderColor: "var(--border-strong)" }}>
                        <div style={{ fontSize: 11, color: "var(--green-bright)" }}>
                          Giá bảo hành / hoàn lại
                        </div>
                        {o.has_warranty === false || o.effective_warranty_status === "NONE" ? (
                          <>
                            <div
                              style={{
                                fontSize: 15,
                                fontWeight: 700,
                                color: "var(--text-muted)",
                                marginTop: 2,
                              }}
                            >
                              —
                            </div>
                            <div style={{ fontSize: 11, color: "var(--text-muted)" }}>
                              Không áp dụng hoàn BH
                            </div>
                          </>
                        ) : (
                          <>
                            <div style={{ fontSize: 15.5, fontWeight: 800, marginTop: 2 }}>
                              {formatVnd(o.warranty_refund_value)}
                            </div>
                            <div style={{ fontSize: 11, color: "var(--text-muted)" }}>
                              Giá / {o.unit_label || "ngày"} còn lại:{" "}
                              {formatVnd(o.price_per_remaining_day)}
                            </div>
                          </>
                        )}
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
                      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                        {o.payment_status === "PAID" &&
                          o.fulfillment_status === "FAILED" &&
                          !o.delivered_text && (
                            <button
                              className="btn-primary"
                              style={{ width: "auto", height: 32, padding: "0 12px", fontSize: 12 }}
                              disabled={retryingOrderId === o.id || isAutoRetryingAll}
                              onClick={() => handleRetryFailedOrder(o)}
                            >
                              <RefreshCw size={13} />
                              {retryingOrderId === o.id
                                ? "Đang mua & giao..."
                                : "Mua lại & Giao cho khách"}
                            </button>
                          )}
                        <button
                          className="btn-secondary"
                          style={{ height: 32, padding: "0 12px", fontSize: 12 }}
                          onClick={() => {
                            if (editingCredOrderId === o.id) {
                              setEditingCredOrderId(null);
                            } else {
                              setEditingCredOrderId(o.id);
                              setEditDeliveredText(o.delivered_text || "");
                              setEditCustomerEmail(o.customer_email || "");
                            }
                          }}
                        >
                          {editingCredOrderId === o.id ? "Đóng sửa TK" : "Sửa thông tin TK"}
                        </button>
                        {o.has_warranty !== false && o.effective_warranty_status !== "NONE" && (
                          <button
                            className="btn-secondary"
                            style={{ height: 32, padding: "0 12px", fontSize: 12 }}
                            onClick={() => handleToggleWarranty(o)}
                          >
                            {o.effective_warranty_status === "CLAIMED"
                              ? "Đặt lại Đang BH"
                              : "Đánh dấu Đã bảo hành"}
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Thông tin tài khoản bàn giao & nâng cấp (bắt buộc hiển thị cho Admin tra cứu) */}
                    <AccountCredentialsBox
                      deliveredText={o.delivered_text}
                      customerEmail={o.customer_email}
                      paymentStatus={o.payment_status}
                      fulfillmentStatus={o.fulfillment_status}
                      onCopy={(text, label) => copyText(text, label)}
                    />

                    {editingCredOrderId === o.id && (
                      <div
                        style={{
                          background: "var(--bg-base)",
                          border: "1px solid var(--border-strong)",
                          borderRadius: 10,
                          padding: 12,
                          display: "flex",
                          flexDirection: "column",
                          gap: 8,
                        }}
                      >
                        <div className="field">
                          <label>Thông tin tài khoản bàn giao (Username / Password / 2FA...)</label>
                          <textarea
                            rows={3}
                            placeholder={"Username: user@example.com\nPassword: matkhau123"}
                            value={editDeliveredText}
                            onChange={(e) => setEditDeliveredText(e.target.value)}
                          />
                        </div>
                        <div className="field">
                          <label>Tài khoản / Email khách cung cấp để nâng cấp (nếu có)</label>
                          <input
                            type="text"
                            placeholder="khachhang@gmail.com"
                            value={editCustomerEmail}
                            onChange={(e) => setEditCustomerEmail(e.target.value)}
                          />
                        </div>
                        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
                          <button
                            type="button"
                            className="btn-secondary"
                            style={{ height: 34, padding: "0 12px", fontSize: 12 }}
                            onClick={() => setEditingCredOrderId(null)}
                          >
                            Hủy
                          </button>
                          <button
                            type="button"
                            className="btn-primary"
                            style={{ width: "auto", height: 34, padding: "0 14px", fontSize: 12 }}
                            disabled={isSavingCred}
                            onClick={() => handleSaveOrderCredentials(o.id)}
                          >
                            <Save size={13} />
                            {isSavingCred ? "Đang lưu..." : "Lưu thông tin TK"}
                          </button>
                        </div>
                      </div>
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

            <Pagination
              page={safeOrderPage}
              pageSize={ORDERS_PAGE_SIZE}
              totalItems={filteredOrders.length}
              unitLabel="đơn"
              onPageChange={(p) => {
                setOrderPage(p);
                if (typeof window !== "undefined") {
                  window.scrollTo({ top: 0, behavior: "smooth" });
                }
              }}
            />
          </section>
        )}

        {/* TAB 3: PAYOS TRANSACTIONS */}
        {activeTab === "transactions" && (
          <section style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            {/* Clean-view Toggle & Expired Tx Cleanup Bar */}
            <div
              className="panel-card"
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                flexWrap: "wrap",
                gap: 10,
                padding: "12px 16px",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <button
                  type="button"
                  role="switch"
                  aria-checked={hideUnpaidTx}
                  className={`ui-switch ${hideUnpaidTx ? "on" : ""}`}
                  onClick={() => {
                    setHideUnpaidTx((v) => !v);
                    setTxPage(1);
                  }}
                />
                <span style={{ fontSize: 13, color: "var(--text-secondary)" }}>
                  Ẩn giao dịch chưa thanh toán / hết hạn{" "}
                  <strong style={{ color: "var(--text-primary)" }}>
                    ({abandonedTxCount} GD)
                  </strong>
                </span>
              </div>

              {(expiredTxCount > 0 || expiredOrderCount > 0) && (
                <button
                  type="button"
                  className="btn-secondary"
                  style={{
                    width: "auto",
                    height: 34,
                    padding: "0 12px",
                    fontSize: 12,
                    borderColor: "rgba(239, 68, 68, 0.35)",
                    color: "#fca5a5",
                  }}
                  disabled={isCleaningExpired}
                  onClick={handleCleanupExpiredOrders}
                >
                  <Trash2 size={13} />
                  {isCleaningExpired
                    ? "Đang dọn..."
                    : `Dọn ${Math.max(expiredTxCount, expiredOrderCount)} GD hết hạn`}
                </button>
              )}
            </div>

            {filteredTransactions.length === 0 ? (
              <div className="panel-card" style={{ textAlign: "center", padding: 36 }}>
                <p style={{ color: "var(--text-secondary)", fontSize: 14 }}>
                  Chưa có giao dịch payOS nào được ghi nhận trong database.
                </p>
              </div>
            ) : (
              pagedTransactions.map((tx) => {
                const txMeta = paymentStatusMeta(tx.status);
                const amountPaid = Number(tx.amount_paid || 0);
                return (
                  <div
                    key={tx.id}
                    className="panel-card"
                    style={{
                      gap: 8,
                      borderLeft: `3px solid ${TONE_ACCENT[txMeta.tone]}`,
                    }}
                  >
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
                      <span className={`status-chip tone-${txMeta.tone}`}>
                        {txMeta.label} ({tx.status})
                      </span>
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
                      <span>Mã GD: {tx.payos_order_code}</span>
                      <span>
                        Số tiền:{" "}
                        <strong style={{ color: "var(--text-primary)" }}>
                          {formatVnd(Number(tx.amount))}
                        </strong>
                      </span>
                      <span>
                        Đã nhận:{" "}
                        <strong
                          style={{
                            color: amountPaid > 0 ? "var(--green-neon)" : "var(--text-muted)",
                          }}
                        >
                          {formatVnd(amountPaid)}
                        </strong>
                      </span>
                      {tx.account_number && <span>STK: {tx.account_number}</span>}
                      <span>Tạo lúc: {formatDateTime(tx.created_at)}</span>
                    </div>
                  </div>
                );
              })
            )}

            <Pagination
              page={safeTxPage}
              pageSize={ADMIN_PAGE_SIZE}
              totalItems={filteredTransactions.length}
              unitLabel="giao dịch"
              onPageChange={(p) => {
                setTxPage(p);
                if (typeof window !== "undefined") {
                  window.scrollTo({ top: 0, behavior: "smooth" });
                }
              }}
            />
          </section>
        )}

        {/* TAB 3.5: SOURCE API LOGS */}
        {activeTab === "source-logs" && (
          <section style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div className="panel-card" style={{ gap: 10 }}>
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
                  <h2 style={{ fontSize: 16, fontWeight: 800 }}>Lịch sử gọi API Nguồn hàng</h2>
                  <p style={{ fontSize: 12.5, color: "var(--text-secondary)", marginTop: 2 }}>
                    Toàn bộ request/response các nguồn hàng (ALTIVOX, LEHAI...) — dùng để tự chẩn
                    đoán lỗi (số dư, hết kho, HTTP...) mà không cần hỏi phía nguồn.
                  </p>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <CustomSelect
                    value={sourceLogFilter}
                    onChange={(val) => {
                      setSourceLogFilter(val as "ALL" | "ALTIVOX" | "LEHAI");
                      setSourceLogPage(1);
                    }}
                    style={{ width: 175, height: 34, fontSize: 12.5 }}
                    options={[
                      { value: "ALL", label: "Tất cả nguồn" },
                      { value: "ALTIVOX", label: "Nguồn: ALTIVOX" },
                      { value: "LEHAI", label: "Nguồn: LEHAI" },
                    ]}
                  />
                  <button
                    type="button"
                    className="btn-secondary"
                    style={{ width: "auto", height: 34, padding: "0 12px", fontSize: 12 }}
                    onClick={loadSourceLogs}
                  >
                    <RefreshCw size={14} /> Làm mới
                  </button>
                </div>
              </div>
            </div>

            {filteredSourceLogs.length === 0 ? (
              <div className="panel-card" style={{ textAlign: "center", padding: 36 }}>
                <p style={{ color: "var(--text-secondary)", fontSize: 14 }}>
                  Chưa có log gọi API nguồn nào. Log sẽ xuất hiện ngay khi có đơn được thanh toán
                  (mỗi lệnh mua/poll/evidence-check đều được ghi lại).
                </p>
              </div>
            ) : (
              pagedSourceLogs.map((log) => {
                const isOk =
                  log.error == null &&
                  log.response_status != null &&
                  log.response_status >= 200 &&
                  log.response_status < 400;
                const expanded = expandedLogId === log.id;
                return (
                  <div
                    key={log.id}
                    className="panel-card"
                    style={{ gap: 8, cursor: "pointer" }}
                    onClick={() => setExpandedLogId(expanded ? null : log.id)}
                  >
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        flexWrap: "wrap",
                        gap: 8,
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                        <span
                          style={{
                            fontSize: 11,
                            fontWeight: 800,
                            padding: "2px 8px",
                            borderRadius: 999,
                            background: isOk ? "rgba(34,197,94,0.15)" : "rgba(239,68,68,0.15)",
                            color: isOk ? "#22c55e" : "#ef4444",
                          }}
                        >
                          {log.source_code}
                        </span>
                        <strong style={{ fontSize: 13.5 }}>
                          {log.method} {log.url}
                        </strong>
                        {log.attempt > 1 && (
                          <span style={{ fontSize: 11, color: "#f59e0b" }}>
                            Lần thử #{log.attempt}
                          </span>
                        )}
                      </div>
                      <span
                        style={{
                          fontSize: 12,
                          fontWeight: 700,
                          color: isOk ? "#22c55e" : "#ef4444",
                        }}
                      >
                        {log.error
                          ? "LỖI KẾT NỐI"
                          : log.response_status != null
                            ? `HTTP ${log.response_status}`
                            : "—"}
                        {log.duration_ms != null ? ` • ${log.duration_ms}ms` : ""}
                      </span>
                    </div>
                    <div
                      style={{
                        display: "flex",
                        gap: 14,
                        flexWrap: "wrap",
                        fontSize: 12,
                        color: "var(--text-secondary)",
                      }}
                    >
                      <span>Đơn: {log.order_code || "—"}</span>
                      <span>Lúc: {formatDateTime(log.created_at)}</span>
                    </div>
                    {expanded && (
                      <div
                        style={{ display: "flex", flexDirection: "column", gap: 8 }}
                        onClick={(e) => e.stopPropagation()}
                      >
                        {log.request_headers && (
                          <details>
                            <summary style={{ fontSize: 12, cursor: "pointer", color: "var(--text-secondary)" }}>
                              Request headers
                            </summary>
                            <pre
                              style={{
                                whiteSpace: "pre-wrap",
                                fontSize: 11.5,
                                background: "#08140d",
                                border: "1px solid var(--border-strong)",
                                padding: 10,
                                borderRadius: 10,
                                marginTop: 6,
                                maxHeight: 180,
                                overflow: "auto",
                              }}
                            >
                              {log.request_headers}
                            </pre>
                          </details>
                        )}
                        {log.request_body && (
                          <details open>
                            <summary style={{ fontSize: 12, cursor: "pointer", color: "var(--green-bright)", fontWeight: 700 }}>
                              Request body
                            </summary>
                            <pre
                              style={{
                                whiteSpace: "pre-wrap",
                                wordBreak: "break-word",
                                fontSize: 11.5,
                                background: "#08140d",
                                border: "1px solid var(--border-strong)",
                                padding: 10,
                                borderRadius: 10,
                                marginTop: 6,
                                maxHeight: 220,
                                overflow: "auto",
                              }}
                            >
                              {log.request_body}
                            </pre>
                          </details>
                        )}
                        {log.response_body && (
                          <details open>
                            <summary style={{ fontSize: 12, cursor: "pointer", color: "var(--green-bright)", fontWeight: 700 }}>
                              Response body
                            </summary>
                            <pre
                              style={{
                                whiteSpace: "pre-wrap",
                                wordBreak: "break-word",
                                fontSize: 11.5,
                                background: "#08140d",
                                border: "1px solid var(--border-strong)",
                                padding: 10,
                                borderRadius: 10,
                                marginTop: 6,
                                maxHeight: 280,
                                overflow: "auto",
                              }}
                            >
                              {log.response_body}
                            </pre>
                          </details>
                        )}
                        {log.error && (
                          <div
                            style={{
                              fontSize: 12.5,
                              color: "#fca5a5",
                              background: "rgba(239,68,68,0.08)",
                              border: "1px solid rgba(239,68,68,0.3)",
                              borderRadius: 10,
                              padding: 8,
                            }}
                          >
                            Lỗi: {log.error}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}

            <Pagination
              page={safeSourceLogPage}
              pageSize={ADMIN_PAGE_SIZE}
              totalItems={filteredSourceLogs.length}
              unitLabel="log"
              onPageChange={(p) => {
                setSourceLogPage(p);
                if (typeof window !== "undefined") {
                  window.scrollTo({ top: 0, behavior: "smooth" });
                }
              }}
            />
          </section>
        )}
        {/* TAB 4: NOTIFICATIONS MANAGER */}
        {activeTab === "notifications" && (
          <section style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            {/* Compact Header Bar */}
            <div
              className="panel-card"
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                flexWrap: "wrap",
                gap: 12,
                padding: "16px 18px",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                <div
                  style={{
                    width: 40,
                    height: 40,
                    borderRadius: 12,
                    background: "rgba(34, 197, 94, 0.14)",
                    border: "1px solid rgba(34, 197, 94, 0.3)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    color: "var(--green-bright)",
                    flexShrink: 0,
                  }}
                >
                  <Bell size={19} />
                </div>
                <div>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <h2 style={{ fontSize: 16, fontWeight: 800, margin: 0 }}>
                      Quản lý Thông báo
                    </h2>
                    <span className="pill-tag" style={{ fontSize: 11 }}>
                      {notifications.length} thông báo đã đăng
                    </span>
                  </div>
                  <p style={{ fontSize: 12.5, color: "var(--text-secondary)", marginTop: 3 }}>
                    Hiển thị trên Chuông Mini App &amp; Web, tùy chọn gửi broadcast Telegram tới toàn bộ khách.
                  </p>
                </div>
              </div>

              <button
                type="button"
                className="btn-primary"
                style={{ width: "auto", height: 40, padding: "0 18px", fontSize: 13.5 }}
                onClick={() => setIsNotifModalOpen(true)}
              >
                <Plus size={16} /> Tạo thông báo mới
              </button>
            </div>

            {/* Recurring Scheduled Notifications (08:00 & 15:00 Kinh Bắc Quan Họ) */}
            <ScheduledNotificationsCard
              getAuthHeaders={getAuthHeaders}
              showToast={showToast}
            />

            {/* Create Notification Modal */}
            {isNotifModalOpen && (
              <div
                className="web-modal-backdrop"
                onClick={(e) => {
                  if (e.target === e.currentTarget && !isCreatingNotif) {
                    setIsNotifModalOpen(false);
                  }
                }}
              >
                <form
                  onSubmit={handleCreateNotification}
                  style={{
                    width: "100%",
                    maxWidth: 580,
                    maxHeight: "90vh",
                    overflowY: "auto",
                    background: "linear-gradient(180deg, #0f1914 0%, #0a120e 100%)",
                    border: "1px solid rgba(34, 197, 94, 0.28)",
                    borderRadius: 20,
                    boxShadow: "0 24px 64px rgba(0, 0, 0, 0.72)",
                    padding: "20px 22px",
                    display: "flex",
                    flexDirection: "column",
                    gap: 15,
                  }}
                >
                  {/* Modal Header */}
                  <div
                    style={{
                      display: "flex",
                      alignItems: "flex-start",
                      justifyContent: "space-between",
                      gap: 12,
                      paddingBottom: 12,
                      borderBottom: "1px solid rgba(255,255,255,0.08)",
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                      <div
                        style={{
                          width: 36,
                          height: 36,
                          borderRadius: 10,
                          background: "rgba(34, 197, 94, 0.16)",
                          border: "1px solid rgba(34, 197, 94, 0.3)",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          color: "var(--green-bright)",
                          flexShrink: 0,
                        }}
                      >
                        <Bell size={17} />
                      </div>
                      <div>
                        <h3 style={{ fontSize: 16, fontWeight: 800, margin: 0 }}>
                          Tạo Thông Báo Mới
                        </h3>
                        <p style={{ fontSize: 12, color: "var(--text-secondary)", marginTop: 2 }}>
                          Đăng lên chuông Mini App &amp; Web hoặc bắn tin nhắn Telegram
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => !isCreatingNotif && setIsNotifModalOpen(false)}
                      aria-label="Đóng"
                      style={{
                        width: 32,
                        height: 32,
                        borderRadius: 10,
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
                      <X size={16} />
                    </button>
                  </div>

                  {/* Type selector + Quick Templates */}
                  <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        flexWrap: "wrap",
                        gap: 8,
                      }}
                    >
                      <span style={{ fontSize: 12.5, fontWeight: 600, color: "var(--text-secondary)" }}>
                        Loại thông báo
                      </span>
                      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                        <button
                          type="button"
                          className="btn-secondary"
                          style={{ height: 28, padding: "0 10px", fontSize: 11.5 }}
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
                          style={{ height: 28, padding: "0 10px", fontSize: 11.5 }}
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

                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: "repeat(4, minmax(0, 1fr))",
                        gap: 8,
                      }}
                    >
                      {(
                        [
                          { key: "ADMIN", label: "Shop" },
                          { key: "RESTOCK", label: "Hàng về" },
                          { key: "PROMO", label: "Ưu đãi" },
                          { key: "SYSTEM", label: "Hệ thống" },
                        ] as const
                      ).map((t) => (
                        <button
                          key={t.key}
                          type="button"
                          onClick={() => setNotifType(t.key)}
                          style={{
                            height: 36,
                            borderRadius: 10,
                            fontSize: 12.5,
                            fontWeight: 700,
                            cursor: "pointer",
                            transition: "all 0.15s ease",
                            border:
                              notifType === t.key
                                ? "1.5px solid var(--green-primary)"
                                : "1px solid rgba(255,255,255,0.1)",
                            background:
                              notifType === t.key
                                ? "rgba(34, 197, 94, 0.14)"
                                : "rgba(255,255,255,0.03)",
                            color:
                              notifType === t.key
                                ? "var(--green-bright)"
                                : "var(--text-secondary)",
                          }}
                        >
                          {t.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {notifType === "RESTOCK" ? (
                    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                      {products.length > 0 && (
                        <div className="field">
                          <label>Chọn nhanh sản phẩm (tự điền tồn kho &amp; giá bán)</label>
                          <CustomSelect
                            value={restockProductId}
                            searchable
                            searchPlaceholder="Tìm tên sản phẩm..."
                            placeholder="-- Chọn sản phẩm hoặc nhập tay bên dưới --"
                            onChange={(id) => {
                              setRestockProductId(id);
                              const p = products.find((item) => item.id === id);
                              if (p) {
                                setRestockProductName(p.name);
                                setRestockStockQty(p.available != null ? String(p.available) : "");
                                setRestockPriceVnd(String(p.sellingPrice));
                                setNotifTitle("Hàng về");
                              }
                            }}
                            options={[
                              { value: "", label: "-- Chọn sản phẩm hoặc nhập tay bên dưới --" },
                              ...products.map((p) => ({
                                value: p.id,
                                label: p.name,
                                sublabel: `Kho: ${p.available ?? "—"} • Giá: ${formatVnd(p.sellingPrice)}`,
                              })),
                            ]}
                          />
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
                          gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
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
                          <label>Giá bán (VNĐ)</label>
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
                    </div>
                  ) : (
                    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                      <div className="field">
                        <label>Tiêu đề thông báo *</label>
                        <input
                          value={notifTitle}
                          onChange={(e) => setNotifTitle(e.target.value)}
                          placeholder="Ví dụ: Shop tạm nghỉ CSKH từ 22h - 7h sáng..."
                          autoFocus
                        />
                      </div>

                      <div className="field">
                        <label>Nội dung chi tiết *</label>
                        <textarea
                          rows={4}
                          value={notifBody}
                          onChange={(e) => setNotifBody(e.target.value)}
                          placeholder="Nhập nội dung thông báo gửi tới khách hàng..."
                        />
                      </div>
                    </div>
                  )}

                  {/* Broadcast Telegram Toggle */}
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 12,
                      padding: "11px 14px",
                      borderRadius: 12,
                      background: "rgba(255,255,255,0.025)",
                      border: "1px solid rgba(255,255,255,0.08)",
                    }}
                  >
                    <div>
                      <div style={{ fontSize: 13, fontWeight: 600 }}>
                        Bắn tin nhắn Telegram toàn bộ khách
                      </div>
                      <div style={{ fontSize: 11.5, color: "var(--text-muted)" }}>
                        Gửi tin nhắn nổi kèm nút <em>Mở Cửa Hàng</em> tới tất cả khách Telegram
                      </div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={broadcastToTelegram}
                      className={`ui-switch ${broadcastToTelegram ? "on" : ""}`}
                      onClick={() => setBroadcastToTelegram((v) => !v)}
                    />
                  </div>

                  {/* Modal Footer */}
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "flex-end",
                      gap: 10,
                      paddingTop: 4,
                    }}
                  >
                    <button
                      type="button"
                      className="btn-secondary"
                      style={{ width: "auto", height: 42, padding: "0 18px" }}
                      disabled={isCreatingNotif}
                      onClick={() => setIsNotifModalOpen(false)}
                    >
                      Hủy
                    </button>
                    <button
                      type="submit"
                      className="btn-primary"
                      style={{ width: "auto", height: 42, padding: "0 22px" }}
                      disabled={isCreatingNotif}
                    >
                      <Plus size={16} />
                      {isCreatingNotif ? "Đang phát..." : "Đăng thông báo"}
                    </button>
                  </div>
                </form>
              </div>
            )}

            <div className="section-head" style={{ marginBottom: 0 }}>
              <h2 className="section-title">Thông báo đã đăng ({notifications.length})</h2>
            </div>

            {sortedNotifications.length === 0 ? (
              <div className="panel-card" style={{ textAlign: "center", padding: 32 }}>
                <p style={{ color: "var(--text-secondary)", fontSize: 13.5 }}>
                  Chưa có thông báo nào được tạo.
                </p>
              </div>
            ) : (
              pagedNotifications.map((n) => (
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
                  <ClampedText
                    key={`${n.id}-${safeNotifPage}`}
                    text={n.body}
                    lines={3}
                    style={{
                      fontSize: 13,
                      color: "var(--text-secondary)",
                      lineHeight: 1.5,
                    }}
                  />
                  <span style={{ fontSize: 11.5, color: "var(--text-muted)" }}>
                    Đăng lúc: {formatDateTime(n.created_at)}
                  </span>
                </div>
              ))
            )}

            <Pagination
              page={safeNotifPage}
              pageSize={NOTIFS_PAGE_SIZE}
              totalItems={sortedNotifications.length}
              unitLabel="thông báo"
              onPageChange={(p) => {
                setNotifPage(p);
                if (typeof window !== "undefined") {
                  window.scrollTo({ top: 0, behavior: "smooth" });
                }
              }}
            />
          </section>
        )}
        {/* TAB 5: WITHDRAWALS & CUSTOMER QR */}
        {activeTab === "withdrawals" && (
          <section style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            <div className="section-head" style={{ marginBottom: 0 }}>
              <h2 className="section-title">
                Yêu cầu rút tiền thưởng ({withdrawals.length})
              </h2>
              <span className="section-count">
                {withdrawals.filter((w) => w.status === "PENDING").length} lệnh đang chờ duyệt
              </span>
            </div>

            {filteredWithdrawals.length === 0 ? (
              <div className="panel-card" style={{ textAlign: "center", padding: 32 }}>
                <p style={{ color: "var(--text-secondary)", fontSize: 13.5 }}>
                  Chưa có yêu cầu rút tiền nào từ khách hàng.
                </p>
              </div>
            ) : (
              pagedWithdrawals.map((w) => (
                <div
                  key={w.id}
                  className="panel-card"
                  style={{
                    gap: 12,
                    borderColor:
                      w.status === "PENDING"
                        ? "var(--border-strong)"
                        : "var(--border-subtle)",
                  }}
                >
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
                      <strong style={{ fontSize: 15 }}>#{w.request_code}</strong> •{" "}
                      <strong style={{ fontSize: 18, color: "var(--green-neon)" }}>
                        {formatVnd(Number(w.amount))}
                      </strong>
                    </div>
                    <span
                      className="status-chip"
                      style={
                        w.status === "REJECTED"
                          ? {
                              background: "rgba(239,68,68,0.14)",
                              color: "#f87171",
                              borderColor: "rgba(239,68,68,0.35)",
                            }
                          : w.status === "PENDING"
                            ? {
                                background: "rgba(245,158,11,0.14)",
                                color: "#fbbf24",
                                borderColor: "rgba(245,158,11,0.35)",
                              }
                            : undefined
                      }
                    >
                      {w.status === "APPROVED"
                        ? "ĐÃ CHUYỂN KHOẢN"
                        : w.status === "REJECTED"
                          ? "ĐÃ TỪ CHỐI & HOÀN VÍ"
                          : "CHỜ DUYỆT"}
                    </span>
                  </div>

                  <div
                    style={{
                      display: "flex",
                      gap: 16,
                      flexWrap: "wrap",
                      alignItems: "flex-start",
                    }}
                  >
                    {/* Large scannable QR card for Admin */}
                    <div
                      style={{
                        width: 190,
                        height: 190,
                        borderRadius: 14,
                        background: "#ffffff",
                        padding: 8,
                        border: "2px solid var(--green-primary)",
                        flexShrink: 0,
                      }}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={w.qr_image_url}
                        alt={`QR của ${w.customer_name || w.telegram_user_id}`}
                        style={{ width: "100%", height: "100%", objectFit: "contain" }}
                      />
                    </div>

                    <div
                      style={{
                        flex: 1,
                        minWidth: 220,
                        display: "flex",
                        flexDirection: "column",
                        gap: 8,
                        fontSize: 13,
                      }}
                    >
                      <div>
                        Khách hàng:{" "}
                        <strong>{w.customer_name || "Khách hàng"}</strong> (
                        {w.telegram_username ? `@${w.telegram_username}` : "Không có username"})
                      </div>
                      <div style={{ color: "var(--text-secondary)" }}>
                        Tele ID: <strong>{w.telegram_user_id}</strong> • Đã mời:{" "}
                        <strong>{w.referral_count}</strong> bạn • Số dư còn lại:{" "}
                        <strong>{formatVnd(Number(w.current_balance))}</strong>
                      </div>
                      {w.bank_note && (
                        <div style={{ color: "var(--green-bright)" }}>
                          Ghi chú ngân hàng: <strong>{w.bank_note}</strong>
                        </div>
                      )}
                      <div style={{ fontSize: 12, color: "var(--text-muted)" }}>
                        Tạo lúc: {formatDateTime(w.created_at)}
                        {w.processed_at ? ` • Xử lý: ${formatDateTime(w.processed_at)}` : ""}
                      </div>

                      {w.status === "PENDING" && (
                        <>
                          <input
                            type="text"
                            className="search-input"
                            style={{ height: 38, paddingLeft: 12, fontSize: 12.5 }}
                            placeholder="Ghi chú chuyển khoản hoặc lý do từ chối (tùy chọn)..."
                            value={wdNotes[w.id] || ""}
                            onChange={(e) =>
                              setWdNotes((prev) => ({ ...prev, [w.id]: e.target.value }))
                            }
                          />
                          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                            <button
                              className="btn-primary"
                              style={{ flex: 1, height: 42, minWidth: 180 }}
                              disabled={processingWdId === w.id}
                              onClick={() => handleProcessWithdrawal(w.id, "APPROVE")}
                            >
                              <CheckCircle2 size={16} />
                              {processingWdId === w.id
                                ? "Đang xử lý..."
                                : "Đã chuyển khoản thành công"}
                            </button>
                            <button
                              className="btn-secondary"
                              style={{
                                height: 42,
                                borderColor: "rgba(239,68,68,0.4)",
                                color: "#fca5a5",
                              }}
                              disabled={processingWdId === w.id}
                              onClick={() => handleProcessWithdrawal(w.id, "REJECT")}
                            >
                              <XCircle size={15} /> Từ chối &amp; Hoàn ví
                            </button>
                          </div>
                        </>
                      )}

                      {w.admin_note && w.status !== "PENDING" && (
                        <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                          Ghi chú Admin: {w.admin_note}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              ))
            )}

            <Pagination
              page={safeWdPage}
              pageSize={ADMIN_PAGE_SIZE}
              totalItems={filteredWithdrawals.length}
              unitLabel="yêu cầu"
              onPageChange={(p) => {
                setWdPage(p);
                if (typeof window !== "undefined") {
                  window.scrollTo({ top: 0, behavior: "smooth" });
                }
              }}
            />

            {/* Customers & Saved QR Directory */}
            <div className="section-head" style={{ marginTop: 8, marginBottom: 0 }}>
              <h2 className="section-title" style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                <Users size={17} color="#4ade80" /> Danh sách Khách hàng &amp; Mã QR ({filteredCustomersWithQr.length})
              </h2>
            </div>

            {filteredCustomersWithQr.length === 0 ? (
              <div className="panel-card" style={{ textAlign: "center", padding: 28 }}>
                <p style={{ color: "var(--text-secondary)", fontSize: 13 }}>
                  Chưa có khách hàng nào được lưu.
                </p>
              </div>
            ) : (
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))",
                  gap: 12,
                }}
              >
                {pagedCustomersWithQr.map((c) => (
                  <div key={String(c.telegram_user_id)} className="panel-card" style={{ gap: 10 }}>
                    <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
                      <div
                        style={{
                          width: 64,
                          height: 64,
                          borderRadius: 10,
                          background: c.qr_image_url ? "#ffffff" : "var(--bg-base)",
                          border: "1px solid var(--border-subtle)",
                          overflow: "hidden",
                          display: "grid",
                          placeItems: "center",
                          flexShrink: 0,
                        }}
                      >
                        {c.qr_image_url ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={c.qr_image_url}
                            alt="QR khách"
                            style={{ width: "100%", height: "100%", objectFit: "contain" }}
                          />
                        ) : (
                          <span style={{ fontSize: 10, color: "var(--text-muted)" }}>Chưa QR</span>
                        )}
                      </div>
                      <div style={{ minWidth: 0 }}>
                        <strong style={{ fontSize: 14 }}>
                          {c.full_name || "Khách hàng"}
                        </strong>
                        <div style={{ fontSize: 12, color: "var(--green-bright)" }}>
                          {c.telegram_username ? `@${c.telegram_username}` : "—"} • ID:{" "}
                          {c.telegram_user_id}
                        </div>
                        <div style={{ fontSize: 12, color: "var(--text-secondary)", marginTop: 2 }}>
                          Ví thưởng:{" "}
                          <strong style={{ color: "var(--green-neon)" }}>
                            {formatVnd(Number(c.reward_balance))}
                          </strong>{" "}
                          • Mời: {c.referral_count}
                        </div>
                      </div>
                    </div>
                    {c.bank_note && (
                      <div style={{ fontSize: 11.5, color: "var(--text-muted)" }}>
                        Ngân hàng: {c.bank_note}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            <Pagination
              page={safeCustQrPage}
              pageSize={CUSTOMERS_QR_PAGE_SIZE}
              totalItems={filteredCustomersWithQr.length}
              unitLabel="khách hàng"
              onPageChange={(p) => {
                setCustQrPage(p);
                if (typeof window !== "undefined") {
                  window.scrollTo({ top: 0, behavior: "smooth" });
                }
              }}
            />
          </section>
        )}

        {/* TAB: COUPONS (MÃ GIẢM GIÁ — ANTI-LOSS PROTECTED) */}
        {activeTab === "coupons" && (
          <section style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            {/* Clean Header Bar */}
            <div
              className="panel-card"
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                flexWrap: "wrap",
                gap: 12,
                padding: "16px 18px",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                <div
                  style={{
                    width: 40,
                    height: 40,
                    borderRadius: 12,
                    background: "rgba(34, 197, 94, 0.14)",
                    border: "1px solid rgba(34, 197, 94, 0.3)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    color: "var(--green-bright)",
                    flexShrink: 0,
                  }}
                >
                  <Tag size={19} />
                </div>
                <div>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <h2 style={{ fontSize: 16, fontWeight: 800, margin: 0 }}>
                      Quản lý Mã Giảm Giá
                    </h2>
                    <span className="pill-tag" style={{ fontSize: 11 }}>
                      {coupons.filter((c) => c.is_active).length} đang bật / {coupons.length} mã
                    </span>
                  </div>
                  <p style={{ fontSize: 12.5, color: "var(--text-secondary)", marginTop: 3 }}>
                    Có khóa chống bán lỗ tự động — hệ thống không bao giờ giảm thấp hơn giá vốn.
                  </p>
                </div>
              </div>

              <button
                type="button"
                className="btn-primary"
                style={{ width: "auto", height: 40, padding: "0 18px", fontSize: 13.5 }}
                onClick={() => setIsCouponModalOpen(true)}
              >
                <Plus size={16} /> Tạo mã giảm giá
              </button>
            </div>

            {/* Create Coupon Modal */}
            {isCouponModalOpen && (
              <div
                className="web-modal-backdrop"
                onClick={(e) => {
                  if (e.target === e.currentTarget && !isCreatingCoupon) {
                    setIsCouponModalOpen(false);
                  }
                }}
              >
                <form
                  onSubmit={handleCreateCoupon}
                  style={{
                    width: "100%",
                    maxWidth: 560,
                    maxHeight: "90vh",
                    overflowY: "auto",
                    background: "linear-gradient(180deg, #0f1914 0%, #0a120e 100%)",
                    border: "1px solid rgba(34, 197, 94, 0.28)",
                    borderRadius: 20,
                    boxShadow: "0 24px 64px rgba(0, 0, 0, 0.72)",
                    padding: "20px 22px",
                    display: "flex",
                    flexDirection: "column",
                    gap: 16,
                  }}
                >
                  {/* Modal Header */}
                  <div
                    style={{
                      display: "flex",
                      alignItems: "flex-start",
                      justifyContent: "space-between",
                      gap: 12,
                      paddingBottom: 12,
                      borderBottom: "1px solid rgba(255,255,255,0.08)",
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                      <div
                        style={{
                          width: 36,
                          height: 36,
                          borderRadius: 10,
                          background: "rgba(34, 197, 94, 0.16)",
                          border: "1px solid rgba(34, 197, 94, 0.3)",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          color: "var(--green-bright)",
                          flexShrink: 0,
                        }}
                      >
                        <Tag size={17} />
                      </div>
                      <div>
                        <h3 style={{ fontSize: 16, fontWeight: 800, margin: 0 }}>
                          Tạo Mã Giảm Giá Mới
                        </h3>
                        <p style={{ fontSize: 12, color: "var(--text-secondary)", marginTop: 2 }}>
                          Bảo vệ biên lãi tự động • Không bao giờ giảm dưới giá vốn
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => !isCreatingCoupon && setIsCouponModalOpen(false)}
                      aria-label="Đóng"
                      style={{
                        width: 32,
                        height: 32,
                        borderRadius: 10,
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
                      <X size={16} />
                    </button>
                  </div>

                  {/* Discount Type Segmented Selector */}
                  <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                    <label style={{ fontSize: 12.5, fontWeight: 600, color: "var(--text-secondary)" }}>
                      Kiểu giảm giá
                    </label>
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: "1fr 1fr",
                        gap: 10,
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => setNewCouponType("FIXED")}
                        style={{
                          textAlign: "left",
                          padding: "11px 13px",
                          borderRadius: 12,
                          cursor: "pointer",
                          transition: "all 0.15s ease",
                          border:
                            newCouponType === "FIXED"
                              ? "1.5px solid var(--green-primary)"
                              : "1px solid rgba(255,255,255,0.1)",
                          background:
                            newCouponType === "FIXED"
                              ? "rgba(34, 197, 94, 0.12)"
                              : "rgba(255,255,255,0.025)",
                          color: "var(--text-primary)",
                        }}
                      >
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                          <span style={{ fontSize: 13, fontWeight: 700 }}>Giảm trực tiếp (VNĐ)</span>
                          <span
                            style={{
                              fontSize: 10,
                              fontWeight: 700,
                              padding: "2px 6px",
                              borderRadius: 999,
                              background: "rgba(34, 197, 94, 0.2)",
                              color: "var(--green-bright)",
                            }}
                          >
                            Khuyên dùng
                          </span>
                        </div>
                        <div style={{ fontSize: 11.5, color: "var(--text-muted)", marginTop: 3 }}>
                          Trừ thẳng số tiền cố định (vd: 5.000₫)
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => setNewCouponType("PERCENT")}
                        style={{
                          textAlign: "left",
                          padding: "11px 13px",
                          borderRadius: 12,
                          cursor: "pointer",
                          transition: "all 0.15s ease",
                          border:
                            newCouponType === "PERCENT"
                              ? "1.5px solid var(--green-primary)"
                              : "1px solid rgba(255,255,255,0.1)",
                          background:
                            newCouponType === "PERCENT"
                              ? "rgba(34, 197, 94, 0.12)"
                              : "rgba(255,255,255,0.025)",
                          color: "var(--text-primary)",
                        }}
                      >
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                          <span style={{ fontSize: 13, fontWeight: 700 }}>Giảm theo %</span>
                          <span
                            style={{
                              fontSize: 10,
                              fontWeight: 700,
                              padding: "2px 6px",
                              borderRadius: 999,
                              background: "rgba(59, 130, 246, 0.18)",
                              color: "#93c5fd",
                            }}
                          >
                            Có trần tối đa
                          </span>
                        </div>
                        <div style={{ fontSize: 11.5, color: "var(--text-muted)", marginTop: 3 }}>
                          Theo % đơn hàng, giới hạn trần VNĐ
                        </div>
                      </button>
                    </div>
                  </div>

                  {/* Balanced 2-column Input Grid */}
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
                      gap: 12,
                    }}
                  >
                    <div className="field">
                      <label>Mã giảm giá *</label>
                      <input
                        type="text"
                        placeholder="VD: NEW5K, AIKB10K"
                        value={newCouponCode}
                        onChange={(e) => setNewCouponCode(e.target.value.toUpperCase())}
                        style={{ fontFamily: "var(--font-mono)", fontWeight: 700, letterSpacing: "0.04em" }}
                        autoFocus
                      />
                    </div>

                    <div className="field">
                      <label>
                        {newCouponType === "FIXED" ? "Số tiền giảm (VNĐ) *" : "Phần trăm giảm (%) *"}
                      </label>
                      <input
                        type="number"
                        min={newCouponType === "FIXED" ? 1000 : 1}
                        max={newCouponType === "FIXED" ? 500000 : 50}
                        step={newCouponType === "FIXED" ? 1000 : 1}
                        value={newCouponValue}
                        onChange={(e) => setNewCouponValue(e.target.value)}
                      />
                    </div>

                    {newCouponType === "PERCENT" && (
                      <div className="field">
                        <label>Trần giảm tối đa (VNĐ) *</label>
                        <input
                          type="number"
                          min={1000}
                          step={1000}
                          value={newCouponMaxDiscount}
                          onChange={(e) => setNewCouponMaxDiscount(e.target.value)}
                        />
                      </div>
                    )}

                    <div className="field">
                      <label>Đơn tối thiểu (VNĐ)</label>
                      <input
                        type="number"
                        min={0}
                        step={5000}
                        value={newCouponMinOrder}
                        onChange={(e) => setNewCouponMinOrder(e.target.value)}
                      />
                    </div>

                    <div className="field">
                      <label>Tổng lượt dùng</label>
                      <input
                        type="number"
                        min={1}
                        placeholder="Trống = không giới hạn"
                        value={newCouponMaxUses}
                        onChange={(e) => setNewCouponMaxUses(e.target.value)}
                      />
                    </div>

                    <div className="field">
                      <label>Lượt tối đa / khách</label>
                      <input
                        type="number"
                        min={1}
                        value={newCouponPerUser}
                        onChange={(e) => setNewCouponPerUser(e.target.value)}
                      />
                    </div>

                    <div
                      className="field"
                      style={{ gridColumn: newCouponType === "FIXED" ? "span 2" : "auto" }}
                    >
                      <label>Hạn sử dụng (tùy chọn)</label>
                      <input
                        type="datetime-local"
                        value={newCouponExpires}
                        onChange={(e) => setNewCouponExpires(e.target.value)}
                      />
                    </div>

                    <div className="field" style={{ gridColumn: "span 2" }}>
                      <label>Mô tả ngắn (tùy chọn — hiện trong thông báo gửi khách)</label>
                      <input
                        type="text"
                        placeholder="VD: Ưu đãi tri ân khách hàng giảm ngay 5.000₫ cho đơn từ 50.000₫"
                        value={newCouponDesc}
                        onChange={(e) => setNewCouponDesc(e.target.value)}
                      />
                    </div>
                  </div>

                  {/* Clean Toggle Switches Box */}
                  <div
                    style={{
                      background: "rgba(255,255,255,0.025)",
                      border: "1px solid rgba(255,255,255,0.08)",
                      borderRadius: 14,
                      padding: "6px 14px",
                      display: "flex",
                      flexDirection: "column",
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 12,
                        padding: "9px 0",
                        borderBottom: "1px solid rgba(255,255,255,0.06)",
                      }}
                    >
                      <div>
                        <div style={{ fontSize: 13, fontWeight: 600 }}>
                          Chỉ áp dụng cho đơn đầu tiên
                        </div>
                        <div style={{ fontSize: 11.5, color: "var(--text-muted)" }}>
                          Dành riêng cho khách hàng mới chưa có đơn thanh toán
                        </div>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={newCouponFirstOnly}
                        className={`ui-switch ${newCouponFirstOnly ? "on" : ""}`}
                        onClick={() => setNewCouponFirstOnly((v) => !v)}
                      />
                    </div>

                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 12,
                        padding: "9px 0",
                        borderBottom: "1px solid rgba(255,255,255,0.06)",
                      }}
                    >
                      <div>
                        <div style={{ fontSize: 13, fontWeight: 600 }}>
                          Đăng lên mục Thông báo
                        </div>
                        <div style={{ fontSize: 11.5, color: "var(--text-muted)" }}>
                          Hiển thị ngay trên chuông thông báo Mini App &amp; Web
                        </div>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={newCouponNotifyInApp}
                        className={`ui-switch ${newCouponNotifyInApp ? "on" : ""}`}
                        onClick={() => setNewCouponNotifyInApp((v) => !v)}
                      />
                    </div>

                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 12,
                        padding: "9px 0",
                      }}
                    >
                      <div>
                        <div style={{ fontSize: 13, fontWeight: 600 }}>
                          Bắn tin nhắn Telegram toàn bộ khách
                        </div>
                        <div style={{ fontSize: 11.5, color: "var(--text-muted)" }}>
                          Gửi kèm mã chạm-để-copy và nút mở Shop áp mã ngay
                        </div>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={newCouponBroadcastTelegram}
                        className={`ui-switch ${newCouponBroadcastTelegram ? "on" : ""}`}
                        onClick={() => setNewCouponBroadcastTelegram((v) => !v)}
                      />
                    </div>
                  </div>

                  {/* Modal Footer */}
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "flex-end",
                      gap: 10,
                      paddingTop: 6,
                    }}
                  >
                    <button
                      type="button"
                      className="btn-secondary"
                      style={{ width: "auto", height: 42, padding: "0 18px" }}
                      disabled={isCreatingCoupon}
                      onClick={() => setIsCouponModalOpen(false)}
                    >
                      Hủy
                    </button>
                    <button
                      type="submit"
                      className="btn-primary"
                      style={{ width: "auto", height: 42, padding: "0 22px" }}
                      disabled={isCreatingCoupon}
                    >
                      <Plus size={15} /> {isCreatingCoupon ? "Đang tạo..." : "Tạo mã giảm giá"}
                    </button>
                  </div>
                </form>
              </div>
            )}

            {/* Coupon List */}
            {(() => {
              const q = searchQuery.trim().toLowerCase();
              const filteredCoupons = coupons.filter(
                (c) =>
                  !q ||
                  c.code.toLowerCase().includes(q) ||
                  (c.description || "").toLowerCase().includes(q)
              );
              const totalPages = Math.max(1, Math.ceil(filteredCoupons.length / ADMIN_PAGE_SIZE));
              const safePage = Math.min(couponPage, totalPages);
              const paged = filteredCoupons.slice(
                (safePage - 1) * ADMIN_PAGE_SIZE,
                safePage * ADMIN_PAGE_SIZE
              );

              if (filteredCoupons.length === 0) {
                return (
                  <div className="panel-card" style={{ textAlign: "center", padding: 36 }}>
                    <p style={{ color: "var(--text-secondary)", fontSize: 14 }}>
                      Chưa có mã giảm giá nào. Hãy tạo mã đầu tiên (vd: <strong>NEW5K</strong> giảm
                      5.000₫ cho đơn từ 50.000₫)!
                    </p>
                  </div>
                );
              }

              return (
                <>
                  <div className="admin-cat-list">
                    <div className="admin-cat-head">
                      <span>Mã &amp; Điều kiện</span>
                      <span>Lượt dùng &amp; Hạn</span>
                      <span style={{ textAlign: "right" }}>Thao tác</span>
                    </div>
                    {paged.map((c) => {
                      const discountText =
                        c.discount_type === "PERCENT"
                          ? `Giảm ${c.discount_value}% (tối đa ${formatVnd(Number(c.max_discount_amount || 0))})`
                          : `Giảm ${formatVnd(Number(c.discount_value))}`;
                      return (
                        <div
                          key={c.id}
                          className="admin-cat-row"
                          style={{ opacity: c.is_active ? 1 : 0.65 }}
                        >
                          <div>
                            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                              <strong style={{ fontSize: 14.5, color: "var(--green-neon)" }}>
                                {c.code}
                              </strong>
                              <span className="status-chip" style={{ fontSize: 11 }}>
                                {discountText}
                              </span>
                              {c.first_order_only && (
                                <span className="status-chip tone-info" style={{ fontSize: 10.5 }}>
                                  Khách mới
                                </span>
                              )}
                            </div>
                            <div style={{ fontSize: 12, color: "var(--text-secondary)", marginTop: 3 }}>
                              Đơn tối thiểu: {formatVnd(Number(c.min_order_amount || 0))} • Tối đa{" "}
                              {c.per_user_limit} lần/khách
                            </div>
                          </div>

                          <div style={{ fontSize: 12.5, color: "var(--text-secondary)" }}>
                            <div>
                              Đã dùng:{" "}
                              <strong style={{ color: "var(--text-primary)" }}>
                                {c.used_count}
                                {c.max_uses != null ? ` / ${c.max_uses}` : " (∞)"}
                              </strong>
                            </div>
                            <div style={{ fontSize: 11.5, color: "var(--text-muted)", marginTop: 2 }}>
                              {c.expires_at ? `Hạn: ${formatDateTime(c.expires_at)}` : "Không giới hạn ngày"}
                            </div>
                          </div>

                          <div
                            style={{
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "flex-end",
                              gap: 10,
                            }}
                          >
                            <button
                              type="button"
                              role="switch"
                              aria-checked={c.is_active}
                              className={`ui-switch ${c.is_active ? "on" : ""}`}
                              onClick={() => handleToggleCoupon(c.id, c.is_active)}
                            />
                            <button
                              type="button"
                              className="icon-btn"
                              style={{ width: 32, height: 32, color: "#f87171" }}
                              title="Xóa mã"
                              onClick={() => handleDeleteCoupon(c.id, c.code)}
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  <Pagination
                    page={safePage}
                    pageSize={ADMIN_PAGE_SIZE}
                    totalItems={filteredCoupons.length}
                    unitLabel="mã giảm giá"
                    onPageChange={setCouponPage}
                  />
                </>
              );
            })()}
          </section>
        )}
          </div>
        </div>
      </main>

      <ConfirmModal
        open={Boolean(confirmDialog)}
        title={confirmDialog?.title || "Xác nhận thao tác"}
        description={confirmDialog?.description}
        confirmLabel={confirmDialog?.confirmLabel || "Xác nhận"}
        tone={confirmDialog?.tone || "danger"}
        isLoading={isConfirmBusy}
        onCancel={() => {
          if (!isConfirmBusy) setConfirmDialog(null);
        }}
        onConfirm={async () => {
          if (!confirmDialog) return;
          setIsConfirmBusy(true);
          try {
            await confirmDialog.onConfirm();
          } finally {
            setIsConfirmBusy(false);
            setConfirmDialog(null);
          }
        }}
      />
    </div>
  );
}
