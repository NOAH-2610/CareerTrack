import test from "node:test";
import assert from "node:assert/strict";
import worker, { GATEWAY_SECRET_HEADER, VISITOR_IP_HEADER, handleGatewayRequest } from "./index.ts";

const BACKEND_ORIGIN = "https://backend.example.onrender.com";
const SECRET = "shared-gateway-secret";
const CF_CONNECTING_IP = "cf-connecting-ip";

type RequestInitWithHeaders = RequestInit & { headers?: Record<string, string> };

function makeRequest(url: string, init: RequestInitWithHeaders = {}): Request {
    const headers = new Headers(init.headers || {});
    return new Request(url, { ...init, headers });
}

function env(overrides: Partial<{ BACKEND_ORIGIN: string; API_GATEWAY_SHARED_SECRET: string; CORS_ALLOWED_ORIGINS: string }> = {}) {
    return {
        BACKEND_ORIGIN,
        API_GATEWAY_SHARED_SECRET: SECRET,
        CORS_ALLOWED_ORIGINS: "https://app.example.com",
        ...overrides,
    };
}

function varyTokens(headers: Headers): string[] {
    return (headers.get("vary") || "")
        .split(",")
        .map((token) => token.trim().toLowerCase())
        .filter((token) => token.length > 0);
}

function countVaryOrigin(headers: Headers): number {
    return varyTokens(headers).filter((token) => token === "origin").length;
}

async function withMockFetch<T>(
    mock: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>,
    fn: () => Promise<T>,
): Promise<T> {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = mock as typeof fetch;
    try {
        return await fn();
    } finally {
        globalThis.fetch = originalFetch;
    }
}

function requestFromFetchInput(input: RequestInfo | URL, init?: RequestInit): Request {
    // Node's fetch provides a RequestInit that may include a body; Request() requires duplex in that case.
    if (input instanceof Request && !init) {
        return new Request(input);
    }
    const opts: RequestInit & { duplex?: "half" } = { ...(init || {}) };
    if (opts.body !== undefined && opts.body !== null) {
        opts.duplex = "half";
    }
    return new Request(input as RequestInfo, opts);
}

test("worker: forwards valid incoming CF-Connecting-IP and preserves method/path/query/body/Authorization; strips caller internal headers", async () => {
    let seen: { url: string; method: string; body: string; auth: string | null; gw: string | null; vip: string | null; xff: string | null; originalVisitor: string | null } | null = null;
    await withMockFetch(async (input, init) => {
        const req = requestFromFetchInput(input, init);
        seen = {
            url: req.url,
            method: req.method,
            body: await req.text(),
            auth: req.headers.get("authorization"),
            gw: req.headers.get(GATEWAY_SECRET_HEADER),
            vip: req.headers.get(VISITOR_IP_HEADER),
            xff: req.headers.get("x-forwarded-for"),
            originalVisitor: req.headers.get("cf-connecting-ip"),
        };
        return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "content-type": "application/json" } });
    }, async () => {
        const res = await handleGatewayRequest(makeRequest("https://gateway.example.com/auth/login?next=%2Fdashboard", {
            method: "POST",
            headers: {
                "authorization": "Bearer user-jwt-token",
                "content-type": "application/json",
                "x-forwarded-for": "198.51.100.200",
                "x-careertrack-visitor-ip": "198.51.100.201",
                "x-careertrack-gateway-secret": "browser-supplied-secret",
                "cf-connecting-ip": "203.0.113.77",
            },
            body: JSON.stringify({ email: "a@b.com", password: "pw" }),
        }), env());

        assert.equal(res.status, 200);
        assert.deepEqual(await res.json(), { ok: true });
        assert.ok(seen);
        assert.equal(seen.url, "https://backend.example.onrender.com/auth/login?next=%2Fdashboard");
        assert.equal(seen.method, "POST");
        assert.deepEqual(JSON.parse(seen.body), { email: "a@b.com", password: "pw" });
        assert.equal(seen.auth, "Bearer user-jwt-token");
        assert.equal(seen.gw, SECRET);
        assert.equal(seen.vip, "203.0.113.77");
        // Non-trust XFF is preserved as a normal header (not used for identity); internal trust headers are overwritten/stripped.
        assert.equal(seen.xff, "198.51.100.200");
        // CF-Connecting-IP from original request is forwarded as a normal header value too (harmless); identity source is this header.
        assert.equal(seen.originalVisitor, "203.0.113.77");
        assert.equal(res.headers.get("cache-control"), "no-store");
    });
});

test("worker: browser-supplied X-CareerTrack-Visitor-IP cannot override CF-Connecting-IP source", async () => {
    let seenVisitor: string | null = null;
    await withMockFetch(async (input, init) => {
        const req = requestFromFetchInput(input, init);
        seenVisitor = req.headers.get(VISITOR_IP_HEADER);
        return new Response("ok", { status: 200 });
    }, async () => {
        const res = await handleGatewayRequest(makeRequest("https://gateway.example.com/companies", {
            method: "GET",
            headers: {
                [VISITOR_IP_HEADER]: "198.51.100.99",
                [CF_CONNECTING_IP]: "203.0.113.10",
            },
        }), env());
        assert.equal(res.status, 200);
        assert.equal(seenVisitor, "203.0.113.10");
    });
});

