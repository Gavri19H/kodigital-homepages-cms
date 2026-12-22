// P05 W26 (R-i removed), design D-96 "Style tab" and D-19 "From theme look": a look stored for the funnel hides NO control.
// The real editor is opened in a browser on the P05 fixture funnel (test/fixtures/dyn-look-p05-allparts.json: a Choice
// and a Button with their old options stored). Every control the part shows without a look must still be there with a
// look stored for the funnel, and a control whose part holds its own value must still show that value.
// Planted: the hiding put back into the served page (R-i's own markup) → caught.
// HELD W26 (state/P05/held.tsv, REQUESTS.csv line 1505): W26 may only be built when every look row is mapped (PLAN-P05
// W26, Trigger). P05_RUN_HELD=1 runs the cases; the W26 merge takes the hold out.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import admin from "../src/admin/router";
import { MAP_ROWS } from "../src/public/leadgen/look/map/index";
import { adminBrowser, type CatalogueDb } from "./helpers/catalogue-admin";
import { setup, teardown, type Check7Harness } from "./helpers/dyn-look-check7-pages";
import { loadFixture, type Fixture } from "./helpers/dyn-look-p05-fixture-load";
import { ctxCapture, settle } from "./helpers/leadgen-analytics-harness";

const HELD = process.env.P05_RUN_HELD !== "1", TIMEOUT = 600_000, WIDTHS = [375, 1280] as const;
type Obj = Record<string, unknown>;
type Shown = Record<string, string>;
const PARTS = [
  { entry: "part-choice", looks: { answer_card: { "box.fill.colour": "accent", "box.corners.all": 4 }, answer_text: { "text.colour": "error" } } },
  { entry: "part-button", looks: { button: { "box.fill.colour": "accent", "box.corners.all": 4 } } },
] as const;

let h: Check7Harness, ids: Awaited<ReturnType<typeof loadFixture>>, editor: Awaited<ReturnType<typeof adminBrowser>>, plain: Obj;
const fixture = JSON.parse(readFileSync(join(import.meta.dirname, "fixtures/dyn-look-p05-allparts.json"), "utf8")) as Fixture;
const call = async (method: string, path: string, body?: unknown) => {
  const { ctx, promises } = ctxCapture();
  Object.assign(ctx, { exports: { PublicPage: { purgeTags: async () => ({ success: true }) } } });
  const res = await admin.request("/api/admin/leadgen" + path, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) }, h.env, ctx);
  await settle(promises);
  return { status: res.status, text: await res.text() };
};
beforeAll(async () => {
  if (HELD) return;
  h = await setup();
  ids = await loadFixture(call, fixture);
  plain = JSON.parse(String((h.db.prepare("SELECT theme_json FROM leadgen_funnels WHERE public_id=?").get(ids.funnel) as Obj).theme_json)) as Obj;
  editor = await adminBrowser({ environment: h.env } as unknown as CatalogueDb);
}, TIMEOUT);
afterAll(async () => { await editor?.close(); await teardown(); }, TIMEOUT);

/** In the page: every control of the open part, by id: what it shows, or "(hidden)" when something around it hides it. */
const readControls = (page: Page, entry: string): Promise<Shown> => page.evaluate(`((entry) => {
  const out = {};
  for (const el of document.querySelectorAll('[data-insp-control^="' + entry + '/"]')) {
    let hidden = false; // a closed tab or group is not a hidden control: the person can open it
    for (let n = el; n && !n.hasAttribute("data-insp-tab"); n = n.parentElement) if (n.hidden && !n.hasAttribute("data-insp-group-body")) hidden = true;
    const fields = [...el.querySelectorAll("input, select, textarea")].map(f => f.type === "checkbox" || f.type === "radio" ? String(f.checked) : f.value);
    const picked = [...el.querySelectorAll('[aria-pressed="true"], [aria-checked="true"], [aria-selected="true"]')].map(b => b.textContent.trim());
    out[el.dataset.inspControl] = hidden ? "(hidden)" : JSON.stringify([...fields, ...picked]);
  }
  return out;
})(${JSON.stringify(entry)})`);

