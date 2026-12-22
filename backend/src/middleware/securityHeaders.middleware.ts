import type { NextFunction, Request, Response } from "express";

/**
 * Sets minimal API-safe security headers.
 * Does not include HSTS/CSP/COEP/COOP/CORP/X-XSS-Protection by design.
 */
export function securityHeaders(
    _req: Request,
    res: Response,
    next: NextFunction,
): void {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader(
        "Permissions-Policy",
        "camera=(), microphone=(), geolocation=()",
    );

    next();
}