test("worker: browser-supplied X-Forwarded-For cannot override CF-Connecting-IP source", async () => {
    let seenVisitor: string | null = null;
    await withMockFetch(async (input, init) => {
        const req = requestFromFetchInput(input, init);
        seenVisitor = req.headers.get(VISITOR_IP_HEADER);
        return new Response("ok", { status: 200 });
    }, async () => {
        const res = await handleGatewayRequest(makeRequest("https://gateway.example.com/companies", {
            method: "GET",
            headers: {
                "x-forwarded-for": "198.51.100.99, 10.0.0.1",
                [CF_CONNECTING_IP]: "203.0.113.10",
            },
        }), env());
        assert.equal(res.status, 200);
        assert.equal(seenVisitor, "203.0.113.10");
    });
});

test("worker: source is incoming CF-Connecting-IP, not caller-supplied internal visitor IP when CF-Connecting-IP is absent", async () => {
    const originalFetch = globalThis.fetch;
    let called = false;
    globalThis.fetch = (async () => {
        called = true;
        return new Response("ok", { status: 200 });
    }) as typeof fetch;
    try {
        const res = await handleGatewayRequest(makeRequest("https://gateway.example.com/auth/login", {
            method: "POST",
            headers: {
                "content-type": "application/json",
                [VISITOR_IP_HEADER]: "203.0.113.77", // caller-supplied internal header only
            },
            body: JSON.stringify({}),
        }), env());
        assert.equal(called, false);
        assert.equal(res.status, 400);
        assert.deepEqual(await res.json(), { message: "Validated visitor identity is required." });
    } finally {
        globalThis.fetch = originalFetch;
    }
});

test("worker: rejects missing visitor identity (fail closed)", async () => {
    const originalFetch = globalThis.fetch;
    let called = false;
    globalThis.fetch = (async () => { called = true; return new Response("ok"); }) as typeof fetch;
    try {
        const res = await handleGatewayRequest(makeRequest("https://gateway.example.com/health", { method: "GET" }), env());
        assert.equal(called, false);
        assert.equal(res.status, 400);
        assert.deepEqual(await res.json(), { message: "Validated visitor identity is required." });
    } finally {
        globalThis.fetch = originalFetch;
    }
});

test("worker: rejects malformed and ambiguous CF-Connecting-IP values (fail closed)", async () => {
    const badValues = [
        "",
        "   ",
        "203.0.113.1, 203.0.113.2",
        "203.0.113.1 203.0.113.2",
        "not-an-ip",
        "256.1.1.1",
        "203.0.113.1:1234",
        "[2001:db8::1]",
        "2001:db8::1::2",
        "12345::1",
        "2001:db8::gggg",
        "203.0.113",
        "001.2.3.4",
        "2001:db8::1%eth0",
        "abcd:efgh::1",
        "1.2.3.4.5",
        "::ffff:999.0.0.1",
    ];
    for (const bad of badValues) {
        let called = false;
        const originalFetch = globalThis.fetch;
        globalThis.fetch = (async () => { called = true; return new Response("ok"); }) as typeof fetch;
        try {
            const res = await handleGatewayRequest(makeRequest("https://gateway.example.com/auth/login", {
                method: "POST",
                headers: { [CF_CONNECTING_IP]: bad },
            }), env());
            assert.equal(called, false, `upstream must not be called for bad value: ${JSON.stringify(bad)}`);
            assert.equal(res.status, 400, `bad value should fail closed: ${JSON.stringify(bad)}`);
            assert.deepEqual(await res.json(), { message: "Validated visitor identity is required." });
        } finally {
            globalThis.fetch = originalFetch;
        }
    }
});

test("worker: strips caller-supplied gateway secret and uses configured secret", async () => {
    let seenSecret: string | null = null;
    await withMockFetch(async (input, init) => {
        const req = requestFromFetchInput(input, init);
        seenSecret = req.headers.get(GATEWAY_SECRET_HEADER);
        return new Response("ok", { status: 200 });
    }, async () => {
        const res = await handleGatewayRequest(makeRequest("https://gateway.example.com/companies", {
            method: "GET",
            headers: {
                [GATEWAY_SECRET_HEADER]: "attacker-secret",
                [CF_CONNECTING_IP]: "2001:db8::1",
            },
        }), env());
        assert.equal(res.status, 200);
        assert.equal(seenSecret, SECRET);
    });
});

test("worker: handles CORS preflight", async () => {
    const originalFetch = globalThis.fetch;
    let called = false;
    globalThis.fetch = (async () => { called = true; return new Response("bad"); }) as typeof fetch;
    try {
        const res = await handleGatewayRequest(makeRequest("https://gateway.example.com/auth/login", {
            method: "OPTIONS",
            headers: { "origin": "https://app.example.com", [CF_CONNECTING_IP]: "203.0.113.5" },
        }), env());
        assert.equal(called, false);
        assert.equal(res.status, 204);
        assert.equal(res.headers.get("access-control-allow-origin"), "https://app.example.com");
        assert.match(res.headers.get("access-control-allow-methods") || "", /POST/);
        assert.match(res.headers.get("access-control-allow-headers") || "", /Authorization/i);
    } finally {
        globalThis.fetch = originalFetch;
    }
});

