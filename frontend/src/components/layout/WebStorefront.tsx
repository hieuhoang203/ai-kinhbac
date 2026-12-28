"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  CheckCircle2,
  ClipboardList,
  Copy,
  Download,
  Gift,
  Loader2,
  LogIn,
  LogOut,
  Mail,
  MessageCircle,
  Minus,
  PackageCheck,
  Plus,
  QrCode,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Store,
  Upload,
  User,
  UserPlus,
  Wallet,
  X,
  Zap,
} from "lucide-react";
import { formatVnDateTime, formatVnd } from "@/lib/format";
import { decodeApiResponse, encryptPayload } from "@/lib/payload-crypto";
import { parseWarrantySpec } from "@/lib/warranty";
import { ProductIcon, type ProductIconKey } from "@/components/ui/ProductIcon";
import { Pagination } from "@/components/ui/Pagination";
import { AccountCredentialsBox } from "@/components/ui/AccountCredentialsBox";
import type {
  LocalOrderHistoryItem,
  PayOsPaymentSession,
  PayOsStatusResponse,
  RecentPublicOrder,
  SourceCategory,
  SourceOrderResponse,
  SourceProduct,
  WalletState,
} from "@/types";

interface WebWalletState extends WalletState {
  referralCode?: string;
  referralLink?: string;
}

interface WebUser {
  id: number;
  email: string;
  fullName: string;
}

interface WebStorefrontProps {
  initialCategories?: SourceCategory[];
  initialProducts?: SourceProduct[];
}

type WebTab = "shop" | "orders" | "lookup" | "wallet";

const GUEST_ORDERS_STORAGE_KEY = "aishop_web_guest_orders_v1";
const WEB_PRODUCTS_PAGE_SIZE = 12;
const WEB_ORDERS_PAGE_SIZE = 5;

function inferProductIconKey(name: string, category?: string | null): ProductIconKey {
  const s = `${name} ${category || ""}`.toLowerCase();
  if (s.includes("spotify") || s.includes("youtube") || s.includes("eleven") || s.includes("muse")) {
    return "headphones";
  }
  if (s.includes("gpt") || s.includes("claude") || s.includes("grok") || s.includes("codex")) {
    return "bot";
  }
  if (s.includes("gemini") || s.includes("canva") || s.includes("capcut") || s.includes("figma")) {
    return "sparkles";
  }
  if (s.includes("notion") || s.includes("cursor")) {
    return "cpu";
  }
  return "package";
}

function renderTextWithLinks(text: string) {
  const parts = text.split(/(https?:\/\/[^\s]+)/g);
  return parts.map((part, idx) =>
    /^https?:\/\/[^\s]+$/i.test(part) ? (
      <a
        key={idx}
        href={part}
        target="_blank"
        rel="noopener noreferrer"
        style={{
          color: "var(--green-bright)",
          textDecoration: "underline",
          overflowWrap: "anywhere",
          wordBreak: "break-all",
        }}
      >
        {part}
      </a>
    ) : (
      <span key={idx}>{part}</span>
    )
  );
}

function formatWarrantyBadge(policy?: string | null, productName?: string | null): string | null {
  if (!policy && !productName) return null;
  if (policy && policy.toLowerCase() === "full") return "BH trọn gói";
  const spec = parseWarrantySpec({ productName, warrantyPolicy: policy });
  if (!spec.hasWarranty) return "Không bảo hành";
  return `BH ${spec.label}`;
}

