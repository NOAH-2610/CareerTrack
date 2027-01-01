import test from "node:test";
import assert from "node:assert/strict";
import type { Request, Response } from "express";
import {
    createAuthRateLimiter,
    loginRateLimiter,
    registerRateLimiter,
} from "./authRateLimit.middleware.ts";

type MockResponse = Response & {
    statusCode: number;
    body: unknown;
    headers: Record<string, string>;
};

function createResponse(): MockResponse {
    const headers: Record<string, string> = {};
    const response = {
        statusCode: 200,
        body: undefined as unknown,
        headers,
        status(code: number) {
            this.statusCode = code;
            return this;
        },
        json(payload: unknown) {
            this.body = payload;
            return this;
        },
        setHeader(name: string, value: string) {
            headers[name.toLowerCase()] = value;
            return this;
        },
    };
    return response as unknown as MockResponse;
}

function createRequest(visitorIp: string | undefined, extras: Record<string, string> = {}): Request {
    const headers: Record<string, string> = { ...extras };
    if (visitorIp !== undefined) {
        headers["x-careertrack-visitor-ip"] = visitorIp;
    }
    return { headers, socket: { remoteAddress: "127.0.0.1" } } as unknown as Request;
}

function runThrough(
    limiter: ReturnType<typeof createAuthRateLimiter>,
    req: Request,
): { next: number; res: MockResponse } {
    const res = createResponse();
    let next = 0;
    limiter(req, res, () => {
        next += 1;
    });
    return { next, res };
}

test("rate limiter: login allows 10 attempts then 11th returns 429 with same message/Retry-After", () => {
    const limiter = createAuthRateLimiter({
        limit: 10,
        windowMs: 15 * 60 * 1000,
        message: "Too many sign-in attempts. Please try again shortly.",
    });
    const req = createRequest("203.0.113.10");

    for (let i = 1; i <= 10; i += 1) {
        const out = runThrough(limiter, req);
        assert.equal(out.next, 1, `attempt ${i} should pass`);
        assert.equal(out.res.statusCode, 200);
    }

    const blocked = runThrough(limiter, req);
    assert.equal(blocked.next, 0);
    assert.equal(blocked.res.statusCode, 429);
    assert.deepEqual(blocked.res.body, {
        message: "Too many sign-in attempts. Please try again shortly.",
    });
    assert.ok(blocked.res.headers["retry-after"]);
    assert.match(blocked.res.headers["retry-after"], /^[1-9]\d*$/);
});

test("rate limiter: register allows 5 attempts then 6th returns 429", () => {
    const limiter = createAuthRateLimiter({
        limit: 5,
        windowMs: 60 * 60 * 1000,
        message: "Too many registration attempts. Please try again shortly.",
    });
    const req = createRequest("203.0.113.20");

    for (let i = 1; i <= 5; i += 1) {
        const out = runThrough(limiter, req);
        assert.equal(out.next, 1, `attempt ${i} should pass`);
    }

    const blocked = runThrough(limiter, req);
    assert.equal(blocked.next, 0);
    assert.equal(blocked.res.statusCode, 429);
    assert.deepEqual(blocked.res.body, {
        message: "Too many registration attempts. Please try again shortly.",
    });
    assert.ok(blocked.res.headers["retry-after"]);
});

test("rate limiter: different visitor IPs get independent buckets", () => {
    const limiter = createAuthRateLimiter({
        limit: 2,
        windowMs: 60_000,
        message: "Too many sign-in attempts. Please try again shortly.",
    });

    const a = createRequest("203.0.113.1");
    const b = createRequest("203.0.113.2");

    assert.equal(runThrough(limiter, a).next, 1);
    assert.equal(runThrough(limiter, a).next, 1);
    const aBlocked = runThrough(limiter, a);
    assert.equal(aBlocked.next, 0);
    assert.equal(aBlocked.res.statusCode, 429);

    // B is unaffected by A's exhaustion.
    assert.equal(runThrough(limiter, b).next, 1);
    assert.equal(runThrough(limiter, b).next, 1);
    const bBlocked = runThrough(limiter, b);
    assert.equal(bBlocked.next, 0);
    assert.equal(bBlocked.res.statusCode, 429);
});

