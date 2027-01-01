import test from "node:test";
import assert from "node:assert/strict";
import type { Request, Response } from "express";
import { requireGatewayAuth } from "./gatewayAuth.middleware.ts";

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
        },
    };

    return response as unknown as MockResponse;
}

function createRequest(
    headers: Record<string, string | string[] | undefined>,
): Request {
    return { headers, socket: { remoteAddress: "127.0.0.1" } } as unknown as Request;
}

const VALID_IPV4 = "203.0.113.10";
const VALID_IPV6 = "2001:db8::10";

test("gateway auth: accepts correct secret and valid IPv4 visitor IP", () => {
    process.env.API_GATEWAY_SHARED_SECRET = "top-secret-value";
    const req = createRequest({
        "x-careertrack-gateway-secret": "top-secret-value",
        "x-careertrack-visitor-ip": VALID_IPV4,
    });
    const res = createResponse();
    let nextCalled = 0;

    requireGatewayAuth(req, res, () => {
        nextCalled += 1;
    });

    assert.equal(nextCalled, 1);
    assert.equal(res.statusCode, 200);
    assert.equal(req.visitorIp, VALID_IPV4);
    assert.equal(req.gatewayAuthenticated, true);
});

test("gateway auth: accepts valid IPv6 visitor IP", () => {
    process.env.API_GATEWAY_SHARED_SECRET = "top-secret-value";
    const req = createRequest({
        "x-careertrack-gateway-secret": "top-secret-value",
        "x-careertrack-visitor-ip": VALID_IPV6,
    });
    const res = createResponse();
    let nextCalled = 0;

    requireGatewayAuth(req, res, () => {
        nextCalled += 1;
    });

    assert.equal(nextCalled, 1);
    assert.equal(req.visitorIp, VALID_IPV6);
});

test("gateway auth: rejects missing credential (direct Render request)", () => {
    process.env.API_GATEWAY_SHARED_SECRET = "top-secret-value";
    const req = createRequest({ "x-careertrack-visitor-ip": VALID_IPV4 });
    const res = createResponse();
    let nextCalled = 0;

    requireGatewayAuth(req, res, () => {
        nextCalled += 1;
    });

    assert.equal(nextCalled, 0);
    assert.equal(res.statusCode, 401);
    assert.deepEqual(res.body, { message: "Gateway authentication required." });
    assert.equal(req.visitorIp, undefined);
});

test("gateway auth: rejects empty credential", () => {
    process.env.API_GATEWAY_SHARED_SECRET = "top-secret-value";
    const req = createRequest({
        "x-careertrack-gateway-secret": "",
        "x-careertrack-visitor-ip": VALID_IPV4,
    });
    const res = createResponse();
    let nextCalled = 0;
    requireGatewayAuth(req, res, () => { nextCalled += 1; });
    assert.equal(nextCalled, 0);
    assert.equal(res.statusCode, 401);
});

test("gateway auth: rejects incorrect credential", () => {
    process.env.API_GATEWAY_SHARED_SECRET = "top-secret-value";
    const req = createRequest({
        "x-careertrack-gateway-secret": "wrong-secret-value",
        "x-careertrack-visitor-ip": VALID_IPV4,
    });
    const res = createResponse();
    let nextCalled = 0;
    requireGatewayAuth(req, res, () => { nextCalled += 1; });
    assert.equal(nextCalled, 0);
    assert.equal(res.statusCode, 401);
    assert.deepEqual(res.body, { message: "Gateway authentication required." });
});

test("gateway auth: rejects incorrect credential length", () => {
    process.env.API_GATEWAY_SHARED_SECRET = "top-secret-value";
    const req = createRequest({
        "x-careertrack-gateway-secret": "short",
        "x-careertrack-visitor-ip": VALID_IPV4,
    });
    const res = createResponse();
    let nextCalled = 0;
    requireGatewayAuth(req, res, () => { nextCalled += 1; });
    assert.equal(nextCalled, 0);
    assert.equal(res.statusCode, 401);
});

test("gateway auth: rejects old credential after rotation (only current secret accepted)", () => {
    process.env.API_GATEWAY_SHARED_SECRET = "new-rotated-secret";
    const req = createRequest({
        "x-careertrack-gateway-secret": "old-secret",
        "x-careertrack-visitor-ip": VALID_IPV4,
    });
    const res = createResponse();
    let nextCalled = 0;
    requireGatewayAuth(req, res, () => { nextCalled += 1; });
    assert.equal(nextCalled, 0);
    assert.equal(res.statusCode, 401);
});

