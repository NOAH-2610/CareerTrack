import crypto from "node:crypto";
import { isIP } from "node:net";
import type { NextFunction, Request, Response } from "express";

export const GATEWAY_SECRET_HEADER = "x-careertrack-gateway-secret";
export const VISITOR_IP_HEADER = "x-careertrack-visitor-ip";

const GATEWAY_AUTH_MESSAGE = "Gateway authentication required.";
const VISITOR_IDENTITY_MESSAGE = "Validated visitor identity is required.";

declare global {
    namespace Express {
        interface Request {
            gatewayAuthenticated?: boolean;
            visitorIp?: string;
        }
    }
}

function readSingleHeaderValue(value: unknown): string | null {
    if (typeof value === "string") {
        return value;
    }

    // Reject ambiguous multi-value headers.
    return null;
}

function constantTimeSecretMatch(provided: string, expected: string): boolean {
    const providedBuffer = Buffer.from(provided, "utf8");
    const expectedBuffer = Buffer.from(expected, "utf8");

    if (providedBuffer.length !== expectedBuffer.length) {
        // Perform a comparison to avoid an early return on length alone, while
        // still deterministically rejecting the mismatched credential.
        crypto.timingSafeEqual(expectedBuffer, expectedBuffer);
        return false;
    }

    return crypto.timingSafeEqual(providedBuffer, expectedBuffer);
}

export function isValidVisitorIp(value: string): boolean {
    // Reject surrounding whitespace, internal whitespace, commas, and any
    // ambiguous multi-address representation before IP parsing.
    if (value.trim() !== value) {
        return false;
    }
    if (value.length === 0 || value.length > 45) {
        return false;
    }
    if (/[\s,]/.test(value)) {
        return false;
    }

    return isIP(value) !== 0;
}

export function readValidatedVisitorIp(req: Request): string | null {
    const raw = readSingleHeaderValue(req.headers[VISITOR_IP_HEADER]);
    if (raw === null) {
        return null;
    }
    if (!isValidVisitorIp(raw)) {
        return null;
    }

    return raw;
}

function getExpectedGatewaySecret(): string | null {
    const secret = process.env.API_GATEWAY_SHARED_SECRET;
    if (typeof secret !== "string" || secret.trim() === "") {
        return null;
    }

    return secret;
}

export function requireGatewayAuth(
    req: Request,
    res: Response,
    next: NextFunction,
): void {
    const expectedSecret = getExpectedGatewaySecret();
    const providedSecret = readSingleHeaderValue(req.headers[GATEWAY_SECRET_HEADER]);

    if (!expectedSecret || providedSecret === null || providedSecret.length === 0) {
        res.status(401).json({ message: GATEWAY_AUTH_MESSAGE });
        return;
    }

    // Reject obviously malformed credentials before comparison details leak.
    // The constant-time comparison below is still used for same-shape secrets.
    if (providedSecret.trim() !== providedSecret) {
        res.status(401).json({ message: GATEWAY_AUTH_MESSAGE });
        return;
    }

    if (!constantTimeSecretMatch(providedSecret, expectedSecret)) {
        res.status(401).json({ message: GATEWAY_AUTH_MESSAGE });
        return;
    }

    const visitorIp = readValidatedVisitorIp(req);
    if (visitorIp === null) {
        res.status(400).json({ message: VISITOR_IDENTITY_MESSAGE });
        return;
    }

    req.gatewayAuthenticated = true;
    req.visitorIp = visitorIp;
    next();
}
