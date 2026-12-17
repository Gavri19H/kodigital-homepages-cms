// Phase 3 / T18 + rescue-2 T35: Cloudflare interface boundary for
// site-provisioning.
//
// The site-provisioning runner MUST NEVER call api.cloudflare.com while
// SITE_PROVISIONING_DRY_RUN is anything but the exact string 'false'.
// This file is the single boundary that enforces that rule:
//
//   1. It re-exports `isDryRunProvisioning` and `isRouteMutationAllowed`
//      from ../env so the runner imports the safety predicates from one
//      place (instead of reading raw env strings inline).
//   2. It pins the env-binding name for the provisioning token to the
//      `CLOUDFLARE_PROVISIONING_API_TOKEN` constant. The runner refers to
//      the binding through this constant only — no raw env access — so a
//      grep across api/src/site-provisioning/ will never see the
//      forbidden generic (unsuffixed) name.
//   3. It exports `runCloudflareRouteMutation()` which the runner calls
//      instead of issuing fetch() inline. When dry-run is on (the
//      default), the helper records a cache_purge_log row with both
//      env-flag values and returns a `completed_dry_run` outcome WITHOUT
//      touching the network.
//   4. (T35) It exports `runCloudflareZoneValidation()` — the read-only
//      zone-presence check behind the validate_domain_in_cloudflare
//      step — and implements the REAL live route-mutation path: zone
//      lookup, Worker-route attach, domains-row promotion. The live path
//      runs ONLY when SITE_PROVISIONING_DRY_RUN=false AND
//      SITE_PROVISIONING_ALLOW_ROUTE_MUTATION=true AND the hostname is
//      not a protected legacy-production domain AND the provisioning
//      token binding is present. Every other combination short-circuits
//      with zero outbound fetch.
//
// Per T18.AC1 the three identifiers isDryRunProvisioning,
// isRouteMutationAllowed and the PROVISIONING-suffixed token binding
// name each appear on >=1 line of this file. Per T18.AC2 the generic
// unsuffixed token name must NOT appear anywhere under
// api/src/site-provisioning/; only the suffixed PROVISIONING form is
// used here.

import { isDryRunProvisioning, isRouteMutationAllowed } from "../env";
import type { Env } from "../env";
import { postSpeedNotice } from "../edge/speed-alarms";
import { isProtectedDomain, normalizeHostname } from "../safety/protected-domains";

export { isDryRunProvisioning, isRouteMutationAllowed };

// Env-binding name for the provisioning-scoped Cloudflare API token.
// The runner reads `env[CLOUDFLARE_PROVISIONING_API_TOKEN]` so token
// rotation only touches this string in one place.
export const CLOUDFLARE_PROVISIONING_API_TOKEN =
  "CLOUDFLARE_PROVISIONING_API_TOKEN" as const;

// Worker script the attach step binds new-site routes to. Mirrors the
// `name =` field of api/wrangler.toml — change both together.
export const PROVISIONING_WORKER_SCRIPT_NAME =
  "kodigital-homepages-cms-worker" as const;

// Worker script for activity='gaming' sites (built and deployed from the
// gaming-worker repo, not this one).
export const GAMING_WORKER_SCRIPT_NAME = "kodigital-gaming-worker" as const;

export type SiteActivity = "main" | "gaming";

// The ONE reader of a site's activity for provisioning (sites.site_activity,
// migration 0098; the legacy sites.activity is always 'main'). A missing row or
// an unexpected value is 'main' (today's behaviour), and so is a schema without
// the column (pre-0098). Any OTHER read error: by default 'main' as well, but
// with strict=true it is thrown, so a step that would act differently for a
// gaming site (skip it, or attach the route to the gaming worker) fails and is
// retried instead of guessing.
export async function readSiteActivity(
  db: D1Database,
  site_id: string,
  opts: { strict?: boolean } = {},
): Promise<SiteActivity> {
  try {
    const row = await db
      .prepare("SELECT site_activity FROM sites WHERE id = ? LIMIT 1")
      .bind(site_id)
      .first<{ site_activity: string | null }>();
    return row?.site_activity === "gaming" ? "gaming" : "main";
  } catch (e) {
    if (opts.strict && !/no such column/i.test(String(e))) throw e;
    return "main";
  }
}

export function workerScriptForActivity(activity: SiteActivity): string {
  return activity === "gaming" ? GAMING_WORKER_SCRIPT_NAME : PROVISIONING_WORKER_SCRIPT_NAME;
}

