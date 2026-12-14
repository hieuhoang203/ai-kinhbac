const ALTIVOX_BASE_URL =
  process.env.ALTIVOX_BASE_URL || "https://api.altivoxai.com/api/v1";
const ALTIVOX_API_KEY = (process.env.ALTIVOX_API_KEY || "").trim();
const BACKEND_API_URL = (process.env.BACKEND_API_URL || "").trim();

export async function callAltivox(
  path: string,
  init?: RequestInit
): Promise<{ status: number; data: unknown; rawText?: string }> {
  const timeoutMs = init?.method === "POST" ? 20_000 : 12_000;

  try {
    // If Java Backend URL is configured, forward through Java Backend
    if (BACKEND_API_URL) {
      const backendUrl = `${BACKEND_API_URL.replace(/\/$/, "")}/source${path}`;
      const res = await fetch(backendUrl, {
        ...init,
        headers: {
          "Content-Type": "application/json",
          ...init?.headers,
        },
        cache: "no-store",
        signal: init?.signal ?? AbortSignal.timeout(timeoutMs),
      });
      const rawText = await res.text();
      let json: Record<string, unknown> | null = null;
      try {
        json = JSON.parse(rawText) as Record<string, unknown>;
      } catch {
        json = null;
      }
      const payload =
        json && typeof json === "object" && "data" in json && json.data !== null
          ? json.data
          : json ?? { success: false, message: rawText || res.statusText };
      return { status: res.status, data: payload, rawText };
    }

    if (!ALTIVOX_API_KEY) {
      return {
        status: 500,
        data: { success: false, message: "ALTIVOX_API_KEY chưa được cấu hình trên server" },
      };
    }

    const targetUrl = `${ALTIVOX_BASE_URL.replace(/\/$/, "")}/internal-source/v1${path}`;
    const res = await fetch(targetUrl, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        "X-Source-Api-Key": ALTIVOX_API_KEY,
        "User-Agent": "AiShop-MiniApp/1.0",
        ...init?.headers,
      },
      cache: "no-store",
      signal: init?.signal ?? AbortSignal.timeout(timeoutMs),
    });

    const rawText = await res.text();
    let data: unknown = null;
    try {
      data = JSON.parse(rawText);
    } catch {
      data = {
        success: false,
        message: rawText ? rawText.slice(0, 300) : `Upstream HTTP ${res.status}`,
      };
    }

    return { status: res.status, data, rawText };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      status: 504,
      data: { success: false, message: `Lỗi kết nối Altivox: ${message}` },
      rawText: message,
    };
  }
}