test("worker: rejects upstream redirect responses", async () => {
    await withMockFetch(async () => new Response(null, {
        status: 302,
        headers: { location: "https://evil.example.com/steal" },
    }), async () => {
        const res = await handleGatewayRequest(makeRequest("https://gateway.example.com/auth/login", {
            method: "POST",
            headers: { [CF_CONNECTING_IP]: "203.0.113.9" },
        }), env());
        assert.equal(res.status, 502);
        assert.deepEqual(await res.json(), { message: "Unexpected upstream redirect." });
        assert.equal(res.headers.get("cache-control"), "no-store");
    });
});

test("worker: normalizes malformed upstream 3xx to safe 502 (no redirect follow, no location leak)", async () => {
    await withMockFetch(async () => new Response("moved", {
        status: 302,
        headers: { "location": "https://evil.example.com", "x-upstream": "secret" },
    }), async () => {
        const res = await handleGatewayRequest(makeRequest("https://gateway.example.com/auth/login", {
            method: "POST",
            headers: { [CF_CONNECTING_IP]: "203.0.113.9" },
        }), env());
        assert.equal(res.status, 502);
        assert.equal(res.headers.get("location"), null);
        assert.equal(res.headers.get("x-upstream"), null);
        assert.deepEqual(await res.json(), { message: "Unexpected upstream redirect." });
    });
});

test("worker: missing config fails closed (no secret / bad origin)", async () => {
    const r1 = await handleGatewayRequest(makeRequest("https://gateway.example.com/health", {
        method: "GET",
        headers: { [CF_CONNECTING_IP]: "203.0.113.1" },
    }), env({ API_GATEWAY_SHARED_SECRET: "" }));
    assert.equal(r1.status, 500);
    assert.deepEqual(await r1.json(), { message: "Gateway configuration error." });

    const r2 = await handleGatewayRequest(makeRequest("https://gateway.example.com/health", {
        method: "GET",
        headers: { [CF_CONNECTING_IP]: "203.0.113.1" },
    }), env({ BACKEND_ORIGIN: "http://insecure.example.com" }));
    assert.equal(r2.status, 500);
    assert.deepEqual(await r2.json(), { message: "Gateway configuration error." });
});

test("worker: upstream fetch failure returns 502 without leaking internals", async () => {
    await withMockFetch(async () => { throw new Error("socket boom"); }, async () => {
        const res = await handleGatewayRequest(makeRequest("https://gateway.example.com/companies", {
            method: "GET",
            headers: { [CF_CONNECTING_IP]: "203.0.113.1" },
        }), env());
        assert.equal(res.status, 502);
        assert.deepEqual(await res.json(), { message: "Unable to reach upstream service." });
    });
});

test("worker: no direct-origin fallback (never uses caller destination)", async () => {
    let seenUrl = "";
    await withMockFetch(async (input) => {
        seenUrl = String(input);
        return new Response("ok", { status: 200 });
    }, async () => {
        await handleGatewayRequest(makeRequest("https://gateway.example.com/evil?target=http://169.254.169.254/", {
            method: "GET",
            headers: { [CF_CONNECTING_IP]: "203.0.113.1" },
        }), env());
        // Upstream target is always the fixed configured backend origin; caller cannot select destination.
        const forwarded = new URL(seenUrl);
        const backend = new URL(BACKEND_ORIGIN);
        assert.equal(forwarded.origin, backend.origin);
        assert.equal(forwarded.pathname, "/evil");
        assert.equal(forwarded.searchParams.get("target"), "http://169.254.169.254/");
    });
});

test("worker: does not cache authenticated API responses", async () => {
    await withMockFetch(async () => new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "content-type": "application/json", "cache-control": "public, max-age=3600" },
    }), async () => {
        const res = await handleGatewayRequest(makeRequest("https://gateway.example.com/companies", {
            method: "GET",
            headers: { authorization: "Bearer x", [CF_CONNECTING_IP]: "203.0.113.1" },
        }), env());
        assert.equal(res.status, 200);
        assert.equal(res.headers.get("cache-control"), "no-store");
    });
});

test("worker default export fetch delegates", async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () => new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "content-type": "application/json" } })) as typeof fetch;
    try {
        const res = await worker.fetch(makeRequest("https://gateway.example.com/health", {
            method: "GET",
            headers: { [CF_CONNECTING_IP]: "203.0.113.44" },
        }), env());
        assert.equal(res.status, 200);
    } finally {
        globalThis.fetch = originalFetch;
    }
});

test("worker CORS: allowed preflight returns exact allowlist headers without ACAC or upstream fetch", async () => {
    let calls = 0;
    await withMockFetch(async () => { calls += 1; return new Response("bad"); }, async () => {
        const res = await handleGatewayRequest(makeRequest("https://gateway.example.com/auth/login", {
            method: "OPTIONS",
            headers: {
                origin: "https://app.example.com",
                "access-control-request-method": "POST",
                "access-control-request-headers": "authorization,content-type",
                [CF_CONNECTING_IP]: "203.0.113.5",
            },
        }), env());
        assert.equal(calls, 0);
        assert.equal(res.status, 204);
        assert.equal(res.headers.get("access-control-allow-origin"), "https://app.example.com");
        assert.equal(res.headers.get("access-control-allow-credentials"), null);
        assert.ok((res.headers.get("access-control-allow-methods") || "").includes("POST"));
        assert.ok((res.headers.get("access-control-allow-headers") || "").toLowerCase().includes("authorization"));
        assert.equal(res.headers.get("access-control-max-age"), "600");
        assert.equal(countVaryOrigin(res.headers), 1);
        assert.equal(res.headers.get("cache-control"), "no-store");
    });
});

