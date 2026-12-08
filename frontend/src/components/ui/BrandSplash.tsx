"use client";

interface BrandSplashProps {
  message?: string;
  fadingOut?: boolean;
}

export function BrandSplash({
  message = "Đang mở cửa hàng AI Kinh Bắc...",
  fadingOut = false,
}: BrandSplashProps) {
  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 9999,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: 18,
        background:
          "radial-gradient(circle at 50% 35%, rgba(34, 197, 94, 0.14), transparent 55%), var(--bg-base, #060908)",
        opacity: fadingOut ? 0 : 1,
        pointerEvents: fadingOut ? "none" : "auto",
        transition: "opacity 0.35s ease",
        padding: 24,
      }}
      role="status"
      aria-live="polite"
    >
      <div
        style={{
          position: "relative",
          width: 112,
          height: 112,
          display: "grid",
          placeItems: "center",
        }}
      >
        {/* Animated glowing spinner ring around logo */}
        <div
          style={{
            position: "absolute",
            inset: -6,
            borderRadius: "50%",
            border: "3px solid rgba(34, 197, 94, 0.16)",
            borderTopColor: "#22c55e",
            borderRightColor: "#4ade80",
            animation: "spin 1s linear infinite",
          }}
        />
        <div
          style={{
            width: 104,
            height: 104,
            borderRadius: "50%",
            overflow: "hidden",
            boxShadow: "0 10px 32px rgba(0, 0, 0, 0.45), 0 0 24px rgba(34, 197, 94, 0.22)",
            border: "2px solid rgba(74, 222, 128, 0.45)",
            background: "#fff8ec",
          }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/logo-aikinhbac.webp"
            alt="AI Kinh Bắc"
            style={{
              width: "100%",
              height: "100%",
              objectFit: "cover",
              display: "block",
            }}
          />
        </div>
      </div>

      <div style={{ textAlign: "center" }}>
        <div
          style={{
            fontSize: 18,
            fontWeight: 800,
            letterSpacing: 0.6,
            color: "var(--text-primary, #f4f7f5)",
          }}
        >
          AI KINH BẮC
        </div>
        <div
          style={{
            fontSize: 12.5,
            color: "var(--text-secondary, #a3b8ac)",
            marginTop: 5,
          }}
        >
          {message}
        </div>
      </div>

      {/* Smooth indeterminate loading bar */}
      <div
        style={{
          width: 150,
          height: 4,
          borderRadius: 999,
          background: "rgba(34, 197, 94, 0.18)",
          overflow: "hidden",
          position: "relative",
        }}
      >
        <div
          style={{
            position: "absolute",
            inset: 0,
            width: "45%",
            borderRadius: 999,
            background: "linear-gradient(90deg, #16a34a, #4ade80)",
            animation: "aishopSplashBar 1.15s ease-in-out infinite",
          }}
        />
      </div>

      <style>{`
        @keyframes aishopSplashBar {
          0% { transform: translateX(-110%); }
          50% { transform: translateX(120%); }
          100% { transform: translateX(250%); }
        }
      `}</style>
    </div>
  );
}
