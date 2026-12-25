// Default to same-origin relative URLs so Next.js rewrites proxy /api/* cleanly
// as first-party cookies (works even when third-party cookies are blocked in
// Incognito/Safari/Firefox). Set NEXT_PUBLIC_API_URL only for direct cross-origin calls.
export const API_BASE_URL = (process.env.NEXT_PUBLIC_API_URL ?? "").replace(/\/$/, "");

/**
 * Browser auth is the httpOnly tg_session cookie (set by /api/auth/login and
 * /register). No token is kept in web storage. Mutations carry the custom
 * X-TG-Request header the API requires for cookie-authenticated requests (CSRF).
 * API/MCP bearer tokens remain available to non-browser clients.
 */
export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    credentials: "include",
    headers: {
      // Fastify rejects a JSON content-type with an empty body (e.g. DELETE).
      ...(init.body !== undefined && init.body !== null ? { "Content-Type": "application/json" } : {}),
      "X-TG-Request": "1",
      ...(init.headers ?? {}),
    },
  });
  const data = (await res.json().catch(() => null)) as T & { error?: { message?: string } };
  if (!res.ok) {
    throw new Error(data?.error?.message ?? `Request failed (${res.status})`);
  }
  return data;
}

/** Streaming fetch for SSE endpoints: invokes onEvent for each JSON event object. */
export async function apiStream(
  path: string,
  body: unknown,
  onEvent: (event: Record<string, unknown>) => void,
  signal?: AbortSignal,
): Promise<void> {
  const res = await fetch(`${API_BASE_URL}${path}`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json", "X-TG-Request": "1" },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok || !res.body) {
    const data = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
    throw new Error(data?.error?.message ?? `Request failed (${res.status})`);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let idx: number;
    while ((idx = buffer.indexOf("\n\n")) >= 0) {
      const chunk = buffer.slice(0, idx);
      buffer = buffer.slice(idx + 2);
      const line = chunk.split("\n").find((l) => l.startsWith("data:"));
      if (line) {
        try {
          onEvent(JSON.parse(line.slice(5).trim()) as Record<string, unknown>);
        } catch {
          // ignore malformed keep-alive frames
        }
      }
    }
  }
}
