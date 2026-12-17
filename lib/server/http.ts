import { NextResponse } from "next/server";

export interface OriginCheck {
  allowed: boolean;
  origin: string | null;
  headers: Headers;
}

/**
 * Derive the origin the browser actually used. Next.js may construct
 * request.url with its internal hostname (for example "localhost") even when
 * the browser opened the app through 127.0.0.1, so compare against the Host
 * header and proxy headers instead of relying on request.url alone.
 */
function requestOrigin(request: Request): string {
  let urlOrigin = "";
  try {
    urlOrigin = new URL(request.url).origin;
  } catch {
    urlOrigin = "";
  }

  const forwardedHost = request.headers.get("x-forwarded-host");
  const host =
    forwardedHost?.split(",")[0]?.trim() || request.headers.get("host")?.trim();
  const forwardedProto = request.headers
    .get("x-forwarded-proto")
    ?.split(",")[0]
    ?.trim()
    .toLowerCase();
  let protocol = forwardedProto === "http" || forwardedProto === "https"
    ? forwardedProto
    : "";
  if (!protocol) {
    try {
      protocol = new URL(request.url).protocol.replace(":", "");
    } catch {
      protocol = "";
    }
  }
  if (!host || !protocol) return urlOrigin;
  try {
    return new URL(`${protocol}://${host}`).origin;
  } catch {
    return urlOrigin;
  }
}

/**
 * Only the app's own origin and explicitly configured origins may call the
 * API. Requests without an Origin header (curl, server-to-server, health
 * checks) are allowed; browsers must pass this check.
 */
export function checkOrigin(request: Request, allowedOrigins: string[]): OriginCheck {
  const headers = new Headers();
  const origin = request.headers.get("origin");
  if (!origin) return { allowed: true, origin: null, headers };

  const selfOrigin = requestOrigin(request);
  const normalized = origin.replace(/\/+$/, "");
  const allowed = normalized === selfOrigin || allowedOrigins.includes(normalized);
  if (allowed) {
    headers.set("Access-Control-Allow-Origin", normalized);
    headers.append("Vary", "Origin");
  }
  return { allowed, origin: normalized, headers };
}

export function preflightResponse(request: Request, allowedOrigins: string[]): Response {
  const check = checkOrigin(request, allowedOrigins);
  if (!check.allowed) {
    return apiError(403, "origin_not_allowed", "这个来源不能访问该接口。");
  }
  check.headers.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  check.headers.set("Access-Control-Allow-Headers", "Content-Type");
  check.headers.set("Access-Control-Max-Age", "86400");
  return new NextResponse(null, { status: 204, headers: check.headers });
}

export function apiError(
  status: number,
  code: string,
  message: string,
  headers?: HeadersInit,
): NextResponse {
  const responseHeaders = new Headers(headers);
  responseHeaders.set("Content-Type", "application/json; charset=utf-8");
  responseHeaders.set("Cache-Control", "no-store");
  return NextResponse.json({ error: { code, message } }, { status, headers: responseHeaders });
}

export function getClientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  const real = request.headers.get("x-real-ip")?.trim();
  if (real) return real;
  // Development / single-host fallback. In production behind a proxy, make
  // sure the proxy supplies one of the headers above.
  return "local";
}
