"use client";

import { useEffect, useState } from "react";
import { MiniAppStore } from "@/components/layout/MiniAppStore";
import { WebStorefront } from "@/components/layout/WebStorefront";
import type { SourceCategory, SourceProduct } from "@/types";

interface StorefrontSwitchProps {
  initialCategories?: SourceCategory[];
  initialProducts?: SourceProduct[];
}

function detectTelegramMiniApp(): boolean {
  if (typeof window === "undefined") return false;
  const params = new URLSearchParams(window.location.search);
  const forcedView = params.get("view");
  if (forcedView === "miniapp") return true;
  if (forcedView === "web") return false;

  const hash = window.location.hash || "";
  const search = window.location.search || "";
  if (
    hash.includes("tgWebAppData=") ||
    hash.includes("tgWebAppVersion=") ||
    search.includes("tgWebAppData=") ||
    search.includes("tgWebAppPlatform=")
  ) {
    return true;
  }

  const tgWebApp = (
    window as unknown as {
      Telegram?: { WebApp?: { initData?: string; initDataUnsafe?: { user?: { id?: number } } } };
    }
  ).Telegram?.WebApp;

  if (tgWebApp && (Boolean(tgWebApp.initData) || Boolean(tgWebApp.initDataUnsafe?.user?.id))) {
    return true;
  }

  return false;
}

export function StorefrontSwitch({
  initialCategories = [],
  initialProducts = [],
}: StorefrontSwitchProps) {
  const [mode, setMode] = useState<"web" | "miniapp">("web");

  useEffect(() => {
    const check = () => {
      if (detectTelegramMiniApp()) {
        setMode("miniapp");
      } else {
        setMode("web");
      }
    };
    check();
    // Telegram WebApp script may initialize slightly after first paint
    const t = setTimeout(check, 150);
    return () => clearTimeout(t);
  }, []);

  if (mode === "miniapp") {
    return (
      <MiniAppStore
        initialCategories={initialCategories}
        initialProducts={initialProducts}
      />
    );
  }

  return (
    <WebStorefront
      initialCategories={initialCategories}
      initialProducts={initialProducts}
    />
  );
}
