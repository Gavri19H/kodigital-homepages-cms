import { fixtureRevision } from "./helpers/variables-fixture";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { checkQuoteProblems, loadCheckModel, runCheck } from "../src/admin/leadgen/dynamic/check";
import { timerReadable } from "../src/admin/leadgen/dynamic/check/readable";
import type { Env } from "../src/env";
import * as theme from "../src/public/leadgen/designs/theme";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { createDb, env as sqliteEnv, type SqliteDb } from "./helpers/x06-a2-sqlite";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";

type Id = { id: number; public_id: string };
type Funnel = Id & { variants: Id[] };
type Quote = Id & { quote_name: string; funnels: Funnel[] };
let sqlite: SqliteDb;
let env: Env;
let quote: Quote;
let funnel: Funnel;
let variant: Id;

async function save<T = Id>(method: string, path: string, body: unknown, status = method === "POST" ? 201 : 200) {
  const res = await admin.request("/api/admin/leadgen" + path, {
    method, headers: { "content-type": "application/json", ...await fixtureRevision(method, path, () => admin.request("/api/admin/leadgen" + path, {}, env)) }, body: JSON.stringify(body),
  }, env);
  const text = await res.text();
  expect(res.status, method + " " + path + " " + text.slice(0, 900)).toBe(status);
  return JSON.parse(text) as T;
}

const timer = (question_id: string) => ({ type: "Timer", question_id, props: { timer_id: "t1", digits_look: "boxes" } });
const fixed = (section: Id) => ({ kind: "fixed", section_id: section.public_id });
function section(name: string, ...components: unknown[]) {
  return save("POST", "/sections", { section_name: name, headline_text: name, activity: "quote_funnel",
    vertical: "life", status: "active", content_json: { components: [...components, { type: "ContinueButton", question_id: "next" }] } });
}
function place(...sections: Id[]) {
  return save("PUT", "/variants/" + variant.public_id, { pages: sections.map(s => ({ slots: [fixed(s)] })) });
}
function saveTheme(palette: theme.ThemeJson["palette"], owner = funnel) {
  return save<{ effective_tokens: theme.EffectiveTokens["roles"] }>("PUT", "/funnels/" + owner.public_id + "/theme", {
    theme_json: { version: 1, palette },
  });
}
function warning(v: Id, s: Id, qid: string, ratio: number) {
  return { rule: "timer_unreadable", key: `timer_unreadable.${v.public_id}.${s.public_id}.${qid}`,
    level: "warning", section: s.public_id, qid, tab: "style",
    message: `Timer digits are hard to read on this theme (${ratio}:1, needs 4.5:1)` };
}
async function rows() {
  return (await runCheck(env.DB, quote)).filter(f => f.rule === "timer_unreadable");
}

beforeAll(() => vi.stubGlobal("__LG_DYN_LANES_OFF__", false));
afterAll(() => { __resetDynamicRegistryForTests(); vi.unstubAllGlobals(); });
beforeEach(async () => {
  vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("Unexpected external request"));
  sqlite = createDb();
  env = sqliteEnv(sqlite);
  quote = await save<Quote>("POST", "/quotes", { quote_name: "Timer contrast", activity: "quote_funnel", verticals: ["life"] });
  funnel = quote.funnels[0]!;
  variant = funnel.variants[0]!;
  await markNewerEngine(sqlite, funnel.public_id); // CR-S2-8: Timer parts and Values timers are newer-engine features
});
afterEach(() => {
  try { expect(fetch).not.toHaveBeenCalled(); }
  finally { vi.restoreAllMocks(); sqlite.close(); }
});

it("warns on card contrast at 4.48:1, links to the nested Timer's Style tab, and clears at 4.54:1", async () => {
  const clock = await section("Countdown", { type: "Stack", question_id: "group", children: [timer("clock")] });
  await place(clock);
  const palette = { text_primary: "#777777", card_background: "#ffffff", page_background: "#000000" };
  const { effective_tokens: roles } = await saveTheme(palette);
  expect(theme.contrastRatioAA(roles.text_primary, roles.page_background)?.passes).toBe(true);
  expect(theme.contrastRatioAA(roles.text_primary, roles.card_background)).toEqual({ ratio: 4.48, passes: false });
  const row = warning(variant, clock, "clock", 4.48);
  expect(await rows()).toEqual([row]);
  expect((await checkQuoteProblems(env.DB, quote)).filter(p => p.path.startsWith("activation.check.timer_unreadable."))).toEqual([{
    path: "activation.check." + row.key, scope: "component", severity: "warning", message: row.message,
    fix_url: `/admin/leadgen/sections/${clock.public_id}/edit?q=clock&tab=style`,
  }]);

  const repaired = (await saveTheme({ ...palette, text_primary: "#767676" })).effective_tokens;
  expect(theme.contrastRatioAA(repaired.text_primary, repaired.card_background)).toEqual({ ratio: 4.54, passes: true });
  expect(await rows()).toEqual([]);
});

