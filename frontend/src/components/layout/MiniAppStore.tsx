"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowLeft,
  Bell,
  CheckCheck,
  CheckCircle2,
  ChevronRight,
  ClipboardList,
  Copy,
  Download,
  Gift,
  Link2,
  Loader2,
  MessageCircle,
  Minus,
  PackageCheck,
  Plus,
  QrCode,
  RefreshCw,
  Search,
  Send,
  Share2,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  Smartphone,
  Sparkles,
  Store,
  Upload,
  User,
  Wallet,
  X,
} from "lucide-react";
import { openExternalUrl, useTelegram } from "@/hooks/useTelegram";
import { formatVnDate, formatVnDateTime, formatVnTime, formatVnd } from "@/lib/format";
import { decodeApiResponse, encryptPayload } from "@/lib/payload-crypto";
import { parseWarrantySpec } from "@/lib/warranty";
import { BrandSplash } from "@/components/ui/BrandSplash";
import { ProductIcon } from "@/components/ui/ProductIcon";
import { Pagination } from "@/components/ui/Pagination";
import { ClampedText } from "@/components/ui/ClampedText";
import { AccountCredentialsBox } from "@/components/ui/AccountCredentialsBox";
import type {
  AppNotification,
  LocalOrderHistoryItem,
  PayOsPaymentSession,
  PayOsStatusResponse,
  RecentPublicOrder,
  ReferralInfo,
  SourceBalanceResponse,
  SourceCatalogResponse,
  SourceCategory,
  SourceOrderResponse,
  SourceProduct,
  WalletState,
} from "@/types";

type ActiveTab = "shop" | "orders" | "account";

const CATS_PAGE_SIZE = 4;
const PRODUCTS_PAGE_SIZE = 10;
const USER_DEFAULT_PAGE_SIZE = 5;
const NOTIFS_PAGE_SIZE = USER_DEFAULT_PAGE_SIZE;

function mapIconKey(
  product: SourceProduct
): "cpu" | "bot" | "headphones" | "zap" | "shield" | "package" | "sparkles" | "smartphone" {
  const hay = `${product.category ?? ""} ${product.name}`.toLowerCase();
  if (hay.includes("spotify") || hay.includes("music") || hay.includes("tidal")) {
    return "headphones";
  }
  if (hay.includes("gpt") || hay.includes("claude") || hay.includes("gemini") || hay.includes("ai")) {
    return "bot";
  }
  if (hay.includes("vpn") || hay.includes("security") || hay.includes("kaspersky")) {
    return "shield";
  }
  if (hay.includes("api") || hay.includes("cursor") || hay.includes("dev")) {
    return "cpu";
  }
  if (hay.includes("youtube") || hay.includes("netflix") || hay.includes("canva")) {
    return "sparkles";
  }
  return "package";
}

function formatWarranty(policy?: string | null, productName?: string | null): string | null {
  if (!policy && !productName) return null;
  if (policy && policy.toLowerCase() === "full") return "BH trọn gói";
  const spec = parseWarrantySpec({ productName, warrantyPolicy: policy });
  if (!spec.hasWarranty) return "Không bảo hành";
  return `BH ${spec.label}`;
}

function renderTextWithLinks(text: string) {
  const parts = text.split(/(https?:\/\/[^\s]+)/g);
  return parts.map((part, idx) => {
    if (!/^https?:\/\/[^\s]+$/i.test(part)) {
      return <span key={idx}>{part}</span>;
    }
    // Strip trailing sentence punctuation like ")", ".", ",", ";" so the URL stays valid
    const match = part.match(/^(https?:\/\/[^\s]*?)([),.;!?]+)?$/i);
    const cleanUrl = match?.[1] || part;
    const trailing = match?.[2] || "";
    return (
      <span key={idx}>
        <a
          href={cleanUrl}
          target="_blank"
          rel="noopener noreferrer"
          onClick={(e) => {
            e.preventDefault();
            openExternalUrl(cleanUrl);
          }}
          style={{
            color: "var(--green-bright)",
            textDecoration: "underline",
            overflowWrap: "anywhere",
            wordBreak: "break-all",
            cursor: "pointer",
          }}
        >
          {cleanUrl}
        </a>
        {trailing}
      </span>
    );
  });
}

function formatDeliveryMode(mode?: string | null): string {
  if (!mode) return "Giao tự động";
  if (mode === "add_mail") return "Nâng cấp chính chủ";
  if (mode === "auto_stock") return "Giao tự động tức thì";
  return mode;
}

interface MiniAppStoreProps {
  initialCategories?: SourceCategory[];
  initialProducts?: SourceProduct[];
}