const CLOUDFLARE_API_BASE = "https://api.cloudflare.com/client/v4";

export interface CloudflareRouteMutationInput {
  site_id: string;
  hostname: string;
  action: string;
  payload: Record<string, unknown>;
}

export interface CloudflareRouteMutationOutcome {
  status: "completed" | "completed_dry_run" | "failed";
  output: string;
  error?: string;
}

export interface CloudflareCallContext {
  env: Env;
  db: D1Database;
}

// Canonical hostname resolver for a site: primary domains-table row
// first, sites.domain as fallback, "" when neither exists. Both
// the runner and the steps registry import THIS resolver so live and
// dry-run paths can never disagree on which hostname a CF call targets.
export async function resolveSiteHostname(
  db: D1Database,
  site_id: string,
): Promise<string> {
  const dom = await db
    .prepare(
      "SELECT hostname FROM domains WHERE site_id = ? " +
        "ORDER BY is_primary DESC, id ASC LIMIT 1",
    )
    .bind(site_id)
    .first<{ hostname: string | null }>();
  if (dom && typeof dom.hostname === "string" && dom.hostname.length > 0) {
    return dom.hostname;
  }
  const sr = await db
    .prepare("SELECT domain AS hostname FROM sites WHERE id = ? LIMIT 1")
    .bind(site_id)
    .first<{ hostname: string | null }>();
  return sr && typeof sr.hostname === "string" && sr.hostname.length > 0
    ? sr.hostname
    : "";
}

// Insert a cache_purge_log row recording the attempted mutation. Both
// env-flag values are persisted (dry_run and allow_route_mutation) so a
// postmortem can prove no real CF call escaped during a dry-run window.
async function recordCachePurgeLog(
  ctx: CloudflareCallContext,
  input: CloudflareRouteMutationInput,
  outcome: { status: string; response: string | null },
): Promise<void> {
  const dryRun = isDryRunProvisioning(ctx.env) ? 1 : 0;
  const allowRouteMutation = isRouteMutationAllowed(ctx.env) ? 1 : 0;
  await ctx.db
    .prepare(
      "INSERT INTO cache_purge_log " +
        "(site_id, hostname, action, status, dry_run, allow_route_mutation, payload, response) " +
        "VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(
      input.site_id,
      input.hostname,
      input.action,
      outcome.status,
      dryRun,
      allowRouteMutation,
      JSON.stringify(input.payload),
      outcome.response,
    )
    .run();
}

// Resolve the provisioning token binding. Returns null when the binding
// is unset (always the case in dev / dry-run mode).
function getProvisioningToken(env: Env): string | null {
  const raw = env[CLOUDFLARE_PROVISIONING_API_TOKEN as keyof Env];
  if (typeof raw !== "string" || raw.length === 0) return null;
  return raw;
}

// Zone name a hostname belongs to: the hostname itself when it is an
// apex (two labels), otherwise the last two labels. Multi-part public
// suffixes (co.uk) are out of scope for provisioned KoDigital domains.
export function zoneNameForHostname(hostname: string): string {
  const labels = hostname.split(".").filter((l) => l.length > 0);
  if (labels.length <= 2) return labels.join(".");
  return labels.slice(-2).join(".");
}

function isProtectedZoneHostname(hostname: string): boolean {
  // Zone settings also affect protected hosts sharing the apex.
  return isProtectedDomain(hostname) || isProtectedDomain(zoneNameForHostname(hostname));
}

function cmsZoneNames(env: Env): Set<string> {
  const postback = URL.parse(env.CONVERSIONS_POSTBACK_ORIGIN ?? "");
  const hosts = [env.ADMIN_HOST, postback?.hostname];
  const zones = hosts.map(host => zoneNameForHostname(normalizeHostname(host)));
  return new Set(zones.filter(zone => zone.includes(".")));
}

function liveZoneMutationEnabled(env: Env): boolean {
  // An absent or mistyped dry-run binding must never authorize a zone write.
  return env.SITE_PROVISIONING_DRY_RUN === "false" && env.SITE_PROVISIONING_ALLOW_ROUTE_MUTATION === "true";
}

interface CloudflareReply<T> {
  success?: boolean;
  result?: T;
  errors?: Array<{ code?: number; message?: string }>;
}

