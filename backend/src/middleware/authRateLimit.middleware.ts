import type { NextFunction, Request, Response } from "express";

interface RateLimitOptions {
    limit: number;
    windowMs: number;
    message: string;
}

// In-memory fixed-window limiter: state is per process and resets on restart.
// Client identity uses the socket peer address only; X-Forwarded-For is not
// parsed or trusted. Behind a reverse proxy this identifies the proxy, so all
// clients share a bucket unless the deployment layer changes addressing.
// This middleware intentionally does not change Express proxy configuration.
//
// Storage is bounded per limiter instance: at most MAX_ENTRIES client keys are
// tracked. Expired entries are removed on access (O(1)). When inserting a new
// key at capacity, the oldest inserted entry is evicted (Map insertion order),
// which keeps memory bounded without scanning the whole map on normal requests.
interface RateLimitEntry {
    count: number;
    resetAt: number;
}

const MAX_RATE_LIMIT_ENTRIES = 10000;

function parsePositiveIntEnv(
    name: string,
    fallback: number,
    max: number,
): number {
    const raw = process.env[name];

    if (raw === undefined || raw.trim() === "") {
        return fallback;
    }

    const value = Number(raw);

    if (!Number.isInteger(value) || value <= 0 || value > max) {
        console.warn(`${name} is invalid; using default value.`);
        return fallback;
    }

    return value;
}

function createAuthRateLimiter(options: RateLimitOptions) {
    const entries = new Map<string, RateLimitEntry>();

    const middleware = function authRateLimiter(
        req: Request,
        res: Response,
        next: NextFunction,
    ): void {
        const clientKey = req.socket.remoteAddress || "unknown";
        const now = Date.now();
        const existing = entries.get(clientKey);

        // Remove expired state on access (O(1)) so expired keys do not linger
        // until a size threshold and do not trigger full-map cleanup.
        if (existing && existing.resetAt <= now) {
            entries.delete(clientKey);
        }

        const entry = entries.get(clientKey);

        if (!entry) {
            // Bound memory deterministically: when at capacity, evict the oldest
            // inserted key (first Map entry). This avoids unbounded growth during
            // distinct-address floods and avoids repeated full-map scans.
            if (entries.size >= MAX_RATE_LIMIT_ENTRIES) {
                const oldestKey = entries.keys().next().value as string | undefined;
                if (oldestKey !== undefined) {
                    entries.delete(oldestKey);
                }
            }

            entries.set(clientKey, {
                count: 1,
                resetAt: now + options.windowMs,
            });
            next();
            return;
        }

        entry.count += 1;

        if (entry.count > options.limit) {
            const retryAfterSeconds = Math.max(
                1,
                Math.ceil((entry.resetAt - now) / 1000),
            );

            res.setHeader("Retry-After", String(retryAfterSeconds));
            res.status(429).json({ message: options.message });
            return;
        }

        next();
    };

    // Exposed for isolated verification only; not used by runtime auth flow.
    (middleware as typeof middleware & { _debug: { entries: Map<string, RateLimitEntry>; maxEntries: number } })._debug = {
        entries,
        maxEntries: MAX_RATE_LIMIT_ENTRIES,
    };

    return middleware;
}

const loginRateLimiter = createAuthRateLimiter({
    limit: parsePositiveIntEnv("AUTH_LOGIN_RATE_LIMIT", 10, 1000),
    windowMs: parsePositiveIntEnv("AUTH_LOGIN_RATE_WINDOW_MS", 15 * 60 * 1000, 24 * 60 * 60 * 1000),
    message: "Too many sign-in attempts. Please try again shortly.",
});

const registerRateLimiter = createAuthRateLimiter({
    limit: parsePositiveIntEnv("AUTH_REGISTER_RATE_LIMIT", 5, 1000),
    windowMs: parsePositiveIntEnv("AUTH_REGISTER_RATE_WINDOW_MS", 60 * 60 * 1000, 24 * 60 * 60 * 1000),
    message: "Too many registration attempts. Please try again shortly.",
});

export { loginRateLimiter, registerRateLimiter };