async function open(entry: string, width: number, looks: Obj | null): Promise<{ shown: Shown; note: number }> {
  h.db.prepare("UPDATE leadgen_funnels SET theme_json=? WHERE public_id=?").run(JSON.stringify(plain), ids.funnel);
  if (looks) {
    const stored = await call("PUT", `/funnels/${ids.funnel}/theme`, { theme_json: { ...plain, looks } });
    if (stored.status !== 200) throw new Error(`storing the looks: ${stored.status} ${stored.text.slice(0, 300)}`);
  }
  const row = h.db.prepare("SELECT theme_json, quote_id FROM leadgen_funnels WHERE public_id=?").get(ids.funnel) as { theme_json: string; quote_id: number };
  expect((JSON.parse(row.theme_json) as Obj).looks ?? null).toEqual(looks);
  const { page } = editor;
  await page.setViewportSize({ width, height: 900 });
  await editor.visit(`/sections/${ids.sections[entry]}/edit?quote_id=${row.quote_id}`);
  // the part is the second one of its screen (the first is a headline)
  await page.locator(`[data-outline-path="components[1]"] > div > [data-outline-row="part"]`).first().evaluate((el: { click(): void }) => el.click());
  await page.locator(`[data-insp-entry="${entry}"]:not([hidden])`).first().waitFor({ state: "attached", timeout: 15_000 });
  await page.waitForTimeout(500);
  return { shown: await readControls(page, entry), note: await page.locator("[data-insp-look-held-note]").count() };
}
const hiddenIn = (now: Shown, before: Shown) => Object.keys(before).filter(id => before[id] !== "(hidden)" && (now[id] === undefined || now[id] === "(hidden)"));
/** The part's controls whose own old value is stored in the fixture part. */
const ownValues = (entry: string): Set<string> => {
  const part = (fixture.screens.find(s => s.entry === entry)!.section.content_json as { components: Obj[] }).components[1]!;
  const at = (path: string) => path.split(".").reduce<unknown>((o, k) => o !== null && typeof o === "object" ? (o as Obj)[k] : undefined, part);
  return new Set(MAP_ROWS.filter(r => r.entry === entry && r.binding.owner === "part" && r.binding.path && at(r.binding.path) !== undefined).map(r => r.control));
};

describe.skipIf(HELD).each(PARTS)("HELD W26: $entry with a look stored for the funnel", ({ entry, looks }) => {
  it.each(WIDTHS)("at %i no control is hidden, and each keeps showing its own stored value", async width => {
    const before = await open(entry, width, null), now = await open(entry, width, looks);
    expect(Object.keys(before.shown).length, "controls the part has").toBeGreaterThan(20);
    const own = ownValues(entry), kept = [...own].filter(id => before.shown[id] !== undefined && before.shown[id] !== "(hidden)");
    expect(kept.length, "controls with their own value").toBeGreaterThan(5);
    console.log(`W26 ${entry} ${width}: ${Object.keys(before.shown).length} controls, ${kept.length} with their own value, ${hiddenIn(now.shown, before.shown).length} hidden by the look`);
    expect(hiddenIn(now.shown, before.shown), "hidden while the look is stored").toEqual([]);
    expect(Object.fromEntries(kept.map(id => [id, now.shown[id]]))).toEqual(Object.fromEntries(kept.map(id => [id, before.shown[id]])));
    expect(now.note, "the note 'Some settings here are hidden'").toBe(0);
  }, TIMEOUT);
});

it.skipIf(HELD)("planted: one control wrapped as R-i wrapped it → caught", async () => {
  const before = await open("part-button", 1280, null), id = Object.keys(before.shown).find(c => before.shown[c] !== "(hidden)")!;
  await editor.page.evaluate(`((id) => { const el = document.querySelector('[data-insp-control="' + id + '"]'), box = document.createElement("div"); box.hidden = true; el.before(box); box.append(el); })(${JSON.stringify(id)})`);
  expect(hiddenIn(await readControls(editor.page, "part-button"), before.shown)).toEqual([id]);
}, TIMEOUT);