function cloudflareError(operation: string, response: Response, errors?: CloudflareReply<unknown>["errors"]): string {
  const messages = Array.isArray(errors)
    ? errors.map(e => [e?.code, e?.message].filter(Boolean).join(" ")).filter(Boolean).join(", ")
    : "";
  const detail = messages || (response.ok ? "invalid or unsuccessful Cloudflare response" : response.statusText);
  return `${operation} HTTP ${response.status}${detail ? ` · ${detail}` : ""}`;
}

interface ZoneLookupResult {
  ok: boolean;
  zone_id: string | null;
  error?: string;
}

// GET /zones?name=<zone> — the single CF read both the validate step and
// the attach step's live path share. Callers MUST have passed the
// dry-run / protected-domain gates before this issues a fetch.
async function lookupZoneId(
  token: string,
  hostname: string,
  signal?: AbortSignal,
): Promise<ZoneLookupResult> {
  const zoneName = zoneNameForHostname(hostname);
  if (zoneName.length === 0) {
    return { ok: false, zone_id: null, error: "empty hostname" };
  }
  const url = `${CLOUDFLARE_API_BASE}/zones?name=${encodeURIComponent(zoneName)}&status=active`;
  const res = await fetch(url, {
    method: "GET",
    signal,
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
  });
  const body = await res.json<CloudflareReply<Array<{ id?: string }>>>().catch(() => null);
  if (!res.ok || body?.success !== true) {
    return { ok: false, zone_id: null, error: cloudflareError("zone lookup", res, body?.errors) };
  }
  const first = Array.isArray(body.result) ? body.result[0] : undefined;
  const zoneId = first && typeof first.id === "string" ? first.id : null;
  return { ok: true, zone_id: zoneId };
}

const ZONE_SPEED_SETTINGS = [
  { setting: "always_use_https", group: "settings", target: "on" },
  { setting: "min_tls_version", group: "settings", target: "1.2" },
  { setting: "early_hints", group: "settings", target: "on" },
  // Enabling Tiered Cache selects the default Smart topology on every plan.
  { setting: "tiered_caching", group: "argo", target: "on" },
] as const;
const ZONE_SPEED_TIMEOUT_MS = 5_000;

type ZoneSpeedSetting = (typeof ZONE_SPEED_SETTINGS)[number]["setting"];
type ZoneSpeedResult = {
  setting: ZoneSpeedSetting;
  before: string | null;
  after: string | null;
} & ({ ok: true } | { ok: false; error: string });

async function requestZoneSetting(
  token: string, url: string, signal: AbortSignal, value?: string,
): Promise<string> {
  const method = value === undefined ? "GET" : "PATCH";
  const response = await fetch(url, {
    method,
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: value === undefined ? undefined : JSON.stringify({ value }),
    signal,
  });
  const body = await response.json<CloudflareReply<{ value?: string }>>().catch(() => null);
  if (!response.ok || body?.success !== true) {
    throw new Error(cloudflareError(method, response, body?.errors));
  }
  if (typeof body.result?.value !== "string") throw new Error(`${method} returned no setting value`);
  return body.result.value;
}