export function WebStorefront({
  initialCategories = [],
  initialProducts = [],
}: WebStorefrontProps) {
  const [activeTab, setActiveTab] = useState<WebTab>("shop");
  const [categories, setCategories] = useState<SourceCategory[]>(initialCategories);
  const [products, setProducts] = useState<SourceProduct[]>(initialProducts);
  const [selectedCategory, setSelectedCategory] = useState<string>("ALL");
  const [showAllCategories, setShowAllCategories] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [productPage, setProductPage] = useState(1);
  const [orderPage, setOrderPage] = useState(1);
  const [recentOrders, setRecentOrders] = useState<RecentPublicOrder[]>([]);
  const [tickerIdx, setTickerIdx] = useState(0);

  // Web Auth state
  const [webUser, setWebUser] = useState<WebUser | null>(null);

  // Web Wallet & Referral state
  const [wallet, setWallet] = useState<WebWalletState | null>(null);
  const [bankNoteInput, setBankNoteInput] = useState("");
  const [isUploadingQr, setIsUploadingQr] = useState(false);
  const [withdrawAmount, setWithdrawAmount] = useState("");
  const [isWithdrawing, setIsWithdrawing] = useState(false);
  const [withdrawPage, setWithdrawPage] = useState(1);

  // Orders & Guest Lookup
  const [orders, setOrders] = useState<LocalOrderHistoryItem[]>([]);
  const [guestOrders, setGuestOrders] = useState<LocalOrderHistoryItem[]>([]);
  const [lookupCode, setLookupCode] = useState("");
  const [lookupEmail, setLookupEmail] = useState("");
  const [lookupOrders, setLookupOrders] = useState<LocalOrderHistoryItem[] | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [isLookingUp, setIsLookingUp] = useState(false);

  // Warranty claim
  const [claimingOrderCode, setClaimingOrderCode] = useState<string | null>(null);
  const [claimReason, setClaimReason] = useState("");
  const [isSubmittingClaim, setIsSubmittingClaim] = useState(false);

  // Product detail & SePay VietQR checkout
  const [selectedProduct, setSelectedProduct] = useState<SourceProduct | null>(null);
  const [orderQty, setOrderQty] = useState(1);
  const [guestBuyerEmail, setGuestBuyerEmail] = useState("");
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

  const [toast, setToast] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 3200);
  }, []);

  const copyText = (text: string, label = "Đã sao chép!") => {
    navigator.clipboard?.writeText(text);
    showToast(label);
  };

  // Load saved guest orders from localStorage
  useEffect(() => {
    try {
      const raw = localStorage.getItem(GUEST_ORDERS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as LocalOrderHistoryItem[];
        if (Array.isArray(parsed)) setGuestOrders(parsed);
      }
    } catch {
      // ignore
    }
  }, []);

  const persistGuestOrder = useCallback((item: LocalOrderHistoryItem) => {
    setGuestOrders((prev) => {
      const next = [item, ...prev.filter((x) => x.orderCode !== item.orderCode)].slice(0, 30);
      try {
        localStorage.setItem(GUEST_ORDERS_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const loadWebSessionAndOrders = useCallback(async () => {
    try {
      const meRes = await fetch("/api/web/auth/me", { cache: "no-store" });
      const meJson = (await meRes.json().catch(() => null)) as {
        authenticated?: boolean;
        user?: WebUser | null;
      } | null;
      const user = meJson?.authenticated && meJson.user ? meJson.user : null;
      setWebUser(user);

      if (user) {
        const [ordRes, walRes] = await Promise.all([
          fetch("/api/orders", { cache: "no-store" }),
          fetch("/api/wallet", { cache: "no-store" }),
        ]);
        const ordJson = (await ordRes.json().catch(() => null)) as {
          success?: boolean;
          orders?: LocalOrderHistoryItem[];
        } | null;
        if (ordJson?.success && Array.isArray(ordJson.orders)) {
          setOrders(ordJson.orders);
        }
        const walJson = (await walRes.json().catch(() => null)) as (WebWalletState & {
          success?: boolean;
        }) | null;
        if (walJson?.success) {
          setWallet(walJson);
          setBankNoteInput(walJson.bankNote || "");
        }
      } else {
        setOrders([]);
        setWallet(null);
      }
    } catch {
      // ignore
    }
  }, []);

  const refreshCatalog = useCallback(async () => {
    try {
      const [catRes, recentRes] = await Promise.all([
        fetch("/api/source/catalog", { cache: "no-store" }),
        fetch("/api/public/recent-orders", { cache: "no-store" }),
      ]);
      const catData = await decodeApiResponse<{
        success?: boolean;
        categories?: SourceCategory[];
        products?: SourceProduct[];
      }>(catRes);
      if (catData?.success) {
        if (Array.isArray(catData.categories)) setCategories(catData.categories);
        if (Array.isArray(catData.products)) setProducts(catData.products);
      }
      const recentJson = (await recentRes.json().catch(() => null)) as {
        items?: RecentPublicOrder[];
      } | null;
      if (Array.isArray(recentJson?.items)) setRecentOrders(recentJson.items);
    } catch {
      // keep initial SSR catalog
    }
  }, []);

  useEffect(() => {
    // Capture ?ref=WEB... if someone lands on homepage via referral link
    if (typeof window !== "undefined") {
      const ref = (new URLSearchParams(window.location.search).get("ref") || "")
        .trim()
        .toUpperCase();
      if (ref && /^WEB\d+$/i.test(ref)) {
        try {
          localStorage.setItem("aishop_web_ref_code", ref);
        } catch {
          // ignore
        }
      }
    }
    loadWebSessionAndOrders();
    refreshCatalog();
  }, [loadWebSessionAndOrders, refreshCatalog]);

  useEffect(() => {
    if (recentOrders.length <= 1) return;
    const t = setInterval(() => {
      setTickerIdx((prev) => (prev + 1) % recentOrders.length);
    }, 4500);
    return () => clearInterval(t);
  }, [recentOrders.length]);

  useEffect(() => {
    paymentStatusRef.current = paymentStatus;
  }, [paymentStatus]);

  // Lock background scroll while checkout modal is open
  useEffect(() => {
    if (!selectedProduct) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [selectedProduct]);

  // Derived categories & filtered products
  const categoryList = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of products) {
      const cat = p.category || "Khác";
      counts.set(cat, (counts.get(cat) || 0) + 1);
    }
    const ordered: Array<{ name: string; count: number }> = [];
    for (const c of categories) {
      const cnt = counts.get(c.name) || 0;
      if (cnt > 0) {
        ordered.push({ name: c.name, count: cnt });
        counts.delete(c.name);
      }
    }
    for (const [name, count] of counts.entries()) {
      ordered.push({ name, count });
    }
    ordered.sort((a, b) => b.count - a.count);
    return ordered;
  }, [categories, products]);

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return products.filter((p) => {
      if (selectedCategory !== "ALL" && (p.category || "Khác") !== selectedCategory) {
        return false;
      }
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        (p.category || "").toLowerCase().includes(q) ||
        (p.description || "").toLowerCase().includes(q)
      );
    });
  }, [products, selectedCategory, searchQuery]);

  const totalProductPages = Math.max(1, Math.ceil(filteredProducts.length / WEB_PRODUCTS_PAGE_SIZE));
  const safeProductPage = Math.min(productPage, totalProductPages);
  const pagedProducts = useMemo(
    () =>
      filteredProducts.slice(
        (safeProductPage - 1) * WEB_PRODUCTS_PAGE_SIZE,
        safeProductPage * WEB_PRODUCTS_PAGE_SIZE
      ),
    [filteredProducts, safeProductPage]
  );

  // Combined displayed orders for "Đơn hàng của tôi"
  const displayedOrders = useMemo(() => {
    if (webUser) return orders;
    return guestOrders;
  }, [webUser, orders, guestOrders]);

  const totalOrderPages = Math.max(1, Math.ceil(displayedOrders.length / WEB_ORDERS_PAGE_SIZE));
  const safeOrderPage = Math.min(orderPage, totalOrderPages);
  const pagedOrders = useMemo(
    () =>
      displayedOrders.slice(
        (safeOrderPage - 1) * WEB_ORDERS_PAGE_SIZE,
        safeOrderPage * WEB_ORDERS_PAGE_SIZE
      ),
    [displayedOrders, safeOrderPage]
  );

  const handleLogout = async () => {
    await fetch("/api/web/auth/logout", { method: "POST" }).catch(() => {});
    setWebUser(null);
    setOrders([]);
    setWallet(null);
    showToast("Đã đăng xuất tài khoản");
  };

  const handleUploadBankQr = async (file?: File | null) => {
    if (!webUser) return;
    setIsUploadingQr(true);
    try {
      const fd = new FormData();
      if (file) fd.append("file", file);
      fd.append("bankNote", bankNoteInput.trim());
      const res = await fetch("/api/wallet/qr", { method: "POST", body: fd });
      const json = (await res.json().catch(() => null)) as {
        success?: boolean;
        qrImageUrl?: string | null;
        bankNote?: string;
        message?: string;
      } | null;
      if (res.ok && json?.success) {
        showToast(file ? "Đã lưu ảnh mã QR ngân hàng!" : "Đã lưu thông tin ngân hàng!");
        await loadWebSessionAndOrders();
      } else {
        showToast(json?.message || "Không thể lưu mã QR ngân hàng");
      }
    } catch {
      showToast("Lỗi kết nối khi tải mã QR");
    } finally {
      setIsUploadingQr(false);
    }
  };

  const handleRequestWithdraw = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!webUser) return;
    const amount = Math.round(Number(withdrawAmount.replace(/[^\d]/g, "")));
    if (!amount || amount < (wallet?.minWithdraw ?? 50_000)) {
      showToast(`Số tiền rút tối thiểu là ${formatVnd(wallet?.minWithdraw ?? 50_000)}`);
      return;
    }
    setIsWithdrawing(true);
    try {
      const res = await fetch("/api/wallet/withdraw", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amount }),
      });
      const json = (await res.json().catch(() => null)) as {
        success?: boolean;
        message?: string;
      } | null;
      if (res.ok && json?.success) {
        showToast(json.message || "Đã gửi yêu cầu rút tiền thành công!");
        setWithdrawAmount("");
        await loadWebSessionAndOrders();
      } else {
        showToast(json?.message || "Không thể gửi yêu cầu rút tiền");
      }
    } catch {
      showToast("Lỗi kết nối khi gửi yêu cầu rút tiền");
    } finally {
      setIsWithdrawing(false);
    }
  };

  const openProductModal = (product: SourceProduct) => {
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
    setQrSecondsLeft(180);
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
          buyerEmail: webUser?.email || guestBuyerEmail.trim() || undefined,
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

  const handleDownloadQr = async (session: PayOsPaymentSession) => {
    const fileName = `AI_KinhBAC_QR_${session.orderCode}.png`;
    const isSepayQrUrl = Boolean(session.qrCode && session.qrCode.startsWith("https://qr.sepay.vn/"));
    const qrApiUrl = session.qrCode
      ? isSepayQrUrl
        ? `${window.location.origin}/api/payments/qr?sepayUrl=${encodeURIComponent(session.qrCode)}&orderCode=${encodeURIComponent(String(session.orderCode))}`
        : `${window.location.origin}/api/payments/qr?data=${encodeURIComponent(session.qrCode)}&orderCode=${encodeURIComponent(String(session.orderCode))}`
      : "";

    try {
      const sourceUrl = qrApiUrl || session.qrDataUrl;
      if (!sourceUrl) return;
      const res = await fetch(sourceUrl);
      const blob = await res.blob();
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

  const handleCreateQr = async () => {
    if (!selectedProduct) return;

    const effectiveEmail = webUser ? webUser.email : guestBuyerEmail.trim().toLowerCase();
    if (!webUser && (!effectiveEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(effectiveEmail))) {
      setOrderError("Vui lòng nhập địa chỉ Email hợp lệ để lưu & tra cứu đơn hàng của bạn.");
      return;
    }

    const needsUpgradeInfo =
      selectedProduct.requiresCustomerEmail ||
      selectedProduct.isUpgradeAccount ||
      selectedProduct.deliveryMode === "add_mail";
    if (needsUpgradeInfo) {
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

    setOrderError(null);
    setIsOrdering(true);
    try {
      const encryptedBody = await encryptPayload({
        productId: selectedProduct.id,
        quantity: orderQty,
        couponCode: appliedCoupon?.code,
        customerEmail: customerEmail.trim() || undefined,
        buyerEmail: effectiveEmail,
        customerFullName: webUser?.fullName || effectiveEmail,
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
    } catch {
      setOrderError("Không thể kết nối cổng thanh toán. Vui lòng thử lại.");
    } finally {
      setIsOrdering(false);
    }
  };

  const applyFulfillmentResult = useCallback(
    (
      fulfillment: SourceOrderResponse,
      session: PayOsPaymentSession,
      product: SourceProduct,
      qty: number
    ) => {
      setPaymentStatus("PAID");
      setOrderResult(fulfillment);
      const spec = parseWarrantySpec({
        productName: product.name,
        warrantyPolicy: product.warrantyPolicy,
      });
      const localItem: LocalOrderHistoryItem = {
        orderCode: fulfillment.orderCode || `AI_KinhBAC_${session.orderCode}`,
        clientOrderCode: session.description,
        productName: product.name,
        quantity: qty,
        totalAmount: session.amount,
        paymentStatus: "PAID",
        status: fulfillment.success ? "ĐÃ GIAO HÀNG" : "ĐÃ THANH TOÁN",
        customerEmail: customerEmail.trim() || undefined,
        deliveredText: fulfillment.deliveredText,
        createdAt: formatVnDateTime(new Date()),
        hasWarranty: spec.hasWarranty,
        warrantyLabel: spec.label,
        warrantyDays: spec.warrantyDays,
        remainingDays: spec.warrantyDays,
        remainingDisplay: spec.hasWarranty
          ? spec.unit === "H"
            ? `${spec.totalHours} / ${spec.totalHours} giờ`
            : `${spec.warrantyDays} / ${spec.warrantyDays} ngày`
          : "Không bảo hành",
        remainingPercent: spec.hasWarranty ? 100 : 0,
        warrantyRefundValue: spec.hasWarranty ? session.amount : 0,
        warrantyStatus: spec.hasWarranty ? "ACTIVE" : "NONE",
      };
      if (fulfillment.success) {
        showToast(`Thanh toán & giao hàng thành công: ${localItem.orderCode}`);
      } else {
        setOrderError(
          "Thanh toán của bạn đã được ghi nhận thành công! Đơn hàng đang được xử lý và sẽ hiển thị trong mục Đơn hàng sau ít phút."
        );
      }
      if (!webUser) {
        persistGuestOrder(localItem);
      } else {
        loadWebSessionAndOrders();
      }
    },
    [customerEmail, loadWebSessionAndOrders, persistGuestOrder, showToast, webUser]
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
      if (!silent) {
        setIsCheckingPayment(true);
        setOrderError(null);
      }
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 18_000);
      try {
        const res = await fetch(
          `/api/payments/status/${session.orderCode}?token=${encodeURIComponent(session.orderToken)}`,
          { cache: "no-store", signal: controller.signal }
        );
        const data = await decodeApiResponse<PayOsStatusResponse>(res);
        if (!res.ok || !data.success) {
          if (!silent) {
            setOrderError(data.message || `Không thể kiểm tra thanh toán (HTTP ${res.status})`);
          }
          return;
        }
        if (data.status === "PAID" && data.fulfillment) {
          if (data.fulfillment.inProgress) {
            setPaymentStatus("PROCESSING");
            return;
          }
          applyFulfillmentResult(data.fulfillment, session, product, qty);
        } else {
          setPaymentStatus(data.status || "PENDING");
          if (!silent) {
            showToast("Chưa thấy giao dịch mới. Vui lòng đợi vài giây sau khi chuyển khoản!");
          }
        }
      } catch (err) {
        if (!silent) {
          const isTimeout = err instanceof Error && err.name === "AbortError";
          setOrderError(
            isTimeout
              ? "Hệ thống đang xử lý giao hàng. Vui lòng chờ thêm ít giây rồi kiểm tra lại."
              : "Không thể kiểm tra trạng thái thanh toán lúc này."
          );
        }
      } finally {
        clearTimeout(timeoutId);
        checkingPaymentRef.current = false;
        if (!silent) setIsCheckingPayment(false);
      }
    },
    [applyFulfillmentResult, showToast]
  );

  const activePaymentCtxRef = useRef<{
    session: PayOsPaymentSession;
    product: SourceProduct;
    qty: number;
  } | null>(null);

  useEffect(() => {
    if (paymentSession && selectedProduct) {
      activePaymentCtxRef.current = {
        session: paymentSession,
        product: selectedProduct,
        qty: orderQty,
      };
    } else {
      activePaymentCtxRef.current = null;
    }
  }, [paymentSession, selectedProduct, orderQty]);

  // Realtime SSE + 3s silent polling while QR modal is open
  const activeOrderCode = paymentSession?.orderCode ?? null;
  useEffect(() => {
    if (!activeOrderCode || orderResult) return;

    const es = new EventSource(`/api/payments/events/${activeOrderCode}`);
    es.onmessage = (ev) => {
      try {
        const parsed = JSON.parse(ev.data) as {
          type?: string;
          status?: string;
          fulfillment?: SourceOrderResponse;
        };
        const ctx = activePaymentCtxRef.current;
        if (parsed.type === "paid" && parsed.fulfillment && !parsed.fulfillment.inProgress && ctx) {
          applyFulfillmentResult(parsed.fulfillment, ctx.session, ctx.product, ctx.qty);
          es.close();
        }
      } catch {
        // ignore heartbeat
      }
    };

    const pollTimer = setInterval(() => {
      const ctx = activePaymentCtxRef.current;
      if (!ctx) return;
      checkPaymentNow(ctx.session, ctx.product, ctx.qty, true);
    }, 3000);

    return () => {
      es.close();
      clearInterval(pollTimer);
    };
  }, [activeOrderCode, orderResult, applyFulfillmentResult, checkPaymentNow]);

  // 3-minute QR expiration countdown
  useEffect(() => {
    if (!activeOrderCode || orderResult) return;
    const expiresAt = Date.now() + 180_000;
    setQrSecondsLeft(180);

    const timer = setInterval(() => {
      const remaining = Math.max(0, Math.ceil((expiresAt - Date.now()) / 1000));
      setQrSecondsLeft(remaining);
      if (remaining <= 0) {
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
  }, [activeOrderCode, orderResult, showToast]);

  // Guest order lookup
  const handleGuestLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lookupCode.trim() || !lookupEmail.trim()) {
      setLookupError("Vui lòng nhập đầy đủ Mã đơn hàng và Email mua hàng.");
      return;
    }
    setLookupError(null);
    setIsLookingUp(true);
    try {
      const res = await fetch(
        `/api/orders?orderCode=${encodeURIComponent(lookupCode.trim())}&email=${encodeURIComponent(lookupEmail.trim())}`,
        { cache: "no-store" }
      );
      const json = (await res.json().catch(() => null)) as {
        success?: boolean;
        orders?: LocalOrderHistoryItem[];
        message?: string;
      } | null;
      if (!res.ok || !json?.success) {
        setLookupError(json?.message || "Không thể tra cứu đơn hàng lúc này.");
        return;
      }
      setLookupOrders(json.orders ?? []);
      if (!json.orders || json.orders.length === 0) {
        setLookupError("Không tìm thấy đơn hàng khớp với Mã đơn và Email bạn nhập.");
      }
    } catch {
      setLookupError("Lỗi kết nối khi tra cứu đơn hàng.");
    } finally {
      setIsLookingUp(false);
    }
  };

  // Warranty claim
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
          customerName: webUser ? `${webUser.fullName} (${webUser.email})` : lookupEmail || "Khách Web",
          productName: order.productName,
          reason: claimReason.trim(),
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        success?: boolean;
        message?: string;
      } | null;
      if (res.ok && json?.success) {
        showToast("Đã gửi yêu cầu bảo hành tới Admin!");
        setClaimingOrderCode(null);
        setClaimReason("");
      } else {
        showToast(json?.message || "Không thể gửi yêu cầu bảo hành");
      }
    } catch {
      showToast("Lỗi kết nối khi gửi yêu cầu bảo hành");
    } finally {
      setIsSubmittingClaim(false);
    }
  };

  const renderOrderCard = (item: LocalOrderHistoryItem) => {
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
      item.remainingDisplay || (hasWarranty ? `${remDays} / ${totalDays} ngày` : "Không bảo hành");
    const canClaimWarranty =
      hasWarranty && (item.warrantyStatus ? item.warrantyStatus === "ACTIVE" : pct > 0);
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
          <strong style={{ fontSize: 15 }}>#{item.orderCode}</strong>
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

        <div style={{ fontSize: 15, fontWeight: 700 }}>
          {item.quantity}x {item.productName}
        </div>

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
                fontSize: 12.5,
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
                {item.warrantyStatus === "CLAIMED" ? "Đã bảo hành" : `Còn ${remainingDisplay}`}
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
                fontSize: 12,
                color: "var(--text-secondary)",
                flexWrap: "wrap",
                gap: 8,
              }}
            >
              <span>
                Giá trị bảo vệ:{" "}
                <strong>{formatVnd(item.warrantyRefundValue ?? item.totalAmount)}</strong>
              </span>
              {canClaimWarranty && (
                <button
                  className="btn-secondary"
                  style={{ height: 30, padding: "0 12px", fontSize: 12 }}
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
                  placeholder="Mô tả lỗi bạn đang gặp..."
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
                  {isSubmittingClaim ? "Đang gửi..." : "Gửi yêu cầu bảo hành"}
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

        <AccountCredentialsBox
          deliveredText={item.deliveredText}
          customerEmail={item.customerEmail}
          paymentStatus={item.paymentStatus}
          onCopy={(text, label) => copyText(text, label)}
        />

        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            fontSize: 13.5,
            color: "var(--text-secondary)",
          }}
        >
          <span>{item.createdAt}</span>
          <strong style={{ color: "var(--green-neon)" }}>{formatVnd(item.totalAmount)}</strong>
        </div>
      </div>
    );
  };

  const supportUsername = (
    process.env.NEXT_PUBLIC_SUPPORT_TELEGRAM_USERNAME || "hieuhv203"
  ).replace(/^@/, "");
  const supportZaloPhone = (
    process.env.NEXT_PUBLIC_SUPPORT_ZALO_PHONE || "0966628527"
  ).replace(/\D/g, "");
  const supportZaloUrl = `https://zalo.me/${supportZaloPhone}`;

  return (
    <div className="web-shell">
      {toast && <div className="toast">{toast}</div>}

      {/* Sticky Top Navbar */}
      <header className="web-navbar">
        <div className="web-container web-navbar-inner">
          <button
            type="button"
            className="web-brand"
            onClick={() => {
              setActiveTab("shop");
              setSelectedCategory("ALL");
            }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/logo-aikinhbac.webp"
              alt="AI Kinh Bắc Store"
              width={38}
              height={38}
              style={{ borderRadius: 10, objectFit: "cover", border: "1px solid var(--border-strong)" }}
            />
            <div style={{ textAlign: "left" }}>
              <div style={{ fontWeight: 800, fontSize: 15, letterSpacing: "-0.02em" }}>
                AI Kinh Bắc Store
              </div>
              <div style={{ fontSize: 11, color: "var(--green-bright)" }}>
                Giao tự động 24/7 • VietQR
              </div>
            </div>
          </button>

          <nav className="web-nav-tabs">
            <button
              type="button"
              className={`cat-pill ${activeTab === "shop" ? "active" : ""}`}
              onClick={() => setActiveTab("shop")}
            >
              <Store size={14} style={{ marginRight: 5, verticalAlign: "-2px" }} />
              Cửa hàng
            </button>
            <button
              type="button"
              className={`cat-pill ${activeTab === "orders" ? "active" : ""}`}
              onClick={() => setActiveTab("orders")}
            >
              <ClipboardList size={14} style={{ marginRight: 5, verticalAlign: "-2px" }} />
              Đơn hàng {displayedOrders.length > 0 ? `(${displayedOrders.length})` : ""}
            </button>
            <button
              type="button"
              className={`cat-pill ${activeTab === "lookup" ? "active" : ""}`}
              onClick={() => setActiveTab("lookup")}
            >
              <Search size={14} style={{ marginRight: 5, verticalAlign: "-2px" }} />
              Tra cứu đơn
            </button>
            <button
              type="button"
              className={`cat-pill ${activeTab === "wallet" ? "active" : ""}`}
              onClick={() => setActiveTab("wallet")}
            >
              <Gift size={14} style={{ marginRight: 5, verticalAlign: "-2px" }} />
              Ví &amp; Giới thiệu
            </button>
          </nav>

          <div className="web-auth-actions">
            {webUser ? (
              <>
                <span
                  className="status-chip"
                  style={{
                    height: 36,
                    padding: "0 14px",
                    fontSize: 13,
                    borderRadius: 999,
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 6,
                  }}
                >
                  <User size={14} /> {webUser.fullName}
                </span>
                <button
                  type="button"
                  className="btn-secondary"
                  style={{
                    height: 36,
                    padding: "0 14px",
                    fontSize: 13,
                    borderRadius: 999,
                  }}
                  onClick={handleLogout}
                >
                  <LogOut size={14} /> Đăng xuất
                </button>
              </>
            ) : (
              <>
                <Link
                  href="/login"
                  className="btn-secondary"
                  style={{ height: 36, padding: "0 14px", fontSize: 13, textDecoration: "none" }}
                >
                  <LogIn size={14} /> Đăng nhập
                </Link>
                <Link
                  href="/register"
                  className="btn-primary"
                  style={{ width: "auto", height: 36, padding: "0 14px", fontSize: 13, textDecoration: "none" }}
                >
                  <UserPlus size={14} /> Đăng ký
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="web-container web-main">
        {activeTab === "shop" && (
          <>
            {/* Hero Banner */}
            <section className="web-hero">
              <div className="web-hero-copy">
                <span className="status-chip" style={{ width: "fit-content" }}>
                  <Sparkles size={13} /> Hệ thống bán tài khoản AI tự động 24/7
                </span>
                <h1 className="web-hero-title">
                  Mua Tài Khoản AI &amp; Công Nghệ Bản Quyền{" "}
                  <span style={{ color: "var(--green-neon)" }}>Giao Ngay 3 Giây</span>
                </h1>
                <p className="web-hero-sub">
                  ChatGPT, Gemini, Claude, Grok, CapCut, Canva, Spotify, YouTube, ElevenLabs… Thanh
                  toán quét mã VietQR tự động, nhận tài khoản trực tiếp ngay trên Web — không cần
                  cài Telegram.
                </p>

                <div className="web-search-row">
                  <div style={{ position: "relative", flex: 1 }}>
                    <Search
                      size={16}
                      style={{
                        position: "absolute",
                        left: 14,
                        top: "50%",
                        transform: "translateY(-50%)",
                        color: "var(--text-muted)",
                      }}
                    />
                    <input
                      type="text"
                      className="search-input"
                      style={{ paddingLeft: 40, height: 46 }}
                      placeholder="Tìm ChatGPT, Gemini, Claude, CapCut, Canva, Spotify..."
                      value={searchQuery}
                      onChange={(e) => {
                        setSearchQuery(e.target.value);
                        setProductPage(1);
                      }}
                    />
                  </div>
                </div>
              </div>

              <div className="web-hero-highlights">
                <div className="hero-stat-box">
                  <div style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 700 }}>
                    <Zap size={16} color="#00e676" /> Thanh toán VietQR 24/7
                  </div>
                  <p style={{ fontSize: 12.5, color: "var(--text-secondary)", marginTop: 4 }}>
                    Quét mã QR ngân hàng, hệ thống tự xác nhận và trả tài khoản tức thì.
                  </p>
                </div>
                <div className="hero-stat-box">
                  <div style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 700 }}>
                    <ShieldCheck size={16} color="#00e676" /> Bảo hành điện tử rõ ràng
                  </div>
                  <p style={{ fontSize: 12.5, color: "var(--text-secondary)", marginTop: 4 }}>
                    Theo dõi thời hạn bảo hành theo từng giờ/ngày và gửi yêu cầu hỗ trợ 1 chạm.
                  </p>
                </div>
                {recentOrders.length > 0 && (
                  <div className="hero-stat-box" style={{ borderColor: "var(--border-strong)" }}>
                    <div style={{ fontSize: 11.5, color: "var(--green-bright)", fontWeight: 700 }}>
                      🔥 Giao dịch vừa hoàn tất
                    </div>
                    <div style={{ fontSize: 12.5, marginTop: 4 }}>
                      <strong>{recentOrders[tickerIdx]?.buyer}</strong> vừa mua{" "}
                      <strong style={{ color: "var(--green-neon)" }}>
                        {recentOrders[tickerIdx]?.productName}
                      </strong>{" "}
                      <span style={{ color: "var(--text-muted)" }}>
                        ({recentOrders[tickerIdx]?.time})
                      </span>
                    </div>
                  </div>
                )}
              </div>
            </section>

            {/* Category Filter Strip (1 clean row + "Xem thêm" toggle) */}
            <section style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              {(() => {
                const TOP_LIMIT = 6;
                const primaryCats = categoryList.slice(0, TOP_LIMIT);
                const extraCats = categoryList.slice(TOP_LIMIT);
                const isSelectedInExtra = extraCats.some((c) => c.name === selectedCategory);
                const visibleCats = showAllCategories ? categoryList : primaryCats;

                return (
                  <div className="web-category-bar no-scrollbar">
                    <button
                      type="button"
                      className={`cat-pill ${selectedCategory === "ALL" ? "active" : ""}`}
                      onClick={() => {
                        setSelectedCategory("ALL");
                        setProductPage(1);
                      }}
                    >
                      Tất cả ({products.length})
                    </button>

                    {visibleCats.map((c) => (
                      <button
                        key={c.name}
                        type="button"
                        className={`cat-pill ${selectedCategory === c.name ? "active" : ""}`}
                        onClick={() => {
                          setSelectedCategory(c.name);
                          setProductPage(1);
                        }}
                      >
                        {c.name} ({c.count})
                      </button>
                    ))}

                    {!showAllCategories && isSelectedInExtra && (
                      <button type="button" className="cat-pill active">
                        {selectedCategory} (
                        {extraCats.find((c) => c.name === selectedCategory)?.count ?? 0})
                      </button>
                    )}

                    {extraCats.length > 0 && (
                      <button
                        type="button"
                        className="cat-pill"
                        style={{
                          borderStyle: "dashed",
                          color: "var(--green-bright)",
                        }}
                        onClick={() => setShowAllCategories((v) => !v)}
                      >
                        {showAllCategories ? "Thu gọn ▴" : `Xem thêm (+${extraCats.length}) ▾`}
                      </button>
                    )}
                  </div>
                );
              })()}

              {/* Product Grid */}
              {pagedProducts.length === 0 ? (
                <div className="panel-card" style={{ textAlign: "center", padding: 48 }}>
                  <p style={{ color: "var(--text-secondary)" }}>
                    Không tìm thấy sản phẩm phù hợp với từ khóa của bạn.
                  </p>
                </div>
              ) : (
                <div className="web-product-grid">
                  {pagedProducts.map((product) => {
                    const warranty = formatWarrantyBadge(product.warrantyPolicy, product.name);
                    const inStock = product.available == null || product.available > 0;
                    return (
                      <article
                        key={product.id}
                        className="product-card web-product-card"
                        onClick={() => openProductModal(product)}
                        style={{ cursor: "pointer" }}
                      >
                        <div
                          className="product-visual"
                          style={{
                            background:
                              "radial-gradient(circle at 50% 45%, rgba(34, 197, 94, 0.14), transparent 72%), linear-gradient(135deg, #0d2b1b 0%, #07110c 100%)",
                            padding: 18,
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            height: 120,
                          }}
                        >
                          {product.imageUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={product.imageUrl}
                              alt={product.name}
                              style={{
                                maxHeight: 84,
                                maxWidth: "100%",
                                objectFit: "contain",
                                borderRadius: 10,
                              }}
                            />
                          ) : (
                            <ProductIcon
                              iconKey={inferProductIconKey(product.name, product.category)}
                              size={48}
                            />
                          )}
                        </div>

                        <div
                          style={{
                            padding: 14,
                            display: "flex",
                            flexDirection: "column",
                            gap: 8,
                            flex: 1,
                          }}
                        >
                          <div
                            style={{
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "space-between",
                              gap: 6,
                              flexWrap: "wrap",
                            }}
                          >
                            <span style={{ fontSize: 11, color: "var(--green-bright)", fontWeight: 700 }}>
                              {product.category || "Sản phẩm"}
                            </span>
                            {warranty && (
                              <span
                                className={`status-chip ${
                                  warranty === "Không bảo hành" ? "tone-neutral" : ""
                                }`}
                                style={{ fontSize: 10, padding: "2px 7px" }}
                              >
                                {warranty}
                              </span>
                            )}
                          </div>

                          <h3
                            style={{
                              fontSize: 14,
                              fontWeight: 700,
                              lineHeight: 1.35,
                              display: "-webkit-box",
                              WebkitLineClamp: 2,
                              WebkitBoxOrient: "vertical",
                              overflow: "hidden",
                              minHeight: 38,
                            }}
                          >
                            {product.name}
                          </h3>

                          <div
                            style={{
                              marginTop: "auto",
                              paddingTop: 8,
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "space-between",
                              gap: 8,
                            }}
                          >
                            <div>
                              <div style={{ fontSize: 16, fontWeight: 800, color: "var(--green-neon)" }}>
                                {formatVnd(product.price)}
                              </div>
                              <div
                                style={{
                                  fontSize: 11,
                                  color: inStock ? "var(--text-muted)" : "#f87171",
                                }}
                              >
                                {inStock
                                  ? product.available != null
                                    ? `Còn ${product.available} suất`
                                    : "Sẵn hàng"
                                  : "Tạm hết hàng"}
                              </div>
                            </div>
                            <button
                              type="button"
                              className="btn-primary"
                              style={{ width: "auto", height: 34, padding: "0 12px", fontSize: 12.5 }}
                              disabled={!inStock}
                              onClick={(e) => {
                                e.stopPropagation();
                                openProductModal(product);
                              }}
                            >
                              <ShoppingBag size={13} /> {inStock ? "Mua" : "Hết"}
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
                pageSize={WEB_PRODUCTS_PAGE_SIZE}
                totalItems={filteredProducts.length}
                unitLabel="sản phẩm"
                onPageChange={(p) => {
                  setProductPage(p);
                  window.scrollTo({ top: 0, behavior: "smooth" });
                }}
              />
            </section>
          </>
        )}

        {/* TAB: MY ORDERS */}
        {activeTab === "orders" && (
          <section style={{ display: "flex", flexDirection: "column", gap: 14, maxWidth: 820, margin: "0 auto", width: "100%" }}>
            <div className="panel-card" style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
              <div>
                <h2 style={{ fontSize: 18, fontWeight: 800 }}>
                  {webUser ? `Đơn hàng của ${webUser.fullName}` : "Đơn hàng gần đây trên trình duyệt"}
                </h2>
                <p style={{ fontSize: 13, color: "var(--text-secondary)", marginTop: 2 }}>
                  {webUser
                    ? `Đang đồng bộ tự động theo tài khoản ${webUser.email}`
                    : "Đăng nhập để đồng bộ lịch sử đơn hàng trên mọi thiết bị, hoặc dùng tab Tra cứu đơn."}
                </p>
              </div>
              {!webUser && (
                <Link
                  href="/login"
                  className="btn-primary"
                  style={{ width: "auto", height: 38, padding: "0 16px", fontSize: 13, textDecoration: "none" }}
                >
                  <LogIn size={14} /> Đăng nhập ngay
                </Link>
              )}
            </div>

            {pagedOrders.length === 0 ? (
              <div className="panel-card" style={{ textAlign: "center", padding: 40, gap: 12 }}>
                <PackageCheck size={36} color="var(--text-muted)" style={{ margin: "0 auto" }} />
                <p style={{ color: "var(--text-secondary)", fontSize: 14 }}>
                  Bạn chưa có đơn hàng nào ở đây.
                </p>
                <div style={{ display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap" }}>
                  <button
                    type="button"
                    className="btn-primary"
                    style={{ width: "auto", height: 38, padding: "0 18px", fontSize: 13 }}
                    onClick={() => setActiveTab("shop")}
                  >
                    Khám phá sản phẩm
                  </button>
                  <button
                    type="button"
                    className="btn-secondary"
                    style={{ height: 38, padding: "0 16px", fontSize: 13 }}
                    onClick={() => setActiveTab("lookup")}
                  >
                    Tra cứu đơn đã mua
                  </button>
                </div>
              </div>
            ) : (
              <>
                {pagedOrders.map(renderOrderCard)}
                <Pagination
                  page={safeOrderPage}
                  pageSize={WEB_ORDERS_PAGE_SIZE}
                  totalItems={displayedOrders.length}
                  unitLabel="đơn hàng"
                  onPageChange={(p) => {
                    setOrderPage(p);
                    window.scrollTo({ top: 0, behavior: "smooth" });
                  }}
                />
              </>
            )}
          </section>
        )}

        {/* TAB: GUEST ORDER LOOKUP */}
        {activeTab === "lookup" && (
          <section style={{ display: "flex", flexDirection: "column", gap: 16, maxWidth: 720, margin: "0 auto", width: "100%" }}>
            <form onSubmit={handleGuestLookup} className="panel-card" style={{ gap: 14 }}>
              <div>
                <h2 style={{ fontSize: 18, fontWeight: 800 }}>Tra cứu đơn hàng &amp; lấy lại tài khoản</h2>
                <p style={{ fontSize: 13, color: "var(--text-secondary)", marginTop: 4 }}>
                  Nhập đúng <strong>Mã đơn hàng</strong> (vd: <code>AI_KinhBAC_12345678</code> hoặc{" "}
                  <code>AIKB12345678</code>) và <strong>Email</strong> bạn đã nhập lúc mua để xem
                  lại thông tin tài khoản và thẻ bảo hành.
                </p>
              </div>

              <div className="web-form-grid">
                <div className="field">
                  <label>Mã đơn hàng *</label>
                  <input
                    type="text"
                    placeholder="VD: AIKB34628146 hoặc AI_KinhBAC_34628146"
                    value={lookupCode}
                    onChange={(e) => setLookupCode(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label>Email mua hàng *</label>
                  <input
                    type="email"
                    placeholder="ban@email.com"
                    value={lookupEmail}
                    onChange={(e) => setLookupEmail(e.target.value)}
                  />
                </div>
              </div>

              {lookupError && (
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
                  <AlertCircle size={15} /> {lookupError}
                </div>
              )}

              <button
                type="submit"
                className="btn-primary"
                disabled={isLookingUp}
                style={{ maxWidth: 240 }}
              >
                <Search size={15} /> {isLookingUp ? "Đang tra cứu..." : "Tra cứu đơn hàng"}
              </button>
            </form>

            {lookupOrders && lookupOrders.length > 0 && (
              <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                {lookupOrders.map(renderOrderCard)}
              </div>
            )}
          </section>
        )}

        {/* TAB: WEB WALLET & REFERRAL */}
        {activeTab === "wallet" && (
          <section
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 16,
              maxWidth: 820,
              margin: "0 auto",
              width: "100%",
            }}
          >
            {!webUser ? (
              <div className="panel-card" style={{ textAlign: "center", padding: 36, gap: 14 }}>
                <Gift size={42} color="#00e676" style={{ margin: "0 auto" }} />
                <h2 style={{ fontSize: 20, fontWeight: 800 }}>
                  Mời bạn bè — Nhận ngay 5.000₫ / lượt
                </h2>
                <p style={{ fontSize: 13.5, color: "var(--text-secondary)", maxWidth: 520, margin: "0 auto", lineHeight: 1.55 }}>
                  Đăng nhập hoặc tạo tài khoản miễn phí để nhận <strong>Link giới thiệu riêng</strong>.
                  Khi bạn bè đăng ký qua link của bạn và mua đơn đầu tiên từ{" "}
                  <strong>50.000₫</strong>, bạn nhận ngay <strong>+5.000₫</strong> vào Ví Điểm
                  Thưởng — đủ 50.000₫ rút trực tiếp về ngân hàng!
                </p>
                <div style={{ display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap", marginTop: 4 }}>
                  <Link
                    href="/register"
                    className="btn-primary"
                    style={{ width: "auto", height: 42, padding: "0 20px", textDecoration: "none" }}
                  >
                    <UserPlus size={15} /> Đăng ký nhận link giới thiệu
                  </Link>
                  <Link
                    href="/login"
                    className="btn-secondary"
                    style={{ height: 42, padding: "0 18px", textDecoration: "none" }}
                  >
                    <LogIn size={15} /> Đăng nhập
                  </Link>
                </div>
              </div>
            ) : (
              <>
                {/* Referral Card */}
                <div
                  className="panel-card"
                  style={{
                    background: "linear-gradient(135deg, #0b2015 0%, #07100b 100%)",
                    borderColor: "var(--border-strong)",
                    gap: 14,
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <h2 style={{ fontSize: 17, fontWeight: 800, display: "inline-flex", alignItems: "center", gap: 8 }}>
                      <Gift size={18} color="#00e676" /> Mời bạn bè — Nhận ngay 5.000₫
                    </h2>
                    <span className="status-chip">REFERRAL</span>
                  </div>
                  <p style={{ fontSize: 13, color: "var(--text-secondary)", lineHeight: 1.5 }}>
                    Chia sẻ link giới thiệu của bạn. Khi bạn bè đăng ký qua link và mua đơn đầu tiên
                    từ <strong>50.000₫</strong> thành công, bạn nhận ngay{" "}
                    <strong style={{ color: "var(--green-neon)" }}>+5.000₫</strong> vào Ví Điểm
                    Thưởng!
                  </p>

                  <div className="stat-pair-grid">
                    <div className="hero-stat-box">
                      <div style={{ fontSize: 22, fontWeight: 900, color: "var(--green-neon)" }}>
                        {wallet?.referralCount ?? 0}
                      </div>
                      <div style={{ fontSize: 12, color: "var(--text-secondary)", marginTop: 2 }}>
                        Bạn bè đã mời thành công
                      </div>
                    </div>
                    <div className="hero-stat-box">
                      <div style={{ fontSize: 22, fontWeight: 900, color: "var(--green-neon)" }}>
                        {formatVnd(wallet?.rewardBalance ?? 0)}
                      </div>
                      <div style={{ fontSize: 12, color: "var(--text-secondary)", marginTop: 2 }}>
                        Số dư Ví Điểm Thưởng
                      </div>
                    </div>
                  </div>

                  {wallet?.referralLink && (
                    <div className="input-action-row">
                      <input
                        type="text"
                        readOnly
                        value={wallet.referralLink}
                        className="search-input"
                        style={{ fontSize: 12.5, height: 42 }}
                      />
                      <button
                        type="button"
                        className="btn-primary"
                        style={{ width: "auto", height: 42, padding: "0 16px", fontSize: 13, whiteSpace: "nowrap" }}
                        onClick={() => copyText(wallet.referralLink || "", "Đã sao chép link giới thiệu!")}
                      >
                        <Copy size={14} /> Sao chép link
                      </button>
                    </div>
                  )}
                </div>

                {/* Bank QR & Withdraw Card */}
                <div className="panel-card" style={{ gap: 14 }}>
                  <h3 style={{ fontSize: 16, fontWeight: 800, display: "inline-flex", alignItems: "center", gap: 8 }}>
                    <Wallet size={17} color="#00e676" /> Rút tiền về ngân hàng (tối thiểu{" "}
                    {formatVnd(wallet?.minWithdraw ?? 50_000)})
                  </h3>

                  <div className="web-form-grid" style={{ alignItems: "stretch", gap: 16 }}>
                    {/* Left: Upload Bank QR */}
                    <div
                      className="hero-stat-box"
                      style={{
                        display: "flex",
                        flexDirection: "column",
                        gap: 12,
                        padding: 16,
                        height: "100%",
                      }}
                    >
                      <div style={{ fontSize: 13.5, fontWeight: 700 }}>
                        1. Mã QR ngân hàng nhận tiền
                      </div>
                      {wallet?.qrImageUrl ? (
                        <div
                          style={{
                            background: "#ffffff",
                            padding: 10,
                            borderRadius: 12,
                            width: "fit-content",
                            border: "2px solid var(--border-strong)",
                          }}
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={wallet.qrImageUrl}
                            alt="Mã QR nhận tiền của bạn"
                            style={{ width: 150, height: 150, objectFit: "contain", display: "block" }}
                          />
                        </div>
                      ) : (
                        <div
                          style={{
                            padding: "12px 14px",
                            borderRadius: 10,
                            border: "1px dashed var(--border-strong)",
                            fontSize: 12.5,
                            lineHeight: 1.5,
                            color: "var(--text-secondary)",
                          }}
                        >
                          Chưa có mã QR nhận tiền. Vui lòng tải ảnh QR ngân hàng của bạn lên trước
                          khi rút.
                        </div>
                      )}

                      <label
                        className="btn-secondary"
                        style={{
                          height: 40,
                          padding: "0 14px",
                          fontSize: 12.5,
                          width: "fit-content",
                          cursor: isUploadingQr ? "wait" : "pointer",
                        }}
                      >
                        <Upload size={14} />{" "}
                        {isUploadingQr
                          ? "Đang tải ảnh QR..."
                          : wallet?.qrImageUrl
                            ? "Đổi ảnh mã QR"
                            : "Tải ảnh mã QR lên"}
                        <input
                          type="file"
                          accept="image/*"
                          disabled={isUploadingQr}
                          style={{ display: "none" }}
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) handleUploadBankQr(f);
                            e.target.value = "";
                          }}
                        />
                      </label>

                      <div className="field" style={{ marginTop: "auto" }}>
                        <label>Ghi chú ngân hàng (VD: MB Bank - 0966... - Tên chủ TK)</label>
                        <div className="input-action-row" style={{ alignItems: "center" }}>
                          <input
                            type="text"
                            style={{ height: 44 }}
                            placeholder="Ngân hàng - STK - Chủ tài khoản"
                            value={bankNoteInput}
                            onChange={(e) => setBankNoteInput(e.target.value)}
                          />
                          <button
                            type="button"
                            className="btn-secondary"
                            style={{
                              height: 44,
                              padding: "0 14px",
                              fontSize: 12.5,
                              whiteSpace: "nowrap",
                            }}
                            disabled={isUploadingQr}
                            onClick={() => handleUploadBankQr(null)}
                          >
                            Lưu ghi chú
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Right: Withdraw Form */}
                    <form
                      onSubmit={handleRequestWithdraw}
                      className="hero-stat-box"
                      style={{
                        display: "flex",
                        flexDirection: "column",
                        gap: 12,
                        padding: 16,
                        height: "100%",
                      }}
                    >
                      <div style={{ fontSize: 13.5, fontWeight: 700 }}>2. Gửi lệnh rút tiền</div>
                      <div className="field">
                        <label>Số tiền muốn rút (VNĐ)</label>
                        <input
                          type="number"
                          style={{ height: 44 }}
                          min={wallet?.minWithdraw ?? 50_000}
                          step={1000}
                          placeholder={`Tối thiểu ${(wallet?.minWithdraw ?? 50_000).toLocaleString("vi-VN")}`}
                          value={withdrawAmount}
                          onChange={(e) => setWithdrawAmount(e.target.value)}
                        />
                      </div>

                      {(wallet?.rewardBalance ?? 0) < (wallet?.minWithdraw ?? 50_000) && (
                        <p style={{ fontSize: 12.5, color: "var(--text-muted)", lineHeight: 1.5 }}>
                          Bạn cần tối thiểu {formatVnd(wallet?.minWithdraw ?? 50_000)} trong ví để
                          tạo lệnh rút tiền.
                        </p>
                      )}

                      <button
                        type="submit"
                        className="btn-primary"
                        style={{ height: 44, marginTop: "auto" }}
                        disabled={
                          isWithdrawing ||
                          !wallet?.qrImageUrl ||
                          (wallet?.rewardBalance ?? 0) < (wallet?.minWithdraw ?? 50_000)
                        }
                      >
                        <Wallet size={15} />{" "}
                        {isWithdrawing ? "Đang gửi yêu cầu..." : "Gửi yêu cầu rút tiền"}
                      </button>
                    </form>
                  </div>
                </div>

                {/* Withdrawal History */}
                <div className="panel-card" style={{ gap: 12 }}>
                  <h3 style={{ fontSize: 15, fontWeight: 800 }}>
                    Lịch sử rút tiền ({wallet?.withdrawals?.length ?? 0})
                  </h3>
                  {!wallet?.withdrawals || wallet.withdrawals.length === 0 ? (
                    <p style={{ fontSize: 13, color: "var(--text-secondary)" }}>
                      Bạn chưa có yêu cầu rút tiền nào.
                    </p>
                  ) : (
                    <>
                      {wallet.withdrawals
                        .slice((withdrawPage - 1) * 5, withdrawPage * 5)
                        .map((w) => (
                          <div
                            key={w.id}
                            style={{
                              padding: "10px 12px",
                              borderRadius: 10,
                              background: "var(--bg-base)",
                              border: "1px solid var(--border-subtle)",
                              display: "flex",
                              justifyContent: "space-between",
                              alignItems: "center",
                              flexWrap: "wrap",
                              gap: 8,
                            }}
                          >
                            <div>
                              <strong style={{ fontSize: 13.5 }}>
                                #{w.requestCode} — {formatVnd(w.amount)}
                              </strong>
                              <div style={{ fontSize: 11.5, color: "var(--text-muted)", marginTop: 2 }}>
                                {w.createdAt}
                                {w.adminNote ? ` • Ghi chú: ${w.adminNote}` : ""}
                              </div>
                            </div>
                            <span
                              className={`status-chip ${
                                w.status === "APPROVED"
                                  ? "tone-success"
                                  : w.status === "REJECTED"
                                    ? "tone-danger"
                                    : "tone-warning"
                              }`}
                            >
                              {w.status === "APPROVED"
                                ? "Đã chuyển khoản"
                                : w.status === "REJECTED"
                                  ? "Từ chối (Đã hoàn ví)"
                                  : "Đang chờ duyệt"}
                            </span>
                          </div>
                        ))}
                      <Pagination
                        page={withdrawPage}
                        pageSize={5}
                        totalItems={wallet.withdrawals.length}
                        unitLabel="lệnh rút"
                        onPageChange={setWithdrawPage}
                      />
                    </>
                  )}
                </div>
              </>
            )}
          </section>
        )}
      </main>

      {/* Footer */}
      <footer className="web-footer">
        <div className="web-container web-footer-inner">
          <div>
            <strong style={{ fontSize: 15 }}>AI Kinh Bắc Store</strong>
            <p style={{ fontSize: 12.5, color: "var(--text-secondary)", marginTop: 4 }}>
              Hệ thống cung cấp tài khoản AI &amp; phần mềm bản quyền tự động 24/7. Thanh toán
              VietQR an toàn — giao hàng tức thì.
            </p>
          </div>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
            <a
              href={supportZaloUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-secondary"
              style={{
                height: 36,
                padding: "0 14px",
                fontSize: 12.5,
                textDecoration: "none",
                borderColor: "rgba(0, 104, 255, 0.55)",
                color: "#60a5fa",
              }}
            >
              <MessageCircle size={14} /> Liên hệ Zalo ({supportZaloPhone})
            </a>
            <a
              href={`https://t.me/${supportUsername}`}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-secondary"
              style={{ height: 36, padding: "0 14px", fontSize: 12.5, textDecoration: "none" }}
            >
              <Send size={14} /> Telegram hỗ trợ
            </a>
          </div>
        </div>
      </footer>

      {/* Floating Zalo Support Button */}
      <a
        href={supportZaloUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="web-zalo-fab"
        aria-label="Liên hệ hỗ trợ qua Zalo"
        title={`Hỗ trợ qua Zalo (${supportZaloPhone})`}
      >
        <span className="web-zalo-badge">Zalo</span>
        <span className="web-zalo-label">Hỗ trợ Zalo</span>
      </a>

      {/* Product Detail & SePay VietQR Modal (Centered) */}
      {selectedProduct && (
        <div className="web-modal-backdrop" onClick={() => setSelectedProduct(null)}>
          <div className="sheet web-modal" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-header">
              <strong style={{ fontSize: 15 }}>
                {orderResult
                  ? "Kết quả đơn hàng"
                  : paymentSession
                    ? "Quét mã VietQR để thanh toán"
                    : selectedProduct.category || "Chi tiết sản phẩm"}
              </strong>
              <button
                type="button"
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
                        Thanh toán &amp; giao hàng thành công!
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
                          onCopy={(text, label) => copyText(text, label)}
                        />
                      </div>
                    </>
                  ) : (
                    <>
                      <AlertCircle size={48} color="#f59e0b" style={{ margin: "0 auto" }} />
                      <h3 style={{ fontSize: 18, fontWeight: 800 }}>
                        Đã nhận thanh toán — Đơn hàng đang được xử lý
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
                        {orderResult.message ||
                          "Hệ thống đã ghi nhận thanh toán và đang xử lý giao hàng trong mục Đơn hàng."}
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
                      style={{ height: 36, padding: "0 16px", fontSize: 13, borderRadius: 999 }}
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
                        type="button"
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
                          type="button"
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
                    <h3 style={{ fontSize: 18, fontWeight: 800, lineHeight: 1.3 }}>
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
                      {formatWarrantyBadge(selectedProduct.warrantyPolicy, selectedProduct.name) && (
                        <span
                          className={`status-chip ${
                            formatWarrantyBadge(
                              selectedProduct.warrantyPolicy,
                              selectedProduct.name
                            ) === "Không bảo hành"
                              ? "tone-neutral"
                              : ""
                          }`}
                        >
                          <ShieldCheck size={12} />{" "}
                          {formatWarrantyBadge(
                            selectedProduct.warrantyPolicy,
                            selectedProduct.name
                          )}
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
                      justifyContent: "space-between",
                      alignItems: "center",
                    }}
                  >
                    <span style={{ fontSize: 13.5, fontWeight: 700 }}>Số lượng</span>
                    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                      <button
                        type="button"
                        className="icon-btn"
                        style={{ width: 34, height: 34 }}
                        onClick={() => setOrderQty((q) => Math.max(1, q - 1))}
                      >
                        <Minus size={15} />
                      </button>
                      <strong style={{ minWidth: 24, textAlign: "center", fontSize: 15 }}>
                        {orderQty}
                      </strong>
                      <button
                        type="button"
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

                  {/* Buyer identity: Logged-in account OR Fast Guest Email */}
                  {webUser ? (
                    <div
                      style={{
                        background: "rgba(0, 230, 118, 0.08)",
                        border: "1px solid var(--border-strong)",
                        borderRadius: 10,
                        padding: "9px 12px",
                        fontSize: 12.5,
                        display: "flex",
                        alignItems: "center",
                        gap: 8,
                      }}
                    >
                      <Mail size={14} color="var(--green-bright)" />
                      <span>
                        Đơn hàng sẽ lưu vào tài khoản: <strong>{webUser.email}</strong>
                      </span>
                    </div>
                  ) : (
                    <div className="field">
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                        <label>Email của bạn * (để tra cứu lại đơn hàng)</label>
                        <Link
                          href="/login"
                          style={{ fontSize: 11.5, color: "var(--green-bright)", fontWeight: 700, textDecoration: "none" }}
                        >
                          Đăng nhập
                        </Link>
                      </div>
                      <input
                        type="email"
                        placeholder="ban@email.com (mua nhanh không cần đăng ký)"
                        value={guestBuyerEmail}
                        onChange={(e) => setGuestBuyerEmail(e.target.value)}
                      />
                    </div>
                  )}

                  {(selectedProduct.requiresCustomerEmail ||
                    selectedProduct.isUpgradeAccount ||
                    selectedProduct.deliveryMode === "add_mail") && (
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
                  type="button"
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
                  type="button"
                  className="btn-primary"
                  disabled={isCheckingPayment}
                  onClick={() => checkPaymentNow(paymentSession, selectedProduct, orderQty)}
                >
                  {isCheckingPayment ? "Đang kiểm tra..." : "Tôi đã chuyển khoản"}
                </button>
              ) : (
                <button
                  type="button"
                  className="btn-primary"
                  disabled={isOrdering}
                  onClick={handleCreateQr}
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