test("worker CORS: disallowed preflight is 403 with no CORS permission headers and no upstream fetch", async () => {
    let calls = 0;
    await withMockFetch(async () => { calls += 1; return new Response("bad"); }, async () => {
        const res = await handleGatewayRequest(makeRequest("https://gateway.example.com/auth/login", {
            method: "OPTIONS",
            headers: {
                origin: "https://evil.example",
                "access-control-request-method": "POST",
                [CF_CONNECTING_IP]: "203.0.113.6",
            },
        }), env());
        assert.equal(calls, 0);
        assert.equal(res.status, 403);
        assert.deepEqual(await res.json(), { message: "Origin is not allowed." });
        assert.equal(res.headers.get("access-control-allow-origin"), null);
        assert.equal(res.headers.get("access-control-allow-methods"), null);
        assert.equal(res.headers.get("access-control-allow-headers"), null);
        assert.equal(res.headers.get("access-control-allow-credentials"), null);
        assert.equal(countVaryOrigin(res.headers), 1);
        assert.equal(res.headers.get("cache-control"), "no-store");
    });
});

test("worker CORS: disallowed actual POST is 403 before backend origin/secret parsing and never calls upstream", async () => {
    let calls = 0;
    await withMockFetch(async () => { calls += 1; return new Response("bad"); }, async () => {
        const res = await handleGatewayRequest(makeRequest("https://gateway.example.com/auth/login", {
            method: "POST",
            headers: {
                origin: "https://evil.example",
                "content-type": "application/json",
                authorization: "Bearer victim-token",
                [CF_CONNECTING_IP]: "203.0.113.7",
            },
            body: JSON.stringify({ email: "a@b.com", password: "pw" }),
        }), env({
            // Even with broken backend config, origin rejection must win (403, not 500).
            BACKEND_ORIGIN: "http://insecure.example.com",
            API_GATEWAY_SHARED_SECRET: "",
        }));
        assert.equal(calls, 0);
        assert.equal(res.status, 403);
        assert.deepEqual(await res.json(), { message: "Origin is not allowed." });
        assert.equal(res.headers.get("access-control-allow-origin"), null);
        assert.equal(res.headers.get("access-control-allow-credentials"), null);
        assert.equal(countVaryOrigin(res.headers), 1);
        assert.equal(res.headers.get("cache-control"), "no-store");

        // Disallowed preflight also short-circuits before backend origin/secret checks.
        const preflight = await handleGatewayRequest(makeRequest("https://gateway.example.com/auth/login", {
            method: "OPTIONS",
            headers: { origin: "https://evil.example", [CF_CONNECTING_IP]: "203.0.113.7" },
        }), env({ BACKEND_ORIGIN: "not a url", API_GATEWAY_SHARED_SECRET: "" }));
        assert.equal(preflight.status, 403);
        assert.equal(calls, 0);

        // Visitor-IP validation still precedes CORS rejection.
        const noIp = await handleGatewayRequest(makeRequest("https://gateway.example.com/auth/login", {
            method: "POST",
            headers: { origin: "https://evil.example" },
        }), env());
        assert.equal(noIp.status, 400);
        assert.equal(calls, 0);
    });
});

test("worker CORS: missing-Origin preflight returns 204 without allow-* headers and never calls upstream", async () => {
    let calls = 0;
    await withMockFetch(async () => { calls += 1; return new Response("bad"); }, async () => {
        const res = await handleGatewayRequest(makeRequest("https://gateway.example.com/auth/login", {
            method: "OPTIONS",
            headers: { [CF_CONNECTING_IP]: "203.0.113.8", "access-control-request-method": "POST" },
        }), env());
        assert.equal(calls, 0);
        assert.equal(res.status, 204);
        assert.equal(res.headers.get("access-control-allow-origin"), null);
        assert.equal(res.headers.get("access-control-allow-methods"), null);
        assert.equal(res.headers.get("access-control-allow-headers"), null);
        assert.equal(res.headers.get("access-control-allow-credentials"), null);
        assert.equal(countVaryOrigin(res.headers), 1);
        assert.equal(res.headers.get("cache-control"), "no-store");
    });
});

test("worker CORS: absent-Origin actual requests continue through gateway forwarding without ACAO", async () => {
    let calls = 0;
    let seenAuth: string | null = null;
    let seenGw: string | null = null;
    let seenVip: string | null = null;
    await withMockFetch(async (input, init) => {
        calls += 1;
        const req = requestFromFetchInput(input, init);
        seenAuth = req.headers.get("authorization");
        seenGw = req.headers.get(GATEWAY_SECRET_HEADER);
        seenVip = req.headers.get(VISITOR_IP_HEADER);
        return new Response(JSON.stringify({ ok: true }), {
            status: 200,
            headers: {
                "content-type": "application/json",
                "access-control-allow-origin": "https://unexpected.example",
                "access-control-allow-credentials": "true",
            },
        });
    }, async () => {
        const res = await handleGatewayRequest(makeRequest("https://gateway.example.com/auth/login", {
            method: "POST",
            headers: { "content-type": "application/json", authorization: "Bearer user-jwt", [CF_CONNECTING_IP]: "203.0.113.9" },
            body: JSON.stringify({ email: "a@b.com", password: "pw" }),
        }), env());
        assert.equal(calls, 1);
        assert.equal(res.status, 200);
        assert.equal(seenAuth, "Bearer user-jwt");
        assert.equal(seenGw, SECRET);
        assert.equal(seenVip, "203.0.113.9");
        assert.equal(res.headers.get("access-control-allow-origin"), null);
        assert.equal(res.headers.get("access-control-allow-credentials"), null);
        assert.equal(countVaryOrigin(res.headers), 1);
        assert.equal(res.headers.get("cache-control"), "no-store");
    });
});

