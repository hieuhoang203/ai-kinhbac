"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  BarChart3,
  Globe,
  RefreshCw,
  Send,
  ShoppingBag,
  Sparkles,
  TrendingUp,
  Trophy,
  Wallet,
} from "lucide-react";
import { formatVnd } from "@/lib/format";

type RangeKey = "7d" | "30d" | "90d" | "all";
type ChartMode = "bar" | "area";

interface AnalyticsData {
  range: RangeKey;
  kpi: {
    revenue: number;
    cost: number;
    profit: number;
    marginPercent: number;
    paidOrders: number;
    totalUnits: number;
    aov: number;
    todayRevenue: number;
    todayProfit: number;
    todayOrders: number;
    webOrders: number;
    webRevenue: number;
    teleOrders: number;
    teleRevenue: number;
    failedPaidOrders: number;
  };
  dailySeries: Array<{
    date: string;
    label: string;
    orders: number;
    revenue: number;
    cost: number;
    profit: number;
  }>;
  topProducts: Array<{
    productName: string;
    ordersCount: number;
    unitsSold: number;
    revenue: number;
    profit: number;
    marginPercent: number;
    sharePercent: number;
  }>;
  recentPaidOrders: Array<{
    id: number;
    orderCode: string;
    productName: string;
    quantity: number;
    totalAmount: number;
    profitAmount: number;
    buyer: string;
    channel: "TELEGRAM" | "WEB";
    paidAt: string;
  }>;
}

interface AdminAnalyticsDashboardProps {
  getAuthHeaders: () => HeadersInit;
  onUnauthorized?: () => void;
  onJumpToFailedOrders?: () => void;
}

function formatCompactVnd(value: number): string {
  if (value >= 1_000_000) {
    const m = value / 1_000_000;
    return `${m >= 10 ? Math.round(m) : m.toFixed(1).replace(/\.0$/, "")}tr`;
  }
  if (value >= 1_000) {
    return `${Math.round(value / 1_000)}k`;
  }
  return String(Math.round(value));
}

