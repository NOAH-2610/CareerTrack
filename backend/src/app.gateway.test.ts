import test from "node:test";
import assert from "node:assert/strict";

type FetchResponse = {
    status: number;
    body: unknown;
    headers: Headers;
};

async function startApp() {
    process.env.API_GATEWAY_SHARED_SECRET = "test-gateway-secret";
    process.env.CORS_ALLOWED_ORIGINS = "https://app.example.com";
    process.env.DATABASE_URL = "postgresql://user:pass@localhost:5432/db?schema=public";
    process.env.JWT_SECRET = "test-jwt-secret";

    const mod = await import("./app.ts");
    const app = mod.createApp();
    const server = app.listen(0);
    const address = server.address();
    if (!address || typeof address === "string") {
        throw new Error("Failed to bind test server");
    }
    const baseUrl = `http://127.0.0.1:${address.port}`;
    return { server, baseUrl };
}

async function stopApp(server: { close: (cb: () => void) => void }) {
    await new Promise<void>((resolve) => server.close(() => resolve()));
}

async function req(
    baseUrl: string,
    path: string,
    init: RequestInit = {},
): Promise<FetchResponse> {
    const res = await fetch(`${baseUrl}${path}`, init);
    const text = await res.text();
    let body: unknown = text;
    try {
        body = text ? JSON.parse(text) : undefined;
    } catch {
        body = text;
    }
    return { status: res.status, body, headers: res.headers };
}

const protectedCases: Array<{ method: string; path: string; body?: unknown }> = [
    { method: "GET", path: "/" },
    { method: "GET", path: "/db" },
    { method: "GET", path: "/health/db" },
    { method: "POST", path: "/auth/register", body: { name: "A", email: "a@b.com", password: "password123" } },
    { method: "POST", path: "/auth/login", body: { email: "a@b.com", password: "password123" } },
    { method: "GET", path: "/auth/me" },
    { method: "GET", path: "/companies" },
    { method: "POST", path: "/companies", body: { name: "Acme" } },
    { method: "GET", path: "/companies/1" },
    { method: "PATCH", path: "/companies/1", body: { name: "Acme2" } },
    { method: "DELETE", path: "/companies/1" },
    { method: "GET", path: "/applications" },
    { method: "POST", path: "/applications", body: {} },
    { method: "GET", path: "/applications/1" },
    { method: "PATCH", path: "/applications/1", body: {} },
    { method: "DELETE", path: "/applications/1" },
    { method: "GET", path: "/interviews" },
    { method: "POST", path: "/applications/1/interviews", body: {} },
    { method: "GET", path: "/applications/1/interviews" },
    { method: "GET", path: "/applications/1/interviews/2" },
    { method: "PATCH", path: "/applications/1/interviews/2", body: {} },
    { method: "DELETE", path: "/applications/1/interviews/2" },
    { method: "POST", path: "/applications/1/notes", body: { content: "hi" } },
    { method: "GET", path: "/applications/1/notes" },
    { method: "GET", path: "/applications/1/notes/2" },
    { method: "PATCH", path: "/applications/1/notes/2", body: { content: "hi" } },
    { method: "DELETE", path: "/applications/1/notes/2" },
];

test("public health endpoint remains accessible without gateway credentials", async () => {
    const { server, baseUrl } = await startApp();
    try {
        for (const path of ["/health", "/health/"]) {
            const res = await req(baseUrl, path);
            assert.equal(res.status, 200, `${path} should be public`);
            assert.deepEqual(res.body, { message: "CareerTrack API is running" });
        }
    } finally {
        await stopApp(server);
    }
});

test("direct Render-style requests to application API routes are rejected (no gateway secret)", async () => {
    const { server, baseUrl } = await startApp();
    try {
        for (const c of protectedCases) {
            const res = await req(baseUrl, c.path, {
                method: c.method,
                headers: c.body ? { "content-type": "application/json" } : undefined,
                body: c.body ? JSON.stringify(c.body) : undefined,
            });
            assert.equal(res.status, 401, `${c.method} ${c.path} should require gateway auth`);
            assert.deepEqual(res.body, { message: "Gateway authentication required." });
        }
    } finally {
        await stopApp(server);
    }
});

test("forged internal headers without valid secret do not bypass gateway auth", async () => {
    const { server, baseUrl } = await startApp();
    try {
        const res = await req(baseUrl, "/auth/login", {
            method: "POST",
            headers: {
                "content-type": "application/json",
                "x-careertrack-visitor-ip": "203.0.113.50",
                "x-forwarded-for": "198.51.100.8",
                "cf-connecting-ip": "198.51.100.8",
            },
            body: JSON.stringify({ email: "a@b.com", password: "password123" }),
        });
        assert.equal(res.status, 401);
        assert.deepEqual(res.body, { message: "Gateway authentication required." });
    } finally {
        await stopApp(server);
    }
});

test("valid gateway secret but missing/invalid visitor IP is rejected before controller execution", async () => {
    const { server, baseUrl } = await startApp();
    try {
        const missing = await req(baseUrl, "/auth/register", {
            method: "POST",
            headers: {
                "content-type": "application/json",
                "x-careertrack-gateway-secret": "test-gateway-secret",
            },
            body: JSON.stringify({ name: "A", email: "a@b.com", password: "password123" }),
        });
        assert.equal(missing.status, 400);
        assert.deepEqual(missing.body, { message: "Validated visitor identity is required." });

        const invalid = await req(baseUrl, "/auth/login", {
            method: "POST",
            headers: {
                "content-type": "application/json",
                "x-careertrack-gateway-secret": "test-gateway-secret",
                "x-careertrack-visitor-ip": "203.0.113.1, 203.0.113.2",
            },
            body: JSON.stringify({ email: "a@b.com", password: "password123" }),
        });
        assert.equal(invalid.status, 400);
        assert.deepEqual(invalid.body, { message: "Validated visitor identity is required." });
    } finally {
        await stopApp(server);
    }
});

test("valid gateway-authenticated request reaches the route handler (not blocked by gateway)", async () => {
    const { server, baseUrl } = await startApp();
    try {
        // Invalid body causes controller-level 400; this proves gateway allowed it through.
        const res = await req(baseUrl, "/auth/login", {
            method: "POST",
            headers: {
                "content-type": "application/json",
                "x-careertrack-gateway-secret": "test-gateway-secret",
                "x-careertrack-visitor-ip": "203.0.113.77",
            },
            body: JSON.stringify({}),
        });
        assert.equal(res.status, 400);
        assert.deepEqual(res.body, { message: "Email and password are required." });
    } finally {
        await stopApp(server);
    }
});