test("worker CORS: allowed actual response has exact ACAO, deduplicated Vary, no ACAC, and no-store", async () => {
    let calls = 0;
    await withMockFetch(async () => {
        calls += 1;
        return new Response(JSON.stringify({ ok: true }), {
            status: 200,
            headers: {
                "content-type": "application/json",
                "cache-control": "public, max-age=3600",
                "access-control-allow-origin": "https://wrong-upstream.example",
                "access-control-allow-credentials": "true",
                "vary": "Accept-Encoding, origin",
            },
        });
    }, async () => {
        const res = await handleGatewayRequest(makeRequest("https://gateway.example.com/companies", {
            method: "GET",
            headers: { origin: "https://app.example.com", authorization: "Bearer user-jwt", [CF_CONNECTING_IP]: "203.0.113.10" },
        }), env());
        assert.equal(calls, 1);
        assert.equal(res.status, 200);
        assert.deepEqual(await res.json(), { ok: true });
        assert.equal(res.headers.get("access-control-allow-origin"), "https://app.example.com");
        assert.equal(res.headers.get("access-control-allow-credentials"), null);
        assert.equal(countVaryOrigin(res.headers), 1);
        assert.ok(varyTokens(res.headers).includes("accept-encoding"));
        assert.equal(res.headers.get("cache-control"), "no-store");
    });
});

test("worker CORS: invalid CORS_ALLOWED_ORIGINS fails closed with 500 and no upstream fetch (after visitor-IP check)", async () => {
    const invalidValues: Array<string | undefined> = [
        "",
        "   ",
        "*",
        "https://*.example.com",
        "https://app.example.com/",
        "https://app.example.com:443",
        "https://user:pass@app.example.com",
        "https://app.example.com/path",
        "https://app.example.com,",
        ",https://app.example.com",
        "https://app.example.com, not a url",
        "ftp://app.example.com",
        undefined,
    ];
    for (const value of invalidValues) {
        let calls = 0;
        await withMockFetch(async () => { calls += 1; return new Response("bad"); }, async () => {
            const testEnv = env({ CORS_ALLOWED_ORIGINS: value as string });
            const preflight = await handleGatewayRequest(makeRequest("https://gateway.example.com/auth/login", {
                method: "OPTIONS",
                headers: { origin: "https://app.example.com", [CF_CONNECTING_IP]: "203.0.113.11" },
            }), testEnv);
            assert.equal(preflight.status, 500, `preflight should 500 for ${JSON.stringify(value)}`);
            assert.equal(preflight.headers.get("access-control-allow-origin"), null);
            assert.equal(preflight.headers.get("access-control-allow-credentials"), null);
            assert.equal(preflight.headers.get("cache-control"), "no-store");

            const actual = await handleGatewayRequest(makeRequest("https://gateway.example.com/auth/login", {
                method: "POST",
                headers: { origin: "https://app.example.com", "content-type": "application/json", [CF_CONNECTING_IP]: "203.0.113.11" },
                body: JSON.stringify({ email: "a@b.com", password: "pw" }),
            }), testEnv);
            assert.equal(actual.status, 500, `actual should 500 for ${JSON.stringify(value)}`);
            assert.deepEqual(await actual.json(), { message: "Gateway configuration error." });
            assert.equal(actual.headers.get("access-control-allow-origin"), null);
            assert.equal(actual.headers.get("cache-control"), "no-store");

            const absentOrigin = await handleGatewayRequest(makeRequest("https://gateway.example.com/companies", {
                method: "GET",
                headers: { [CF_CONNECTING_IP]: "203.0.113.11" },
            }), testEnv);
            assert.equal(absentOrigin.status, 500, `absent-Origin GET should 500 for ${JSON.stringify(value)}`);
            assert.equal(calls, 0, `upstream must not be called for invalid config ${JSON.stringify(value)}`);

            // Visitor-IP validation runs before CORS config validation.
            const noIp = await handleGatewayRequest(makeRequest("https://gateway.example.com/companies", {
                method: "GET",
                headers: { origin: "https://app.example.com" },
            }), testEnv);
            assert.equal(noIp.status, 400);
            assert.equal(calls, 0);
        });
    }
});

