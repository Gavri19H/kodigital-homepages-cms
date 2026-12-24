import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import type { QuoteActivationPreflight } from "../src/admin/leadgen/quotes-handlers";
import admin from "../src/admin/router";
import type { Env } from "../src/env";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { createDb, env as sqliteEnv, type SqliteDb } from "./helpers/x06-a2-sqlite";

// Expected values, from S0's order in REQUESTS line 1778 (R8-172): "the publish check and tokensForContrast read the saved
// theme's colours when the funnel uses one, with the same 4.5:1 contrastRatioAA as the editor"; the 1:1 case is
// #EDF4FB on #EDF4FB; "plus a no-saved-theme case that reports exactly as today".
type Id = { id: number; public_id: string };
type Finding = { rule: string; level: string; message: string };
const PALE = "#EDF4FB", DARK = "#1b2733";
let db: SqliteDb, env: Env, quote: Id, funnel: Id, variant: Id, section: Id;

async function json<T = Id>(method: string, path: string, body?: unknown, status = method === "POST" ? 201 : 200): Promise<T> {
  const res = await admin.request("/api/admin/leadgen" + path, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) }, env);
  const text = await res.text();
  expect(res.status, method + " " + path + " " + text.slice(0, 900)).toBe(status);
  return JSON.parse(text) as T;
}
/** A theme in the library: `text` on a pale page and pale cards. */
const theme = async (name: string, text: string) => (await json<{ item: { id: string } }>("POST", "/themes", { name,
  roles: { brand_primary: "#1f4e79", accent: "#c2571a", page_bg: PALE, card: PALE, text, success: "#2e7d4f", error: "#b3261e" },
  typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 }, controls: { field_height: "medium", button_size: "m", corners: "rounded" },
})).item.id;
const use = (id: string) => json("PUT", `/funnels/${funnel.public_id}/theme`, { theme_json: { theme_id: id } });
const publishRows = async () => (await json<{ activation_preflight: QuoteActivationPreflight }>("GET", `/quotes/${quote.public_id}/activation`))
  .activation_preflight.problems.filter(p => p.message.includes("on page_background)") || p.path.includes("timer_unreadable"));
const editorRows = async () => (await json<{ findings: Finding[] }>("GET", `/dyn/check/section/${section.public_id}?scope=quotes`))
  .findings.filter(f => f.rule === "text_readable" || f.rule === "timer_unreadable");

beforeAll(() => vi.stubGlobal("__LG_DYN_LANES_OFF__", false));
afterAll(() => { __resetDynamicRegistryForTests(); vi.unstubAllGlobals(); });
beforeEach(async () => {
  vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("Unexpected external request"));
  db = createDb();
  env = { ...sqliteEnv(db), CACHE: makeKvStub().kv };
  const made = await json<Id & { funnels: Array<Id & { variants: Id[] }> }>("POST", "/quotes", { quote_name: "Saved theme", activity: "quote_funnel", verticals: ["life"] });
  quote = made;
  funnel = made.funnels[0]!;
  variant = made.funnels[0]!.variants[0]!;
  await markNewerEngine(db, funnel.public_id); // CR-S2-8: a Timer is a newer-engine part
  section = await json("POST", "/sections", { section_name: "Clock", headline_text: "Clock", activity: "quote_funnel", vertical: "life", status: "active",
    content_json: { components: [{ type: "Timer", question_id: "clock", props: { timer_id: "t1", digits_look: "boxes" } }, { type: "ContinueButton", question_id: "next" }] } });
  await json("PUT", "/variants/" + variant.public_id, { pages: [{ slots: [{ kind: "fixed", section_id: section.public_id }] }] });
});
afterEach(() => {
  try { expect(fetch).not.toHaveBeenCalled(); }
  finally { vi.restoreAllMocks(); db.close(); }
});

it("a saved theme with text and page in one colour: the publish check and the editor both say 1:1", async () => {
  await use(await theme("Pale", PALE));
  const publish = await publishRows();
  expect(publish.map(p => p.severity)).toEqual(["warning", "warning"]);
  expect(publish.find(p => p.path === "theme.palette.page_background")!.message).toContain("is 1:1 — below the WCAG AA 4.5:1 minimum");
  expect(publish.find(p => p.path.includes("timer_unreadable"))!.message).toContain("(1:1, needs 4.5:1)");
  expect((await editorRows()).filter(f => f.level === "warning").map(f => f.message).sort()).toEqual([
    "Text on the page background is hard to read on this theme (1:1, needs 4.5:1)",
    "Timer digits are hard to read on this theme (1:1, needs 4.5:1)",
  ]);
});

it("a readable saved theme gives no warning, and the editor says that the text is readable", async () => {
  await use(await theme("Dark text", DARK));
  expect(await publishRows()).toEqual([]);
  expect((await editorRows()).map(f => [f.level, f.message])).toEqual([["ok", "Text is readable on this theme"]]);
});

it("a version with a saved theme of its own is checked in that theme, not in the funnel's", async () => {
  await use(await theme("Dark text", DARK));
  await json("PUT", "/variants/" + variant.public_id, { frame_overrides_json: { theme_id: await theme("Pale", PALE) } });
  expect(await publishRows()).toHaveLength(2);
});

it("the funnel's own colour on top of its saved theme counts", async () => {
  const id = await theme("Dark text", DARK);
  await use(id);
  db.prepare("UPDATE leadgen_funnels SET theme_json = ? WHERE public_id = ?")
    .run(JSON.stringify({ theme_id: id, engine: "dyn", roles: { text: PALE } }), funnel.public_id);
  expect(await publishRows()).toHaveLength(2);
});

it("no saved theme, or one that was deleted: reported exactly as before", async () => {
  expect(await publishRows()).toEqual([]);
  expect(await editorRows()).toEqual([]);
  await json("PUT", `/funnels/${funnel.public_id}/theme`, { theme_json: { version: 1, palette: { text_primary: PALE, page_background: PALE, card_background: PALE } } });
  expect((await publishRows()).map(p => p.severity)).toEqual(["warning", "warning"]);
  db.prepare("UPDATE leadgen_funnels SET theme_json = ? WHERE public_id = ?").run(JSON.stringify({ theme_id: "thm_gone", engine: "dyn" }), funnel.public_id);
  expect(await publishRows()).toEqual([]);
});