export function applyZoneSpeedSettings(token: string, zoneId: string): Promise<ZoneSpeedResult[]> {
  return Promise.all(ZONE_SPEED_SETTINGS.map(async ({ setting, group, target }): Promise<ZoneSpeedResult> => {
    let before: string | null = null;
    let after: string | null = null;
    try {
      // The four independent settings each get one read and at most one write
      // within a shared deadline for that pair of requests.
      const signal = AbortSignal.timeout(ZONE_SPEED_TIMEOUT_MS);
      const url = `${CLOUDFLARE_API_BASE}/zones/${zoneId}/${group}/${setting}`;
      before = await requestZoneSetting(token, url, signal);
      after = before === target ? before : await requestZoneSetting(token, url, signal, target);
      if (after !== target) {
        return { setting, before, after, ok: false, error: `PATCH returned ${after}, expected ${target}` };
      }
      return { setting, before, after, ok: true };
    } catch (err) {
      // A rejected or interrupted write leaves the final value unconfirmed.
      return { setting, before, after, ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }));
}

interface ZoneSpeedSite {
  site_id: string;
  site_name: string;
  hostname: string;
}

export function postZoneSpeedNotice(env: Env, message: string): Promise<boolean> {
  const token = getProvisioningToken(env);
  const text = token ? message.replaceAll(token, "[redacted]") : message;
  return postSpeedNotice(env, text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;"));
}

// D1 arbitrates overlapping ticks. Each action reuses one row across UTC dates.
function claimDailyZoneSpeedAction(db: D1Database, tick: Date, action: string) {
  return db.prepare(`INSERT INTO cache_purge_log (id, action, status, dry_run, allow_route_mutation, created_at)
    VALUES ((SELECT id FROM cache_purge_log WHERE status = 'completed' AND action = ? LIMIT 1),
            ?, 'completed', 0, 1, ?)
    ON CONFLICT(id) DO UPDATE SET created_at = excluded.created_at
      WHERE date(created_at, 'unixepoch') < date(excluded.created_at, 'unixepoch')
    RETURNING id, created_at`).bind(action, action, tick.getTime() / 1000).first<{ id: number; created_at: number }>();
}

export async function claimDailyZoneSpeedCrashNotice(env: Env, tick: Date): Promise<boolean> {
  if (env.PERFSTAGE === "true" || !liveZoneMutationEnabled(env)) return false;
  return (await claimDailyZoneSpeedAction(env.DB, tick, "zone-speed:v1:crash-notice")) !== null;
}

export async function claimDailyZoneSpeedSweep(env: Env, tick: Date) {
  if (env.PERFSTAGE === "true" || !liveZoneMutationEnabled(env)) return null;
  const key = "zone-speed:v1:last-sweep-date";
  const day = tick.toISOString().slice(0, 10);
  const last = await env.CACHE.get(key);
  if (last !== null && last >= day) return null;

  // Notice receipts are independent so today's sweep can still retry.
  const hasToken = getProvisioningToken(env) !== null;
  const action = hasToken ? "zone-speed:v1:sweep-claim" : "zone-speed:v1:missing-token-notice";
  const claim = await claimDailyZoneSpeedAction(env.DB, tick, action);
  if (!claim) return null;
  return {
    markComplete: async () => {
      if (hasToken) await env.CACHE.put(key, day);
    },
    release: () => env.DB.prepare("DELETE FROM cache_purge_log WHERE id = ? AND created_at = ?")
      .bind(claim.id, claim.created_at).run(),
  };
}

export async function runZoneSpeedSettingsSweep(env: Env, db: D1Database) {
  const failures: Array<ZoneSpeedSite & { setting: ZoneSpeedSetting; error: string }> = [];
  const summary = { sites_checked: 0, zones_checked: 0, settings_updated: 0, failures };
  if (env.PERFSTAGE === "true" || !liveZoneMutationEnabled(env)) return summary;
  const token = getProvisioningToken(env);
  if (token === null) {
    const message = "Daily zone speed sweep could not run because the Cloudflare provisioning token is missing";
    console.error("[zone-speed-settings]", message);
    await postZoneSpeedNotice(env, message);
    return summary;
  }

  // Match resolveSiteHostname's primary-first preference, restricted to
  // active canonical rows. sites.domain alone does not prove attachment.
  const { results: sites } = await db.prepare(`
    SELECT site_id, site_name, hostname FROM (
      SELECT s.id AS site_id, s.name AS site_name, d.hostname,
        ROW_NUMBER() OVER (PARTITION BY s.id ORDER BY d.is_primary DESC, d.id) AS preference
      FROM domains d JOIN sites s ON s.id = d.site_id
      WHERE d.kind = ? AND d.status = ? AND s.status = ?
    ) WHERE preference = 1 ORDER BY site_id
  `).bind("canonical", "active", "active").all<ZoneSpeedSite>();
  const cmsZones = cmsZoneNames(env);
  const byZone = new Map<string, { results: ZoneSpeedResult[]; settingsChecked: boolean }>();
  const skipped: Array<ZoneSpeedSite & { zone_name: string; reason: "cms_zone" }> = [];
  for (const site of sites) {
    if (isProtectedZoneHostname(site.hostname)) continue;
    const zoneName = zoneNameForHostname(site.hostname).toLowerCase();
    if (cmsZones.has(zoneName)) {
      skipped.push({ ...site, zone_name: zoneName, reason: "cms_zone" });
      continue;
    }
    let check = byZone.get(zoneName);
    if (!check) {
      const zone = await lookupZoneId(token, zoneName, AbortSignal.timeout(ZONE_SPEED_TIMEOUT_MS))
        .catch((err: unknown) => ({ zone_id: null, error: err instanceof Error ? err.message : String(err) }));
      const results = zone.zone_id
        ? await applyZoneSpeedSettings(token, zone.zone_id)
        : ZONE_SPEED_SETTINGS.map(({ setting }): ZoneSpeedResult => ({
          setting, before: null, after: null, ok: false, error: zone.error ?? "No active Cloudflare zone found",
        }));
      check = { results, settingsChecked: Boolean(zone.zone_id) };
      byZone.set(zoneName, check);
      summary.zones_checked++;
      summary.settings_updated += results.filter(r => r.ok && r.before !== r.after).length;
    }
    if (check.settingsChecked) summary.sites_checked++;
    for (const result of check.results) {
      if (!result.ok) failures.push({ ...site, setting: result.setting, error: result.error });
    }
  }
  if (failures.length) {
    const lines = failures.map(f => `${f.site_name} (${f.site_id}) · ${f.hostname} · ${f.setting} · ${f.error}`);
    await postZoneSpeedNotice(env, ["Daily zone speed sweep could not confirm these settings", ...lines].join("\n"));
  }
  return skipped.length ? { ...summary, skipped } : summary;
}

async function buildSiteLabel(db: D1Database, siteId: string): Promise<string> {
  const site = await db.prepare("SELECT name FROM sites WHERE id = ?")
    .bind(siteId).first<{ name: string }>().catch(() => null);
  return site?.name ? `${site.name} (${siteId})` : siteId;
}

async function applyBuildZoneSpeedSettings(
  ctx: CloudflareCallContext, input: CloudflareRouteMutationInput, token: string, zoneId: string,
) {
  if (cmsZoneNames(ctx.env).has(zoneNameForHostname(input.hostname).toLowerCase())) {
    const label = await buildSiteLabel(ctx.db, input.site_id);
    await postZoneSpeedNotice(ctx.env, `Site build skipped zone speed settings for ${label} · ${input.hostname} · cms_zone`);
    return { skipped: true, reason: "cms_zone" } as const;
  }
  const results = await applyZoneSpeedSettings(token, zoneId);
  const failures = results.filter(r => !r.ok);
  if (failures.length) {
    const label = await buildSiteLabel(ctx.db, input.site_id);
    await postZoneSpeedNotice(ctx.env, [
      `Site build could not confirm zone speed settings for ${label} · ${input.hostname}`,
      ...failures.map(f => `${f.setting} · ${f.error}`),
    ].join("\n"));
  }
  return results;
}

// T35 — read-only boundary behind validate_domain_in_cloudflare. Never
// mutates Cloudflare state. Protected hostnames are refused outright;
// dry-run short-circuits to completed_dry_run with zero outbound fetch;
// the live path records whether an active zone exists (an absent zone is
// a finding, not a failure — the attach step marks the domain pending).
export async function runCloudflareZoneValidation(
  ctx: CloudflareCallContext,
  input: { site_id: string; hostname: string },
): Promise<CloudflareRouteMutationOutcome> {
  const dryRun = isDryRunProvisioning(ctx.env);
  const allowRouteMutation = isRouteMutationAllowed(ctx.env);
  if (isProtectedDomain(input.hostname)) {
    return {
      status: "failed",
      output: "",
      error: `Refusing to validate protected hostname: ${input.hostname}`,
    };
  }
  if (dryRun) {
    return {
      status: "completed_dry_run",
      output: JSON.stringify({
        mode: "dry_run",
        site_id: input.site_id,
        hostname: input.hostname,
        zone_checked: false,
        dry_run: dryRun,
        allow_route_mutation: allowRouteMutation,
      }),
    };
  }
  const token = getProvisioningToken(ctx.env);
  if (token === null) {
    return {
      status: "failed",
      output: "",
      error: `${CLOUDFLARE_PROVISIONING_API_TOKEN} binding is not set`,
    };
  }
  const zone = await lookupZoneId(token, input.hostname);
  if (!zone.ok) {
    return { status: "failed", output: "", error: zone.error };
  }
  return {
    status: "completed",
    output: JSON.stringify({
      mode: "live",
      site_id: input.site_id,
      hostname: input.hostname,
      zone_checked: true,
      zone_found: zone.zone_id !== null,
      zone_id: zone.zone_id,
    }),
  };
}

// Promote the domains row after a successful live route attach.
async function markDomainAttached(
  db: D1Database,
  site_id: string,
  hostname: string,
  cf_route_id: string,
): Promise<void> {
  await db
    .prepare(
      "UPDATE domains SET cf_route_id = ?, status = 'active', " +
        "attached_at = unixepoch(), updated_at = unixepoch() " +
        "WHERE site_id = ? AND hostname = ?",
    )
    .bind(cf_route_id, site_id, hostname)
    .run();
}

async function findAttachedWorkerRoute(
  routesUrl: string, headers: Record<string, string>, pattern: string, script: string,
): Promise<string | null> {
  const response = await fetch(routesUrl, { method: "GET", headers }).catch(() => null);
  if (!response?.ok) return null;
  const body = await response.json<CloudflareReply<Array<{ id?: string; pattern?: string; script?: string }>>>()
    .catch(() => null);
  if (body?.success !== true || !Array.isArray(body.result)) return null;
  const route = body.result.find(r => r?.pattern === pattern);
  return route?.script === script && typeof route.id === "string" ? route.id : null;
}

// The single Cloudflare-mutation boundary used by the runner. Real route
// mutation happens ONLY when SITE_PROVISIONING_DRY_RUN=false AND
// SITE_PROVISIONING_ALLOW_ROUTE_MUTATION=true AND the hostname is not
// protected AND the provisioning token is present. Dry-run / disallowed
// short-circuits to `completed_dry_run` with a cache_purge_log receipt
// and zero fetch. In live mode an absent zone marks the domain pending
// (the "or_mark_pending" half of the step) instead of failing the job.
export async function runCloudflareRouteMutation(
  ctx: CloudflareCallContext,
  input: CloudflareRouteMutationInput,
): Promise<CloudflareRouteMutationOutcome> {
  const dryRun = isDryRunProvisioning(ctx.env);
  const allowRouteMutation = isRouteMutationAllowed(ctx.env);
  if (isProtectedZoneHostname(input.hostname)) {
    await recordCachePurgeLog(ctx, input, {
      status: "failed",
      response: JSON.stringify({ refused: true, reason: "protected_domain" }),
    });
    return {
      status: "failed",
      output: "",
      error: `Refusing to mutate protected hostname: ${input.hostname}`,
    };
  }
  if (!liveZoneMutationEnabled(ctx.env)) {
    const outputPayload = {
      mode: "dry_run",
      site_id: input.site_id,
      hostname: input.hostname,
      action: input.action,
      dry_run: dryRun,
      allow_route_mutation: allowRouteMutation,
    };
    await recordCachePurgeLog(ctx, input, {
      status: "completed_dry_run",
      response: JSON.stringify({ skipped: true, reason: "dry_run_or_disallowed" }),
    });
    return {
      status: "completed_dry_run",
      output: JSON.stringify(outputPayload),
    };
  }
  const token = getProvisioningToken(ctx.env);
  if (token === null) {
    await recordCachePurgeLog(ctx, input, {
      status: "failed",
      response: JSON.stringify({ error: "missing_provisioning_token" }),
    });
    return {
      status: "failed",
      output: "",
      error: `${CLOUDFLARE_PROVISIONING_API_TOKEN} binding is not set`,
    };
  }
  // Live path (T35): resolve the zone, attach the Worker route, promote
  // the domains row. An absent zone is the mark_pending branch — the
  // domain stays status='pending' and the step completes.
  const zone = await lookupZoneId(token, input.hostname);
  if (!zone.ok) {
    await recordCachePurgeLog(ctx, input, {
      status: "failed",
      response: JSON.stringify({ error: zone.error ?? "zone lookup failed" }),
    });
    return { status: "failed", output: "", error: zone.error };
  }
  if (zone.zone_id === null) {
    await recordCachePurgeLog(ctx, input, {
      status: "completed",
      response: JSON.stringify({ attached: false, reason: "zone_not_found_marked_pending" }),
    });
    return {
      status: "completed",
      output: JSON.stringify({
        mode: "live",
        site_id: input.site_id,
        hostname: input.hostname,
        action: input.action,
        attached: false,
        marked_pending: true,
      }),
    };
  }
  const routesUrl = `${CLOUDFLARE_API_BASE}/zones/${zone.zone_id}/workers/routes`;
  const pattern = `${input.hostname}/*`;
  const headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };
  // Read only on the live path, so dry-run receipts stay exactly as before.
  const script = workerScriptForActivity(await readSiteActivity(ctx.db, input.site_id, { strict: true }));
  const routeRes = await fetch(routesUrl, {
    method: "POST", headers, body: JSON.stringify({ pattern, script }),
  });
  const routeBody = await routeRes.json<CloudflareReply<{ id?: string }>>().catch(() => null);
  let routeId = typeof routeBody?.result?.id === "string" ? routeBody.result.id : "";
  if (!routeRes.ok || routeBody?.success !== true) {
    const duplicate = routeRes.status === 409 ||
      (Array.isArray(routeBody?.errors) && routeBody.errors.some(e => e?.code === 10020));
    const existingId = duplicate ? await findAttachedWorkerRoute(routesUrl, headers, pattern, script) : null;
    if (!existingId) {
      const error = `route attach HTTP ${routeRes.status}`;
      await recordCachePurgeLog(ctx, input, { status: "failed", response: JSON.stringify({ error }) });
      return { status: "failed", output: "", error };
    }
    routeId = existingId;
  }
  await markDomainAttached(ctx.db, input.site_id, input.hostname, routeId);
  await recordCachePurgeLog(ctx, input, {
    status: "completed",
    response: JSON.stringify({ attached: true, cf_route_id: routeId }),
  });
  const speedSettings = await applyBuildZoneSpeedSettings(ctx, input, token, zone.zone_id);
  return {
    status: "completed",
    output: JSON.stringify({
      mode: "live",
      site_id: input.site_id,
      hostname: input.hostname,
      action: input.action,
      attached: true,
      cf_route_id: routeId,
      zone_id: zone.zone_id,
      zone_speed_settings: speedSettings,
    }),
  };
}

// T37 [BCL-021] — site teardown boundary. The real Delete-site flow tears
// the Worker route down and purges the site's cache. Like every other call
// in this file it is dry-run gated: under SITE_PROVISIONING_DRY_RUN (the
// default) it records the two teardown actions to cache_purge_log and emits
// ZERO outbound fetch to api.cloudflare.com. The live path runs ONLY when
// dry-run is off AND mutation is allowed AND the token is present AND the
// hostname is not a protected legacy-production domain.
export interface CloudflareSiteTeardownInput {
  site_id: string;
  hostname: string;
  cf_route_id: string | null;
}

export interface CloudflareSiteTeardownOutcome {
  status: "completed" | "completed_dry_run" | "failed";
  // The teardown actions attempted, in order. Always
  // ["teardown_route", "purge_cache"] so a postmortem can prove BOTH the
  // route/DNS teardown and the cache purge were issued.
  actions: string[];
  // Count of real fetch() calls issued. MUST be 0 in dry-run mode (the
  // negative_fail_condition: dry-run must not touch api.cloudflare.com).
  outbound_calls: number;
  output: string;
  error?: string;
}

const SITE_TEARDOWN_ACTIONS: ReadonlyArray<string> = [
  "teardown_route",
  "purge_cache",
];

export async function runCloudflareSiteTeardown(
  ctx: CloudflareCallContext,
  input: CloudflareSiteTeardownInput,
): Promise<CloudflareSiteTeardownOutcome> {
  const dryRun = isDryRunProvisioning(ctx.env);
  const allowRouteMutation = isRouteMutationAllowed(ctx.env);
  const actions = [...SITE_TEARDOWN_ACTIONS];

  // Defense-in-depth: never act on a protected legacy-production hostname.
  if (isProtectedDomain(input.hostname)) {
    await recordCachePurgeLog(
      ctx,
      {
        site_id: input.site_id,
        hostname: input.hostname,
        action: "teardown_route",
        payload: { reason: "protected_domain" },
      },
      {
        status: "failed",
        response: JSON.stringify({ refused: true, reason: "protected_domain" }),
      },
    );
    return {
      status: "failed",
      actions,
      outbound_calls: 0,
      output: "",
      error: `Refusing to tear down protected hostname: ${input.hostname}`,
    };
  }

  // Dry-run (the default in dev + tests): record BOTH teardown actions and
  // emit zero outbound fetch.
  if (dryRun || !allowRouteMutation) {
    for (const action of actions) {
      await recordCachePurgeLog(
        ctx,
        {
          site_id: input.site_id,
          hostname: input.hostname,
          action,
          payload: { mode: "dry_run", cf_route_id: input.cf_route_id },
        },
        {
          status: "completed_dry_run",
          response: JSON.stringify({
            skipped: true,
            reason: "dry_run_or_disallowed",
          }),
        },
      );
    }
    return {
      status: "completed_dry_run",
      actions,
      outbound_calls: 0,
      output: JSON.stringify({
        mode: "dry_run",
        site_id: input.site_id,
        hostname: input.hostname,
        actions,
        dry_run: dryRun,
        allow_route_mutation: allowRouteMutation,
      }),
    };
  }

  // Live path (gated). Resolve the token + zone, delete the Worker route the
  // attach step created (if any), then purge the cache.
  const token = getProvisioningToken(ctx.env);
  if (token === null) {
    await recordCachePurgeLog(
      ctx,
      {
        site_id: input.site_id,
        hostname: input.hostname,
        action: "teardown_route",
        payload: {},
      },
      {
        status: "failed",
        response: JSON.stringify({ error: "missing_provisioning_token" }),
      },
    );
    return {
      status: "failed",
      actions,
      outbound_calls: 0,
      output: "",
      error: `${CLOUDFLARE_PROVISIONING_API_TOKEN} binding is not set`,
    };
  }

  let outbound = 0;
  const zone = await lookupZoneId(token, input.hostname);
  outbound += 1;
  if (!zone.ok) {
    await recordCachePurgeLog(
      ctx,
      {
        site_id: input.site_id,
        hostname: input.hostname,
        action: "teardown_route",
        payload: {},
      },
      {
        status: "failed",
        response: JSON.stringify({ error: zone.error ?? "zone lookup failed" }),
      },
    );
    return {
      status: "failed",
      actions,
      outbound_calls: outbound,
      output: "",
      error: zone.error,
    };
  }
  if (zone.zone_id === null) {
    // No active zone — nothing to tear down on the CF side. The DB cascade
    // still frees the domain; treat as completed (not a failure).
    await recordCachePurgeLog(
      ctx,
      {
        site_id: input.site_id,
        hostname: input.hostname,
        action: "teardown_route",
        payload: {},
      },
      {
        status: "completed",
        response: JSON.stringify({ torn_down: false, reason: "zone_not_found" }),
      },
    );
    return {
      status: "completed",
      actions,
      outbound_calls: outbound,
      output: JSON.stringify({
        mode: "live",
        site_id: input.site_id,
        hostname: input.hostname,
        torn_down: false,
        reason: "zone_not_found",
      }),
    };
  }

  // 1) DELETE the Worker route (only when one was attached).
  let routeDeleted = false;
  if (typeof input.cf_route_id === "string" && input.cf_route_id.length > 0) {
    const routeRes = await fetch(
      `${CLOUDFLARE_API_BASE}/zones/${zone.zone_id}/workers/routes/${input.cf_route_id}`,
      {
        method: "DELETE",
        headers: {
          authorization: `Bearer ${token}`,
          "content-type": "application/json",
        },
      },
    );
    outbound += 1;
    routeDeleted = routeRes.ok;
  }
  await recordCachePurgeLog(
    ctx,
    {
      site_id: input.site_id,
      hostname: input.hostname,
      action: "teardown_route",
      payload: { cf_route_id: input.cf_route_id, zone_id: zone.zone_id },
    },
    {
      status: "completed",
      response: JSON.stringify({ route_deleted: routeDeleted }),
    },
  );

  // 2) Purge the zone cache.
  const purgeRes = await fetch(
    `${CLOUDFLARE_API_BASE}/zones/${zone.zone_id}/purge_cache`,
    {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ purge_everything: true }),
    },
  );
  outbound += 1;
  await recordCachePurgeLog(
    ctx,
    {
      site_id: input.site_id,
      hostname: input.hostname,
      action: "purge_cache",
      payload: { zone_id: zone.zone_id },
    },
    {
      status: "completed",
      response: JSON.stringify({ cache_purged: purgeRes.ok }),
    },
  );

  return {
    status: "completed",
    actions,
    outbound_calls: outbound,
    output: JSON.stringify({
      mode: "live",
      site_id: input.site_id,
      hostname: input.hostname,
      zone_id: zone.zone_id,
      route_deleted: routeDeleted,
      cache_purged: purgeRes.ok,
    }),
  };
}

// Step keys that — when dry-run is off and mutation is allowed — issue a
// real CF call. The runner consults this set to decide whether to route
// the step through `runCloudflareRouteMutation()` (which gates dry-run)
// instead of the registry handler in steps.ts.
export const CLOUDFLARE_MUTATION_STEP_KEYS: ReadonlySet<string> = new Set([
  "attach_domain_to_new_worker_or_mark_pending",
]);

export function isCloudflareMutationStep(stepKey: string): boolean {
  return CLOUDFLARE_MUTATION_STEP_KEYS.has(stepKey);
}