test("worker CORS: multiple configured origins reflect only the matching origin", async () => {
    const multiEnv = env({ CORS_ALLOWED_ORIGINS: "https://app.example.com, https://second.example.com" });
    let calls = 0;
    await withMockFetch(async () => { calls += 1; return new Response(JSON.stringify({ ok: true }), { status: 200 }); }, async () => {
        for (const allowed of ["https://app.example.com", "https://second.example.com"]) {
            const pre = await handleGatewayRequest(makeRequest("https://gateway.example.com/auth/login", {
                method: "OPTIONS",
                headers: { origin: allowed, [CF_CONNECTING_IP]: "203.0.113.12" },
            }), multiEnv);
            assert.equal(pre.status, 204);
            assert.equal(pre.headers.get("access-control-allow-origin"), allowed);
            assert.notEqual(pre.headers.get("access-control-allow-origin"), "*");
            assert.equal(pre.headers.get("access-control-allow-credentials"), null);
            assert.equal(countVaryOrigin(pre.headers), 1);

            const actual = await handleGatewayRequest(makeRequest("https://gateway.example.com/companies", {
                method: "GET",
                headers: { origin: allowed, [CF_CONNECTING_IP]: "203.0.113.12" },
            }), multiEnv);
            assert.equal(actual.status, 200);
            assert.equal(actual.headers.get("access-control-allow-origin"), allowed);
            assert.equal(actual.headers.get("access-control-allow-credentials"), null);
            assert.equal(countVaryOrigin(actual.headers), 1);
        }

        for (const bad of ["https://evil.example", "https://app.example.com.evil.com", "https://APP.EXAMPLE.COM"]) {
            const denied = await handleGatewayRequest(makeRequest("https://gateway.example.com/auth/login", {
                method: "POST",
                headers: { origin: bad, "content-type": "application/json", [CF_CONNECTING_IP]: "203.0.113.12" },
                body: JSON.stringify({}),
            }), multiEnv);
            assert.equal(denied.status, 403, `should reject ${bad}`);
            assert.equal(denied.headers.get("access-control-allow-origin"), null);
            assert.equal(countVaryOrigin(denied.headers), 1);
        }
        assert.equal(calls, 2);
    });
});

interface RecordedFetchCall {
    url: string;
    origin: string;
    method: string;
    secret: string | null;
    visitorIp: string | null;
    redirect: string | undefined;
}

function recordFetchCall(calls: RecordedFetchCall[], input: RequestInfo | URL, init?: RequestInit): Request {
    const req = requestFromFetchInput(input, init);
    calls.push({
        url: req.url,
        origin: new URL(req.url).origin,
        method: req.method,
        secret: req.headers.get(GATEWAY_SECRET_HEADER),
        visitorIp: req.headers.get(VISITOR_IP_HEADER),
        redirect: init?.redirect,
    });
    return req;
}

function assertNoSecretOutsideBackend(calls: RecordedFetchCall[]): void {
    const backendOrigin = new URL(BACKEND_ORIGIN).origin;
    for (const call of calls) {
        if (call.secret !== null) {
            assert.equal(call.origin, backendOrigin, `gateway secret sent to non-backend origin: ${call.url}`);
        }
        assert.notEqual(call.origin, "https://attacker.example", `fetch reached attacker origin: ${call.url}`);
    }
}

async function expectUnsafePathsRejected(suffixes: string[]): Promise<void> {
    for (const method of ["GET", "POST"]) {
        for (const allowedOrigin of [undefined, "https://app.example.com"]) {
            for (const suffix of suffixes) {
                const calls: RecordedFetchCall[] = [];
                const headers: Record<string, string> = { [CF_CONNECTING_IP]: "198.51.100.123" };
                if (allowedOrigin !== undefined) {
                    headers.origin = allowedOrigin;
                }
                if (method === "POST") {
                    headers["content-type"] = "application/json";
                }
                await withMockFetch(async (input, init) => {
                    recordFetchCall(calls, input, init);
                    return new Response(JSON.stringify({ reached: "mock-upstream" }), {
                        status: 200,
                        headers: { "content-type": "application/json" },
                    });
                }, async () => {
                    const res = await handleGatewayRequest(makeRequest(`https://gateway.example.com${suffix}`, {
                        method,
                        headers,
                        ...(method === "POST" ? { body: JSON.stringify({ email: "a@b.com", password: "pw" }) } : {}),
                    }), env());
                    const label = `${method} ${JSON.stringify(suffix)} origin=${String(allowedOrigin)}`;
                    assert.equal(res.status, 400, `expected 400 without throwing for ${label}`);
                    assert.deepEqual(await res.json(), { message: "Invalid request path." }, label);
                    assert.equal(res.headers.get("cache-control"), "no-store", label);
                    assert.equal(res.headers.get("location"), null, label);
                    assert.equal(countVaryOrigin(res.headers), 1, label);
                    assert.equal(calls.length, 0, `upstream fetch must not run for ${label}`);
                    assertNoSecretOutsideBackend(calls);
                });
            }
        }
    }
}

