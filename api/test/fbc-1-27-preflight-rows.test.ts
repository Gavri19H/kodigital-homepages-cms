import { existsSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { snapshotToSql } from "../scripts/dyn-guard/seed-sql";
import * as checks from "../src/admin/leadgen/dynamic/check/index";
import { preflightKvKey, type QuoteActivationPreflight } from "../src/admin/leadgen/quotes-handlers";
import { renderActivationPanel, renderPublishBadge } from "../src/admin/leadgen/quotes-tabs/activation";
import admin from "../src/admin/router";
import type { Env } from "../src/env";
import type { Problem } from "../src/public/leadgen/designs/theme";
import { DEFAULT_OFFER_SETTINGS } from "../src/public/leadgen/dynamic/l8/model";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { createDb, env as sqliteEnv, type SqliteDb } from "./helpers/x06-a2-sqlite";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";

type Id = { id: number; public_id: string };
type Quote = Id & { funnels: Array<Id & { variants: Id[] }> };
type Verdict = { activation_preflight: QuoteActivationPreflight };
const api = "/api/admin/leadgen";
const next = { type: "ContinueButton", question_id: "next" };
const copy = (text: string) => ({ type: "TextBlock", question_id: "copy", props: { text } });
const fixed = (section: Id) => ({ kind: "fixed", section_id: section.public_id });
let db: SqliteDb;
let env: Env;

function request(method: string, url: string, body?: unknown) {
  return admin.request(url, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) }, env);
}

async function json<T = Id>(method: string, path: string, body?: unknown, status = 200): Promise<T> {
  const res = await request(method, api + path, body);
  const text = await res.text();
  expect(res.status, method + " " + path + " " + text.slice(0, 1200)).toBe(status);
  return JSON.parse(text) as T;
}

function section(name: string, components: unknown[] = [next], settings: Record<string, unknown> = {}) {
  return json("POST", "/sections", { section_name: name, headline_text: name, activity: "quote_funnel",
    vertical: "life", status: "active", continue_mode: "button", content_json: { components }, ...settings }, 201);
}

beforeAll(() => vi.stubGlobal("__LG_DYN_LANES_OFF__", false));
afterAll(() => { __resetDynamicRegistryForTests(); vi.unstubAllGlobals(); });
beforeEach(() => {
  db = createDb();
  env = { ...sqliteEnv(db), LEADGEN_OFFER_TOKEN_KEY: "local-fixture-encryption-key" };
  vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("Unexpected external request"));
});
afterEach(() => {
  try { expect(fetch).not.toHaveBeenCalled(); }
  finally { vi.restoreAllMocks(); db.close(); }
});

