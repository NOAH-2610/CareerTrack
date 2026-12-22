import type { NextFunction, Request, Response } from "express";

type HttpLikeError = {
    status?: unknown;
    statusCode?: unknown;
    type?: unknown;
    expose?: unknown;
};

function getStatus(err: HttpLikeError): number | undefined {
    if (typeof err.status === "number" && Number.isInteger(err.status)) {
        return err.status;
    }
    if (typeof err.statusCode === "number" && Number.isInteger(err.statusCode)) {
        return err.statusCode;
    }
    return undefined;
}

/**
 * Centralized parser/body error handling.
 * - Malformed JSON -> 400
 * - Oversized JSON/body -> 413
 * Unrelated errors are delegated to default Express error handling.
 */
export function requestErrorHandler(
    err: unknown,
    _req: Request,
    res: Response,
    next: NextFunction,
): void {
    if (!err || typeof err !== "object") {
        next(err);
        return;
    }

    const error = err as HttpLikeError;
    const status = getStatus(error);
    const type = typeof error.type === "string" ? error.type : undefined;

    // body-parser / raw-body oversized payload.
    if (status === 413 && type === "entity.too.large") {
        res.status(413).json({
            message: "Request body is too large.",
        });
        return;
    }

    // body-parser JSON parse failure (malformed JSON).
    if (status === 400 && type === "entity.parse.failed") {
        res.status(400).json({
            message: "Malformed JSON request body.",
        });
        return;
    }

    next(err);
}
