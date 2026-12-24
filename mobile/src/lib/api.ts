export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

export type Api = <T = unknown>(method: string, path: string, body?: unknown) => Promise<T>;

/** All requests go through here, so every failure ends up as a readable message. */
export function createApi(server: string, token: string | null, onUnauthorized?: () => void): Api {
  return async (method, path, body) => {
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), 15_000);
    let res: Response, data: any;
    try {
      res = await fetch(server + path, {
        method, signal: abort.signal,
        headers: {
          ...(token && { Authorization: `Bearer ${token}` }),
          ...(body !== undefined && { 'Content-Type': 'application/json' }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      data = await res.json();
    } catch {
      throw new ApiError(0, 'Cannot reach the server. Check your internet and the server address.');
    } finally { clearTimeout(timer); }
    if (!res.ok) {
      if (res.status === 401 && token) onUnauthorized?.();
      throw new ApiError(res.status, data?.error ?? 'Something went wrong');
    }
    return data;
  };
}

/** Accepts what people type ("192.168.1.10:8080") and returns a full address, or null. */
export function normalizeServer(input: string): string | null {
  let s = input.trim().replace(/\/+$/, '');
  if (!s) return null;
  if (!/^https?:\/\//i.test(s)) s = (/^(localhost|[\d.]+)(:\d+)?$/.test(s) ? 'http://' : 'https://') + s;
  return /^https?:\/\/[^\s/]+$/i.test(s) ? s : null;
}

export const errorText = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong');