describe("L1-27 publish rows through the admin activation routes", () => {
  let quote: Quote, funnel: Id, variant: Id, activation: string, enable: string;
  const turnOn = { enabled: true, slug: "publish-check" };
  const get = async () => (await json<Verdict>("GET", activation)).activation_preflight;
  const place = (...sections: Id[]) => json<Verdict>("PUT", "/variants/" + variant.public_id, {
    pages: sections.map(s => ({ slots: [fixed(s)] })),
  });
  const shared = (slots: unknown[]) => json("PUT", "/quotes/" + quote.public_id + "/shared-page", { slots });

  beforeEach(async () => {
    quote = await json<Quote>("POST", "/quotes", { quote_name: "Publish check", activity: "quote_funnel", verticals: ["life"] }, 201);
    funnel = quote.funnels[0]!;
    variant = quote.funnels[0]!.variants[0]!;
    const site = await request("POST", "/api/admin/sites", { name: "Publish", domain: "publish-check.example", vertical_slug: "finance" });
    expect(site.status).toBe(201);
    activation = "/quotes/" + quote.public_id + "/activation";
    enable = activation + "/" + (await site.json<{ resource: { id: string } }>()).resource.id;
  });

  // Design: catalogue/specs/50-funnel.js:726, "Publish is off while the check has a block"; S0, REQUESTS line 1791's answer:
  // a draft with a blocking finding cannot be published, a live funnel keeps the same finding as a warning.
  it("lists five blocks without overlap candidates on a draft and refuses it, then five warnings on save, fresh and stored GET and re-enable once live", async () => {
    await markNewerEngine(db, funnel.public_id); // CR-S2-8: Flow rules (opened with Back, Show when) and pop-ups are newer-engine features
    const dead = await section("Coverage", [{ type: "TwoButtonYesNo", question_id: "coverage", internal_field: "covered", answer_type: "boolean" }]);
    const back = await section("Previous answers");
    const hidden = await section("Unreachable");
    const code = await section("Summary", [copy("{{v:missing}}"), next]);
    const popup = await section("Help", [copy("Help")], { display_mode: "popup" });
    await shared([fixed(await section("Welcome"))]);
    await place(dead, back, hidden, code);
    const flow = (screens: unknown[]) => json("PUT", "/dyn/l12/flow?quote_id=" + quote.public_id, { v: 1, screens });
    const popups = (rules: unknown[]) => json("PUT", "/dyn/l7/settings?quote=" + quote.public_id, { rules });
    const traps = () => flow([
      { section: back.public_id, show_when: { match: "all", conditions: [{ when: "dyn:l12:opened_with_back", op: "eq", value: "yes" }] } },
      { section: hidden.public_id, show_when: { match: "all", conditions: [true, false].map(value => ({ when: "covered", op: "eq", value })) } },
    ]).then(() => popups([{ id: "help", popup: popup.public_id, trigger: { kind: "manual" }, where: [], once: true }]));
    await traps();
    const advisory = (await place(dead, back, hidden, code)).activation_preflight;
    const draft = await get();
    const keys = [
      `dead_end.${dead.public_id}.${funnel.public_id}.${variant.public_id}`, "back_only." + back.public_id,
      "hidden_screen." + hidden.public_id, "popup_never_opens." + popup.public_id, `raw_code.${code.public_id}.copy.0`,
    ];
    expect(draft.problems.map(p => [p.path, p.severity])).toEqual(keys.map(key => ["activation.check." + key, "error"]));
    expect(advisory.problems).toEqual(draft.problems);
    expect(renderPublishBadge(draft)).toContain(">Blocked (5 errors)<");
    const panel = renderActivationPanel({ quote_id: quote.public_id, sites: [], activation_preflight: draft });
    for (const row of draft.problems) {
      expect(panel).toContain(`data-problem-severity="error" data-problem-path="${row.path}"`);
    }
    expect(panel).toContain(`href="/admin/leadgen/sections/${code.public_id}/edit?q=copy&amp;tab=content">Edit Section</a>`);
    expect((await json<{ problems: Problem[] }>("PUT", enable, turnOn, 409)).problems).toEqual(draft.problems);
    expect((await json<{ sites: { enabled: boolean }[] }>("GET", activation)).sites.some(site => site.enabled)).toBe(false);

    // Publish it clean, then bring the same five findings back on the live funnel.
    await flow([]);
    await popups([]);
    await place(await section("Fine"));
    await json("PUT", enable, turnOn);
    await place(dead, back, hidden, code);
    await traps();
    const live = await get();
    const liveWarnings = draft.problems.map(row => row.path === "activation.check.popup_never_opens." + popup.public_id
      ? { ...row, severity: "warning" } : { ...row, severity: "warning", message: "Old finding on a live funnel: " + row.message });
    expect(live.problems).toEqual([...liveWarnings, expect.objectContaining({ path: "activation.check.live_change.engine", severity: "warning" })]);
    expect((await place(dead, back, hidden, code)).activation_preflight.problems).toEqual(live.problems);
    expect((await json<Verdict>("PUT", enable, turnOn)).activation_preflight.problems).toEqual(live.problems);

    // A stale KV report keeps its timestamp, but all its activation rows must be replaced exactly once.
    const stored = { ...draft, computed_at: 1 };
    const kv: { get(key: string): Promise<string | null> } = env.CACHE;
    const readKv = vi.spyOn(kv, "get").mockResolvedValueOnce(JSON.stringify(stored));
    const refreshed = await json<Verdict>("GET", activation + "?preflight=stored&variant=" + variant.public_id);
    expect(readKv).toHaveBeenCalledWith(preflightKvKey(variant.public_id));
    expect(refreshed.activation_preflight).toEqual({ ...stored, problems: live.problems });
  });

  it.each([false, true])("blocks only the keyless Checkout, then allows it with both keys (already enabled=%s)", async live => {
    await markNewerEngine(db, funnel.public_id); // CR-S2-8: a Checkout part is a newer-engine feature
    await shared([fixed(await section("Welcome"))]);
    await place(await section("Next screen"));
    if (live) await json("PUT", enable, turnOn);
    const offer = await json<{ id: string }>("POST", "/dyn/l8/offers", {
      name: "Membership", provider: "stripe", mode: "test", status: "active", settings: DEFAULT_OFFER_SETTINGS,
      products: [{ name: "Four weeks", kind: "subscription", addon: false, regular_cents: 900, interval: { unit: "week", count: 4 },
        app_plan_id: "four_weeks", provider_ref: "price_four_weeks", labels: [] }], price_lists: [], codes: { from_link: false, items: [] },
    }, 201);
    const checkout = await section("Payment", [{ type: "Checkout", question_id: "pay", props: { source: { offer: offer.id } } }]);
    const advisory = (await place(checkout)).activation_preflight;
    const verdict = await get();
    const error = { path: `activation.check.payment_keys.${checkout.public_id}.pay`, scope: "component", severity: "error",
      message: "Checkout offer has no payment keys (Membership)", fix_url: `/admin/leadgen/sections/${checkout.public_id}/edit?q=pay&tab=content` };
    expect(verdict.problems.filter(p => p.severity === "error")).toEqual([error]);
    // R2-3 ruling: the Membership offer pays by email and no earlier screen asks for it.
    const email = { path: `activation.check.email_identity_before_checkout.${funnel.public_id}.${checkout.public_id}.pay`,
      scope: "component", severity: "warning", message: "This offer pays with the visitor’s email, but no earlier screen asks for it: buyers see “Please enter your email before checking out” and cannot pay. Add an email question before this checkout.",
      fix_url: `/admin/leadgen/sections/${checkout.public_id}/edit?q=pay&tab=content` };
    // The price and the plan were never asked for at the provider: two warnings, as on the real server.
    const unasked = (field: string, message: string) => ({ ...error, severity: "warning",
      path: `activation.check.provider_id.${checkout.public_id}.pay.${offer.id}.products[0].${field}`,
      message: `${message} has not been checked yet (offer Membership, plan Four weeks)` });
    if (!live) expect(verdict.problems).toEqual([
      error, unasked("provider_ref", "Price “price_four_weeks”"), unasked("app_plan_id", "Plan “four_weeks”"), email]);
    expect(advisory.problems).toEqual(verdict.problems);
    expect(renderPublishBadge(verdict)).toContain(">Blocked (1 error)<");
    const blocked = await json<{ error: string; problems: Problem[] }>("PUT", enable, turnOn, 409);
    expect(blocked).toMatchObject({ error: "quote_activation_blocked", problems: verdict.problems });
    const { sites } = await json<{ sites: { enabled: boolean }[] }>("GET", activation);
    expect(sites.some(site => site.enabled)).toBe(live);
    for (const name of ["stripe_secret_key", "stripe_publishable_key"]) {
      const saved = await request("PUT", api + `/dyn/vault/product_offer/${offer.id}/${name}`, { value: "local-test-key" });
      expect(saved.status).toBe(204);
    }
    expect((await json<Verdict>("PUT", enable, turnOn)).activation_preflight.problems.map(p => p.path)).not.toContain(error.path);
  });

  it.each(["ab", "fixed"])("retains the check row when a shared %s slot also appears on a later funnel page", async kind => {
    const repeated = await section("Repeated", [copy("{{v:missing}}"), next]);
    await shared([kind === "ab" ? { kind, allocations: [{ section_id: repeated.id, bp: 10000 }] } : fixed(repeated)]);
    const advisory = await place(await section("First funnel page"), repeated);
    // Both are overlap candidates. Only a fixed shared slot reaches the final page-1 comparison.
    expect(db.prepare("SELECT quote_id, variant_id FROM leadgen_funnel_variant_sections WHERE section_id = ? ORDER BY id").all(repeated.id))
      .toEqual([{ quote_id: quote.id, variant_id: null }, { quote_id: null, variant_id: variant.id }]);
    const verdict = await get();
    expect(verdict.problems).toEqual([expect.objectContaining({ path: `activation.check.raw_code.${repeated.public_id}.copy.0`, severity: "error" })]);
    expect(advisory.activation_preflight.problems).toEqual(verdict.problems);
  });

  it("keeps the original blocking row when the independent checker read fails", async () => {
    await place(await section("Details", [copy("{{v:missing}}"), next]));
    const before = await get();
    const original = before.problems[0]!;
    expect(original).toMatchObject({ path: "activation.shared_page", severity: "error" });
    expect(before.problems.map(p => p.severity)).toEqual(["error", "error"]);
    const prepare = env.DB.prepare.bind(env.DB);
    vi.spyOn(env.DB, "prepare").mockImplementation(sql => {
      if (sql.includes("SELECT area, json FROM leadgen_dyn_quote_settings")) throw new Error("Checker read unavailable");
      return prepare(sql);
    });
    // S0, REQUESTS 3950: the original row stays first and unchanged, after it exactly one more block that says the check couldn't run.
    const failed = expect.objectContaining({ path: "activation.check.unavailable", severity: "error", message: "The check couldn't run. Try again." });
    expect((await get()).problems).toEqual([original, failed]);
    expect((await json<{ problems: Problem[] }>("PUT", enable, turnOn, 409)).problems).toEqual([original, failed]);
  });

  it("keeps the clean verdict byte-identical, including field order", async () => {
    await shared([fixed(await section("Welcome"))]);
    await place(await section("Continue"));
    vi.spyOn(Date, "now").mockReturnValue(1_800_000_000_000);
    const expected = { ok: true, quote_id: quote.public_id, funnel_id: funnel.public_id, funnel_variant_id: variant.public_id,
      blocks: [], computed_at: Date.now(), problems: [] };
    expect(JSON.stringify(await get())).toBe(JSON.stringify(expected));
    expect(JSON.stringify((await json<Verdict>("PUT", enable, turnOn)).activation_preflight)).toBe(JSON.stringify(expected));
  });
});

