export const GATEWAY_SECRET_HEADER = "x-careertrack-gateway-secret";
export const VISITOR_IP_HEADER = "x-careertrack-visitor-ip";

// Keep this aligned with backend/src/config/cors.ts and backend route methods.
const ALLOWED_METHODS = "GET, HEAD, POST, PATCH, DELETE, OPTIONS";
const ALLOWED_HEADERS = "Accept, Content-Type, Authorization";
const HOP_BY_HOP_HEADERS = new Set([
    "connection",
    "keep-alive",
    "proxy-authenticate",
    "proxy-authorization",
    "te",
    "trailer",
    "transfer-encoding",
    "upgrade",
    "host",
    "content-length",
]);

export interface WorkerEnv {
    BACKEND_ORIGIN: string;
    API_GATEWAY_SHARED_SECRET: string;
    CORS_ALLOWED_ORIGINS: string;
}

function isIpv4(value: string): boolean {
    const parts = value.split(".");
    if (parts.length !== 4) {
        return false;
    }
    for (const part of parts) {
        if (!/^\d{1,3}$/.test(part)) {
            return false;
        }
        if (part.length > 1 && part.startsWith("0")) {
            return false;
        }
        const n = Number(part);
        if (!Number.isInteger(n) || n < 0 || n > 255) {
            return false;
        }
    }
    return true;
}

function isIpv6(value: string): boolean {
    // Worker-side fail-closed validation for Cloudflare connecting IP strings.
    // Accepts canonical/compressed IPv6 hextet forms and IPv4-mapped IPv6
    // (::ffff:a.b.c.d) to avoid false negatives on valid IP representations.
    if (value.length === 0 || value.length > 45 || /[^0-9A-Fa-f:.]/.test(value) || value.includes(":::")) {
        return false;
    }

    const hasIpv4Tail = value.includes(".");
    if (hasIpv4Tail) {
        const lastColon = value.lastIndexOf(":");
        if (lastColon < 0) {
            return false;
        }
        const ipv4Part = value.slice(lastColon + 1);
        if (!isIpv4(ipv4Part)) {
            return false;
        }
        const prefix = value.slice(0, lastColon);
        const pieces = prefix.split("::");
        if (pieces.length > 2) {
            return false;
        }
        const hasCompression = pieces.length === 2;
        const left = pieces[0] ? pieces[0].split(":").filter(Boolean) : [];
        const right = hasCompression && pieces[1] ? pieces[1].split(":").filter(Boolean) : [];
        const groups = [...left, ...right];
        // IPv4 tail occupies 2 hextets (32 bits).
        if (groups.some((g) => !/^[0-9A-Fa-f]{1,4}$/.test(g))) {
            return false;
        }
        const total = groups.length + 2;
        if (!hasCompression) {
            return total === 8;
        }
        return total < 8;
    }

    const pieces = value.split("::");
    if (pieces.length > 2) {
        return false;
    }
    const hasCompression = pieces.length === 2;
    const left = pieces[0] ? pieces[0].split(":") : [];
    const right = hasCompression && pieces[1] ? pieces[1].split(":") : [];
    const groups = [...left, ...right];
    if (!hasCompression && groups.length !== 8) {
        return false;
    }
    if (hasCompression && groups.length >= 8) {
        return false;
    }
    for (const group of groups) {
        if (!/^[0-9A-Fa-f]{1,4}$/.test(group)) {
            return false;
        }
    }
    return groups.length > 0 || hasCompression;
}

export function isValidVisitorIp(value: unknown): value is string {
    if (typeof value !== "string") {
        return false;
    }
    const trimmed = value.trim();
    if (trimmed !== value || trimmed.length === 0 || trimmed.length > 45) {
        return false;
    }
    if (/[\s,]/.test(trimmed)) {
        return false;
    }
    return isIpv4(trimmed) || isIpv6(trimmed);
}

function jsonError(message: string, status: number, extraHeaders?: HeadersInit): Response {
    const headers = new Headers(extraHeaders);
    headers.set("content-type", "application/json; charset=utf-8");
    headers.set("cache-control", "no-store");
    return new Response(JSON.stringify({ message }), { status, headers });
}

function isValidHttpOrigin(value: string): boolean {
    // Keep canonical origin validation aligned with backend/src/config/cors.ts.
    let url: URL;
    try {
        url = new URL(value);
    } catch {
        return false;
    }

    if (url.protocol !== "http:" && url.protocol !== "https:") {
        return false;
    }
    if (url.username !== "" || url.password !== "") {
        return false;
    }
    if (url.pathname !== "/" || url.search !== "" || url.hash !== "") {
        return false;
    }
    if (!url.hostname || url.hostname.includes("*")) {
        return false;
    }
    if (value.includes("\\") || /\s/.test(value)) {
        return false;
    }
    // Exact canonical origin only (scheme://host[:port], no trailing slash or default-port alias).
    return url.origin === value;
}