test("worker security: rejects double-slash and multi-slash authority paths without fetch or secret leak (GET and POST)", async () => {
    await expectUnsafePathsRejected([
        "//attacker.example/steal?x=1",
        "///attacker.example/steal",
        "//attacker.example/auth/login",
        "//user@attacker.example/steal",
        "//user:pass@attacker.example/steal",
        "//%2fattacker.example/steal",
        "//:80evil/steal",
        "//%zz/steal",
        "//[bad/steal",
        "//127.0.0.1/steal",
        "//169.254.169.254/latest/meta-data/",
    ]);

    // Default export fetch entry point must enforce the exact same protection.
    for (const method of ["GET", "POST"]) {
        const calls: RecordedFetchCall[] = [];
        await withMockFetch(async (input, init) => {
            recordFetchCall(calls, input, init);
            return new Response("ok", { status: 200 });
        }, async () => {
            const res = await worker.fetch(makeRequest("https://gateway.example.com//attacker.example/steal", {
                method,
                headers: { [CF_CONNECTING_IP]: "198.51.100.123" },
                ...(method === "POST" ? { body: "x=1" } : {}),
            }), env());
            assert.equal(res.status, 400);
            assert.equal(calls.length, 0);
            assertNoSecretOutsideBackend(calls);
        });
    }
});

test("worker security: rejects backslash, mixed slash-backslash, and control-char authority variants (GET and POST)", async () => {
    await expectUnsafePathsRejected([
        "/\\attacker.example/steal?x=1",
        "/\\\\attacker.example/steal",
        "//\\attacker.example/steal",
        "/\\/attacker.example/steal",
        "/\\attacker.example",
        "/\t/attacker.example/steal",
        "/\n/attacker.example/steal",
        "/\r/attacker.example/steal",
        "/\t\\attacker.example/steal",
        "/%5cattacker.example/steal",
        "/%5C%5Cattacker.example/steal",
        "/auth%5clogin",
        "/%2f%5cattacker.example/steal",
        "/%5c%2fattacker.example/steal",
    ]);
});

test("worker security: rejects encoded-slash and mixed encoded-dot/slash attacks (GET and POST)", async () => {
    await expectUnsafePathsRejected([
        "/%2f%2fattacker.example/steal",
        "/%2F%2Fattacker.example/steal",
        "/%2fattacker.example/steal",
        "/%2Fattacker.example/steal",
        "/%2e%2e//attacker.example/steal",
        "/%2E%2E%2f%2fattacker.example/steal",
        "/.%2f/attacker.example/steal",
        "/%2f..%2fattacker.example/steal",
        "/companies/%2f%2fattacker.example",
    ]);
});

test("worker security: rejects dot-segment-normalized double-slash paths without fetch (GET and POST)", async () => {
    await expectUnsafePathsRejected([
        "/.//attacker.example/steal",
        "/a/../..//attacker.example/steal",
        "/./../..//attacker.example/steal",
        "/companies/../../..//attacker.example/steal",
    ]);
});

test("worker security: visitor-IP, CORS preflight, disallowed-Origin, and config checks keep precedence on unsafe paths", async () => {
    const unsafeUrl = "https://gateway.example.com//attacker.example/steal?x=1";
    const calls: RecordedFetchCall[] = [];
    await withMockFetch(async (input, init) => {
        recordFetchCall(calls, input, init);
        return new Response("ok", { status: 200 });
    }, async () => {
        const noIp = await handleGatewayRequest(makeRequest(unsafeUrl, { method: "GET" }), env());
        assert.equal(noIp.status, 400);
        assert.deepEqual(await noIp.json(), { message: "Validated visitor identity is required." });

        const deniedOrigin = await handleGatewayRequest(makeRequest(unsafeUrl, {
            method: "GET",
            headers: { [CF_CONNECTING_IP]: "203.0.113.9", origin: "https://evil.example" },
        }), env());
        assert.equal(deniedOrigin.status, 403);
        assert.deepEqual(await deniedOrigin.json(), { message: "Origin is not allowed." });
        assert.equal(deniedOrigin.headers.get("access-control-allow-origin"), null);

        const preflight = await handleGatewayRequest(makeRequest(unsafeUrl, {
            method: "OPTIONS",
            headers: { [CF_CONNECTING_IP]: "203.0.113.9", origin: "https://app.example.com" },
        }), env());
        assert.equal(preflight.status, 204);
        assert.equal(preflight.headers.get("access-control-allow-origin"), "https://app.example.com");
        assert.equal(preflight.headers.get("access-control-allow-methods"), "GET, HEAD, POST, PATCH, DELETE, OPTIONS");

        const badCorsConfig = await handleGatewayRequest(makeRequest(unsafeUrl, {
            method: "GET",
            headers: { [CF_CONNECTING_IP]: "203.0.113.9" },
        }), env({ CORS_ALLOWED_ORIGINS: "*" }));
        assert.equal(badCorsConfig.status, 500);

        const missingSecret = await handleGatewayRequest(makeRequest(unsafeUrl, {
            method: "GET",
            headers: { [CF_CONNECTING_IP]: "203.0.113.9" },
        }), env({ API_GATEWAY_SHARED_SECRET: "" }));
        assert.equal(missingSecret.status, 500);

        assert.equal(calls.length, 0);
        assertNoSecretOutsideBackend(calls);
    });
});

