"use client";

import { useEffect, useState } from "react";
import type { TelegramUser } from "@/types";

interface TelegramThemeParams {
  bg_color?: string;
  secondary_bg_color?: string;
  section_bg_color?: string;
  text_color?: string;
  hint_color?: string;
  button_color?: string;
  button_text_color?: string;
}

interface TelegramWebApp {
  initData: string;
  initDataUnsafe?: {
    user?: TelegramUser;
    start_param?: string;
  };
  platform?: string;
  colorScheme?: "light" | "dark";
  themeParams?: TelegramThemeParams;
  ready: () => void;
  expand: () => void;
  setHeaderColor?: (color: string) => void;
  setBackgroundColor?: (color: string) => void;
  addToHomeScreen?: () => void;
  checkHomeScreenStatus?: (
    callback: (status: "unsupported" | "unknown" | "added" | "missed") => void
  ) => void;
  onEvent?: (eventType: string, callback: () => void) => void;
  offEvent?: (eventType: string, callback: () => void) => void;
  HapticFeedback?: {
    impactOccurred: (style: "light" | "medium" | "heavy" | "rigid" | "soft") => void;
    notificationOccurred: (type: "error" | "success" | "warning") => void;
  };
  openLink?: (url: string, options?: { try_instant_view?: boolean }) => void;
  openTelegramLink?: (url: string) => void;
}

/**
 * Safely opens external URLs from inside Telegram Mini App (Desktop / Web / Mobile)
 * without being blocked by Telegram's iframe sandbox or X-Frame-Options headers.
 */
export function openExternalUrl(rawUrl: string): void {
  const url = String(rawUrl || "").trim();
  if (!url || typeof window === "undefined") return;
  const webApp = window.Telegram?.WebApp;
  if (/^https?:\/\/(?:t\.me|telegram\.me)\//i.test(url) && webApp?.openTelegramLink) {
    webApp.openTelegramLink(url);
    return;
  }
  if (webApp?.openLink) {
    webApp.openLink(url, { try_instant_view: false });
    return;
  }
  window.open(url, "_blank", "noopener,noreferrer");
}

declare global {
  interface Window {
    Telegram?: {
      WebApp?: TelegramWebApp;
    };
  }
}

function applyTelegramTheme(tg?: TelegramWebApp | null): "light" | "dark" {
  const root = document.documentElement;
  let scheme: "light" | "dark" = "dark";

  if (tg?.colorScheme === "light" || tg?.colorScheme === "dark") {
    scheme = tg.colorScheme;
  } else if (
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-color-scheme: light)").matches
  ) {
    scheme = "light";
  }

  root.setAttribute("data-theme", scheme);

  const tp = tg?.themeParams;
  if (tp?.bg_color) {
    root.style.setProperty("--bg-base", tp.bg_color);
  } else {
    root.style.removeProperty("--bg-base");
  }

  if (tp?.secondary_bg_color || tp?.section_bg_color) {
    root.style.setProperty("--bg-card", tp.section_bg_color || tp.secondary_bg_color || "");
  } else {
    root.style.removeProperty("--bg-card");
  }

  if (tp?.text_color) {
    root.style.setProperty("--text-primary", tp.text_color);
  } else {
    root.style.removeProperty("--text-primary");
  }

  if (tp?.hint_color) {
    root.style.setProperty("--text-secondary", tp.hint_color);
  } else {
    root.style.removeProperty("--text-secondary");
  }

  const headerBg = tp?.bg_color || (scheme === "light" ? "#f4faf6" : "#060908");
  tg?.setHeaderColor?.(headerBg);
  tg?.setBackgroundColor?.(headerBg);

  return scheme;
}

export function useTelegram() {
  const [webApp, setWebApp] = useState<TelegramWebApp | null>(null);
  const [user, setUser] = useState<TelegramUser | null>(null);
  const [startParam, setStartParam] = useState<string>("");
  const [colorScheme, setColorScheme] = useState<"light" | "dark">("dark");
  const [platform, setPlatform] = useState<string>("unknown");
  const [homeScreenStatus, setHomeScreenStatus] = useState<
    "unsupported" | "unknown" | "added" | "missed"
  >("unsupported");
  const [isInsideTelegram, setIsInsideTelegram] = useState(false);

  useEffect(() => {
    const tg = window.Telegram?.WebApp;
    const urlStart =
      typeof window !== "undefined"
        ? new URLSearchParams(window.location.search).get("startapp") || ""
        : "";

    const syncTheme = () => {
      setColorScheme(applyTelegramTheme(tg));
    };

    const detectHomeScreen = () => {
      const plat = (tg?.platform || "").toLowerCase();
      setPlatform(plat || "web");
      const isMobile = plat === "ios" || plat === "android" || plat === "android_x";
      if (isMobile && typeof tg?.addToHomeScreen === "function") {
        if (typeof tg.checkHomeScreenStatus === "function") {
          tg.checkHomeScreenStatus((status) => {
            setHomeScreenStatus(status);
          });
        } else {
          setHomeScreenStatus("unknown");
        }
      } else {
        setHomeScreenStatus("unsupported");
      }
    };

    if (tg && tg.initData) {
      tg.ready();
      tg.expand();
      setWebApp(tg);
      setUser(tg.initDataUnsafe?.user ?? null);
      setStartParam(tg.initDataUnsafe?.start_param || urlStart);
      setIsInsideTelegram(true);
      syncTheme();
      detectHomeScreen();
      const onAdded = () => setHomeScreenStatus("added");
      tg.onEvent?.("themeChanged", syncTheme);
      tg.onEvent?.("homeScreenAdded", onAdded);
      return () => {
        tg.offEvent?.("themeChanged", syncTheme);
        tg.offEvent?.("homeScreenAdded", onAdded);
      };
    } else if (tg) {
      tg.ready();
      tg.expand();
      setWebApp(tg);
      setStartParam(urlStart);
      syncTheme();
      detectHomeScreen();
    } else {
      setStartParam(urlStart);
      setPlatform("web");
      syncTheme();
      const mq = window.matchMedia?.("(prefers-color-scheme: light)");
      mq?.addEventListener?.("change", syncTheme);
      return () => mq?.removeEventListener?.("change", syncTheme);
    }
  }, []);

  const isMobileTelegram =
    isInsideTelegram &&
    (platform === "ios" || platform === "android" || platform === "android_x");

  const isDesktopTelegram =
    isInsideTelegram &&
    (platform === "tdesktop" ||
      platform === "macos" ||
      platform === "web" ||
      platform === "weba" ||
      platform === "webk");

  const canAddToHomeScreen =
    isMobileTelegram &&
    typeof webApp?.addToHomeScreen === "function" &&
    homeScreenStatus !== "added" &&
    homeScreenStatus !== "unsupported";

  const addToHomeScreen = () => {
    webApp?.addToHomeScreen?.();
  };

  const haptic = (style: "light" | "medium" | "heavy" = "light") => {
    webApp?.HapticFeedback?.impactOccurred(style);
  };

  const hapticSuccess = () => {
    webApp?.HapticFeedback?.notificationOccurred("success");
  };

  return {
    webApp,
    user,
    startParam,
    colorScheme,
    platform,
    homeScreenStatus,
    isMobileTelegram,
    isDesktopTelegram,
    canAddToHomeScreen,
    addToHomeScreen,
    isInsideTelegram,
    haptic,
    hapticSuccess,
  };
}