function parseAllowedOrigins(raw: unknown): ReadonlySet<string> | null {
    if (typeof raw !== "string" || raw.trim().length === 0) {
        return null;
    }
    const entries = raw.trim().split(",").map((entry) => entry.trim());
    if (entries.length === 0 || entries.some((entry) => entry.length === 0)) {
        return null;
    }

    const allowed = new Set<string>();
    for (const entry of entries) {
        if (entry === "*" || !isValidHttpOrigin(entry)) {
            return null;
        }
        allowed.add(entry);
    }
    return allowed.size > 0 ? allowed : null;
}

function varyWithOrigin(headers: Headers): void {
    const current = headers.get("vary");
    if (!current) {
        headers.set("vary", "Origin");
        return;
    }
    const tokens = current.split(",").map((token) => token.trim()).filter((token) => token.length > 0);
    if (tokens.some((token) => token === "*" || token.toLowerCase() === "origin")) {
        // Already varies on Origin (or "*"); never duplicate it.
        return;
    }
    headers.set("vary", [...tokens, "Origin"].join(", "));
}

function applyCorsHeaders(headers: Headers, allowedOrigin: string | null): Headers {
    // Never emit credentials-mode CORS or wildcard/foreign ACAO, even if upstream sent them.
    headers.delete("access-control-allow-credentials");
    if (allowedOrigin !== null) {
        headers.set("access-control-allow-origin", allowedOrigin);
    } else {
        headers.delete("access-control-allow-origin");
    }
    varyWithOrigin(headers);
    headers.set("cache-control", "no-store");
    return headers;
}

function corsPreflightHeaders(allowedOrigin: string | null): Headers {
    const headers = new Headers();
    if (allowedOrigin !== null) {
        headers.set("access-control-allow-methods", ALLOWED_METHODS);
        headers.set("access-control-allow-headers", ALLOWED_HEADERS);
        headers.set("access-control-max-age", "600");
    }
    return applyCorsHeaders(headers, allowedOrigin);
}

function parseBackendOrigin(value: unknown): URL | null {
    if (typeof value !== "string" || value.trim() === "") {
        return null;
    }
    let url: URL;
    try {
        url = new URL(value);
    } catch {
        return null;
    }
    if (url.protocol !== "https:") {
        return null;
    }
    if (url.username || url.password || url.search || url.hash) {
        return null;
    }
    if (url.pathname !== "/" && url.pathname !== "") {
        return null;
    }
    return url;
}