export function AdminAnalyticsDashboard({
  getAuthHeaders,
  onUnauthorized,
  onJumpToFailedOrders,
}: AdminAnalyticsDashboardProps) {
  const [range, setRange] = useState<RangeKey>("30d");
  const [chartMode, setChartMode] = useState<ChartMode>("bar");
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const loadAnalytics = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await fetch(`/api/admin/analytics?range=${range}`, {
        cache: "no-store",
        headers: getAuthHeaders(),
      });
      if (res.status === 401) {
        onUnauthorized?.();
        return;
      }
      const json = (await res.json().catch(() => null)) as
        | (AnalyticsData & { success?: boolean })
        | null;
      if (res.ok && json?.success) {
        setData(json);
      }
    } catch {
      // keep previous state on transient failure
    } finally {
      setIsLoading(false);
    }
  }, [range, getAuthHeaders, onUnauthorized]);

  useEffect(() => {
    loadAnalytics();
  }, [loadAnalytics]);

  // SVG chart geometry
  const chartLayout = useMemo(() => {
    const series = data?.dailySeries ?? [];
    const width = 760;
    const height = 248;
    const padL = 52;
    const padR = 16;
    const padT = 18;
    const padB = 30;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;

    const rawMax = Math.max(
      10_000,
      ...series.map((d) => Math.max(d.revenue, d.profit))
    );
    // Round max nicely to a clean step
    const mag = Math.pow(10, Math.floor(Math.log10(rawMax)));
    const niceMax = Math.ceil(rawMax / (mag / 2)) * (mag / 2);

    const yTicks = [0, 0.25, 0.5, 0.75, 1].map((ratio) => ({
      value: Math.round(niceMax * ratio),
      y: padT + plotH * (1 - ratio),
    }));

    const n = series.length;
    const slotW = n > 0 ? plotW / n : plotW;
    const points = series.map((d, idx) => {
      const cx = padL + slotW * idx + slotW / 2;
      const revY = padT + plotH * (1 - Math.min(1, d.revenue / niceMax));
      const profY = padT + plotH * (1 - Math.min(1, Math.max(0, d.profit) / niceMax));
      return { ...d, idx, cx, revY, profY };
    });

    const revLinePath =
      points.length > 0
        ? points.map((p, i) => `${i === 0 ? "M" : "L"}${p.cx.toFixed(1)},${p.revY.toFixed(1)}`).join(" ")
        : "";
    const profLinePath =
      points.length > 0
        ? points.map((p, i) => `${i === 0 ? "M" : "L"}${p.cx.toFixed(1)},${p.profY.toFixed(1)}`).join(" ")
        : "";

    const baselineY = padT + plotH;
    const revAreaPath =
      points.length > 0
        ? `${revLinePath} L${points[points.length - 1].cx.toFixed(1)},${baselineY} L${points[0].cx.toFixed(1)},${baselineY} Z`
        : "";

    const minLabelGapPx = 46;
    const minStepByWidth = Math.max(1, Math.ceil(minLabelGapPx / Math.max(1, slotW)));
    const labelStep = Math.max(
      minStepByWidth,
      n <= 10 ? 1 : n <= 20 ? 2 : n <= 35 ? 4 : Math.ceil(n / 10)
    );

    return {
      width,
      height,
      padL,
      padR,
      padT,
      padB,
      plotW,
      plotH,
      baselineY,
      slotW,
      yTicks,
      points,
      revLinePath,
      profLinePath,
      revAreaPath,
      labelStep,
    };
  }, [data]);

  const kpi = data?.kpi;
  const totalChannelOrders = (kpi?.teleOrders ?? 0) + (kpi?.webOrders ?? 0);
  const teleSharePct =
    totalChannelOrders > 0 ? Math.round(((kpi?.teleOrders ?? 0) / totalChannelOrders) * 100) : 50;
  const webSharePct = totalChannelOrders > 0 ? 100 - teleSharePct : 50;

  const activeHoverPoint =
    hoverIdx !== null && chartLayout.points[hoverIdx] ? chartLayout.points[hoverIdx] : null;

  return (
    <section style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {/* Dashboard Top Header & Range Switcher */}
      <div className="dash-header-bar">
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <BarChart3 size={19} color="#00e676" />
            <h2 style={{ fontSize: 18, fontWeight: 800, letterSpacing: "-0.02em" }}>
              Tổng quan Doanh thu &amp; Lợi nhuận
            </h2>
          </div>
          <p style={{ fontSize: 12.5, color: "var(--text-secondary)", marginTop: 3 }}>
            Số liệu thực tế theo múi giờ Việt Nam (UTC+7) — đồng bộ cả Telegram Mini App &amp; bản Web.
          </p>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <div className="dash-segmented">
            {(
              [
                { key: "7d", label: "7 ngày" },
                { key: "30d", label: "30 ngày" },
                { key: "90d", label: "90 ngày" },
                { key: "all", label: "Toàn bộ" },
              ] as const
            ).map((r) => (
              <button
                key={r.key}
                type="button"
                className={`dash-seg-btn ${range === r.key ? "active" : ""}`}
                onClick={() => {
                  setHoverIdx(null);
                  setRange(r.key);
                }}
              >
                {r.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            className="btn-secondary"
            style={{ height: 34, padding: "0 12px", fontSize: 12 }}
            disabled={isLoading}
            onClick={loadAnalytics}
          >
            <RefreshCw size={13} /> {isLoading ? "Đang tải..." : "Làm mới"}
          </button>
        </div>
      </div>

      {/* Urgent Alert if any PAID+FAILED orders need attention */}
      {(kpi?.failedPaidOrders ?? 0) > 0 && (
        <div
          className="panel-card"
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: 10,
            padding: "12px 16px",
            background: "rgba(245, 158, 11, 0.1)",
            borderColor: "rgba(245, 158, 11, 0.45)",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 13 }}>
            <AlertTriangle size={18} color="#fbbf24" style={{ flexShrink: 0 }} />
            <span>
              Có <strong style={{ color: "#fcd34d" }}>{kpi?.failedPaidOrders} đơn đã thanh toán</strong>{" "}
              đang bị lỗi nguồn chờ giao lại!
            </span>
          </div>
          {onJumpToFailedOrders && (
            <button
              type="button"
              className="btn-secondary"
              style={{
                height: 32,
                padding: "0 12px",
                fontSize: 12,
                borderColor: "rgba(245, 158, 11, 0.6)",
                color: "#fcd34d",
              }}
              onClick={onJumpToFailedOrders}
            >
              Xử lý ngay <ArrowUpRight size={13} />
            </button>
          )}
        </div>
      )}

      {/* Row 1: 4 Executive KPI Cards */}
      <div className="dash-kpi-grid">
        {/* KPI 1: Revenue */}
        <div className="dash-kpi-card accent-green">
          <div className="dash-kpi-top">
            <span className="dash-kpi-label">Tổng Doanh Thu</span>
            <span className="dash-kpi-icon green">
              <Wallet size={15} />
            </span>
          </div>
          <div className="dash-kpi-value" style={{ color: "var(--green-neon)" }}>
            {formatVnd(kpi?.revenue ?? 0)}
          </div>
          <div className="dash-kpi-sub">
            <span className="dash-pill-up">Hôm nay: {formatVnd(kpi?.todayRevenue ?? 0)}</span>
            <span style={{ color: "var(--text-muted)" }}>Vốn: {formatCompactVnd(kpi?.cost ?? 0)}₫</span>
          </div>
        </div>

        {/* KPI 2: Net Profit */}
        <div className="dash-kpi-card accent-emerald">
          <div className="dash-kpi-top">
            <span className="dash-kpi-label">Lợi Nhuận Thực</span>
            <span className="dash-kpi-icon emerald">
              <TrendingUp size={15} />
            </span>
          </div>
          <div className="dash-kpi-value" style={{ color: "#34d399" }}>
            +{formatVnd(kpi?.profit ?? 0)}
          </div>
          <div className="dash-kpi-sub">
            <span className="dash-pill-up">Biên lãi: {kpi?.marginPercent ?? 0}%</span>
            <span style={{ color: "var(--text-muted)" }}>
              Hôm nay: +{formatCompactVnd(kpi?.todayProfit ?? 0)}₫
            </span>
          </div>
        </div>

        {/* KPI 3: Paid Orders & AOV */}
        <div className="dash-kpi-card accent-blue">
          <div className="dash-kpi-top">
            <span className="dash-kpi-label">Đơn Thành Công</span>
            <span className="dash-kpi-icon blue">
              <ShoppingBag size={15} />
            </span>
          </div>
          <div className="dash-kpi-value">
            {kpi?.paidOrders ?? 0}{" "}
            <span style={{ fontSize: 13, fontWeight: 600, color: "var(--text-muted)" }}>
              đơn ({kpi?.totalUnits ?? 0} SP)
            </span>
          </div>
          <div className="dash-kpi-sub">
            <span style={{ color: "#60a5fa", fontWeight: 700 }}>
              Hôm nay: {kpi?.todayOrders ?? 0} đơn
            </span>
            <span style={{ color: "var(--text-muted)" }}>TB: {formatCompactVnd(kpi?.aov ?? 0)}₫/đơn</span>
          </div>
        </div>

        {/* KPI 4: Channel Split (Telegram vs Web) */}
        <div className="dash-kpi-card accent-purple">
          <div className="dash-kpi-top">
            <span className="dash-kpi-label">Kênh Bán Hàng</span>
            <span className="dash-kpi-icon purple">
              <Sparkles size={15} />
            </span>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12.5, marginTop: 4 }}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 5, fontWeight: 700 }}>
              <Send size={12} color="#38bdf8" /> Tele: {kpi?.teleOrders ?? 0}
            </span>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 5, fontWeight: 700 }}>
              <Globe size={12} color="#4ade80" /> Web: {kpi?.webOrders ?? 0}
            </span>
          </div>
          <div className="dash-channel-bar">
            <div style={{ width: `${teleSharePct}%`, background: "#38bdf8" }} />
            <div style={{ width: `${webSharePct}%`, background: "#00e676" }} />
          </div>
          <div className="dash-kpi-sub" style={{ fontSize: 11.5 }}>
            <span style={{ color: "#7dd3fc" }}>{formatCompactVnd(kpi?.teleRevenue ?? 0)}₫</span>
            <span style={{ color: "#86efac" }}>{formatCompactVnd(kpi?.webRevenue ?? 0)}₫</span>
          </div>
        </div>
      </div>

      {/* Row 2: Daily Revenue & Profit Interactive Chart */}
      <div className="panel-card dash-chart-card" style={{ gap: 14 }}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: 10,
          }}
        >
          <div style={{ minWidth: 0, flex: "1 1 320px" }}>
            <h3 style={{ fontSize: 15.5, fontWeight: 800 }}>Biểu đồ Doanh thu &amp; Lợi nhuận theo ngày</h3>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 14,
                marginTop: 6,
                fontSize: 12,
                minHeight: 28,
                flexWrap: "wrap",
              }}
            >
              <span style={{ display: "inline-flex", alignItems: "center", gap: 6, color: "var(--text-secondary)" }}>
                <span style={{ width: 10, height: 10, borderRadius: 3, background: "#00e676", display: "inline-block" }} />
                Doanh thu
              </span>
              <span style={{ display: "inline-flex", alignItems: "center", gap: 6, color: "var(--text-secondary)" }}>
                <span style={{ width: 10, height: 10, borderRadius: 3, background: "#38bdf8", display: "inline-block" }} />
                Lợi nhuận
              </span>
              <div
                style={{
                  height: 26,
                  display: "inline-flex",
                  alignItems: "center",
                  padding: activeHoverPoint ? "0 10px" : "0 2px",
                  borderRadius: 999,
                  fontSize: 11.5,
                  whiteSpace: "nowrap",
                  border: activeHoverPoint
                    ? "1px solid rgba(34, 197, 94, 0.35)"
                    : "1px solid transparent",
                  background: activeHoverPoint ? "rgba(34, 197, 94, 0.1)" : "transparent",
                  color: activeHoverPoint ? "var(--text-primary)" : "var(--text-muted)",
                  transition: "background 0.12s ease, border-color 0.12s ease",
                }}
              >
                {activeHoverPoint ? (
                  <>
                    {activeHoverPoint.label}:&nbsp;
                    <strong style={{ color: "#4ade80" }}>{formatVnd(activeHoverPoint.revenue)}</strong>
                    &nbsp;• Lãi&nbsp;
                    <strong style={{ color: "#38bdf8" }}>+{formatVnd(activeHoverPoint.profit)}</strong>
                    &nbsp;({activeHoverPoint.orders} đơn)
                  </>
                ) : (
                  "Di chuột vào biểu đồ để xem chi tiết từng ngày"
                )}
              </div>
            </div>
          </div>

          <div className="dash-segmented">
            <button
              type="button"
              className={`dash-seg-btn ${chartMode === "bar" ? "active" : ""}`}
              onClick={() => setChartMode("bar")}
            >
              Cột đôi
            </button>
            <button
              type="button"
              className={`dash-seg-btn ${chartMode === "area" ? "active" : ""}`}
              onClick={() => setChartMode("area")}
            >
              Đường xu hướng
            </button>
          </div>
        </div>

        {chartLayout.points.length === 0 ? (
          <div style={{ textAlign: "center", padding: "48px 16px", color: "var(--text-muted)", fontSize: 13.5 }}>
            Chưa có dữ liệu đơn hàng trong khoảng thời gian này.
          </div>
        ) : (
          <div style={{ width: "100%", overflowX: "auto" }}>
            <svg
              viewBox={`0 0 ${chartLayout.width} ${chartLayout.height}`}
              style={{ width: "100%", minWidth: 480, height: "auto", display: "block" }}
              onMouseLeave={() => setHoverIdx(null)}
            >
              <defs>
                <linearGradient id="dashRevGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#00e676" stopOpacity="0.95" />
                  <stop offset="100%" stopColor="#059669" stopOpacity="0.45" />
                </linearGradient>
                <linearGradient id="dashAreaGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#00e676" stopOpacity="0.32" />
                  <stop offset="100%" stopColor="#00e676" stopOpacity="0.01" />
                </linearGradient>
                <linearGradient id="dashProfGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.95" />
                  <stop offset="100%" stopColor="#0284c7" stopOpacity="0.5" />
                </linearGradient>
              </defs>

              {/* Horizontal Grid Lines + Y-Axis Labels */}
              {chartLayout.yTicks.map((tick, i) => (
                <g key={i}>
                  <line
                    x1={chartLayout.padL}
                    x2={chartLayout.width - chartLayout.padR}
                    y1={tick.y}
                    y2={tick.y}
                    stroke="rgba(148, 163, 184, 0.14)"
                    strokeDasharray={i === 0 ? undefined : "3 4"}
                  />
                  <text
                    x={chartLayout.padL - 8}
                    y={tick.y + 4}
                    textAnchor="end"
                    fill="#94a3b8"
                    fontSize="10.5"
                  >
                    {formatCompactVnd(tick.value)}
                  </text>
                </g>
              ))}

              {/* Hover Highlight Band */}
              {activeHoverPoint && (
                <rect
                  x={activeHoverPoint.cx - chartLayout.slotW / 2}
                  y={chartLayout.padT}
                  width={chartLayout.slotW}
                  height={chartLayout.plotH}
                  fill="rgba(0, 230, 118, 0.07)"
                  rx="4"
                />
              )}

              {/* Chart Series */}
              {chartMode === "bar" ? (
                chartLayout.points.map((p) => {
                  const barW = Math.max(3, Math.min(14, chartLayout.slotW * 0.34));
                  const revH = Math.max(0, chartLayout.baselineY - p.revY);
                  const profH = Math.max(0, chartLayout.baselineY - p.profY);
                  const isActive = hoverIdx === p.idx;
                  return (
                    <g key={p.date}>
                      {revH > 0 && (
                        <rect
                          x={p.cx - barW - 1}
                          y={p.revY}
                          width={barW}
                          height={revH}
                          rx="3"
                          fill="url(#dashRevGrad)"
                          opacity={hoverIdx === null || isActive ? 1 : 0.45}
                        />
                      )}
                      {profH > 0 && (
                        <rect
                          x={p.cx + 1}
                          y={p.profY}
                          width={barW}
                          height={profH}
                          rx="3"
                          fill="url(#dashProfGrad)"
                          opacity={hoverIdx === null || isActive ? 1 : 0.45}
                        />
                      )}
                    </g>
                  );
                })
              ) : (
                <g>
                  <path d={chartLayout.revAreaPath} fill="url(#dashAreaGrad)" />
                  <path
                    d={chartLayout.revLinePath}
                    fill="none"
                    stroke="#00e676"
                    strokeWidth="2.4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <path
                    d={chartLayout.profLinePath}
                    fill="none"
                    stroke="#38bdf8"
                    strokeWidth="2"
                    strokeDasharray="4 3"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  {activeHoverPoint && (
                    <>
                      <circle
                        cx={activeHoverPoint.cx}
                        cy={activeHoverPoint.revY}
                        r="4.5"
                        fill="#00e676"
                        stroke="#060c09"
                        strokeWidth="2"
                      />
                      <circle
                        cx={activeHoverPoint.cx}
                        cy={activeHoverPoint.profY}
                        r="4"
                        fill="#38bdf8"
                        stroke="#060c09"
                        strokeWidth="2"
                      />
                    </>
                  )}
                </g>
              )}

              {/* X-Axis Date Labels + Invisible Hover Hit Zones */}
              {chartLayout.points.map((p) => {
                const lastPoint = chartLayout.points[chartLayout.points.length - 1];
                const isLast = p.idx === chartLayout.points.length - 1;
                const tooCloseToLast =
                  !isLast && lastPoint && Math.abs(lastPoint.cx - p.cx) < 46;
                const showLabel = isLast || (p.idx % chartLayout.labelStep === 0 && !tooCloseToLast);
                return (
                  <g key={`hit-${p.date}`}>
                    {showLabel && (
                      <text
                        x={p.cx}
                        y={chartLayout.height - 8}
                        textAnchor="middle"
                        fill={hoverIdx === p.idx ? "#00e676" : "#94a3b8"}
                        fontSize="10.5"
                        fontWeight={hoverIdx === p.idx ? "700" : "400"}
                      >
                        {p.label}
                      </text>
                    )}
                    <rect
                      x={p.cx - chartLayout.slotW / 2}
                      y={chartLayout.padT}
                      width={chartLayout.slotW}
                      height={chartLayout.plotH + chartLayout.padB}
                      fill="transparent"
                      style={{ cursor: "crosshair" }}
                      onMouseEnter={() => setHoverIdx(p.idx)}
                    />
                  </g>
                );
              })}
            </svg>
          </div>
        )}
      </div>

      {/* Row 3: Top Selling Products + Recent Paid Orders */}
      <div className="dash-split-grid">
        {/* Left: Top Products */}
        <div className="panel-card" style={{ gap: 14 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <h3 style={{ fontSize: 15.5, fontWeight: 800, display: "inline-flex", alignItems: "center", gap: 8 }}>
              <Trophy size={16} color="#fbbf24" /> Top Sản Phẩm Bán Chạy
            </h3>
            <span style={{ fontSize: 11.5, color: "var(--text-muted)" }}>Xếp theo doanh thu</span>
          </div>

          {!data?.topProducts || data.topProducts.length === 0 ? (
            <p style={{ fontSize: 13, color: "var(--text-muted)", padding: "24px 0", textAlign: "center" }}>
              Chưa có sản phẩm nào bán ra trong kỳ này.
            </p>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 11 }}>
              {data.topProducts.map((p, idx) => {
                const rankClass =
                  idx === 0 ? "rank-1" : idx === 1 ? "rank-2" : idx === 2 ? "rank-3" : "rank-n";
                return (
                  <div key={p.productName} className="dash-product-row">
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 9, minWidth: 0 }}>
                        <span className={`dash-rank-badge ${rankClass}`}>#{idx + 1}</span>
                        <div style={{ minWidth: 0 }}>
                          <div
                            style={{
                              fontSize: 13.5,
                              fontWeight: 700,
                              whiteSpace: "nowrap",
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                            }}
                            title={p.productName}
                          >
                            {p.productName}
                          </div>
                          <div style={{ fontSize: 11.5, color: "var(--text-secondary)", marginTop: 1 }}>
                            {p.unitsSold} SP ({p.ordersCount} đơn) • Biên lãi {p.marginPercent}%
                          </div>
                        </div>
                      </div>

                      <div style={{ textAlign: "right", flexShrink: 0 }}>
                        <div style={{ fontSize: 13.5, fontWeight: 800, fontVariantNumeric: "tabular-nums" }}>
                          {formatVnd(p.revenue)}
                        </div>
                        <div style={{ fontSize: 11.5, color: "var(--green-bright)", fontWeight: 700 }}>
                          +{formatVnd(p.profit)}
                        </div>
                      </div>
                    </div>

                    <div className="dash-share-track">
                      <div
                        className="dash-share-fill"
                        style={{ width: `${Math.max(4, p.sharePercent)}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Right: Latest Paid Orders Feed */}
        <div className="panel-card" style={{ gap: 12 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <h3 style={{ fontSize: 15.5, fontWeight: 800 }}>Đơn Thành Công Gần Nhất</h3>
            <span style={{ fontSize: 11.5, color: "var(--text-muted)" }}>Realtime</span>
          </div>

          {!data?.recentPaidOrders || data.recentPaidOrders.length === 0 ? (
            <p style={{ fontSize: 13, color: "var(--text-muted)", padding: "24px 0", textAlign: "center" }}>
              Chưa có đơn hàng nào đã thanh toán.
            </p>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {data.recentPaidOrders.map((o) => (
                <div key={o.id} className="dash-recent-item">
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
                      <span
                        className={`status-chip ${o.channel === "WEB" ? "tone-success" : "tone-info"}`}
                        style={{ fontSize: 10, padding: "2px 7px" }}
                      >
                        {o.channel === "WEB" ? "Web" : "Tele"}
                      </span>
                      <strong
                        style={{
                          fontSize: 12.5,
                          whiteSpace: "nowrap",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                        }}
                      >
                        {o.buyer}
                      </strong>
                    </div>
                    <strong style={{ fontSize: 13, color: "var(--green-neon)", flexShrink: 0 }}>
                      {formatVnd(o.totalAmount)}
                    </strong>
                  </div>

                  <div
                    style={{
                      fontSize: 12.5,
                      color: "var(--text-primary)",
                      whiteSpace: "nowrap",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                    }}
                  >
                    {o.quantity}x {o.productName}
                  </div>

                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      fontSize: 11,
                      color: "var(--text-muted)",
                    }}
                  >
                    <span>{o.paidAt}</span>
                    <span style={{ color: "var(--green-bright)", fontWeight: 700 }}>
                      Lãi +{formatVnd(o.profitAmount)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
