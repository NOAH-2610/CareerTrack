import type { CorsOptions } from "cors";

const REQUIRED_METHODS = ["GET", "HEAD", "POST", "PATCH", "DELETE"] as const;
const REQUIRED_HEADERS = ["Accept", "Content-Type", "Authorization"] as const;

export class CorsConfigError extends Error {
    constructor(message: string) {
        super(message);
        this.name = "CorsConfigError";
    }
}

function isValidHttpOrigin(value: string): boolean {
    let url: URL;
    try {
        url = new URL(value);
    } catch {
        return false;
    }

    if (url.protocol !== "http:" && url.protocol !== "https:") {
        return false;
    }

    // Reject credentials/userinfo.
    if (url.username !== "" || url.password !== "") {
        return false;
    }

    // Reject paths, query strings, and fragments. Origin must be scheme://host[:port] only.
    if (url.pathname !== "/" || url.search !== "" || url.hash !== "") {
        return false;
    }

    // Reject wildcard/empty hostnames.
    if (!url.hostname || url.hostname.includes("*")) {
        return false;
    }

    // Reject backslashes or whitespace that survived parsing (defensive).
    if (value.includes("\\") || /\s/.test(value)) {
        return false;
    }

    // Canonical origin form must match exactly what we were given after trimming.
    // This prevents inputs like "http://localhost:5173/" or default-port variants from being
    // accepted under a different normalized meaning than configured.
    return url.origin === value;
}

function parseAllowedOrigins(raw: string | undefined): string[] {
    if (raw === undefined) {
        throw new CorsConfigError(
            "CORS_ALLOWED_ORIGINS is not configured. Set it to a comma-separated list of allowed origins.",
        );
    }

    const trimmedRaw = raw.trim();
    if (trimmedRaw.length === 0) {
        throw new CorsConfigError(
            "CORS_ALLOWED_ORIGINS is empty. Set it to a comma-separated list of allowed origins.",
        );
    }

    const entries = trimmedRaw.split(",").map((entry) => entry.trim());

    if (entries.some((entry) => entry.length === 0)) {
        throw new CorsConfigError(
            "CORS_ALLOWED_ORIGINS contains an empty entry. Use a comma-separated list of exact origins.",
        );
    }

    const seen = new Set<string>();
    const origins: string[] = [];

    for (const entry of entries) {
        if (entry === "*") {
            throw new CorsConfigError(
                "CORS_ALLOWED_ORIGINS must not contain wildcard origins.",
            );
        }

        if (!isValidHttpOrigin(entry)) {
            throw new CorsConfigError(
                "CORS_ALLOWED_ORIGINS contains an invalid origin. Use exact http/https origins only.",
            );
        }

        if (!seen.has(entry)) {
            seen.add(entry);
            origins.push(entry);
        }
    }

    if (origins.length === 0) {
        throw new CorsConfigError(
            "CORS_ALLOWED_ORIGINS does not contain any valid allowed origins.",
        );
    }

    return origins;
}

/**
 * Builds CORS options from CORS_ALLOWED_ORIGINS.
 *
 * IMPORTANT: Reads process.env only when called so dotenv has already loaded.
 * Do not call this at module import time before dotenv initialization.
 */
export function createCorsOptions(): CorsOptions {
    const allowedOrigins = parseAllowedOrigins(process.env.CORS_ALLOWED_ORIGINS);
    const allowedOriginSet = new Set(allowedOrigins);

    return {
        origin(origin, callback) {
            // Requests without an Origin header (non-browser/server-to-server/curl) are not
            // granted CORS permission. They are not blocked here; route/auth middleware still applies.
            if (origin === undefined) {
                callback(null, false);
                return;
            }

            if (allowedOriginSet.has(origin)) {
                callback(null, true);
                return;
            }

            // Deny CORS permission without throwing an error (no CORS headers will be set).
            callback(null, false);
        },
        methods: [...REQUIRED_METHODS],
        allowedHeaders: [...REQUIRED_HEADERS],
        credentials: false,
        optionsSuccessStatus: 204,
    };
}

export const _internal = {
    isValidHttpOrigin,
    parseAllowedOrigins,
    REQUIRED_METHODS,
    REQUIRED_HEADERS,
};
