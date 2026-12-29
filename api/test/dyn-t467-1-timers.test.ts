import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { checkQuoteProblems } from "../src/admin/leadgen/dynamic/check";
import type { Env } from "../src/env";
import * as theme from "../src/public/leadgen/designs/theme";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { createDb, env as sqliteEnv, type SqliteDb } from "./helpers/x06-a2-sqlite";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { describe } from "vitest";
import { variablesArea } from "../src/public/leadgen/dynamic/l1/area";
// Quote, SQLite and Timer setup from fbc-1-24-timer-readable.
describe("piece 1", () => {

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
    method, headers: { "content-type": "application/json" }, body: JSON.stringify(body),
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

it("T467.1-17 P10:R8-167 publishes a readable-digits check for both Values targets", async () => {
  const base = { start: "offer", seconds: 60 };
  const values = { v: 1, samples: {}, calcs: [{ id: "c1", label: "Seconds", tree: { var: "answer:picked" } }],
    timers: [
      { ...base, id: "t1", label: "Date", counts_to: { kind: "date", value: "answer:picked" } },
      { ...base, id: "t2", label: "Value", counts_to: { kind: "value", value: "calc:c1" } },
    ] };
  expect(variablesArea.validate(values)).toEqual([]);
  sqlite.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (?, 'variables', ?)").run(quote.id, JSON.stringify(values));
  const other = timer("duration");
  other.props.timer_id = "t2";
  const clock = await section("Both clocks", timer("date"), other);
  await place(clock);
  const palette = { text_primary: "#777777", card_background: "#ffffff", page_background: "#000000" };
  await saveTheme(palette);
  const problems = async () => (await checkQuoteProblems(env.DB, quote)).filter(p => p.path.startsWith("activation.check.timer_unreadable."));
  const findings = await problems();
  for (const id of ["date", "duration"]) {
    const expected = warning(variant, clock, id, 4.48);
    expect.soft(findings, id + " at 4.48 should warn and link to the Timer").toContainEqual({
      path: "activation.check." + expected.key, scope: "component", severity: "warning", message: expected.message,
      fix_url: `/admin/leadgen/sections/${clock.public_id}/edit?q=${id}&tab=style`,
    });
  }
  await saveTheme({ ...palette, text_primary: "#767676" });
  expect(await problems(), "4.54 should clear both warnings").toEqual([]);
});
});