test("rate limiter: repeated requests from one IP share a single bucket", () => {
    const limiter = createAuthRateLimiter({
        limit: 3,
        windowMs: 60_000,
        message: "Too many sign-in attempts. Please try again shortly.",
    });
    const reqA = createRequest("203.0.113.55");
    const reqB = createRequest("203.0.113.55"); // same identity, different request object

    assert.equal(runThrough(limiter, reqA).next, 1);
    assert.equal(runThrough(limiter, reqB).next, 1);
    assert.equal(runThrough(limiter, reqA).next, 1);
    assert.equal(runThrough(limiter, reqB).res.statusCode, 429);
});

test("rate limiter: missing visitor IP is rejected before controller execution (fail closed)", () => {
    const limiter = createAuthRateLimiter({
        limit: 10,
        windowMs: 60_000,
        message: "Too many sign-in attempts. Please try again shortly.",
    });
    const req = createRequest(undefined);
    const out = runThrough(limiter, req);
    assert.equal(out.next, 0);
    assert.equal(out.res.statusCode, 400);
    assert.deepEqual(out.res.body, { message: "Validated visitor identity is required." });
});

test("rate limiter: invalid visitor IP is rejected before controller execution", () => {
    const limiter = createAuthRateLimiter({
        limit: 10,
        windowMs: 60_000,
        message: "Too many sign-in attempts. Please try again shortly.",
    });
    const bads = ["999.1.1.1", "not-an-ip", "203.0.113.1, 203.0.113.2", " 203.0.113.1", "203.0.113.1 "];
    for (const bad of bads) {
        const out = runThrough(limiter, createRequest(bad));
        assert.equal(out.next, 0, `bad ip ${JSON.stringify(bad)} must be rejected`);
        assert.equal(out.res.statusCode, 400);
    }
});

test("rate limiter: forged forwarding headers do not create an identity when gateway visitor IP is absent", () => {
    const limiter = createAuthRateLimiter({
        limit: 10,
        windowMs: 60_000,
        message: "Too many sign-in attempts. Please try again shortly.",
    });
    const req = createRequest(undefined, {
        "x-forwarded-for": "198.51.100.77",
        "cf-connecting-ip": "198.51.100.77",
    });
    const out = runThrough(limiter, req);
    assert.equal(out.next, 0);
    assert.equal(out.res.statusCode, 400);
});

test("exported limiter defaults remain intact (login 10/15min, register 5/60min)", () => {
    // Preserve configured defaults and response contract on the actual exported limiters.
    process.env.AUTH_LOGIN_RATE_LIMIT = "";
    process.env.AUTH_LOGIN_RATE_WINDOW_MS = "";
    process.env.AUTH_REGISTER_RATE_LIMIT = "";
    process.env.AUTH_REGISTER_RATE_WINDOW_MS = "";

    const loginReq = createRequest("198.51.100.10");
    for (let i = 0; i < 10; i += 1) {
        assert.equal(runThrough(loginRateLimiter, loginReq).next, 1);
    }
    const loginBlocked = runThrough(loginRateLimiter, loginReq);
    assert.equal(loginBlocked.res.statusCode, 429);
    assert.deepEqual(loginBlocked.res.body, {
        message: "Too many sign-in attempts. Please try again shortly.",
    });

    const regReq = createRequest("198.51.100.11");
    for (let i = 0; i < 5; i += 1) {
        assert.equal(runThrough(registerRateLimiter, regReq).next, 1);
    }
    const regBlocked = runThrough(registerRateLimiter, regReq);
    assert.equal(regBlocked.res.statusCode, 429);
    assert.deepEqual(regBlocked.res.body, {
        message: "Too many registration attempts. Please try again shortly.",
    });
});