export function MiniAppStore({
  initialCategories = [],
  initialProducts = [],
}: MiniAppStoreProps) {
  const {
    user,
    startParam,
    isInsideTelegram,
    isDesktopTelegram,
    canAddToHomeScreen,
    addToHomeScreen,
    haptic,
    hapticSuccess,
    webApp,
  } = useTelegram();

  const [activeTab, setActiveTab] = useState<ActiveTab>("shop");

  // Live Altivox state (hydrated instantly via SSR when available)
  const [categories, setCategories] = useState<SourceCategory[]>(initialCategories);
  const [products, setProducts] = useState<SourceProduct[]>(initialProducts);
  const [balance, setBalance] = useState<SourceBalanceResponse | null>(null);
  const [isLoadingCatalog, setIsLoadingCatalog] = useState(initialProducts.length === 0);
  const [catalogError, setCatalogError] = useState<string | null>(null);

  // Filters (null = Category Grid view, string = Drill-down into selected category)
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [catPage, setCatPage] = useState(1);
  const [productPage, setProductPage] = useState(1);
  const [orderPage, setOrderPage] = useState(1);
  const [withdrawPage, setWithdrawPage] = useState(1);

  // Selected product & payOS QR checkout sheet
  const [selectedProduct, setSelectedProduct] = useState<SourceProduct | null>(null);
  const [orderQty, setOrderQty] = useState(1);
  const [customerEmail, setCustomerEmail] = useState("");
  const [couponInput, setCouponInput] = useState("");
  const [appliedCoupon, setAppliedCoupon] = useState<{
    code: string;
    discountAmount: number;
    finalAmount: number;
    message: string;
  } | null>(null);
  const [couponError, setCouponError] = useState<string | null>(null);
  const [isApplyingCoupon, setIsApplyingCoupon] = useState(false);
  const [isOrdering, setIsOrdering] = useState(false);
  const [orderError, setOrderError] = useState<string | null>(null);
  const [paymentSession, setPaymentSession] = useState<PayOsPaymentSession | null>(null);
  const [paymentStatus, setPaymentStatus] = useState<string>("PENDING");
  const paymentStatusRef = useRef<string>("PENDING");
  const [qrSecondsLeft, setQrSecondsLeft] = useState<number>(180);
  const [isCheckingPayment, setIsCheckingPayment] = useState(false);
  const checkingPaymentRef = useRef(false);
  const [orderResult, setOrderResult] = useState<SourceOrderResponse | null>(null);

  // Orders history + live lookup
  const [orderHistory, setOrderHistory] = useState<LocalOrderHistoryItem[]>([]);
  const [orderSearchQuery, setOrderSearchQuery] = useState("");
  const [lookupCode, setLookupCode] = useState("");
  const [lookupResult, setLookupResult] = useState<SourceOrderResponse | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [isLookingUp, setIsLookingUp] = useState(false);

  // Connect bot state
  const [isConnecting, setIsConnecting] = useState(false);

  // Growth & Trust states: Referral, Wallet QR & Cashout, Social Proof, 1-Tap Warranty Claim
  const [referral, setReferral] = useState<ReferralInfo | null>(null);
  const [wallet, setWallet] = useState<WalletState | null>(null);
  const [bankNoteInput, setBankNoteInput] = useState("");
  const [isUploadingQr, setIsUploadingQr] = useState(false);
  const [withdrawAmount, setWithdrawAmount] = useState("");
  const [isWithdrawing, setIsWithdrawing] = useState(false);
  const [recentOrders, setRecentOrders] = useState<RecentPublicOrder[]>([]);
  const [tickerIdx, setTickerIdx] = useState(0);
  const [claimingOrderCode, setClaimingOrderCode] = useState<string | null>(null);
  const [claimReason, setClaimReason] = useState("");
  const [isSubmittingClaim, setIsSubmittingClaim] = useState(false);

  // Notifications bell state
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [isNotifOpen, setIsNotifOpen] = useState(false);
  const [notifFilter, setNotifFilter] = useState<"ALL" | "UNREAD">("ALL");
  const [notifPage, setNotifPage] = useState(1);
  const notifBodyRef = useRef<HTMLDivElement>(null);
  const [pinBannerDismissed, setPinBannerDismissed] = useState(false);
  const [splashState, setSplashState] = useState<"visible" | "fading" | "hidden">("visible");

  useEffect(() => {
    if (isLoadingCatalog) return;
    const fadeTimer = setTimeout(() => setSplashState("fading"), 450);
    const hideTimer = setTimeout(() => setSplashState("hidden"), 820);
    return () => {
      clearTimeout(fadeTimer);
      clearTimeout(hideTimer);
    };
  }, [isLoadingCatalog]);

  useEffect(() => {
    if (typeof window !== "undefined") {
      setPinBannerDismissed(localStorage.getItem("aishop_pin_dismissed") === "1");
    }
  }, []);

  const dismissPinBanner = () => {
    setPinBannerDismissed(true);
    if (typeof window !== "undefined") {
      localStorage.setItem("aishop_pin_dismissed", "1");
    }
  };

  const [toast, setToast] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2600);
  };

  const fetchBalance = useCallback(async () => {
    try {
      const balRes = await fetch("/api/source/balance", { cache: "no-store" });
      const balJson = (await balRes.json()) as SourceBalanceResponse;
      if (balRes.ok && balJson.success) {
        setBalance(balJson);
      }
    } catch {
      // non-fatal
    }
  }, []);

  const fetchLiveData = useCallback(async (silent = false, forceRefresh = false) => {
    if (!silent) {
      setIsLoadingCatalog(true);
    }
    setCatalogError(null);
    try {
      const url = forceRefresh ? "/api/source/catalog?refresh=1" : "/api/source/catalog";
      const catRes = await fetch(url, { cache: "no-store" });
      const catJson = await decodeApiResponse<SourceCatalogResponse>(catRes);
      if (catRes.ok && catJson.success) {
        const nextProducts = catJson.products ?? [];
        setCategories(catJson.categories ?? []);
        setProducts(nextProducts);
        setSelectedProduct((prev) =>
          prev ? nextProducts.find((p) => p.id === prev.id) ?? prev : null
        );
      } else if (!silent) {
        setCatalogError(catJson.message || "Không thể tải danh mục sản phẩm");
      }
    } catch {
      if (!silent) {
        setCatalogError("Lỗi kết nối tới server API");
      }
    } finally {
      if (!silent) {
        setIsLoadingCatalog(false);
      }
    }
  }, []);

  useEffect(() => {
    // Only fetch catalog on mount if SSR didn't already hydrate products
    if (initialProducts.length === 0) {
      fetchLiveData(false, false);
    }
    // Load balance lazily in background so it never blocks products
    void fetchBalance();
  }, [fetchLiveData, fetchBalance, initialProducts.length]);

  const fetchWallet = useCallback(async () => {
    if (!user?.id) return;
    try {
      const res = await fetch(`/api/wallet?telegramUserId=${user.id}`, { cache: "no-store" });
      const d = (await res.json()) as { success?: boolean } & Partial<WalletState>;
      if (res.ok && d.success) {
        setWallet({
          minWithdraw: d.minWithdraw ?? 50000,
          rewardBalance: d.rewardBalance ?? 0,
          referralCount: d.referralCount ?? 0,
          qrImageUrl: d.qrImageUrl ?? null,
          bankNote: d.bankNote ?? "",
          withdrawals: d.withdrawals ?? [],
        });
        setBankNoteInput(d.bankNote ?? "");
      }
    } catch {
      // ignore
    }
  }, [user?.id]);

  // Load persisted customer order history, referral & wallet from PostgreSQL
  useEffect(() => {
    if (!user?.id) return;
    void fetchWallet();
    fetch(`/api/orders?telegramUserId=${user.id}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((d: { success?: boolean; orders?: LocalOrderHistoryItem[] }) => {
        if (d.success && Array.isArray(d.orders)) {
          setOrderHistory(d.orders);
        }
      })
      .catch(() => {
        // ignore
      });

    const fullName = [user.first_name, user.last_name].filter(Boolean).join(" ");
    const params = new URLSearchParams({
      telegramUserId: String(user.id),
      telegramUsername: user.username || "",
      fullName,
      startParam: startParam || "",
    });
    fetch(`/api/referral?${params.toString()}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((d: { success?: boolean } & Partial<ReferralInfo>) => {
        if (d.success && d.referralLink) {
          setReferral({
            referralLink: d.referralLink,
            referralCount: d.referralCount ?? 0,
            rewardBalance: d.rewardBalance ?? 0,
            referrerReward: d.referrerReward ?? 10000,
            newUserDiscount: d.newUserDiscount ?? 5000,
          });
        }
      })
      .catch(() => {
        // ignore
      });
  }, [user, startParam]);

  const fetchNotifications = useCallback(async () => {
    try {
      const qs = user?.id ? `?telegramUserId=${user.id}` : "";
      const res = await fetch(`/api/notifications${qs}`, { cache: "no-store" });
      const data = (await res.json()) as {
        success?: boolean;
        notifications?: AppNotification[];
      };
      if (res.ok && data.success && Array.isArray(data.notifications)) {
        // Merge localStorage read IDs for guest browsers without telegramUserId
        let localReadIds: number[] = [];
        if (!user?.id && typeof window !== "undefined") {
          try {
            localReadIds = JSON.parse(
              localStorage.getItem("aishop_read_notifs") || "[]"
            ) as number[];
          } catch {
            localReadIds = [];
          }
        }
        setNotifications(
          data.notifications.map((n) => ({
            ...n,
            isRead: user?.id ? n.isRead : localReadIds.includes(n.id),
          }))
        );
      }
    } catch {
      // non-fatal
    }
  }, [user?.id]);

  useEffect(() => {
    void fetchNotifications();
  }, [fetchNotifications]);

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.isRead).length,
    [notifications]
  );

  // Mới nhất lên đầu + lọc theo tab Tất cả / Chưa đọc
  const filteredNotifications = useMemo(
    () =>
      notifications
        .filter((n) => (notifFilter === "UNREAD" ? !n.isRead : true))
        .sort(
          (a, b) =>
            new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime() || b.id - a.id
        ),
    [notifications, notifFilter]
  );

  const notifTotalPages = Math.max(
    1,
    Math.ceil(filteredNotifications.length / NOTIFS_PAGE_SIZE)
  );
  const safeNotifPage = Math.min(notifPage, notifTotalPages);
  const pagedNotifications = useMemo(
    () =>
      filteredNotifications.slice(
        (safeNotifPage - 1) * NOTIFS_PAGE_SIZE,
        safeNotifPage * NOTIFS_PAGE_SIZE
      ),
    [filteredNotifications, safeNotifPage]
  );

  useEffect(() => {
    setNotifPage(1);
  }, [notifFilter, isNotifOpen]);

  const toggleNotificationRead = async (notif: AppNotification) => {
    const nextRead = !notif.isRead;
    setNotifications((prev) =>
      prev.map((n) => (n.id === notif.id ? { ...n, isRead: nextRead } : n))
    );

    if (!user?.id && typeof window !== "undefined") {
      try {
        const cur = new Set<number>(
          JSON.parse(localStorage.getItem("aishop_read_notifs") || "[]") as number[]
        );
        if (nextRead) cur.add(notif.id);
        else cur.delete(notif.id);
        localStorage.setItem("aishop_read_notifs", JSON.stringify(Array.from(cur)));
      } catch {
        // ignore
      }
      return;
    }

    await fetch("/api/notifications/read", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        telegramUserId: user?.id,
        notificationId: notif.id,
        read: nextRead,
      }),
    }).catch(() => {});
  };

  const markAllNotificationsRead = async () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
    if (!user?.id && typeof window !== "undefined") {
      try {
        localStorage.setItem(
          "aishop_read_notifs",
          JSON.stringify(notifications.map((n) => n.id))
        );
      } catch {
        // ignore
      }
    } else {
      await fetch("/api/notifications/read", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ telegramUserId: user?.id, markAll: true }),
      }).catch(() => {});
    }
    showToast("Đã đánh dấu tất cả thông báo là đã đọc");
  };

  const handleBuyFromNotification = (notif: AppNotification) => {
    if (!notif.isRead) {
      void toggleNotificationRead(notif);
    }
    setIsNotifOpen(false);
    setActiveTab("shop");

    const meta = notif.metadata;
    const found =
      (meta?.productId ? products.find((p) => p.id === meta.productId) : undefined) ||
      (meta?.productName
        ? products.find((p) =>
            p.name.toLowerCase().includes(meta.productName!.toLowerCase())
          )
        : undefined);

    if (found) {
      openProductSheet(found);
    } else if (meta?.productName) {
      setSearchQuery(meta.productName);
      showToast(`Đang tìm "${meta.productName}" trong cửa hàng`);
    }
  };

  // Load masked social proof recent orders
  useEffect(() => {
    fetch("/api/public/recent-orders", { cache: "no-store" })
      .then((r) => r.json())
      .then((d: { success?: boolean; items?: RecentPublicOrder[] }) => {
        if (d.success && Array.isArray(d.items)) {
          setRecentOrders(d.items);
        }
      })
      .catch(() => {
        // ignore
      });
  }, []);

  useEffect(() => {
    if (recentOrders.length <= 1) return;
    const t = setInterval(() => {
      setTickerIdx((i) => (i + 1) % recentOrders.length);
    }, 4000);
    return () => clearInterval(t);
  }, [recentOrders.length]);

  const paymentSessionRef = useRef<PayOsPaymentSession | null>(null);
  paymentSessionRef.current = paymentSession;

  // Refresh prices & notifications silently when user returns to the Mini App
  // (skip while a QR payment modal is open so we never interrupt payment auto-detection!)
  useEffect(() => {
    const onVisibilityOrFocus = () => {
      if (document.visibilityState === "visible" && !paymentSessionRef.current) {
        fetchLiveData(true);
        void fetchNotifications();
      }
    };
    window.addEventListener("focus", onVisibilityOrFocus);
    document.addEventListener("visibilitychange", onResumeOrFocus);

    function onResumeOrFocus() {
      onVisibilityOrFocus();
    }

    return () => {
      window.removeEventListener("focus", onVisibilityOrFocus);
      document.removeEventListener("visibilitychange", onResumeOrFocus);
    };
  }, [fetchLiveData, fetchNotifications]);

  // Categories that currently have live products
  const activeCategories = useMemo(() => {
    const withProducts = categories.filter((c) => c.productCount > 0);
    return withProducts.length > 0 ? withProducts : categories.slice(0, 12);
  }, [categories]);

  const activeCategoryObj = useMemo(
    () => (selectedCategory ? activeCategories.find((c) => c.id === selectedCategory) ?? null : null),
    [activeCategories, selectedCategory]
  );

  const isSearching = searchQuery.trim().length > 0;
  const isShowingCategoryGrid = !selectedCategory && !isSearching;

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return products.filter((p) => {
      // When searching globally, match across all categories
      const matchCat =
        q.length > 0 ||
        !selectedCategory ||
        p.categoryId === selectedCategory ||
        p.category === selectedCategory;
      const matchSearch =
        !q ||
        p.name.toLowerCase().includes(q) ||
        (p.description ?? "").toLowerCase().includes(q) ||
        (p.category ?? "").toLowerCase().includes(q);
      return matchCat && matchSearch;
    });
  }, [products, selectedCategory, searchQuery]);

  const catTotalPages = Math.max(1, Math.ceil(activeCategories.length / CATS_PAGE_SIZE));
  const safeCatPage = Math.min(catPage, catTotalPages);
  const pagedCategories = useMemo(
    () =>
      activeCategories.slice(
        (safeCatPage - 1) * CATS_PAGE_SIZE,
        safeCatPage * CATS_PAGE_SIZE
      ),
    [activeCategories, safeCatPage]
  );

  const productTotalPages = Math.max(1, Math.ceil(filteredProducts.length / PRODUCTS_PAGE_SIZE));
  const safeProductPage = Math.min(productPage, productTotalPages);
  const pagedProducts = useMemo(
    () =>
      filteredProducts.slice(
        (safeProductPage - 1) * PRODUCTS_PAGE_SIZE,
        safeProductPage * PRODUCTS_PAGE_SIZE
      ),
    [filteredProducts, safeProductPage]
  );

  const filteredOrderHistory = useMemo(() => {
    const q = orderSearchQuery.trim().toLowerCase();
    if (!q) return orderHistory;
    return orderHistory.filter(
      (item) =>
        item.orderCode.toLowerCase().includes(q) ||
        item.productName.toLowerCase().includes(q) ||
        (item.customerEmail ?? "").toLowerCase().includes(q) ||
        (item.deliveredText ?? "").toLowerCase().includes(q)
    );
  }, [orderHistory, orderSearchQuery]);

  const orderTotalPages = Math.max(
    1,
    Math.ceil(filteredOrderHistory.length / USER_DEFAULT_PAGE_SIZE)
  );
  const safeOrderPage = Math.min(orderPage, orderTotalPages);
  const pagedOrderHistory = useMemo(
    () =>
      filteredOrderHistory.slice(
        (safeOrderPage - 1) * USER_DEFAULT_PAGE_SIZE,
        safeOrderPage * USER_DEFAULT_PAGE_SIZE
      ),
    [filteredOrderHistory, safeOrderPage]
  );

  const walletWithdrawals = wallet?.withdrawals ?? [];
  const withdrawTotalPages = Math.max(
    1,
    Math.ceil(walletWithdrawals.length / USER_DEFAULT_PAGE_SIZE)
  );
  const safeWithdrawPage = Math.min(withdrawPage, withdrawTotalPages);
  const pagedWithdrawals = useMemo(
    () =>
      walletWithdrawals.slice(
        (safeWithdrawPage - 1) * USER_DEFAULT_PAGE_SIZE,
        safeWithdrawPage * USER_DEFAULT_PAGE_SIZE
      ),
    [walletWithdrawals, safeWithdrawPage]
  );

  useEffect(() => {
    setProductPage(1);
  }, [selectedCategory, searchQuery]);

  useEffect(() => {
    setOrderPage(1);
  }, [orderSearchQuery]);

  const openProductSheet = (product: SourceProduct) => {
    haptic("light");
    setSelectedProduct(product);
    setOrderQty(1);
    setCustomerEmail("");
    setCouponInput("");
    setAppliedCoupon(null);
    setCouponError(null);
    setOrderError(null);
    setPaymentSession(null);
    setPaymentStatus("PENDING");
    setOrderResult(null);
  };

  useEffect(() => {
    setAppliedCoupon(null);
    setCouponError(null);
  }, [orderQty, selectedProduct?.id]);

  const handleApplyCoupon = async () => {
    if (!selectedProduct || !couponInput.trim()) return;
    setCouponError(null);
    setIsApplyingCoupon(true);
    try {
      const res = await fetch("/api/coupons/validate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          code: couponInput.trim(),
          productId: selectedProduct.id,
          quantity: orderQty,
          telegramUserId: user?.id,
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        valid?: boolean;
        code?: string;
        discountAmount?: number;
        finalAmount?: number;
        message?: string;
      } | null;
      if (res.ok && json?.valid && json.code) {
        setAppliedCoupon({
          code: json.code,
          discountAmount: Number(json.discountAmount || 0),
          finalAmount: Number(json.finalAmount || selectedProduct.price * orderQty),
          message: json.message || `Đã áp dụng mã ${json.code}`,
        });
        showToast(json.message || `Đã áp dụng mã ${json.code}!`);
      } else {
        setAppliedCoupon(null);
        setCouponError(json?.message || "Mã giảm giá không hợp lệ");
      }
    } catch {
      setCouponError("Không thể kiểm tra mã giảm giá lúc này");
    } finally {
      setIsApplyingCoupon(false);
    }
  };

  const needsAccountInput = (p: SourceProduct) =>
    p.requiresCustomerEmail || p.isUpgradeAccount;

  const handleCreatePayOsQr = async () => {
    if (!selectedProduct) return;
    setOrderError(null);

    if (needsAccountInput(selectedProduct)) {
      const lines = customerEmail
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      if (lines.length < orderQty) {
        setOrderError(
          `Sản phẩm này yêu cầu nhập đủ ${orderQty} dòng thông tin tài khoản/email (mỗi dòng 1 tài khoản).`
        );
        return;
      }
    }

    setIsOrdering(true);
    try {
      const encryptedBody = await encryptPayload({
        productId: selectedProduct.id,
        quantity: orderQty,
        couponCode: appliedCoupon?.code,
        customerEmail: customerEmail.trim() || undefined,
        telegramUserId: user?.id,
        telegramUsername: user?.username,
        customerFullName: user
          ? [user.first_name, user.last_name].filter(Boolean).join(" ")
          : undefined,
        returnUrl: typeof window !== "undefined" ? window.location.href : undefined,
        cancelUrl: typeof window !== "undefined" ? window.location.href : undefined,
      });

      const res = await fetch("/api/payments/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ d: encryptedBody }),
      });

      const data = await decodeApiResponse<PayOsPaymentSession>(res);
      if (!res.ok || !data.success) {
        setOrderError(data.message || `Không thể tạo mã QR thanh toán (HTTP ${res.status})`);
        return;
      }

      setPaymentSession(data);
      setPaymentStatus(data.status || "PENDING");
      setQrSecondsLeft(180);
      haptic("medium");
    } catch {
      setOrderError("Không thể kết nối cổng thanh toán. Vui lòng thử lại.");
    } finally {
      setIsOrdering(false);
    }
  };

  useEffect(() => {
    paymentStatusRef.current = paymentStatus;
  }, [paymentStatus]);

  // Auto-expire & close VietQR modal after 3 minutes (180s) if still unpaid
  useEffect(() => {
    if (!paymentSession || orderResult) return;

    const QR_TTL_MS = 180_000;
    const expiresAt = Date.now() + QR_TTL_MS;
    setQrSecondsLeft(180);

    const timer = setInterval(() => {
      const remaining = Math.max(0, Math.ceil((expiresAt - Date.now()) / 1000));
      setQrSecondsLeft(remaining);

      if (remaining <= 0) {
        // Never interrupt if payment was already received and account is being fetched
        if (paymentStatusRef.current === "PROCESSING" || paymentStatusRef.current === "PAID") {
          return;
        }
        clearInterval(timer);
        setPaymentSession(null);
        setSelectedProduct(null);
        setPaymentStatus("PENDING");
        setOrderError(null);
        showToast("Mã QR đã hết hiệu lực (3 phút). Vui lòng tạo lại đơn mới.");
      }
    }, 1000);

    return () => clearInterval(timer);
  }, [paymentSession?.orderCode, orderResult]);

  const applyFulfillmentResult = useCallback(
    (
      fulfillment: SourceOrderResponse,
      session: PayOsPaymentSession,
      product: SourceProduct,
      qty: number
    ) => {
      setPaymentStatus("PAID");
      setOrderResult(fulfillment);
      hapticSuccess();
      if (fulfillment.success) {
        showToast(`Thanh toán & giao hàng thành công: ${fulfillment.orderCode}`);
        setOrderHistory((prev) => [
          {
            orderCode: fulfillment.orderCode || String(session.orderCode),
            clientOrderCode: session.description,
            productName: product.name,
            quantity: qty,
            totalAmount: session.amount,
            status: "ĐÃ THANH TOÁN & GIAO HÀNG",
            deliveredText: fulfillment.deliveredText,
            createdAt: formatVnDateTime(new Date()),
          },
          ...prev,
        ]);
      } else {
        // The customer has already PAID. Never surface raw source-wallet /
        // connection errors here — show a calm, support-oriented message.
        setOrderError(
          "Thanh toán của bạn đã được ghi nhận thành công. Đơn hàng đang được hệ thống xử lý và sẽ được giao trong tab Đơn hàng trong ít phút. Vui lòng liên hệ hỗ trợ nếu cần hỗ trợ thêm."
        );
        setOrderHistory((prev) => [
          {
            orderCode: String(session.orderCode),
            clientOrderCode: session.description,
            productName: product.name,
            quantity: qty,
            totalAmount: session.amount,
            status: "ĐANG XỬ LÝ GIAO HÀNG",
            deliveredText: undefined,
            createdAt: formatVnDateTime(new Date()),
          },
          ...prev,
        ]);
      }
      fetchLiveData();
    },
    [fetchLiveData, hapticSuccess]
  );

  const checkPaymentNow = useCallback(
    async (
      session: PayOsPaymentSession,
      product: SourceProduct,
      qty: number,
      silent = false
    ) => {
      if (checkingPaymentRef.current) return;
      checkingPaymentRef.current = true;
      if (!silent) setIsCheckingPayment(true);
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 18_000);
        const res = await fetch(
          `/api/payments/status/${session.orderCode}?token=${encodeURIComponent(session.orderToken)}`,
          { cache: "no-store", signal: controller.signal }
        );
        clearTimeout(timer);

        const data = await decodeApiResponse<PayOsStatusResponse>(res);
        if (!res.ok || !data.success) {
          if (!silent) {
            setOrderError(data?.message || `Không thể kiểm tra giao dịch (HTTP ${res.status})`);
          }
          return;
        }

        if (data.status === "PAID" && data.fulfillment) {
          if (data.fulfillment.inProgress) {
            // Another instance (e.g. PayOS webhook) is actively purchasing from source —
            // keep polling so we show the actual delivered credentials once ready!
            setPaymentStatus("PROCESSING");
          } else {
            setPaymentStatus("PAID");
            applyFulfillmentResult(data.fulfillment, session, product, qty);
          }
        } else if (data.status === "CANCELLED" || data.status === "EXPIRED") {
          setPaymentStatus(data.status);
          setOrderError("Giao dịch đã bị hủy hoặc hết hạn. Vui lòng tạo mã QR mới.");
        } else {
          setPaymentStatus(data.status);
          if (!silent) {
            showToast("Chưa ghi nhận chuyển khoản, vui lòng chờ vài giây sau khi chuyển.");
          }
        }
      } catch {
        if (!silent) {
          showToast("Không thể kiểm tra giao dịch lúc này. Vui lòng thử lại.");
        }
      } finally {
        checkingPaymentRef.current = false;
        if (!silent) setIsCheckingPayment(false);
      }
    },
    [applyFulfillmentResult]
  );

  // Keep latest payment refs so SSE + polling never tear down on unrelated re-renders
  const activePaymentCtxRef = useRef<{
    session: PayOsPaymentSession | null;
    product: SourceProduct | null;
    qty: number;
    apply: typeof applyFulfillmentResult;
    check: typeof checkPaymentNow;
  }>({
    session: paymentSession,
    product: selectedProduct,
    qty: orderQty,
    apply: applyFulfillmentResult,
    check: checkPaymentNow,
  });
  activePaymentCtxRef.current = {
    session: paymentSession,
    product: selectedProduct,
    qty: orderQty,
    apply: applyFulfillmentResult,
    check: checkPaymentNow,
  };

  const activeOrderCode = paymentSession?.orderCode ?? null;
  const isPaymentTerminal =
    Boolean(orderResult) ||
    paymentStatus === "PAID" ||
    paymentStatus === "CANCELLED" ||
    paymentStatus === "EXPIRED";

  // Dual-layer real-time payment detection:
  // 1) SSE stream (pushes immediately when payOS Webhook hits any Vercel instance via Redis/DB)
  // 2) Silent auto-poll every 3s + instant check when returning from Banking App to Telegram
  useEffect(() => {
    if (!activeOrderCode || isPaymentTerminal) {
      return;
    }

    let stopped = false;
    const es = new EventSource(`/api/payments/events/${activeOrderCode}`);
    es.addEventListener("paid", (event) => {
      if (stopped) return;
      try {
        const payload = JSON.parse((event as MessageEvent).data) as {
          fulfillment?: SourceOrderResponse;
        };
        const ctx = activePaymentCtxRef.current;
        if (payload.fulfillment && !payload.fulfillment.inProgress && ctx.session && ctx.product) {
          stopped = true;
          ctx.apply(payload.fulfillment, ctx.session, ctx.product, ctx.qty);
          es.close();
        }
      } catch {
        // ignore malformed SSE chunk
      }
    });

    const triggerSilentCheck = () => {
      if (stopped) return;
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      const ctx = activePaymentCtxRef.current;
      if (ctx.session && ctx.product) {
        void ctx.check(ctx.session, ctx.product, ctx.qty, true);
      }
    };

    const pollInterval = setInterval(triggerSilentCheck, 3000);
    const onResume = () => {
      if (document.visibilityState === "visible") {
        triggerSilentCheck();
      }
    };
    window.addEventListener("focus", triggerSilentCheck);
    document.addEventListener("visibilitychange", onResume);

    return () => {
      stopped = true;
      clearInterval(pollInterval);
      window.removeEventListener("focus", triggerSilentCheck);
      document.removeEventListener("visibilitychange", onResume);
      es.close();
    };
  }, [activeOrderCode, isPaymentTerminal]);

  const handleLookupOrder = async () => {
    const code = lookupCode.trim();
    if (!code) return;
    setIsLookingUp(true);
    setLookupError(null);
    setLookupResult(null);
    try {
      const res = await fetch(`/api/source/orders/${encodeURIComponent(code)}`, {
        cache: "no-store",
      });
      const data = (await res.json()) as SourceOrderResponse;
      if (!res.ok) {
        setLookupError(data.message || `Không tìm thấy đơn hàng ${code}`);
      } else {
        setLookupResult(data);
      }
    } catch {
      setLookupError("Lỗi tra cứu đơn hàng.");
    } finally {
      setIsLookingUp(false);
    }
  };

  const handleConnectBot = async () => {
    setIsConnecting(true);
    try {
      const res = await fetch("/api/source/connect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          clientName: "AI Kinh Bắc",
          botUsername: "aikinhbac_bot",
        }),
      });
      if (res.ok) {
        hapticSuccess();
        showToast("Đã đồng bộ kết nối @aikinhbac_bot với nguồn!");
        fetchLiveData();
      } else {
        const err = (await res.json().catch(() => ({}))) as { message?: string };
        showToast(err.message || "Không thể kết nối bot");
      }
    } catch {
      showToast("Lỗi kết nối server");
    } finally {
      setIsConnecting(false);
    }
  };

  const copyText = (text: string) => {
    navigator.clipboard?.writeText(text);
    showToast("Đã sao chép!");
  };

  const handleDownloadQr = async (session: PayOsPaymentSession) => {
    const fileName = `AI_KinhBAC_QR_${session.orderCode}.png`;
    const isSepayQrUrl = Boolean(session.qrCode && session.qrCode.startsWith("https://qr.sepay.vn/"));
    const qrApiUrl = session.qrCode
      ? isSepayQrUrl
        ? `${window.location.origin}/api/payments/qr?sepayUrl=${encodeURIComponent(session.qrCode)}&orderCode=${encodeURIComponent(String(session.orderCode))}`
        : `${window.location.origin}/api/payments/qr?data=${encodeURIComponent(session.qrCode)}&orderCode=${encodeURIComponent(String(session.orderCode))}`
      : "";

    // 1. Native Telegram Mini App download (Bot API 8.0+ on iOS & Android)
    const tgWebApp = (
      window as unknown as {
        Telegram?: {
          WebApp?: {
            downloadFile?: (
              params: { url: string; file_name: string },
              callback?: (accepted: boolean) => void
            ) => void;
          };
        };
      }
    ).Telegram?.WebApp;

    if (tgWebApp?.downloadFile && qrApiUrl && window.location.protocol === "https:") {
      try {
        tgWebApp.downloadFile({ url: qrApiUrl, file_name: fileName }, (accepted) => {
          if (accepted) {
            showToast("Đã tải ảnh mã QR!");
          }
        });
        return;
      } catch {
        // fall through to Web Share / Blob download
      }
    }

    try {
      const sourceUrl = qrApiUrl || session.qrDataUrl;
      if (!sourceUrl) {
        showToast("Không tìm thấy ảnh mã QR để tải");
        return;
      }
      const res = await fetch(sourceUrl);
      const blob = await res.blob();

      // 2. Mobile Web Share API (allows direct "Save Image" to Photos on iOS/Android)
      if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
        const file = new File([blob], fileName, { type: "image/png" });
        if (typeof navigator.canShare === "function" && navigator.canShare({ files: [file] })) {
          try {
            await navigator.share({
              files: [file],
              title: `Mã VietQR - ${session.description}`,
            });
            showToast("Đã mở lưu/chia sẻ ảnh mã QR!");
            return;
          } catch (shareErr) {
            if (shareErr instanceof Error && shareErr.name === "AbortError") {
              return;
            }
            // fall through to standard download
          }
        }
      }

      // 3. Standard browser / desktop download
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = blobUrl;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(blobUrl), 2000);
      showToast("Đã tải ảnh mã QR!");
    } catch {
      showToast("Không thể tải ảnh QR, bạn có thể nhấn giữ ảnh để lưu");
    }
  };

  const handleSubmitWarrantyClaim = async (order: LocalOrderHistoryItem) => {
    if (!claimReason.trim()) {
      showToast("Vui lòng mô tả ngắn gọn lỗi bạn đang gặp");
      return;
    }
    setIsSubmittingClaim(true);
    try {
      const res = await fetch("/api/orders/warranty-claim", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderId: order.id,
          orderCode: order.orderCode,
          telegramUserId: user?.id,
          telegramUsername: user?.username,
          customerName: displayName,
          productName: order.productName,
          reason: claimReason.trim(),
        }),
      });
      const json = (await res.json()) as { success?: boolean; message?: string };
      if (res.ok && json.success) {
        hapticSuccess();
        showToast("Đã gửi yêu cầu bảo hành tới Admin!");
        setClaimingOrderCode(null);
        setClaimReason("");
      } else {
        showToast(json.message || "Không thể gửi yêu cầu bảo hành");
      }
    } catch {
      showToast("Lỗi kết nối khi gửi yêu cầu bảo hành");
    } finally {
      setIsSubmittingClaim(false);
    }
  };

  const shareReferralLink = () => {
    const link = referral?.referralLink || "https://t.me/aikinhbac_bot?startapp";
    const shareText = "Mua tài khoản AI, Spotify chính chủ tự động 24/7 tại AI Kinh Bắc — có Thẻ Bảo Hành điện tử minh bạch!";
    const shareUrl = `https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent(shareText)}`;
    if (webApp?.openTelegramLink) {
      webApp.openTelegramLink(shareUrl);
    } else {
      window.open(shareUrl, "_blank", "noopener,noreferrer");
    }
  };

  const handleUploadUserQr = async (file: File) => {
    if (!user?.id) {
      showToast("Vui lòng mở Mini App trong Telegram để tải mã QR");
      return;
    }
    setIsUploadingQr(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("telegramUserId", String(user.id));
      formData.append("telegramUsername", user.username || "");
      formData.append("fullName", displayName);
      formData.append("bankNote", bankNoteInput.trim());

      const res = await fetch("/api/wallet/qr", {
        method: "POST",
        body: formData,
      });
      const json = (await res.json()) as {
        success?: boolean;
        qrImageUrl?: string;
        message?: string;
      };
      if (!res.ok || !json.success) {
        showToast(json.message || "Không thể tải mã QR lên");
        return;
      }
      hapticSuccess();
      showToast("Đã lưu mã QR nhận tiền của bạn!");
      await fetchWallet();
    } catch {
      showToast("Lỗi kết nối khi tải mã QR");
    } finally {
      setIsUploadingQr(false);
    }
  };

  const handleRequestWithdraw = async () => {
    if (!user?.id) {
      showToast("Vui lòng mở Mini App trong Telegram để rút tiền");
      return;
    }
    const amt = Math.round(Number(withdrawAmount || 0));
    const minW = wallet?.minWithdraw ?? 50000;
    if (!Number.isFinite(amt) || amt < minW) {
      showToast(`Số tiền rút tối thiểu là ${formatVnd(minW)}`);
      return;
    }
    if (!wallet?.qrImageUrl) {
      showToast("Vui lòng tải ảnh mã QR ngân hàng của bạn lên trước");
      return;
    }

    setIsWithdrawing(true);
    try {
      const res = await fetch("/api/wallet/withdraw", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          telegramUserId: user.id,
          telegramUsername: user.username,
          customerName: displayName,
          amount: amt,
        }),
      });
      const json = (await res.json()) as { success?: boolean; message?: string };
      if (!res.ok || !json.success) {
        showToast(json.message || "Gửi yêu cầu rút tiền thất bại");
        return;
      }
      hapticSuccess();
      setWithdrawAmount("");
      showToast(json.message || "Đã gửi yêu cầu rút tiền tới Admin!");
      await fetchWallet();
    } catch {
      showToast("Lỗi kết nối khi gửi yêu cầu rút tiền");
    } finally {
      setIsWithdrawing(false);
    }
  };

  const supportUsername = (
    process.env.NEXT_PUBLIC_SUPPORT_TELEGRAM_USERNAME || "hieuhv203"
  ).replace(/^@/, "");

  const openBotSupport = () => {
    const url = `https://t.me/${supportUsername}`;
    if (webApp?.openTelegramLink) {
      webApp.openTelegramLink(url);
    } else {
      window.open(url, "_blank", "noopener,noreferrer");
    }
  };

  const displayName = user
    ? [user.first_name, user.last_name].filter(Boolean).join(" ")
    : "Khách hàng";

  return (
    <div className="app-shell">
      {splashState !== "hidden" && (
        <BrandSplash
          fadingOut={splashState === "fading"}
          message={
            isLoadingCatalog
              ? "Đang đồng bộ sản phẩm mới nhất..."
              : "Đang mở cửa hàng AI Kinh Bắc..."
          }
        />
      )}
      {toast && <div className="toast">{toast}</div>}

      {/* Top Header */}
      <header className="top-header">
        <div className="top-header-inner">
          <div className="brand">
            <div className="brand-mark">AI</div>
            <div>
              <div className="brand-title">AI KINH BẮC</div>
              <div className="brand-subtitle">
                {isInsideTelegram ? `Xin chào, ${displayName}` : "Telegram Mini App • Live API"}
              </div>
            </div>
          </div>

          <nav className="desktop-nav" aria-label="Điều hướng chính">
            <button
              className={`desktop-nav-btn ${activeTab === "shop" ? "active" : ""}`}
              onClick={() => {
                setActiveTab("shop");
                setSelectedCategory(null);
              }}
            >
              <Store size={15} /> Cửa hàng
            </button>
            <button
              className={`desktop-nav-btn ${activeTab === "orders" ? "active" : ""}`}
              onClick={() => setActiveTab("orders")}
            >
              <ClipboardList size={15} /> Đơn hàng ({orderHistory.length})
            </button>
            <button
              className={`desktop-nav-btn ${activeTab === "account" ? "active" : ""}`}
              onClick={() => setActiveTab("account")}
            >
              <User size={15} /> Tài khoản &amp; Ví
            </button>
          </nav>

          <div className="header-actions">
            <button
              className="icon-btn"
              aria-label="Thông báo"
              onClick={() => {
                haptic("light");
                setIsNotifOpen(true);
                void fetchNotifications();
              }}
              title="Thông báo từ AI Kinh Bắc"
            >
              <Bell size={18} color={unreadCount > 0 ? "#4ade80" : undefined} />
              {unreadCount > 0 && <span className="cart-badge">{unreadCount}</span>}
            </button>
            <button
              className="icon-btn"
              aria-label="Làm mới dữ liệu kho"
              onClick={() => {
                fetchLiveData(false, true);
                fetchBalance();
                fetchNotifications();
              }}
              title="Đồng bộ kho hàng mới nhất"
            >
              <RefreshCw
                size={18}
                color="#4ade80"
                style={isLoadingCatalog ? { animation: "spin 1s linear infinite" } : undefined}
              />
            </button>
            <button
              className="icon-btn"
              aria-label="Hỗ trợ trực tiếp với Admin"
              onClick={openBotSupport}
              title={`Chat trực tiếp với @${supportUsername}`}
            >
              <MessageCircle size={19} color="#4ade80" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="main-content">
        {activeTab === "shop" && (
          <>
            {/* Search */}
            <div className="search-wrap">
              <Search size={18} className="search-icon" />
              <input
                type="text"
                className="search-input"
                placeholder="Tìm gói nâng cấp, tài khoản AI, Spotify, VPN..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
              {searchQuery && (
                <button
                  className="search-clear"
                  aria-label="Xóa tìm kiếm"
                  onClick={() => setSearchQuery("")}
                >
                  <X size={16} />
                </button>
              )}
            </div>

            {/* Live Social Proof & Trust Strip */}
            <div
              className="panel-card"
              style={{
                padding: "10px 14px",
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 10,
                borderColor: "var(--border-strong)",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12.5 }}>
                <ShieldCheck size={16} color="#00e676" style={{ flexShrink: 0 }} />
                {recentOrders.length > 0 ? (
                  <span>
                    <strong style={{ color: "var(--green-bright)" }}>
                      {recentOrders[tickerIdx]?.buyer}
                    </strong>{" "}
                    vừa mua <strong>{recentOrders[tickerIdx]?.productName}</strong> •{" "}
                    <span style={{ color: "var(--text-muted)" }}>
                      {recentOrders[tickerIdx]?.time}
                    </span>
                  </span>
                ) : (
                  <span style={{ color: "var(--text-secondary)" }}>
                    <strong style={{ color: "var(--green-bright)" }}>Cam kết AI Kinh Bắc:</strong>{" "}
                    Giao tự động sau chuyển khoản • Bảo hành điện tử đếm ngược từng ngày
                  </span>
                )}
              </div>
              <button
                className="status-chip"
                style={{ flexShrink: 0 }}
                onClick={openBotSupport}
              >
                CSKH 1-1
              </button>
            </div>

            {/* Device-Aware Quick Access Banner: Mobile -> Add to Home Screen, Desktop -> Pin tip */}
            {!pinBannerDismissed && (canAddToHomeScreen || isDesktopTelegram) && (
              <div
                className="panel-card"
                style={{
                  padding: "10px 12px",
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 10,
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12 }}>
                  <Smartphone size={16} color="#4ade80" style={{ flexShrink: 0 }} />
                  {canAddToHomeScreen ? (
                    <span style={{ color: "var(--text-secondary)" }}>
                      Ghim shop ra màn hình chính để mở nhanh 1 chạm!
                    </span>
                  ) : (
                    <span style={{ color: "var(--text-secondary)" }}>
                      Mẹo PC: Chuột phải vào <strong>@aikinhbac_bot</strong> → Chọn{" "}
                      <strong>Ghim (Pin)</strong> để không bị trôi shop.
                    </span>
                  )}
                </div>

                <div style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
                  {canAddToHomeScreen && (
                    <button
                      className="btn-primary"
                      style={{ width: "auto", height: 30, padding: "0 12px", fontSize: 11.5 }}
                      onClick={() => {
                        haptic("medium");
                        addToHomeScreen();
                      }}
                    >
                      Thêm ngay
                    </button>
                  )}
                  <button
                    aria-label="Đóng gợi ý"
                    style={{ color: "var(--text-muted)", padding: 4 }}
                    onClick={dismissPinBanner}
                  >
                    <X size={14} />
                  </button>
                </div>
              </div>
            )}

            {/* Category Grid OR Drill-down Product List */}
            <section>
              {isLoadingCatalog ? (
                <div
                  className="panel-card"
                  style={{ alignItems: "center", padding: "36px 16px" }}
                >
                  <Loader2 size={28} color="#4ade80" />
                  <p style={{ fontSize: 13, color: "var(--text-secondary)" }}>
                    Đang tải danh mục trực tiếp từ nguồn...
                  </p>
                </div>
              ) : catalogError ? (
                <div
                  className="panel-card"
                  style={{
                    borderColor: "rgba(239,68,68,0.4)",
                    alignItems: "center",
                    padding: "28px 16px",
                  }}
                >
                  <AlertCircle size={28} color="#ef4444" />
                  <p style={{ fontSize: 14, fontWeight: 700 }}>{catalogError}</p>
                  <button className="btn-secondary" onClick={() => fetchLiveData(false)}>
                    Thử tải lại
                  </button>
                </div>
              ) : isShowingCategoryGrid ? (
                <>
                  <div className="section-head">
                    <h2 className="section-title">Danh mục sản phẩm</h2>
                    <span className="section-count">
                      {activeCategories.length} loại • {products.length} gói
                    </span>
                  </div>

                  {activeCategories.length === 0 ? (
                    <div
                      className="panel-card"
                      style={{ textAlign: "center", padding: "32px 16px" }}
                    >
                      <p style={{ color: "var(--text-secondary)", fontSize: 14 }}>
                        Chưa có danh mục sản phẩm nào.
                      </p>
                    </div>
                  ) : (
                    <div className="product-grid">
                      {pagedCategories.map((cat) => {
                        const sampleProduct = products.find(
                          (p) => p.categoryId === cat.id || p.category === cat.name
                        );
                        const coverImage = cat.imageUrl || sampleProduct?.imageUrl || null;
                        const fallbackIconKey = sampleProduct
                          ? mapIconKey(sampleProduct)
                          : cat.name.toLowerCase().includes("spotify")
                            ? "headphones"
                            : cat.name.toLowerCase().includes("youtube") ||
                                cat.name.toLowerCase().includes("capcut")
                              ? "zap"
                              : cat.name.toLowerCase().includes("canva")
                                ? "sparkles"
                                : "package";
                        return (
                          <article
                            key={cat.id}
                            className="product-card"
                            style={{ cursor: "pointer" }}
                            onClick={() => {
                              haptic("light");
                              setSelectedCategory(cat.id);
                              if (typeof window !== "undefined") {
                                window.scrollTo({ top: 0, behavior: "smooth" });
                              }
                            }}
                          >
                            <div
                              className="product-visual"
                              style={{
                                background:
                                  "radial-gradient(circle at 50% 45%, rgba(34, 197, 94, 0.14), transparent 72%), linear-gradient(135deg, #0d2b1b 0%, #07110c 100%)",
                                padding: 16,
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "center",
                              }}
                            >
                              {coverImage ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img
                                  src={coverImage}
                                  alt={cat.name}
                                  style={{
                                    maxWidth: "72%",
                                    maxHeight: "76%",
                                    width: "auto",
                                    height: "auto",
                                    objectFit: "contain",
                                    objectPosition: "center",
                                    borderRadius: 16,
                                    filter: "drop-shadow(0 8px 18px rgba(0, 0, 0, 0.38))",
                                    display: "block",
                                  }}
                                />
                              ) : (
                                <ProductIcon iconKey={fallbackIconKey} size={48} />
                              )}
                              <span className="product-badge">{cat.productCount} gói</span>
                            </div>

                            <div className="product-body">
                              <span className="product-cat">Loại sản phẩm</span>
                              <h3 className="product-name" style={{ fontSize: 15 }}>
                                {cat.name}
                              </h3>
                              {cat.description && (
                                <p
                                  style={{
                                    fontSize: 11.5,
                                    color: "var(--text-secondary)",
                                    lineHeight: 1.35,
                                    display: "-webkit-box",
                                    WebkitLineClamp: 2,
                                    WebkitBoxOrient: "vertical",
                                    overflow: "hidden",
                                    margin: 0,
                                  }}
                                >
                                  {cat.description}
                                </p>
                              )}

                              <div className="product-footer" style={{ marginTop: "auto", paddingTop: 6 }}>
                                <div>
                                  <div className="price-now" style={{ fontSize: 14 }}>
                                    {cat.minPrice ? `Từ ${formatVnd(cat.minPrice)}` : `${cat.productCount} gói`}
                                  </div>
                                  <div style={{ fontSize: 11, color: "var(--text-muted)" }}>
                                    Xem {cat.productCount} gói
                                  </div>
                                </div>
                                <span
                                  className="add-btn"
                                  aria-hidden="true"
                                >
                                  <ChevronRight size={18} strokeWidth={2.5} />
                                </span>
                              </div>
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  )}

                  <Pagination
                    page={safeCatPage}
                    pageSize={CATS_PAGE_SIZE}
                    totalItems={activeCategories.length}
                    unitLabel="loại"
                    onPageChange={(p) => {
                      haptic("light");
                      setCatPage(p);
                      if (typeof window !== "undefined") {
                        window.scrollTo({ top: 0, behavior: "smooth" });
                      }
                    }}
                  />
                </>
              ) : (
                <>
                  {/* Drill-down header or Search header */}
                  <div
                    className="section-head"
                    style={{ flexWrap: "wrap", gap: 8, alignItems: "center" }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      {!isSearching && (
                        <button
                          type="button"
                          className="btn-secondary"
                          style={{
                            height: 32,
                            padding: "0 10px",
                            fontSize: 12.5,
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 4,
                          }}
                          onClick={() => {
                            haptic("light");
                            setSelectedCategory(null);
                          }}
                        >
                          <ArrowLeft size={14} /> Danh mục
                        </button>
                      )}
                      <h2 className="section-title">
                        {isSearching
                          ? `Kết quả cho "${searchQuery.trim()}"`
                          : activeCategoryObj?.name || "Sản phẩm"}
                      </h2>
                    </div>
                    <span className="section-count">{filteredProducts.length} gói</span>
                  </div>

                  {filteredProducts.length === 0 ? (
                    <div
                      className="panel-card"
                      style={{ textAlign: "center", padding: "32px 16px" }}
                    >
                      <p style={{ color: "var(--text-secondary)", fontSize: 14 }}>
                        Chưa có sản phẩm nào phù hợp.
                      </p>
                    </div>
                  ) : (
                    <div className="product-grid">
                      {pagedProducts.map((product) => {
                        const warranty = formatWarranty(product.warrantyPolicy, product.name);
                        const inStock = product.available == null || product.available > 0;
                        return (
                          <article key={product.id} className="product-card">
                            <div
                              className="product-visual"
                              style={{
                                background:
                                  "radial-gradient(circle at 50% 45%, rgba(34, 197, 94, 0.14), transparent 72%), linear-gradient(135deg, #0d2b1b 0%, #07110c 100%)",
                                padding: 16,
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "center",
                              }}
                              onClick={() => openProductSheet(product)}
                            >
                              {product.imageUrl ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img
                                  src={product.imageUrl}
                                  alt={product.name}
                                  style={{
                                    maxWidth: "72%",
                                    maxHeight: "76%",
                                    width: "auto",
                                    height: "auto",
                                    objectFit: "contain",
                                    objectPosition: "center",
                                    borderRadius: 16,
                                    filter: "drop-shadow(0 8px 18px rgba(0, 0, 0, 0.38))",
                                    display: "block",
                                  }}
                                />
                              ) : (
                                <ProductIcon iconKey={mapIconKey(product)} size={46} />
                              )}
                              {warranty && <span className="product-badge">{warranty}</span>}
                            </div>

                            <div className="product-body">
                              <span className="product-cat">
                                {product.categoryPath?.join(" / ") || product.category || "Sản phẩm số"}
                              </span>
                              <h3
                                className="product-name"
                                onClick={() => openProductSheet(product)}
                              >
                                {product.name}
                              </h3>
                              <div className="product-rating">
                                <PackageCheck size={12} color="#4ade80" />
                                <span>
                                  {product.available != null
                                ? `Còn ${product.available} suất`
                                : "Sẵn hàng"}
                            </span>
                          </div>

                          <div className="product-footer">
                            <div>
                              <div className="price-now">{formatVnd(product.price)}</div>
                              <div style={{ fontSize: 11, color: "var(--text-muted)" }}>
                                {formatDeliveryMode(product.deliveryMode)}
                              </div>
                            </div>
                            <button
                              className="add-btn"
                              disabled={!inStock}
                              aria-label={`Mua ${product.name}`}
                              onClick={() => openProductSheet(product)}
                            >
                              <ShoppingBag size={17} strokeWidth={2.4} />
                            </button>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}

                  <Pagination
                    page={safeProductPage}
                    pageSize={PRODUCTS_PAGE_SIZE}
                    totalItems={filteredProducts.length}
                    unitLabel="gói"
                    onPageChange={(p) => {
                      haptic("light");
                      setProductPage(p);
                      if (typeof window !== "undefined") {
                        window.scrollTo({ top: 0, behavior: "smooth" });
                      }
                    }}
                  />
                </>
              )}
            </section>
          </>
        )}

        {activeTab === "orders" && (
          <section style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            {/* Live Order Lookup by Code */}
            <div className="panel-card">
              <strong style={{ fontSize: 15 }}>Tra cứu đơn hàng theo mã (Live API)</strong>
              <div className="input-action-row">
                <input
                  type="text"
                  className="search-input"
                  placeholder="Nhập mã đơn (vd: SRC-20260427-ABCD)"
                  value={lookupCode}
                  onChange={(e) => setLookupCode(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !isLookingUp) {
                      void handleLookupOrder();
                    }
                  }}
                />
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={isLookingUp}
                  onClick={handleLookupOrder}
                >
                  {isLookingUp ? "Đang tìm..." : "Tra cứu"}
                </button>
              </div>
              {lookupError && (
                <p style={{ fontSize: 12.5, color: "#f87171" }}>{lookupError}</p>
              )}
              {lookupResult && (
                <div
                  style={{
                    background: "var(--bg-base)",
                    border: "1px solid var(--border-strong)",
                    borderRadius: 12,
                    padding: 12,
                    fontSize: 13,
                    display: "flex",
                    flexDirection: "column",
                    gap: 6,
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between" }}>
                    <strong>Mã đơn: {lookupResult.orderCode || lookupCode}</strong>
                    <span className="status-chip">{lookupResult.status || "OK"}</span>
                  </div>
                  {lookupResult.deliveredText && (
                    <pre
                      style={{
                        whiteSpace: "pre-wrap",
                        fontSize: 12,
                        color: "var(--green-bright)",
                        background: "#0a1710",
                        padding: 10,
                        borderRadius: 8,
                      }}
                    >
                      {lookupResult.deliveredText}
                    </pre>
                  )}
                </div>
              )}
            </div>

            {/* Session Order History */}
            <div className="section-head" style={{ marginBottom: 0 }}>
              <h2 className="section-title">Đơn hàng đã mua của bạn</h2>
              <span className="section-count">{orderHistory.length} đơn</span>
            </div>

            {orderHistory.length > 0 && (
              <div className="search-wrap">
                <Search size={17} className="search-icon" />
                <input
                  type="text"
                  className="search-input"
                  placeholder="Tìm trong đơn đã mua (mã đơn, sản phẩm, email)..."
                  value={orderSearchQuery}
                  onChange={(e) => setOrderSearchQuery(e.target.value)}
                />
                {orderSearchQuery && (
                  <button
                    className="search-clear"
                    aria-label="Xóa tìm kiếm đơn"
                    onClick={() => setOrderSearchQuery("")}
                  >
                    <X size={15} />
                  </button>
                )}
              </div>
            )}

            {orderHistory.length === 0 ? (
              <div className="panel-card" style={{ alignItems: "center", padding: "32px 16px" }}>
                <ClipboardList size={36} color="#4ade80" />
                <p style={{ fontSize: 14, fontWeight: 700 }}>Bạn chưa có đơn hàng nào</p>
                <button
                  className="btn-primary"
                  style={{ maxWidth: 200, marginTop: 4 }}
                  onClick={() => setActiveTab("shop")}
                >
                  Xem sản phẩm
                </button>
              </div>
            ) : filteredOrderHistory.length === 0 ? (
              <div className="panel-card" style={{ alignItems: "center", padding: "28px 16px" }}>
                <p style={{ fontSize: 13.5, color: "var(--text-secondary)" }}>
                  Không tìm thấy đơn hàng nào phù hợp.
                </p>
              </div>
            ) : (
              pagedOrderHistory.map((item) => {
                const fallbackSpec = parseWarrantySpec({
                  productName: item.productName,
                  storedWarrantyDays: item.warrantyDays,
                });
                const hasWarranty =
                  item.hasWarranty !== undefined
                    ? item.hasWarranty
                    : item.warrantyStatus !== "NONE" && fallbackSpec.hasWarranty;
                const totalDays = item.warrantyDays ?? fallbackSpec.warrantyDays;
                const remDays = item.remainingDays ?? totalDays;
                const pct =
                  item.remainingPercent !== undefined
                    ? item.remainingPercent
                    : totalDays > 0
                      ? Math.max(0, Math.min(100, Math.round((remDays / totalDays) * 100)))
                      : 0;
                const warrantyLabel = item.warrantyLabel || fallbackSpec.label;
                const remainingDisplay =
                  item.remainingDisplay ||
                  (hasWarranty ? `${remDays} / ${totalDays} ngày` : "Không bảo hành");
                const canClaimWarranty =
                  hasWarranty &&
                  (item.warrantyStatus ? item.warrantyStatus === "ACTIVE" : pct > 0);
                const isClaimingThis = claimingOrderCode === item.orderCode;

                return (
                  <div key={item.orderCode} className="panel-card" style={{ gap: 12 }}>
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        gap: 8,
                        flexWrap: "wrap",
                      }}
                    >
                      <strong>#{item.orderCode}</strong>
                      <span
                        className={`status-chip ${
                          item.status.includes("CHỜ")
                            ? "tone-warning"
                            : item.status.includes("GIAO HÀNG")
                              ? "tone-success"
                              : "tone-info"
                        }`}
                      >
                        {item.status}
                      </span>
                    </div>
                    <div style={{ fontSize: 14, fontWeight: 700 }}>
                      {item.quantity}x {item.productName}
                    </div>

                    {/* Digital Warranty Card */}
                    {hasWarranty ? (
                      <div
                        style={{
                          background: "linear-gradient(135deg, #0b2015 0%, #07100b 100%)",
                          border: "1px solid var(--border-strong)",
                          borderRadius: 12,
                          padding: 12,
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
                            fontSize: 12,
                            gap: 6,
                            flexWrap: "wrap",
                          }}
                        >
                          <span
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: 5,
                              color: "var(--green-bright)",
                              fontWeight: 700,
                            }}
                          >
                            <ShieldCheck size={14} /> Bảo hành ({warrantyLabel})
                          </span>
                          <strong style={{ color: pct > 0 ? "var(--green-neon)" : "#f87171" }}>
                            {item.warrantyStatus === "CLAIMED"
                              ? "Đã bảo hành"
                              : `Còn ${remainingDisplay}`}
                          </strong>
                        </div>

                        <div
                          style={{
                            height: 6,
                            borderRadius: 99,
                            background: "rgba(255,255,255,0.08)",
                            overflow: "hidden",
                          }}
                        >
                          <div
                            style={{
                              width: `${pct}%`,
                              height: "100%",
                              background: "linear-gradient(90deg, #10b981, #00e676)",
                            }}
                          />
                        </div>

                        <div
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "center",
                            fontSize: 11.5,
                            color: "var(--text-secondary)",
                            flexWrap: "wrap",
                            gap: 6,
                          }}
                        >
                          <span>
                            Giá trị bảo vệ:{" "}
                            <strong>{formatVnd(item.warrantyRefundValue ?? item.totalAmount)}</strong>
                          </span>
                          {canClaimWarranty && (
                            <button
                              className="btn-secondary"
                              style={{ height: 28, padding: "0 10px", fontSize: 11.5 }}
                              onClick={() => {
                                setClaimingOrderCode(isClaimingThis ? null : item.orderCode);
                                setClaimReason("");
                              }}
                            >
                              <ShieldAlert size={13} color="#4ade80" /> Yêu cầu bảo hành
                            </button>
                          )}
                        </div>

                        {canClaimWarranty && isClaimingThis && (
                          <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 4 }}>
                            <textarea
                              rows={2}
                              className="search-input"
                              style={{ height: "auto", padding: "8px 10px", fontSize: 12.5 }}
                              placeholder="Mô tả lỗi bạn đang gặp (vd: tài khoản bị mất Premium)..."
                              value={claimReason}
                              onChange={(e) => setClaimReason(e.target.value)}
                            />
                            <button
                              className="btn-primary"
                              style={{ height: 36, fontSize: 12.5 }}
                              disabled={isSubmittingClaim}
                              onClick={() => handleSubmitWarrantyClaim(item)}
                            >
                              <Send size={13} />
                              {isSubmittingClaim ? "Đang gửi tới Admin..." : "Gửi yêu cầu bảo hành ngay"}
                            </button>
                          </div>
                        )}
                      </div>
                    ) : (
                      <div
                        style={{
                          background: "rgba(148, 163, 184, 0.08)",
                          border: "1px solid var(--border-subtle)",
                          borderRadius: 10,
                          padding: "8px 12px",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          fontSize: 12,
                          color: "var(--text-muted)",
                        }}
                      >
                        <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                          <ShieldAlert size={13} /> Sản phẩm không áp dụng bảo hành
                        </span>
                        <span className="status-chip tone-neutral" style={{ fontSize: 10.5 }}>
                          Không BH
                        </span>
                      </div>
                    )}

                    {/* Thông tin tài khoản (Username / Password / Tài khoản nâng cấp) */}
                    <AccountCredentialsBox
                      deliveredText={item.deliveredText}
                      customerEmail={item.customerEmail}
                      paymentStatus={item.paymentStatus}
                      onCopy={(text, label) => {
                        navigator.clipboard?.writeText(text);
                        showToast(label || "Đã sao chép!");
                      }}
                    />
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        fontSize: 14,
                        borderTop: "1px solid var(--border-subtle)",
                        paddingTop: 8,
                      }}
                    >
                      <span style={{ color: "var(--text-muted)", fontSize: 12 }}>
                        {item.createdAt}
                      </span>
                      <strong style={{ color: "var(--green-neon)" }}>
                        {formatVnd(item.totalAmount)}
                      </strong>
                    </div>
                  </div>
                );
              })
            )}

            <Pagination
              page={safeOrderPage}
              pageSize={USER_DEFAULT_PAGE_SIZE}
              totalItems={filteredOrderHistory.length}
              unitLabel="đơn"
              onPageChange={(p) => {
                haptic("light");
                setOrderPage(p);
                if (typeof window !== "undefined") {
                  window.scrollTo({ top: 0, behavior: "smooth" });
                }
              }}
            />
          </section>
        )}

        {activeTab === "account" && (
          <section style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <div className="panel-card">
              <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
                <div className="brand-mark" style={{ width: 52, height: 52, fontSize: 20 }}>
                  {displayName.charAt(0).toUpperCase()}
                </div>
                <div>
                  <h2 style={{ fontSize: 17, fontWeight: 800 }}>{displayName}</h2>
                  <p style={{ fontSize: 13, color: "var(--green-bright)" }}>
                    {user?.username ? `@${user.username}` : "Kết nối API Altivox"}
                  </p>
                </div>
              </div>
            </div>

            {/* Referral Program Card */}
            <div
              className="panel-card"
              style={{
                background: "linear-gradient(135deg, #0d2618 0%, #09130d 100%)",
                borderColor: "var(--border-strong)",
              }}
            >
              <div className="card-header-row">
                <div className="card-header-title">
                  <Gift size={19} color="#00e676" style={{ flexShrink: 0 }} />
                  <strong style={{ fontSize: 15 }}>Mời bạn bè — Nhận ngay 5.000₫</strong>
                </div>
                <span className="status-chip">REFERRAL</span>
              </div>
              <p style={{ fontSize: 12.5, color: "var(--text-secondary)", lineHeight: 1.5 }}>
                Chia sẻ link giới thiệu của bạn. Khi bạn bè mua đơn đầu tiên từ{" "}
                <strong>50.000₫</strong> thành công, bạn nhận ngay <strong>+5.000₫</strong> vào
                Ví Điểm Thưởng!
              </p>

              <div className="stat-pair-grid">
                <div className="hero-stat-box">
                  <div className="hero-stat-value">{referral?.referralCount ?? 0}</div>
                  <div className="hero-stat-label">Bạn bè đã mời</div>
                </div>
                <div className="hero-stat-box">
                  <div className="hero-stat-value">
                    {formatVnd(wallet?.rewardBalance ?? referral?.rewardBalance ?? 0)}
                  </div>
                  <div className="hero-stat-label">Ví điểm thưởng</div>
                </div>
              </div>

              <div className="btn-pair-grid">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() =>
                    copyText(referral?.referralLink || "https://t.me/aikinhbac_bot?startapp")
                  }
                >
                  <Copy size={15} /> Sao chép link
                </button>
                <button
                  type="button"
                  className="btn-primary"
                  onClick={shareReferralLink}
                >
                  <Share2 size={15} /> Mời qua Telegram
                </button>
              </div>
            </div>

            {/* User Bank QR & Cashout Card */}
            <div className="panel-card" style={{ gap: 14 }}>
              <div className="card-header-row">
                <div className="card-header-title">
                  <Wallet size={18} color="#4ade80" style={{ flexShrink: 0 }} />
                  <strong style={{ fontSize: 15 }}>Rút tiền thưởng về ngân hàng</strong>
                </div>
                <span className="status-chip">Tối thiểu 50.000₫</span>
              </div>

              {/* Step 1: User Bank QR Upload */}
              <div
                style={{
                  display: "flex",
                  gap: 12,
                  alignItems: "center",
                  flexWrap: "wrap",
                  padding: 12,
                  borderRadius: 12,
                  background: "var(--bg-base)",
                  border: "1px solid var(--border-subtle)",
                }}
              >
                <div
                  style={{
                    width: 82,
                    height: 82,
                    borderRadius: 12,
                    background: wallet?.qrImageUrl ? "#ffffff" : "var(--bg-card)",
                    border: "1px solid var(--border-strong)",
                    overflow: "hidden",
                    display: "grid",
                    placeItems: "center",
                    flexShrink: 0,
                  }}
                >
                  {wallet?.qrImageUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={wallet.qrImageUrl}
                      alt="Mã QR nhận tiền của bạn"
                      style={{ width: "100%", height: "100%", objectFit: "contain" }}
                    />
                  ) : (
                    <QrCode size={32} color="#4ade80" />
                  )}
                </div>

                <div style={{ flex: 1, minWidth: 170, display: "flex", flexDirection: "column", gap: 8 }}>
                  <div style={{ fontSize: 13, fontWeight: 700 }}>
                    {wallet?.qrImageUrl ? "Mã QR nhận tiền đã lưu" : "Chưa tải mã QR ngân hàng"}
                  </div>
                  <input
                    type="text"
                    className="search-input"
                    style={{ height: 36, paddingLeft: 10, fontSize: 12 }}
                    placeholder="Ghi chú (vd: MB Bank - NGUYEN VAN A)"
                    value={bankNoteInput}
                    onChange={(e) => setBankNoteInput(e.target.value)}
                  />
                  <label
                    className="btn-secondary"
                    style={{
                      height: 36,
                      fontSize: 12,
                      cursor: isUploadingQr ? "wait" : "pointer",
                      opacity: isUploadingQr ? 0.65 : 1,
                    }}
                  >
                    <Upload size={14} />
                    {isUploadingQr
                      ? "Đang tải mã QR lên..."
                      : wallet?.qrImageUrl
                        ? "Đổi ảnh mã QR"
                        : "Tải ảnh mã QR ngân hàng"}
                    <input
                      type="file"
                      accept="image/*"
                      disabled={isUploadingQr}
                      style={{ display: "none" }}
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) void handleUploadUserQr(file);
                        e.target.value = "";
                      }}
                    />
                  </label>
                </div>
              </div>

              {/* Step 2: Withdraw Amount Form */}
              <div className="input-action-row">
                <input
                  type="number"
                  min={50000}
                  step={10000}
                  className="search-input"
                  placeholder="Nhập số tiền muốn rút (từ 50.000₫)"
                  value={withdrawAmount}
                  onChange={(e) => setWithdrawAmount(e.target.value)}
                />
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() =>
                    setWithdrawAmount(
                      String(wallet?.rewardBalance ?? referral?.rewardBalance ?? 0)
                    )
                  }
                >
                  Rút hết
                </button>
              </div>

              <button
                className="btn-primary"
                disabled={isWithdrawing}
                onClick={handleRequestWithdraw}
              >
                <Wallet size={17} />
                {isWithdrawing ? "Đang gửi yêu cầu..." : "Gửi yêu cầu rút tiền"}
              </button>

              {/* Withdrawal History */}
              {wallet && wallet.withdrawals.length > 0 && (
                <div
                  style={{
                    borderTop: "1px solid var(--border-subtle)",
                    paddingTop: 10,
                    display: "flex",
                    flexDirection: "column",
                    gap: 8,
                  }}
                >
                  <strong style={{ fontSize: 13 }}>Lịch sử rút tiền của bạn</strong>
                  {pagedWithdrawals.map((w) => (
                    <div
                      key={w.id}
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        gap: 8,
                        padding: "8px 10px",
                        borderRadius: 10,
                        background: "var(--bg-base)",
                        border: "1px solid var(--border-subtle)",
                        fontSize: 12.5,
                      }}
                    >
                      <div>
                        <strong>#{w.requestCode}</strong> •{" "}
                        <strong style={{ color: "var(--green-neon)" }}>
                          {formatVnd(w.amount)}
                        </strong>
                        <div style={{ fontSize: 11, color: "var(--text-muted)" }}>
                          {w.createdAt}
                          {w.adminNote ? ` • ${w.adminNote}` : ""}
                        </div>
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
                          ? "Đã chuyển khoản"
                          : w.status === "REJECTED"
                            ? "Từ chối (Đã hoàn ví)"
                            : "Chờ Admin duyệt"}
                      </span>
                    </div>
                  ))}
                  <Pagination
                    page={safeWithdrawPage}
                    pageSize={USER_DEFAULT_PAGE_SIZE}
                    totalItems={walletWithdrawals.length}
                    unitLabel="lệnh rút"
                    onPageChange={(p) => {
                      haptic("light");
                      setWithdrawPage(p);
                    }}
                  />
                </div>
              )}
            </div>

            <div className="panel-card">
              <strong style={{ fontSize: 15 }}>Hỗ trợ trực tiếp 1-1</strong>
              <p style={{ fontSize: 13, color: "var(--text-secondary)", lineHeight: 1.5 }}>
                Nhắn trực tiếp cho Admin để được hỗ trợ bảo hành, xử lý đơn hàng hoặc tư vấn
                nhanh nhất.
              </p>
              <button className="btn-primary" onClick={openBotSupport}>
                <MessageCircle size={18} /> Nhắn Admin CSKH
              </button>
            </div>
          </section>
        )}
      </main>

      {/* Mobile Bottom Nav */}
      <nav className="bottom-nav" style={{ gridTemplateColumns: "repeat(3, 1fr)" }}>
        <button
          className={`bottom-nav-item ${activeTab === "shop" ? "active" : ""}`}
          onClick={() => setActiveTab("shop")}
        >
          <Store size={20} />
          <span>Cửa hàng</span>
        </button>
        <button
          className={`bottom-nav-item ${activeTab === "orders" ? "active" : ""}`}
          onClick={() => setActiveTab("orders")}
        >
          <ClipboardList size={20} />
          <span>Đơn hàng</span>
        </button>
        <button
          className={`bottom-nav-item ${activeTab === "account" ? "active" : ""}`}
          onClick={() => setActiveTab("account")}
        >
          <User size={20} />
          <span>Ví &amp; Bot</span>
        </button>
      </nav>

      {/* Notifications Drawer */}
      {isNotifOpen && (
        <div className="overlay" onClick={() => setIsNotifOpen(false)}>
          <div className="sheet" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-header">
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <Bell size={17} color="#4ade80" />
                <strong style={{ fontSize: 15 }}>
                  Thông báo {unreadCount > 0 ? `(${unreadCount} chưa đọc)` : ""}
                </strong>
              </div>
              <button
                className="icon-btn"
                style={{ width: 34, height: 34 }}
                onClick={() => setIsNotifOpen(false)}
              >
                <X size={18} />
              </button>
            </div>

            <div className="sheet-body" ref={notifBodyRef}>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 8,
                  flexWrap: "wrap",
                }}
              >
                <div style={{ display: "flex", gap: 6 }}>
                  <button
                    className={`cat-pill ${notifFilter === "ALL" ? "active" : ""}`}
                    style={{ padding: "6px 12px", fontSize: 12 }}
                    onClick={() => setNotifFilter("ALL")}
                  >
                    Tất cả ({notifications.length})
                  </button>
                  <button
                    className={`cat-pill ${notifFilter === "UNREAD" ? "active" : ""}`}
                    style={{ padding: "6px 12px", fontSize: 12 }}
                    onClick={() => setNotifFilter("UNREAD")}
                  >
                    Chưa đọc ({unreadCount})
                  </button>
                </div>

                {unreadCount > 0 && (
                  <button
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 4,
                      fontSize: 12,
                      fontWeight: 700,
                      color: "var(--green-bright)",
                    }}
                    onClick={markAllNotificationsRead}
                  >
                    <CheckCheck size={14} /> Đọc tất cả
                  </button>
                )}
              </div>

              {filteredNotifications.length === 0 ? (
                <div style={{ textAlign: "center", padding: "32px 12px" }}>
                  <Bell size={34} color="#4ade80" style={{ margin: "0 auto 8px", opacity: 0.7 }} />
                  <p style={{ fontSize: 13.5, color: "var(--text-secondary)" }}>
                    {notifFilter === "UNREAD"
                      ? "Bạn đã đọc hết tất cả thông báo!"
                      : "Chưa có thông báo nào từ shop."}
                  </p>
                </div>
              ) : (
                pagedNotifications.map((n) => {
                    const isRestockCard =
                      n.type === "RESTOCK" &&
                      n.metadata &&
                      (n.metadata.productName ||
                        n.metadata.addedQty !== undefined ||
                        n.metadata.stockQty !== undefined);
                    const typeLabel =
                      n.type === "RESTOCK"
                        ? "Hàng về"
                        : n.type === "PROMO"
                          ? "Ưu đãi"
                          : n.type === "SYSTEM"
                            ? "Hệ thống"
                            : "Thông báo Shop";
                    return (
                      <div
                        key={n.id}
                        className="panel-card"
                        style={{
                          gap: 10,
                          opacity: n.isRead ? 0.78 : 1,
                          borderColor: n.isRead ? "var(--border-subtle)" : "var(--border-strong)",
                        }}
                      >
                        <div
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "center",
                            gap: 8,
                          }}
                        >
                          <span className="status-chip" style={{ fontSize: 10.5 }}>
                            {!n.isRead && (
                              <span
                                style={{
                                  width: 7,
                                  height: 7,
                                  borderRadius: "50%",
                                  background: "var(--green-neon)",
                                  display: "inline-block",
                                }}
                              />
                            )}
                            {typeLabel}
                          </span>
                          <span style={{ fontSize: 11, color: "var(--text-muted)" }}>
                            {formatVnTime(n.createdAt)} • {formatVnDate(n.createdAt)}
                          </span>
                        </div>

                        {isRestockCard && n.metadata ? (
                          <>
                            <div
                              style={{
                                display: "flex",
                                alignItems: "center",
                                gap: 8,
                                fontSize: 15,
                                fontWeight: 800,
                              }}
                            >
                              <Sparkles size={16} color="#22c55e" style={{ flexShrink: 0 }} />
                              <span>{n.metadata.productName || n.title}</span>
                            </div>

                            <div
                              style={{
                                display: "grid",
                                gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
                                gap: 8,
                              }}
                            >
                              <div className="hero-stat-box" style={{ minWidth: 0, padding: "8px 10px" }}>
                                <div style={{ fontSize: 10.5, color: "var(--text-muted)" }}>
                                  Thêm mới
                                </div>
                                <div
                                  style={{
                                    fontSize: 14,
                                    fontWeight: 800,
                                    color: "var(--green-bright)",
                                    marginTop: 2,
                                  }}
                                >
                                  +{n.metadata.addedQty ?? 1}
                                </div>
                              </div>

                              <div className="hero-stat-box" style={{ minWidth: 0, padding: "8px 10px" }}>
                                <div style={{ fontSize: 10.5, color: "var(--text-muted)" }}>
                                  Tồn kho
                                </div>
                                <div style={{ fontSize: 14, fontWeight: 800, marginTop: 2 }}>
                                  {n.metadata.stockQty !== undefined
                                    ? new Intl.NumberFormat("vi-VN").format(n.metadata.stockQty)
                                    : "Sẵn hàng"}
                                </div>
                              </div>

                              <div
                                className="hero-stat-box"
                                style={{
                                  minWidth: 0,
                                  padding: "8px 10px",
                                  borderColor: "var(--border-strong)",
                                }}
                              >
                                <div style={{ fontSize: 10.5, color: "var(--text-muted)" }}>
                                  Giá bán
                                </div>
                                <div
                                  style={{
                                    fontSize: 13.5,
                                    fontWeight: 800,
                                    color: "var(--green-neon)",
                                    marginTop: 2,
                                  }}
                                >
                                  {n.metadata.priceVnd ? formatVnd(n.metadata.priceVnd) : "Xem giá"}
                                </div>
                              </div>
                            </div>

                            <button
                              className="btn-primary"
                              style={{ height: 40, fontSize: 13.5 }}
                              onClick={() => handleBuyFromNotification(n)}
                            >
                              <ShoppingBag size={16} /> Mua ngay
                            </button>
                          </>
                        ) : (
                          <>
                            <strong style={{ fontSize: 14 }}>{n.title}</strong>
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
                          </>
                        )}

                        <div style={{ display: "flex", justifyContent: "flex-end" }}>
                          <button
                            style={{
                              fontSize: 11.5,
                              fontWeight: 700,
                              color: n.isRead ? "var(--text-muted)" : "var(--green-bright)",
                            }}
                            onClick={() => toggleNotificationRead(n)}
                          >
                            {n.isRead ? "Đánh dấu chưa đọc" : "Đánh dấu đã đọc"}
                          </button>
                        </div>
                      </div>
                    );
                  })
              )}

              <Pagination
                page={safeNotifPage}
                pageSize={NOTIFS_PAGE_SIZE}
                totalItems={filteredNotifications.length}
                unitLabel="thông báo"
                onPageChange={(p) => {
                  haptic("light");
                  setNotifPage(p);
                  notifBodyRef.current?.scrollTo({ top: 0, behavior: "smooth" });
                }}
              />
            </div>
          </div>
        </div>
      )}

      {/* Product Detail & Instant Order Bottom Sheet */}
      {selectedProduct && (
        <div className="overlay" onClick={() => setSelectedProduct(null)}>
          <div className="sheet" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-header">
              <strong style={{ fontSize: 15 }}>
                {orderResult
                  ? "Kết quả đơn hàng"
                  : paymentSession
                    ? "Quét mã VietQR để thanh toán"
                    : selectedProduct.category || "Chi tiết sản phẩm"}
              </strong>
              <button
                className="icon-btn"
                style={{ width: 34, height: 34 }}
                onClick={() => setSelectedProduct(null)}
              >
                <X size={18} />
              </button>
            </div>

            <div className="sheet-body">
              {orderResult ? (
                <div style={{ display: "flex", flexDirection: "column", gap: 12, textAlign: "center" }}>
                  {orderResult.success ? (
                    <>
                      <CheckCircle2 size={50} color="#00e676" style={{ margin: "0 auto" }} />
                      <h3 style={{ fontSize: 19, fontWeight: 800 }}>
                        Thanh toán &amp; tạo đơn thành công!
                      </h3>
                      <p style={{ fontSize: 13, color: "var(--text-secondary)" }}>
                        Mã đơn:{" "}
                        <strong style={{ color: "var(--green-neon)" }}>
                          {orderResult.orderCode}
                        </strong>
                      </p>
                      <div style={{ textAlign: "left" }}>
                        <AccountCredentialsBox
                          deliveredText={orderResult.deliveredText}
                          customerEmail={customerEmail.trim() || undefined}
                          paymentStatus="PAID"
                          fulfillmentStatus="FULFILLED"
                          onCopy={(text, label) => {
                            navigator.clipboard?.writeText(text);
                            showToast(label || "Đã sao chép!");
                          }}
                        />
                      </div>
                    </>
                  ) : (
                    <>
                      <AlertCircle size={48} color="#f59e0b" style={{ margin: "0 auto" }} />
                      <h3 style={{ fontSize: 18, fontWeight: 800 }}>
                        Đã nhận thanh toán — Đơn nguồn cần kiểm tra
                      </h3>
                      <p style={{ fontSize: 13, color: "var(--text-secondary)" }}>
                        Mã thanh toán: <strong>{paymentSession?.description}</strong>
                      </p>
                      <div
                        style={{
                          padding: "10px 12px",
                          borderRadius: 10,
                          background: "rgba(245,158,11,0.12)",
                          border: "1px solid rgba(245,158,11,0.35)",
                          color: "#fcd34d",
                          fontSize: 12.5,
                          textAlign: "left",
                        }}
                      >
                        {orderResult.message || "Không thể gọi nguồn hàng tự động."}
                      </div>
                    </>
                  )}
                </div>
              ) : paymentSession ? (
                <div style={{ display: "flex", flexDirection: "column", gap: 14, alignItems: "center" }}>
                  <div
                    style={{
                      background: "#ffffff",
                      padding: 14,
                      borderRadius: 18,
                      border: "3px solid var(--green-primary)",
                      boxShadow: "var(--shadow-glow)",
                    }}
                  >
                    {paymentSession.qrDataUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={paymentSession.qrDataUrl}
                        alt="VietQR thanh toán SePay"
                        width={220}
                        height={220}
                        style={{ display: "block", borderRadius: 8 }}
                      />
                    ) : (
                      <QrCode size={180} color="#060908" />
                    )}
                  </div>

                  {(paymentSession.qrDataUrl || paymentSession.qrCode) && (
                    <button
                      type="button"
                      className="btn-secondary"
                      style={{
                        height: 36,
                        padding: "0 16px",
                        fontSize: 13,
                        borderRadius: 999,
                      }}
                      onClick={() => handleDownloadQr(paymentSession)}
                    >
                      <Download size={15} /> Tải ảnh QR
                    </button>
                  )}

                  <div className="status-chip">
                    <Loader2 size={13} />
                    {paymentStatus === "PROCESSING"
                      ? "Đã nhận chuyển khoản! Đang lấy thông tin tài khoản..."
                      : isCheckingPayment
                        ? "Đang kiểm tra giao dịch..."
                        : "Tự động ghi nhận ngay khi chuyển khoản thành công"}
                  </div>

                  <div className="panel-card" style={{ width: "100%", gap: 10 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13 }}>
                      <span style={{ color: "var(--text-secondary)" }}>Số tiền</span>
                      <strong style={{ color: "var(--green-neon)", fontSize: 16 }}>
                        {formatVnd(paymentSession.amount)}
                      </strong>
                    </div>

                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        fontSize: 13,
                        gap: 8,
                      }}
                    >
                      <span style={{ color: "var(--text-secondary)" }}>Nội dung CK</span>
                      <button
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 6,
                          color: "var(--green-bright)",
                          fontWeight: 800,
                        }}
                        onClick={() => copyText(paymentSession.description)}
                      >
                        {paymentSession.description} <Copy size={13} />
                      </button>
                    </div>

                    {paymentSession.bin && (
                      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13 }}>
                        <span style={{ color: "var(--text-secondary)" }}>Ngân hàng</span>
                        <strong>{paymentSession.bin}</strong>
                      </div>
                    )}

                    {paymentSession.accountNumber && (
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          fontSize: 13,
                        }}
                      >
                        <span style={{ color: "var(--text-secondary)" }}>Số tài khoản</span>
                        <button
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 6,
                            fontWeight: 700,
                          }}
                          onClick={() => copyText(paymentSession.accountNumber || "")}
                        >
                          {paymentSession.accountNumber} <Copy size={13} />
                        </button>
                      </div>
                    )}

                    {paymentSession.accountName && (
                      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13 }}>
                        <span style={{ color: "var(--text-secondary)" }}>Chủ tài khoản</span>
                        <strong>{paymentSession.accountName}</strong>
                      </div>
                    )}

                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        fontSize: 13,
                      }}
                    >
                      <span style={{ color: "var(--text-secondary)" }}>Hiệu lực mã QR</span>
                      <strong
                        style={{
                          color: qrSecondsLeft <= 30 ? "#f87171" : "var(--green-bright)",
                          fontVariantNumeric: "tabular-nums",
                        }}
                      >
                        {String(Math.floor(qrSecondsLeft / 60)).padStart(2, "0")}:
                        {String(qrSecondsLeft % 60).padStart(2, "0")}
                      </strong>
                    </div>
                  </div>

                  {orderError && (
                    <div
                      style={{
                        width: "100%",
                        display: "flex",
                        alignItems: "flex-start",
                        gap: 8,
                        padding: "10px 12px",
                        borderRadius: 10,
                        background: "rgba(239, 68, 68, 0.12)",
                        border: "1px solid rgba(239, 68, 68, 0.35)",
                        color: "#fca5a5",
                        fontSize: 12.5,
                      }}
                    >
                      <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 1 }} />
                      <span>{orderError}</span>
                    </div>
                  )}
                </div>
              ) : (
                <>
                  <div>
                    <h3 style={{ fontSize: 19, fontWeight: 800, lineHeight: 1.3 }}>
                      {selectedProduct.name}
                    </h3>
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 10,
                        marginTop: 8,
                        flexWrap: "wrap",
                      }}
                    >
                      <span style={{ fontSize: 22, fontWeight: 800, color: "var(--green-neon)" }}>
                        {formatVnd(selectedProduct.price)}
                      </span>
                      {formatWarranty(selectedProduct.warrantyPolicy, selectedProduct.name) && (
                        <span
                          className={`status-chip ${
                            formatWarranty(selectedProduct.warrantyPolicy, selectedProduct.name) ===
                            "Không bảo hành"
                              ? "tone-neutral"
                              : ""
                          }`}
                        >
                          <ShieldCheck size={12} />{" "}
                          {formatWarranty(selectedProduct.warrantyPolicy, selectedProduct.name)}
                        </span>
                      )}
                      {selectedProduct.available != null && (
                        <span style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                          Còn {selectedProduct.available} suất
                        </span>
                      )}
                    </div>
                  </div>

                  {selectedProduct.description && (
                    <div
                      style={{
                        whiteSpace: "pre-line",
                        overflowWrap: "anywhere",
                        wordBreak: "break-word",
                        minWidth: 0,
                        maxWidth: "100%",
                        overflowX: "hidden",
                        fontSize: 13,
                        color: "var(--text-secondary)",
                        lineHeight: 1.55,
                        background: "var(--bg-card)",
                        padding: 12,
                        borderRadius: 12,
                        border: "1px solid var(--border-subtle)",
                      }}
                    >
                      {renderTextWithLinks(selectedProduct.description)}
                    </div>
                  )}

                  {/* Quantity */}
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                    }}
                  >
                    <span style={{ fontSize: 13, fontWeight: 700 }}>Số lượng</span>
                    <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                      <button
                        className="icon-btn"
                        style={{ width: 34, height: 34 }}
                        onClick={() => setOrderQty((q) => Math.max(1, q - 1))}
                      >
                        <Minus size={15} />
                      </button>
                      <strong style={{ minWidth: 24, textAlign: "center" }}>{orderQty}</strong>
                      <button
                        className="icon-btn"
                        style={{ width: 34, height: 34 }}
                        disabled={selectedProduct.quantityFixed === 1}
                        onClick={() =>
                          setOrderQty((q) => {
                            if (selectedProduct.quantityFixed === 1) return 1;
                            const maxByStock = selectedProduct.available ?? Infinity;
                            const maxByOrder = selectedProduct.maxQuantityPerOrder ?? Infinity;
                            const cap = Math.min(maxByStock, maxByOrder);
                            return Number.isFinite(cap) ? Math.min(cap, q + 1) : q + 1;
                          })
                        }
                      >
                        <Plus size={15} />
                      </button>
                    </div>
                  </div>

                  {/* Coupon Input */}
                  <div className="field">
                    <label>Mã giảm giá (nếu có)</label>
                    {appliedCoupon ? (
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: 8,
                          padding: "9px 12px",
                          borderRadius: 10,
                          background: "rgba(0, 230, 118, 0.1)",
                          border: "1px solid var(--border-strong)",
                          fontSize: 12.5,
                        }}
                      >
                        <span style={{ color: "var(--green-neon)", fontWeight: 700 }}>
                          ✓ {appliedCoupon.code} (-{formatVnd(appliedCoupon.discountAmount)})
                        </span>
                        <button
                          type="button"
                          style={{ fontSize: 12, color: "var(--text-secondary)", fontWeight: 700 }}
                          onClick={() => {
                            setAppliedCoupon(null);
                            setCouponInput("");
                            setCouponError(null);
                          }}
                        >
                          Gỡ mã
                        </button>
                      </div>
                    ) : (
                      <div style={{ display: "flex", gap: 8 }}>
                        <input
                          type="text"
                          style={{ height: 40, flex: 1, textTransform: "uppercase" }}
                          placeholder="Nhập mã (VD: NEW5K)"
                          value={couponInput}
                          onChange={(e) => {
                            setCouponInput(e.target.value.toUpperCase());
                            setCouponError(null);
                          }}
                        />
                        <button
                          type="button"
                          className="btn-secondary"
                          style={{ height: 40, padding: "0 14px", fontSize: 12.5, whiteSpace: "nowrap" }}
                          disabled={isApplyingCoupon || !couponInput.trim()}
                          onClick={handleApplyCoupon}
                        >
                          {isApplyingCoupon ? "..." : "Áp dụng"}
                        </button>
                      </div>
                    )}
                    {couponError && (
                      <span style={{ fontSize: 11.5, color: "#fca5a5" }}>{couponError}</span>
                    )}
                  </div>

                  {/* Account / Email input for upgrade products */}
                  {needsAccountInput(selectedProduct) && (
                    <div className="field">
                      <label>
                        Thông tin tài khoản / Email cần nâng cấp * (nhập đủ {orderQty} dòng)
                      </label>
                      <textarea
                        rows={Math.max(2, orderQty)}
                        value={customerEmail}
                        onChange={(e) => setCustomerEmail(e.target.value)}
                        placeholder={
                          selectedProduct.isUpgradeAccount
                            ? "user1@gmail.com:matkhau1\nuser2@gmail.com:matkhau2"
                            : "user1@gmail.com"
                        }
                      />
                    </div>
                  )}

                  {orderError && (
                    <div
                      style={{
                        display: "flex",
                        alignItems: "flex-start",
                        gap: 8,
                        padding: "10px 12px",
                        borderRadius: 10,
                        background: "rgba(239, 68, 68, 0.12)",
                        border: "1px solid rgba(239, 68, 68, 0.35)",
                        color: "#fca5a5",
                        fontSize: 12.5,
                      }}
                    >
                      <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 1 }} />
                      <span>{orderError}</span>
                    </div>
                  )}
                </>
              )}
            </div>

            <div className="sheet-footer">
              {orderResult ? (
                <button
                  className="btn-primary"
                  onClick={() => {
                    setSelectedProduct(null);
                    setActiveTab("orders");
                  }}
                >
                  Xem lịch sử đơn hàng
                </button>
              ) : paymentSession ? (
                <button
                  className="btn-primary"
                  disabled={isCheckingPayment}
                  onClick={() =>
                    checkPaymentNow(paymentSession, selectedProduct, orderQty)
                  }
                >
                  {isCheckingPayment ? "Đang kiểm tra..." : "Tôi đã chuyển khoản"}
                </button>
              ) : (
                <button
                  className="btn-primary"
                  disabled={isOrdering}
                  onClick={handleCreatePayOsQr}
                >
                  <QrCode size={18} />
                  {isOrdering
                    ? "Đang tạo mã VietQR..."
                    : appliedCoupon
                      ? `Thanh toán VietQR • ${formatVnd(appliedCoupon.finalAmount)}`
                      : `Thanh toán VietQR • ${formatVnd(selectedProduct.price * orderQty)}`}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
