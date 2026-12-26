export const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

export function getToken(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem("pm_token");
}

export function setToken(token: string): void {
  if (typeof window !== "undefined") {
    localStorage.setItem("pm_token", token);
    document.cookie = `pm_token=${encodeURIComponent(token)}; Path=/; Max-Age=604800; SameSite=Lax${
      window.location.protocol === "https:" ? "; Secure" : ""
    }`;
  }
}

export function clearToken(): void {
  if (typeof window !== "undefined") {
    localStorage.removeItem("pm_token");
    document.cookie = "pm_token=; Path=/; Max-Age=0; SameSite=Lax";
  }
}

type RequestOptions = RequestInit & { json?: unknown };

function responseErrorMessage(data: unknown, status: number, prefix = "Request failed"): string {
  if (!data || typeof data !== "object" || !("detail" in data)) {
    return `${prefix} (${status})`;
  }

  const detail: unknown = data.detail;
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail)) {
    const messages = detail
      .map((item) => {
        if (!item || typeof item !== "object" || !("msg" in item)) return "";
        const message = typeof item.msg === "string" ? item.msg : "";
        const rawLocation: unknown = "loc" in item ? item.loc : null;
        const location =
          Array.isArray(rawLocation)
            ? rawLocation.filter(
                (part: unknown): part is string | number => typeof part === "string" || typeof part === "number"
              )
            : [];
        return location.length ? `${location.join(".")}: ${message}` : message;
      })
      .filter(Boolean);
    if (messages.length) return messages.join("; ");
  }
  return `${prefix} (${status})`;
}

export class ApiError extends Error {
  status: number;
  data: unknown;
  constructor(message: string, status: number, data: unknown) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const url = `${API_BASE}${path}`;
  const headers: HeadersInit = {
    ...(options.json ? { "Content-Type": "application/json" } : {}),
    ...(options.headers || {}),
  };

  // Attach token if present (client-side only)
  if (typeof window !== "undefined") {
    const token = localStorage.getItem("pm_token");
    if (token) {
      (headers as Record<string, string>)["Authorization"] = `Bearer ${token}`;
    }
  }

  const res = await fetch(url, {
    ...options,
    headers,
    body: options.json ? JSON.stringify(options.json) : options.body,
    cache: "no-store",
  });

  const contentType = res.headers.get("content-type") || "";
  let data: unknown;
  if (contentType.includes("application/json")) {
    try {
      data = await res.json();
    } catch {
      data = null;
    }
  } else {
    data = await res.text();
  }

  if (!res.ok) {
    throw new ApiError(responseErrorMessage(data, res.status), res.status, data);
  }

  return data as T;
}

export const api = {
  get: <T>(path: string) => request<T>(path, { method: "GET" }),
  post: <T>(path: string, json?: unknown) => request<T>(path, { method: "POST", json }),
  put: <T>(path: string, json?: unknown) => request<T>(path, { method: "PUT", json }),
  patch: <T>(path: string, json?: unknown) => request<T>(path, { method: "PATCH", json }),
  del: <T>(path: string) => request<T>(path, { method: "DELETE" }),
  upload: async <T>(path: string, formData: FormData): Promise<T> => {
    const url = `${API_BASE}${path}`;
    const headers: Record<string, string> = {};
    if (typeof window !== "undefined") {
      const token = localStorage.getItem("pm_token");
      if (token) headers["Authorization"] = `Bearer ${token}`;
    }
    const res = await fetch(url, { method: "POST", body: formData, headers });
    let data: unknown;
    try {
      data = await res.json();
    } catch {
      data = null;
    }
    if (!res.ok) {
      throw new ApiError(responseErrorMessage(data, res.status, "Upload failed"), res.status, data);
    }
    return data as T;
  },
};