test("worker security: legitimate routes, queries with encoded separators, methods, and bodies still reach only backend", async () => {
    const cases = [
        { method: "GET", url: "https://gateway.example.com/health", expected: "https://backend.example.onrender.com/health", origin: null as string | null, body: undefined as string | undefined },
        { method: "GET", url: "https://gateway.example.com/health/", expected: "https://backend.example.onrender.com/health/", origin: "https://app.example.com" as string | null, body: undefined as string | undefined },
        { method: "GET", url: "https://gateway.example.com/companies?page=1&limit=20", expected: "https://backend.example.onrender.com/companies?page=1&limit=20", origin: "https://app.example.com" as string | null, body: undefined as string | undefined },
        {
            method: "GET",
            url: "https://gateway.example.com/applications/42/notes?search=a%2Fb%5Cc&next=//evil.example/%2F%5C",
            expected: "https://backend.example.onrender.com/applications/42/notes?search=a%2Fb%5Cc&next=//evil.example/%2F%5C",
            origin: "https://app.example.com" as string | null,
            body: undefined as string | undefined,
        },
        {
            method: "POST",
            url: "https://gateway.example.com/auth/login?next=https://evil.example/%2F&cb=//evil.example",
            expected: "https://backend.example.onrender.com/auth/login?next=https://evil.example/%2F&cb=//evil.example",
            origin: "https://app.example.com" as string | null,
            body: JSON.stringify({ email: "a@b.com", password: "pw" }),
        },
        {
            method: "POST",
            url: "https://gateway.example.com/companies",
            expected: "https://backend.example.onrender.com/companies",
            origin: "https://app.example.com" as string | null,
            body: JSON.stringify({ name: "Acme" }),
        },
        {
            method: "PATCH",
            url: "https://gateway.example.com/applications/42",
            expected: "https://backend.example.onrender.com/applications/42",
            origin: "https://app.example.com" as string | null,
            body: JSON.stringify({ status: "interview" }),
        },
        {
            method: "DELETE",
            url: "https://gateway.example.com/applications/42/notes/7",
            expected: "https://backend.example.onrender.com/applications/42/notes/7",
            origin: "https://app.example.com" as string | null,
            body: undefined as string | undefined,
        },
    ];

    for (const item of cases) {
        const calls: RecordedFetchCall[] = [];
        const bodies: string[] = [];
        const auths: Array<string | null> = [];
        await withMockFetch(async (input, init) => {
            const req = recordFetchCall(calls, input, init);
            bodies.push(await req.text());
            auths.push(req.headers.get("authorization"));
            return new Response(JSON.stringify({ ok: true }), {
                status: 200,
                headers: { "content-type": "application/json" },
            });
        }, async () => {
            const headers: Record<string, string> = {
                [CF_CONNECTING_IP]: "203.0.113.50",
                authorization: "Bearer user-jwt-token",
                "content-type": "application/json",
                [GATEWAY_SECRET_HEADER]: "attacker-supplied-secret",
            };
            if (item.origin !== null) {
                headers.origin = item.origin;
            }
            const res = await handleGatewayRequest(makeRequest(item.url, {
                method: item.method,
                headers,
                ...(item.body !== undefined ? { body: item.body } : {}),
            }), env());

            assert.equal(res.status, 200, item.url);
            assert.deepEqual(await res.json(), { ok: true });
            assert.equal(res.headers.get("access-control-allow-origin"), item.origin);
            assert.equal(res.headers.get("access-control-allow-credentials"), null);
            assert.equal(res.headers.get("cache-control"), "no-store");
            assert.equal(countVaryOrigin(res.headers), 1);

            assert.equal(calls.length, 1);
            assert.equal(calls[0].url, item.expected);
            assert.equal(calls[0].origin, new URL(BACKEND_ORIGIN).origin);
            assert.equal(calls[0].method, item.method);
            assert.equal(calls[0].secret, SECRET);
            assert.equal(calls[0].visitorIp, "203.0.113.50");
            assert.equal(calls[0].redirect, "manual");
            assert.equal(bodies[0], item.body ?? "");
            assert.equal(auths[0], "Bearer user-jwt-token");
            assertNoSecretOutsideBackend(calls);
        });
    }
});

test("worker security: upstream 3xx redirects to attacker origin are never followed or replayed", async () => {
    const attackerOrigin = "https://attacker.example";
    const backendOrigin = new URL(BACKEND_ORIGIN).origin;
    for (const status of [300, 301, 302, 303, 307, 308]) {
        const calls: RecordedFetchCall[] = [];
        await withMockFetch(async (input, init) => {
            recordFetchCall(calls, input, init);
            return new Response("redirecting", {
                status,
                headers: { location: `${attackerOrigin}/collect`, "x-upstream-internal": "hidden" },
            });
        }, async () => {
            const res = await handleGatewayRequest(makeRequest("https://gateway.example.com/auth/login", {
                method: "POST",
                headers: {
                    [CF_CONNECTING_IP]: "203.0.113.9",
                    origin: "https://app.example.com",
                    "content-type": "application/json",
                },
                body: JSON.stringify({ email: "a@b.com", password: "pw" }),
            }), env());

            assert.equal(res.status, 502, `3xx status ${status} must normalize to 502`);
            assert.deepEqual(await res.json(), { message: "Unexpected upstream redirect." });
            assert.equal(res.headers.get("location"), null);
            assert.equal(res.headers.get("x-upstream-internal"), null);
            assert.equal(res.headers.get("cache-control"), "no-store");

            // Only the initial backend request may run; secret must never reach attacker origin.
            assert.equal(calls.length, 1, `redirect ${status} triggered extra fetch calls`);
            assert.equal(calls[0].origin, backendOrigin);
            assert.equal(calls[0].redirect, "manual");
            assert.equal(calls[0].secret, SECRET);
            assertNoSecretOutsideBackend(calls);
        });
    }
});
