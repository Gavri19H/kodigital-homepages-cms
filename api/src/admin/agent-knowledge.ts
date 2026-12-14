// GET /api/admin/agent-knowledge — what the AI helper (kodigital-cms-agent)
// needs to know about this exact build: the Studio feature catalogue and every
// /api/admin route. Routes are read from the live Hono registrations, so the
// list cannot drift from what the router serves. Read-only; no secrets.
import type { Context, Hono } from "hono";
import { inspectRoutes } from "hono/dev";
import type { Env } from "../env";
import { CATALOGUE, CATALOGUE_SHA } from "./leadgen/inspector/catalogue.generated";
import api from "./api";
import wfApi from "./workflow-api";
import aiApi from "./ai-api";
import listicleApi from "./listicles/router";
import leadgenApi from "./leadgen/router";
import { conversionsUi } from "./conversions/router";
import { conversionPeople } from "./conversions/people";
import { conversionsNativeRoutes } from "./conversions/native-routes";
import { conversionsProxy, CMS_PROXY_ROUTE_POLICIES } from "./conversions/proxy";
import { ensureDynamicRegistered } from "../public/leadgen/dynamic";
import { dynAdminRoutes } from "../public/leadgen/dynamic/registry";

export interface AgentRoute { method: string; path: string; module: string }

type AnyHono = Hono<any, any, any>;

// Owning sub-router per route; the first match wins, so finer routers come first.
// A route none of them registers belongs to admin/router itself.
const OWNERS: ReadonlyArray<readonly [string, AnyHono]> = [
  ["admin/conversions/people", conversionPeople],
  ["admin/conversions/native-routes", conversionsNativeRoutes],
  ["admin/conversions/router", conversionsUi],
  ["admin/conversions/proxy", conversionsProxy],
  ["admin/api", api],
  ["admin/workflow-api", wfApi],
  ["admin/ai-api", aiApi],
  ["admin/listicles/router", listicleApi],
  ["admin/leadgen/router", leadgenApi],
];

// Two catch-alls forward to route tables of their own; list those instead.
const PROXY_ALL = "/api/admin/conversions/v1/*";
const DYN_ALL = "/api/admin/leadgen/dyn/*";

export function listAdminRoutes(admin: AnyHono): AgentRoute[] {
  const owner = new Map<string, string>();
  for (const [module, router] of OWNERS) {
    for (const r of router.routes) {
      const key = r.method + " " + r.path;
      if (!owner.has(key)) owner.set(key, module);
    }
  }
  const seen = new Set<string>();
  const out: AgentRoute[] = [];
  const add = (method: string, path: string, module: string) => {
    const key = method + " " + path;
    if (!seen.has(key)) { seen.add(key); out.push({ method, path, module }); }
  };
  for (const r of inspectRoutes(admin)) {
    if (r.isMiddleware || !r.path.startsWith("/api/admin/")) continue;
    const module = owner.get(r.method + " " + r.path) ?? "admin/router";
    if (r.path === PROXY_ALL) {
      for (const p of CMS_PROXY_ROUTE_POLICIES) add(p.method, p.template, module);
    } else if (r.path === DYN_ALL) {
      ensureDynamicRegistered();
      for (const d of dynAdminRoutes()) {
        add(d.method, DYN_ALL.slice(0, -1) + d.path.replace(/^\//, ""), "leadgen/dynamic/" + d.lane);
      }
    } else {
      add(r.method, r.path, module);
    }
  }
  return out;
}

// Built once per isolate: the catalogue and routes only change with a deploy.
let cached: { etag: string; body: string } | undefined;

export function agentKnowledge(admin: AnyHono) {
  return (c: Context<{ Bindings: Env }>): Response => {
    if (!cached) {
      const meta = c.env.CF_VERSION_METADATA;
      // The deploy workflow tags each Worker version with the commit (wrangler --tag).
      const version = meta?.tag || null;
      cached = {
        etag: `"${version ?? meta?.id ?? CATALOGUE_SHA}"`,
        body: JSON.stringify({ version, catalogue: CATALOGUE, routes: listAdminRoutes(admin) }),
      };
    }
    const headers = { ETag: cached.etag, "Cache-Control": "private, no-cache" };
    if (c.req.header("If-None-Match") === cached.etag) return new Response(null, { status: 304, headers });
    return new Response(cached.body, { headers: { ...headers, "Content-Type": "application/json; charset=utf-8" } });
  };
}
