import { describe, it, expect } from "vitest";
import { inspectRoutes } from "hono/dev";
import admin from "../src/admin/router";
import type { AgentRoute } from "../src/admin/agent-knowledge";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import type { Env } from "../src/env";

const SECRET_CANARY = "sk-agent-knowledge-canary";

function env(overrides: Partial<Env> = {}): Env {
  return {
    DB: {} as D1Database,
    CACHE: {} as KVNamespace,
    MEDIA: {} as R2Bucket,
    APP_ENV: "test",
    ADMIN_HOST: "localhost",
    ADMIN_BASE_URL: "http://localhost:8787",
    ADMIN_BASE_PATH: "/admin",
    CACHE_API_ENABLED: "false",
    HTML_CACHE_TTL_SECONDS: "60",
    OPENAI_TEXT_MODEL: "gpt-test",
    OPENAI_IMAGE_MODEL: "img-test",
    OPENAI_API_KEY: SECRET_CANARY,
    SITE_PROVISIONING_DRY_RUN: "true",
    SITE_PROVISIONING_ALLOW_ROUTE_MUTATION: "false",
    CF_VERSION_METADATA: { id: "version-uuid", tag: "abc123def456" },
    ...overrides,
  };
}

const adminEnv = () => env({ DEV_BYPASS_AUTH: "true", APP_ENV: "development" });

describe("GET /api/admin/agent-knowledge", () => {
  it("serves the build version, the full feature catalogue and every admin route to an admin", async () => {
    const res = await admin.request("/api/admin/agent-knowledge", {}, adminEnv());
    expect(res.status).toBe(200);
    expect(res.headers.get("ETag")).toBe('"abc123def456"');
    const text = await res.text();
    expect(text).not.toContain(SECRET_CANARY);
    const body = JSON.parse(text) as { version: string | null; catalogue: Array<{ id: string }>; routes: AgentRoute[] };

    expect(body.version).toBe("abc123def456");
    expect(body.catalogue).toEqual(JSON.parse(JSON.stringify(CATALOGUE)));
    expect(body.catalogue.map(entry => entry.id)).toContain("fn-values-picker");

    const has = (method: string, path: string, module: string) =>
      expect(body.routes, `${method} ${path}`).toContainEqual({ method, path, module });
    has("POST", "/api/admin/leadgen/quotes", "admin/leadgen/router");
    has("GET", "/api/admin/listicles/articles", "admin/listicles/router");
    has("GET", "/api/admin/sites", "admin/api");
    has("GET", "/api/admin/pages", "admin/api");
    has("GET", "/api/admin/media", "admin/api");
    has("GET", "/api/admin/conversions/people", "admin/conversions/people");
    has("GET", "/api/admin/conversions/ui-context", "admin/conversions/router");
    // The proxied Conversions surface is listed route by route, not as its catch-all.
    has("POST", "/api/admin/conversions/v1/connections", "admin/conversions/proxy");
    has("GET", "/api/admin/auth/status", "admin/router");
    has("GET", "/api/admin/agent-knowledge", "admin/router");
    expect(body.routes.filter(route => route.path.includes("*"))).toEqual([]);
  });

  it("lists exactly the handler routes the admin router registers under /api/admin", async () => {
    const res = await admin.request("/api/admin/agent-knowledge", {}, adminEnv());
    const { routes } = (await res.json()) as { routes: AgentRoute[] };
    const registered = new Set(inspectRoutes(admin)
      .filter(route => !route.isMiddleware && route.path.startsWith("/api/admin/") && !route.path.endsWith("/*"))
      .map(route => route.method + " " + route.path));
    const listed = routes.filter(route => !route.path.startsWith("/api/admin/conversions/v1/"))
      .map(route => route.method + " " + route.path);
    expect(new Set(listed)).toEqual(registered);
    expect(listed.length).toBe(new Set(listed).size);
  });

  it("answers a matching If-None-Match with 304 and no body", async () => {
    const res = await admin.request("/api/admin/agent-knowledge", { headers: { "If-None-Match": '"abc123def456"' } }, adminEnv());
    expect(res.status).toBe(304);
    expect(await res.text()).toBe("");
  });

  it("is refused without admin auth", async () => {
    const res = await admin.request("/api/admin/agent-knowledge", {}, env());
    expect(res.status).toBe(401);
  });
});