test("gateway auth: rejects missing visitor IP after valid secret", () => {
    process.env.API_GATEWAY_SHARED_SECRET = "top-secret-value";
    const req = createRequest({
        "x-careertrack-gateway-secret": "top-secret-value",
    });
    const res = createResponse();
    let nextCalled = 0;
    requireGatewayAuth(req, res, () => { nextCalled += 1; });
    assert.equal(nextCalled, 0);
    assert.equal(res.statusCode, 400);
    assert.deepEqual(res.body, { message: "Validated visitor identity is required." });
});

test("gateway auth: rejects invalid IPv4 visitor IP", () => {
    process.env.API_GATEWAY_SHARED_SECRET = "top-secret-value";
    const req = createRequest({
        "x-careertrack-gateway-secret": "top-secret-value",
        "x-careertrack-visitor-ip": "999.999.999.999",
    });
    const res = createResponse();
    let nextCalled = 0;
    requireGatewayAuth(req, res, () => { nextCalled += 1; });
    assert.equal(nextCalled, 0);
    assert.equal(res.statusCode, 400);
});

test("gateway auth: rejects invalid IPv6 visitor IP", () => {
    process.env.API_GATEWAY_SHARED_SECRET = "top-secret-value";
    const req = createRequest({
        "x-careertrack-gateway-secret": "top-secret-value",
        "x-careertrack-visitor-ip": "gggg::1",
    });
    const res = createResponse();
    let nextCalled = 0;
    requireGatewayAuth(req, res, () => { nextCalled += 1; });
    assert.equal(nextCalled, 0);
    assert.equal(res.statusCode, 400);
});

test("gateway auth: rejects multiple IP addresses / ambiguous value", () => {
    process.env.API_GATEWAY_SHARED_SECRET = "top-secret-value";
    const req = createRequest({
        "x-careertrack-gateway-secret": "top-secret-value",
        "x-careertrack-visitor-ip": "203.0.113.10, 198.51.100.2",
    });
    const res = createResponse();
    let nextCalled = 0;
    requireGatewayAuth(req, res, () => { nextCalled += 1; });
    assert.equal(nextCalled, 0);
    assert.equal(res.statusCode, 400);
});

test("gateway auth: rejects forged/spoofed XFF-style content in visitor IP header", () => {
    process.env.API_GATEWAY_SHARED_SECRET = "top-secret-value";
    const req = createRequest({
        "x-careertrack-gateway-secret": "top-secret-value",
        "x-careertrack-visitor-ip": "198.51.100.9",
        "x-forwarded-for": "203.0.113.99",
        "cf-connecting-ip": "203.0.113.99",
    });
    const res = createResponse();
    let nextCalled = 0;
    requireGatewayAuth(req, res, () => { nextCalled += 1; });
    // The gateway-supplied visitor IP is valid and is the only accepted identity source.
    assert.equal(nextCalled, 1);
    assert.equal(req.visitorIp, "198.51.100.9");
});

test("gateway auth: direct Render request with forged visitor identity header but no secret is rejected", () => {
    process.env.API_GATEWAY_SHARED_SECRET = "top-secret-value";
    const req = createRequest({
        "x-careertrack-visitor-ip": "198.51.100.9",
        "x-forwarded-for": "203.0.113.99",
    });
    const res = createResponse();
    let nextCalled = 0;
    requireGatewayAuth(req, res, () => { nextCalled += 1; });
    assert.equal(nextCalled, 0);
    assert.equal(res.statusCode, 401);
});

test("gateway auth: rejects malformed non-string/multi-value header shapes", () => {
    process.env.API_GATEWAY_SHARED_SECRET = "top-secret-value";
    const req = createRequest({
        "x-careertrack-gateway-secret": ["top-secret-value", "top-secret-value"] as unknown as string,
        "x-careertrack-visitor-ip": VALID_IPV4,
    });
    const res = createResponse();
    let nextCalled = 0;
    requireGatewayAuth(req, res, () => { nextCalled += 1; });
    assert.equal(nextCalled, 0);
    assert.equal(res.statusCode, 401);
});