it("checks shared Timers once per active variant and keeps variant-only Timers on their own arm", async () => {
  const shared = await section("Shared countdown", timer("shared_clock"));
  const offer = await section("Offer", timer("offer_clock"));
  await save("PUT", "/quotes/" + quote.public_id + "/shared-page", { slots: [fixed(shared)] });
  const experiment = await save("POST", "/funnels/" + funnel.public_id + "/experiments", {});
  await save("POST", "/experiments/" + experiment.public_id + "/start", {}, 200);
  const other = await save("POST", "/variants/" + variant.public_id + "/fork", {});
  await place(offer, shared);
  await saveTheme({ text_primary: "card_background" });

  const sharedRow = warning(variant, shared, "shared_clock", 1);
  const offerRow = warning(variant, offer, "offer_clock", 1);
  const model = await loadCheckModel(env.DB, quote);
  sqlite.prepare("PRAGMA query_only = ON").run();
  const prepare = vi.spyOn(env.DB, "prepare");
  const result = await timerReadable(model, { db: env.DB });
  expect(prepare).toHaveBeenCalledTimes(1);
  expect(result).toHaveLength(3);
  expect(result).toEqual(expect.arrayContaining([sharedRow, offerRow, warning(other, shared, "shared_clock", 1)]));
  prepare.mockRestore();
  sqlite.prepare("PRAGMA query_only = OFF").run();

  await save("PUT", "/variants/" + other.public_id, { frame_overrides_json: { theme: { palette: { text_primary: "#111111" } } } });
  expect(await rows()).toEqual([sharedRow, offerRow]);
});

it("limits shared Timer warnings to active funnels and variants on the Timer's quote", async () => {
  const clock = await section("Shared countdown", { type: "Timer", question_id: "clock", props: { timer_id: "t1" } });
  await save("PUT", "/quotes/" + quote.public_id + "/shared-page", { slots: [fixed(clock)] });
  const second = await save<Funnel>("POST", "/quotes/" + quote.public_id + "/funnels", { funnel_name: "Second" });
  const unrelated = await save<Quote>("POST", "/quotes", { quote_name: "Separate quote", activity: "quote_funnel", verticals: ["life"] });
  for (const owner of [funnel, second, unrelated.funnels[0]!]) await saveTheme({ text_primary: "card_background" }, owner);
  const firstRow = warning(variant, clock, "clock", 1);
  expect(await rows()).toEqual([firstRow, warning(second.variants[0]!, clock, "clock", 1)]);

  await save("PATCH", "/funnels/" + second.public_id, { status: "archived" });
  expect(await rows()).toEqual([firstRow]);
  // Older funnels can have only archived variants (forkVariant, quotes-handlers.ts at f7384aae:5136).
  sqlite.prepare("UPDATE leadgen_funnel_variants SET status = 'archived' WHERE id = ?").run(variant.id);
  expect(await rows()).toEqual([]);
});

it("requires v2.5 theme data and also lints a variant palette when the funnel has no theme", async () => {
  const clock = await section("Countdown", timer("countdown"));
  await place(clock);
  // A valid frame override with no palette still leaves the contrast gate closed.
  await save("PUT", "/variants/" + variant.public_id, { frame_overrides_json: { theme: { version: 1 } } });
  const model = await loadCheckModel(env.DB, quote);
  const resolve = vi.spyOn(theme, "resolveTokens");
  expect(await timerReadable(model, { db: env.DB })).toEqual([]);
  expect(resolve).not.toHaveBeenCalled();
  resolve.mockRestore();

  await save("PUT", "/variants/" + variant.public_id, { frame_overrides_json: { theme: { palette: {
    text_primary: "#222222", card_background: "#222222",
  } } } });
  expect(await rows()).toEqual([warning(variant, clock, "countdown", 1)]);
});

it("does no rule reads for a quote with a Values timer and no Timer part", async () => {
  const welcome = await section("Welcome");
  await place(welcome);
  await save("PUT", "/dyn/l1/variables?quote_id=" + quote.public_id, {
    v: 1, calcs: [], samples: {}, timers: [{ id: "t1", label: "Countdown", start: welcome.public_id, seconds: 60 }],
  });
  await saveTheme({ text_primary: "card_background" });
  const model = await loadCheckModel(env.DB, quote);
  const prepare = vi.spyOn(env.DB, "prepare");
  expect(await timerReadable(model, { db: env.DB })).toEqual([]);
  expect(prepare).not.toHaveBeenCalled();
});