const liveCopy = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/", import.meta.url);
it.skipIf(!existsSync(liveCopy) && process.env.REQUIRE_LIVE_COPY !== "1")("replays every enabled W0 link with only checker warnings added to the original reply", async () => {
  const sqlite = db as SqliteDb & Pick<DatabaseSync, "exec" | "function">;
  sqlite.exec("PRAGMA foreign_keys = ON; BEGIN");
  sqlite.exec(snapshotToSql(fileURLToPath(liveCopy)));
  sqlite.exec("COMMIT");
  const seconds = 1_800_000_000;
  sqlite.function("unixepoch", () => seconds);
  vi.spyOn(Date, "now").mockReturnValue(seconds * 1000);
  const links = db.prepare("SELECT * FROM leadgen_site_quotes WHERE enabled = 1 ORDER BY quote_id, site_id").all() as {
    quote_id: number; site_id: string; slug: string | null; settings_overrides_json: string | null;
  }[];
  // Shared-section warnings measured on the fixed W0 snapshot. Other rules may add more.
  const sharedWarningCounts = new Map([[10, 9], [13, 10], [14, 0], [15, 13]]);
  expect(links.map(link => link.quote_id)).toEqual([...sharedWarningCounts.keys()]);
  for (const link of links) {
    const url = api + `/quotes/${link.quote_id}/activation/${link.site_id}`;
    const body = { enabled: true, slug: link.slug, settings_overrides_json: JSON.parse(link.settings_overrides_json ?? "null") };
    const noRows = vi.spyOn(checks, "checkQuoteProblems").mockResolvedValue([]);
    const original = await request("PUT", url, body);
    noRows.mockRestore();
    const result = await request("PUT", url, body);
    expect(result.status).toBe(original.status);
    // Quote 10 was refused (409) until 16 December: e7672825 (#27, approved) checks a required partner field along each
    // funnel's auction path, no longer card by card, and this quote passes that. leadgen-gates.test.ts "#27" b and e keep
    // the refusal: a required field that no page of the path asks for is still 409.
    expect(result.status, "quote " + link.quote_id).toBe(200);
    const reply = await result.json<{ problems: Problem[]; activation_preflight?: QuoteActivationPreflight }>();
    const verdict = reply.activation_preflight ?? reply;
    const added = verdict.problems.filter(p => p.path.startsWith("activation.check."));
    expect(added.every(row => row.severity === "warning")).toBe(true);
    expect(added.filter(row => row.path.startsWith("activation.check.live_change.section."))).toHaveLength(sharedWarningCounts.get(link.quote_id)!);
    verdict.problems = verdict.problems.slice(0, verdict.problems.length - added.length);
    expect(JSON.stringify(reply)).toBe(await original.text());
  }
});