function rawPathFromRequestUrl(requestUrl: string): string {
    const schemeEnd = requestUrl.indexOf("://");
    const afterScheme = schemeEnd === -1 ? requestUrl : requestUrl.slice(schemeEnd + 3);
    const pathStart = afterScheme.indexOf("/");
    if (pathStart === -1) {
        return "/";
    }
    const rest = afterScheme.slice(pathStart);
    const pathEnd = rest.search(/[?#]/);
    return pathEnd === -1 ? rest : rest.slice(0, pathEnd);
}

function isSafeForwardingPath(requestUrl: string, pathname: string): boolean {
    // Validate path only (never reject query strings, which may legitimately carry %2F, %5C, or "//").
    const rawPath = rawPathFromRequestUrl(requestUrl);
    if (!pathname.startsWith("/") || pathname.startsWith("//") || rawPath.startsWith("//")) {
        return false;
    }
    if (/[\\\s\u0000-\u001f\u007f]/.test(rawPath) || /[\\\s\u0000-\u001f\u007f]/.test(pathname)) {
        return false;
    }
    if (/%2f|%5c/i.test(rawPath) || /%2f|%5c/i.test(pathname)) {
        return false;
    }
    return true;
}

function sanitizeForwardHeaders(request: Request, visitorIp: string, secret: string): Headers {
    const headers = new Headers();
    for (const [name, value] of request.headers.entries()) {
        const lower = name.toLowerCase();
        if (HOP_BY_HOP_HEADERS.has(lower)) {
            continue;
        }
        // Never forward caller-supplied internal trust headers.
        if (lower === GATEWAY_SECRET_HEADER || lower === VISITOR_IP_HEADER) {
            continue;
        }
        // Preserve only the real user authorization/cookies/content headers as sent.
        headers.append(name, value);
    }

    headers.set(GATEWAY_SECRET_HEADER, secret);
    headers.set(VISITOR_IP_HEADER, visitorIp);
    headers.delete("host");
    return headers;
}

function sanitizeResponseHeaders(source: Headers): Headers {
    const headers = new Headers();
    for (const [name, value] of source.entries()) {
        const lower = name.toLowerCase();
        if (lower === "set-cookie" || lower === "set-cookie2") {
            // Preserve Set-Cookie by appending below (Headers iteration may combine in some runtimes).
            headers.append(name, value);
            continue;
        }
        if (HOP_BY_HOP_HEADERS.has(lower)) {
            continue;
        }
        headers.set(name, value);
    }
    // Ensure API responses are never cache-stored by intermediaries.
    headers.set("cache-control", "no-store");
    return headers;
}

function readVisitorIp(request: Request): string | null {
    // Read the Cloudflare-provided visitor IP from the original incoming request
    // headers before any forwarding/header mutation. Do not trust caller-controlled
    // forwarding headers or a browser-supplied internal visitor-IP header.
    const raw = request.headers.get("CF-Connecting-IP");
    if (typeof raw !== "string") {
        return null;
    }
    // Fail closed on missing, empty, malformed, ambiguous, or whitespace-padded values.
    if (!isValidVisitorIp(raw)) {
        return null;
    }
    return raw;
}

export async function handleGatewayRequest(request: Request, env: WorkerEnv): Promise<Response> {
    // Read visitor identity from the original incoming request before mutating/forwarding headers.
    // Visitor-IP validation intentionally runs before CORS and configuration checks.
    const visitorIp = readVisitorIp(request);
    if (!visitorIp) {
        return jsonError("Validated visitor identity is required.", 400);
    }

    const allowedOrigins = parseAllowedOrigins(env.CORS_ALLOWED_ORIGINS);
    if (!allowedOrigins) {
        return jsonError("Gateway configuration error.", 500, { vary: "Origin" });
    }

    const origin = request.headers.get("Origin");
    const originAllowed = origin !== null && allowedOrigins.has(origin);

    if (request.method === "OPTIONS") {
        if (origin === null) {
            // Absent-Origin preflight gets no CORS permission headers.
            return new Response(null, { status: 204, headers: corsPreflightHeaders(null) });
        }
        if (!originAllowed) {
            return jsonError("Origin is not allowed.", 403, { vary: "Origin" });
        }
        return new Response(null, { status: 204, headers: corsPreflightHeaders(origin) });
    }

    // Reject disallowed browser origins before parsing BACKEND_ORIGIN, checking the
    // gateway secret, or invoking upstream fetch (no side effects or rate-limit burn).
    if (origin !== null && !originAllowed) {
        return jsonError("Origin is not allowed.", 403, { vary: "Origin" });
    }

    const backendOrigin = parseBackendOrigin(env.BACKEND_ORIGIN);
    if (!backendOrigin) {
        return jsonError("Gateway configuration error.", 500, { vary: "Origin" });
    }

    if (typeof env.API_GATEWAY_SHARED_SECRET !== "string" || env.API_GATEWAY_SHARED_SECRET.trim() === "") {
        return jsonError("Gateway configuration error.", 500, { vary: "Origin" });
    }

    const incomingUrl = new URL(request.url);
    if (!isSafeForwardingPath(request.url, incomingUrl.pathname)) {
        return jsonError("Invalid request path.", 400, { vary: "Origin" });
    }

    // Assign path and query as components on the validated backend origin so WHATWG URL
    // resolution never reinterprets a path value as a new scheme or authority.
    const targetUrl = new URL(backendOrigin.origin);
    targetUrl.pathname = incomingUrl.pathname;
    targetUrl.search = incomingUrl.search;
    if (
        targetUrl.origin !== backendOrigin.origin
        || targetUrl.host !== backendOrigin.host
        || targetUrl.protocol !== "https:"
        || targetUrl.username !== ""
        || targetUrl.password !== ""
    ) {
        return jsonError("Gateway configuration error.", 500, { vary: "Origin" });
    }

    const headers = sanitizeForwardHeaders(request, visitorIp, env.API_GATEWAY_SHARED_SECRET);
    const body = (request.method === "GET" || request.method === "HEAD") ? undefined : request.body;

    let upstreamResponse: Response;
    try {
        upstreamResponse = await fetch(targetUrl.toString(), {
            method: request.method,
            headers,
            body,
            redirect: "manual",
        });
    } catch {
        return jsonError("Unable to reach upstream service.", 502, { vary: "Origin" });
    }

    if (upstreamResponse.status >= 300 && upstreamResponse.status < 400) {
        // Never follow redirects; credentials must not be replayed to another origin.
        return jsonError("Unexpected upstream redirect.", 502, { "cache-control": "no-store", vary: "Origin" });
    }

    const responseHeaders = applyCorsHeaders(
        sanitizeResponseHeaders(upstreamResponse.headers),
        originAllowed ? origin : null,
    );
    return new Response(upstreamResponse.body, {
        status: upstreamResponse.status,
        statusText: upstreamResponse.statusText,
        headers: responseHeaders,
    });
}

export default {
    async fetch(request: Request, env: WorkerEnv): Promise<Response> {
        return handleGatewayRequest(request, env);
    },
};
