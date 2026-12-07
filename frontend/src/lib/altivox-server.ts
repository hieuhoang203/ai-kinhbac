const ALTIVOX_BASE_URL =
  process.env.ALTIVOX_BASE_URL || "https://api.altivoxai.com/api/v1";
const ALTIVOX_API_KEY = process.env.ALTIVOX_API_KEY || "";
const BACKEND_API_URL = process.env.BACKEND_API_URL || "";

export async function callAltivox(
  path: string,
  init?: RequestInit
): Promise<{ status: number; data: unknown }> {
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
    });
    const json = await res.json().catch(() => ({ success: false, message: res.statusText }));
    // Unwrap Java ApiResponse wrapper if present
    const payload =
      json && typeof json === "object" && "data" in json && json.data !== null
        ? json.data
        : json;
    return { status: res.status, data: payload };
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
  });

  const data = await res.json().catch(() => ({
    success: false,
    message: `Upstream HTTP ${res.status}`,
  }));

  return { status: res.status, data };
}
