// T03.2: 'Side by side' (place.row, look group slot) exists on a single part only; a theme and a funnel refuse it. Written
// from the page alone (tasks/T03-tester.md, X95), before any product code of it was read.
// Readings: the theme's panels are every screen and tab of the Themes page; the funnel's are the funnel page's Themes tab,
// every element of Templates > Layout and every screen of Templates > Settings. Row 2 also presses "Use for whole funnel"
// on a part that stands side by side: that button carries a part's look to the funnel, the row must not go along.
import type { Page } from "playwright";
import { afterAll, beforeAll, describe, it } from "vitest";
import { API, EDITOR, VISITOR, WIDTHS, openKit, type Obj } from "./helpers/t02-nothing-lost";
import { hasSqlite } from "./helpers/x06-a2-sqlite";
import { click, run, texts, typeOver, until, visit, type Case } from "./helpers/dyn-t03-rows";
import { openParents, studioControl } from "./helpers/part-style";
import { openPlace, tabOver } from "./helpers/quote-tabs";

let kit: Awaited<ReturnType<typeof openKit>>;
const T = 180_000, NAMED = /place\.row|side by side|shar\w+ a row|next part/i;
/** The words of this control on a panel. "Side by side" alone is another setting: how a list or a group sets out its own children. */
const SHOWN = /place\.row|side by side with|shar\w+ a row|next part/i;
const SIDE = '[data-insp-control="part-text/style/more-placement/side-by-side-with-the-next-part"]';
let made = 0;
const quote = (style: Obj = {}) => kit.quote(`Row ${++made}`, [{ headline: "One", parts: [
  { type: "TextBlock", question_id: "a", props: { role: "body", text: "Hello left", ...style } }, { type: "TextBlock", question_id: "b", props: { role: "body", text: "World right" } },
  { type: "ContinueButton", question_id: "c", props: { label: "Continue" } }] }]);
const THEME: Obj = { roles: { brand_primary: "#1B3A5C", accent: "#2E6BB0", page_bg: "#FFFFFF", card: "#FFFFFF", text: "#1A1F36", success: "#0E7C3A", error: "#B23A2C" },
  typography: { headline_font: "Newsreader", body_font: "Inter", base_px: 16 }, controls: { field_height: "medium", button_size: "m", corners: "rounded" } };
const newTheme = async () => String((await kit.send("POST", "/themes", { name: `Theme ${++made}`, ...THEME })).item.id);
const themes = async (): Promise<Obj> => JSON.parse(await kit.env.CACHE.get("lg-funnel-themes") ?? "{}");
const funnelTheme = (id: string): Obj => JSON.parse((kit.database.prepare("SELECT theme_json AS t FROM leadgen_funnels WHERE public_id = ?").get(id) as Obj).t ?? "{}") ?? {};
const store = async () => JSON.stringify([await themes(), kit.database.prepare("SELECT * FROM leadgen_funnels ORDER BY id").all(), kit.database.prepare("SELECT * FROM leadgen_dyn_quote_settings").all()]);
async function ask(method: string, path: string, body: Obj) {
  const res = await kit.ask(API + path, { method, headers: { "content-type": "application/json", "X-Look-Version": "1" }, body: JSON.stringify(body) }), text = await res.text();
  return { status: res.status, said: Object.values((JSON.parse(text).fields ?? {}) as Obj).map(String).join(" + ") || text.slice(0, 200) };
}
async function refused(c: Case, method: string, path: string, looks: Obj, rest: Obj = {}) {
  const before = await store(), r = await ask(method, path, { ...rest, looks });
  c.note(`${JSON.stringify(looks)}: ${r.status} "${r.said}"`);
  c.is(`${JSON.stringify(looks)}: status`, r.status, 400);
  c.ok(`${JSON.stringify(looks)}: no sentence names it`, NAMED.test(r.said) && r.said.split(" ").length > 4, r.said);
  c.is(`${JSON.stringify(looks)}: the store changed`, await store() === before, true);
}
const ROWS = [{ slot: { "place.row": "own" } }, { slot: { "place.row": "row_a" } }, { headline: { "text.align": "center" }, slot: { "place.row": "own", "place.align": "center" } }];

/* ---------- the panels ---------- */

/** Opens every fold that can be seen; how many controls stand there, and what speaks of side by side. */
const seen = async (p: Page) => {
  const r = await p.evaluate(() => {
    const d = (globalThis as any).document, vis = (s: string) => [...d.querySelectorAll(s)].filter((e: any) => e.checkVisibility());
    for (let i = 0; i < 3; i++) for (const s of vis("details:not([open]) > summary")) if (!/⋯/.test(s.textContent)) s.parentElement.open = true; // not the menus
    return { controls: vis("[data-insp-control], input, select").length,
      keys: vis('[data-look-key^="place.row"], [data-look-editing^="place.row"], [data-insp-control*="side-by-side-with"]').map((e: any) => e.outerHTML.slice(0, 120)) as string[] };
  });
  return { controls: r.controls, hits: [...r.keys, ...(await texts(p)).filter(t => t.length < 120 && SHOWN.test(t))] };
};
const list = (p: Page, sel: string, attr: string): Promise<string[]> => p.evaluate(([s, a]) =>
  [...(globalThis as any).document.querySelectorAll(s)].filter((e: any) => e.checkVisibility()).map((e: any) => e.getAttribute(a)), [sel, attr] as const);
/** 'Looks of the page elements' (Part and motion defaults, Answers) comes later than the page: every element, every tab of it. */
async function elements(p: Page, c: Case, where: string): Promise<string[]> {
  await p.locator("[data-look-kind-toggle]:visible").first().waitFor({ timeout: 10_000 });
  const kinds = await list(p, "[data-look-kind-toggle]", "data-look-kind-toggle"), keys: string[] = [];
  for (const k of kinds) {
    const box = p.locator(`[data-look-kind="${k}"]:visible`), head = box.locator("[data-look-kind-toggle]");
    if (await head.getAttribute("aria-expanded") !== "true") await head.click({ timeout: 2500 });
    await box.locator('[data-look-kind-toggle][aria-expanded=true]').waitFor({ timeout: 2500 });
    for (const t of await list(p, `[data-look-kind="${k}"] [data-look-tab-toggle]`, "data-look-tab-toggle")) {
      const toggle = box.locator(`[data-look-tab-toggle="${t}"]`);
      if (await toggle.getAttribute("aria-expanded") !== "true") await toggle.click({ timeout: 2500 });
      await box.locator(`[data-look-tab-toggle="${t}"][aria-expanded=true]`).waitFor({ timeout: 2500 });
      const s = await seen(p); if (s.hits.length) c.ok(`${where}, ${k}/${t}: a control for it`, false, s.hits.slice(0, 3));
      keys.push(...(await list(p, `[data-look-kind="${k}"] [data-look-key]`, "data-look-key")).map(x => `${k}:${x}`));
    }
    await head.click({ timeout: 2500 });
  }
  c.note(`${where}, looks of the page elements: ${kinds.length} elements, ${new Set(keys).size} settings`);
  c.ok("set-up: the part slot's placement was not seen", keys.some(k => /^slot:place\./.test(k)), kinds);
  return keys;
}
/** Walks through every screen and tab that can be seen. */
async function walk(p: Page, c: Case, where: string, screens: string, attr: string) {
  let controls = 0, panels = 0;
  const look = async (at: string) => { await p.waitForTimeout(200); const s = await seen(p); controls += s.controls; panels++; if (s.hits.length) c.ok(`${where}, ${at}: a control for it`, false, s.hits.slice(0, 3)); };
  await look("as it opens");
  for (const s of await list(p, screens, attr)) {
    await click(p, `[${attr}="${s}"]`).catch(() => {}); await look(s);
    for (const t of await list(p, "[data-insp-tab-btn]", "data-insp-tab-btn")) { await click(p, `[data-insp-tab-btn="${t}"]`).catch(() => {}); await look(`${s}/${t}`); if (s === "part-defaults" && t === "Answers") await elements(p, c, where); }
  }
  c.note(`${where}: ${panels} panels, ${controls} controls`);
  return { panels, controls };
}
async function partPanel(p: Page, q: { id: string; funnel: string; sections: string[] }) {
  await visit(p, `${EDITOR}/admin/leadgen/sections/${q.sections[0]}/edit?quote_id=${q.id}&funnel=${q.funnel}`);
  await until(p, p.locator(SIDE), async () => {
    await p.locator("[data-outline-row=part]").first().click({ timeout: 2000 }); await click(p, '[data-insp-tab-btn="Style"]');
    await openParents(p.locator(SIDE)); // T115, now in More
  });
}
const pressed = (p: Page) => p.locator(`${SIDE} [aria-pressed=true]`).allTextContents();
async function saveSide(p: Page, q: Parameters<typeof partPanel>[1]) {
  await partPanel(p, q);
  await p.locator(`${SIDE} [data-insp-option^="Yes"]`).click();
  const came = p.waitForResponse(r => r.request().method() === "PATCH" && r.url().endsWith(`/sections/${q.sections[0]}`));
  await click(p, "#lg-section-save");
  return (await came).status();
}
async function places(q: { id: string }) {
  kit.live(q);
  const p = await kit.open(1280, 900);
  await visit(p, `${VISITOR}/lg`); await p.getByText("Hello left").first().waitFor(); await p.waitForTimeout(600);
  const [a, b] = [(await p.getByText("Hello left").first().boundingBox())!, (await p.getByText("World right").first().boundingBox())!];
  await p.context().close();
  return { beside: a.x + 20 < b.x && Math.abs(a.y - b.y) < 8, at: [a, b].map(r => [Math.round(r.x), Math.round(r.y)]) };
}

describe.skipIf(!hasSqlite)("T03.2 'Side by side' on a theme or funnel", () => {
  beforeAll(async () => { kit = await openKit(); }, T);
  afterAll(async () => { await kit?.close(); });

  it("row 1: sent to a theme", () => run("T03.2 row 1 theme", async c => { const id = await newTheme(); for (const l of ROWS) await refused(c, "PATCH", `/themes/${id}`, l); }), T);
  it("row 1: sent with a new theme", () => run("T03.2 row 1 new theme", c => refused(c, "POST", "/themes", ROWS[0]!, { name: "Another", ...THEME })), T);
  it("row 1: sent to a funnel", () => run("T03.2 row 1 funnel", async c => { const q = await quote(); for (const l of ROWS) await refused(c, "PUT", `/funnels/${q.funnel}/theme`, l); }), T);

  // An edge the page doesn't speak of: a look value has a twin for wide screens, "<key>@desktop".
  it("row 1, edge: the twin for wide screens, sent to a theme", () => run("T03.2 row 1 edge theme @desktop", async c => { await refused(c, "PATCH", `/themes/${await newTheme()}`, { slot: { "place.row@desktop": "own" } }); }), T);
  it("row 1, edge: the twin for wide screens, sent to a funnel", () => run("T03.2 row 1 edge funnel @desktop", async c => { await refused(c, "PUT", `/funnels/${(await quote()).funnel}/theme`, { slot: { "place.row@desktop": "own" } }); }), T);

  for (const width of WIDTHS) {
    it(`row 2: the theme's panels at ${width}`, () => run(`T03.2 row 2 theme ${width}`, async c => {
      const id = await newTheme(), p = await kit.open(width, 1000);
      await visit(p, `${EDITOR}/admin/leadgen/themes?theme=${id}`); await p.locator("[data-insp-screen]").filter({ visible: true }).first().waitFor(); await p.waitForTimeout(800);
      const w = await walk(p, c, "theme", "[data-insp-screen]", "data-insp-screen");
      c.ok("set-up: too few panels were seen", w.panels > 15 && w.controls > 60, w);
      await p.context().close();
    }), T);
    it(`row 2: the funnel's panels at ${width}`, () => run(`T03.2 row 2 funnel ${width}`, async c => {
      const q = await quote(), p = await kit.open(width, 1000);
      await visit(p, `${EDITOR}/admin/leadgen/quotes/${q.id}/edit?funnel=${q.funnel}`); await p.locator(tabOver("themes")).waitFor(); await p.waitForTimeout(800);
      await openPlace(p, "themes"); const a = await walk(p, c, "Themes tab", "[data-none]", "data-none");
      await openPlace(p, "templates"); await p.waitForTimeout(500);
      const b = await walk(p, c, "Templates layout", "[data-tplbox-pick]", "data-tplbox-pick");
      await click(p, "[data-template-view=settings]"); await p.waitForTimeout(500);
      const s = await walk(p, c, "Templates settings", "[data-insp-screen]", "data-insp-screen");
      c.ok("set-up: too few panels were seen", a.controls > 3 && b.panels > 6 && s.panels > 12, [a, b, s]);
      await p.context().close();
    // This case walks three panel sets, including every expanded role and tab.
    }), 2 * T);
    it(`row 2: the same search finds it on a part at ${width}`, () => run(`T03.2 row 2 the search itself ${width}`, async c => {
      const p = await kit.open(1280, 1000); await partPanel(p, await quote());
      if (width === 390) await p.setViewportSize({ width, height: 1000 });
      const s = await seen(p); c.note(`${s.hits.length} hits`); c.ok("the search is blind", s.hits.length > 0); await p.context().close();
    }), T);
  }
  it("row 2: 'Use for whole funnel' on a part that stands side by side", () => run("T03.2 row 2 whole funnel", async c => {
    // T334 needs a transferable style before it asks for confirmation. Placement alone is local.
    const q = await quote({ dyn: { text_look: { size: "large" } } }), p = await kit.open(1280, 1000);
    c.is("the part's save", await saveSide(p, q), 200);
    await partPanel(p, q);
    const all = await studioControl(p.locator("[data-insp-entry=part-text] [data-m02-use]")).reveal();
    // M02 loads the selected funnel when the row intersects the viewport.
    await all.scrollIntoViewIfNeeded();
    await all.click();
    const stored = p.waitForResponse(r => r.request().method() === "PUT" && r.url().includes("/dyn/r6-m02/part-looks?"));
    await p.getByRole("dialog", { name: /^Use this look for every / }).getByRole("button", { name: "Use", exact: true }).click();
    c.is("the funnel's save", (await stored).status(), 200);
    c.is("the transferable size", funnelTheme(q.funnel).part_looks?.["part-text"]?.["props.dyn.text_look.size"], "large");
    const f = JSON.stringify([funnelTheme(q.funnel), kit.database.prepare("SELECT * FROM leadgen_dyn_quote_settings").all()]);
    c.ok("the funnel holds a row", !/place\.row|layout\.row|"row"|row_/.test(f), f.slice(0, 300));
    await p.context().close();
  }), T);

  it("row 3: on a part: saved, the same after a reload, beside each other on the page", () => run("T03.2 row 3", async c => {
    const plain = await places(await quote()); c.is("set-up: without it they stand below each other", plain.beside, false);
    const q = await quote(), p = await kit.open(1280, 1000);
    c.is("the save", await saveSide(p, q), 200);
    await partPanel(p, q);
    const on = await pressed(p); c.ok("after a reload the panel doesn't say Yes", on.length === 1 && /^Yes/.test(on[0]!), on);
    await p.context().close();
    const at = await places(q); c.note(`left and right at ${JSON.stringify(at.at)}, without it ${JSON.stringify(plain.at)}`); c.ok("not beside each other", at.beside, at);
  }), T);

  const olderTheme = async () => { const id = await newTheme(), all = await themes(); all[id].looks = { slot: { "place.row": "own" } }; await kit.env.CACHE.put("lg-funnel-themes", JSON.stringify(all)); return id; };
  it("row 4, in the editor: another look of a theme that holds it", () => run("T03.2 row 4 editor", async c => {
    const id = await olderTheme(), p = await kit.open(1280, 1000), box = p.locator("[data-lg-custom-styling-text]");
    const show = () => until(p, box, async () => { await click(p, "[data-insp-screen=part-defaults]"); await click(p, '[data-insp-tab-btn="Answers"]'); if (!await box.isVisible()) await click(p, 'summary:has-text("Custom styling")'); });
    await visit(p, `${EDITOR}/admin/leadgen/themes?theme=${id}`); await show();
    await typeOver(p, box, ".a{color:red}");
    const came = p.waitForResponse(r => r.request().method() === "PATCH" && r.url().endsWith(`/themes/${id}`)); await click(p, "[data-lg-custom-styling-save]");
    const res = await came; c.is("the save", res.status(), 200);
    await visit(p, `${EDITOR}/admin/leadgen/themes?theme=${id}`); await show();
    c.is("after a reload", await box.inputValue(), ".a{color:red}");
    c.note(`stored ${JSON.stringify((await themes())[id].looks)}`); await p.context().close();
  }), T);
  for (const [how, looks] of [["another group", { headline: { "text.align": "center" } }], ["the same group, the old value sent along", { slot: { "place.row": "own", "place.align": "center" } }]] as const) {
    it(`row 4, by request, theme: ${how}`, () => run(`T03.2 row 4 request theme, ${how}`, async c => {
      const id = await olderTheme(), r = await ask("PATCH", `/themes/${id}`, { looks }), now = (await themes())[id].looks;
      c.note(`${r.status} ${JSON.stringify(now)}`); c.is("status", r.status, 200);
      for (const [g, v] of Object.entries(looks) as [string, Obj][]) for (const [k, x] of Object.entries(v)) if (k !== "place.row") c.is(`${g} ${k}`, now?.[g]?.[k], x);
    }), T);
    it(`row 4, by request, funnel: ${how}`, () => run(`T03.2 row 4 request funnel, ${how}`, async c => {
      const q = await quote(); kit.database.prepare("UPDATE leadgen_funnels SET theme_json = ? WHERE public_id = ?").run(JSON.stringify({ looks: { slot: { "place.row": "own" } } }), q.funnel);
      const r = await ask("PUT", `/funnels/${q.funnel}/theme`, { looks }), now = funnelTheme(q.funnel).looks;
      c.note(`${r.status} ${JSON.stringify(now)}`); c.is("status", r.status, 200);
      for (const [g, v] of Object.entries(looks) as [string, Obj][]) for (const [k, x] of Object.entries(v)) if (k !== "place.row") c.is(`${g} ${k}`, now?.[g]?.[k], x);
    }), T);
  }

  /* ---------- second tester: the same setting with a width added to its name ---------- */

  // The widths other look values know are @phone and @desktop (helpers/dyn-look-p01-drawn.ts); @mobile is asked for by name.
  // @desktop alone stands above for a theme and a funnel. @mobile is no name the store knows, so no older one can hold it.
  for (const w of ["phone", "mobile", "desktop"]) {
    const key = `place.row@${w}`, looks = [{ slot: { [key]: "own" } }, { headline: { "text.align": "center" }, slot: { [key]: "row_a", "place.align": "center" } }];
    it(`more, ${key}: sent to a theme`, () => run(`T03.2 more C theme ${key}`, async c => { const id = await newTheme(); for (const l of looks) await refused(c, "PATCH", `/themes/${id}`, l); }), T);
    it(`more, ${key}: sent with a new theme`, () => run(`T03.2 more C new theme ${key}`, c => refused(c, "POST", "/themes", looks[0]!, { name: "Another", ...THEME })), T);
    it(`more, ${key}: sent to a funnel`, () => run(`T03.2 more C funnel ${key}`, async c => { const q = await quote(); for (const l of looks) await refused(c, "PUT", `/funnels/${q.funnel}/theme`, l); }), T);

    // Already stored, beside an ordinary look of the same group.
    if (w === "mobile") continue;
    const old = { slot: { [key]: "own", "place.align": "center" } };
    for (const [how, change] of [["another group alone", { headline: { "text.align": "center" } }], ["another group, the old ones sent along", { ...old, headline: { "text.align": "center" } }],
      ["the same group, the old one sent along", { slot: { [key]: "own", "place.align": "end" } }]] as [string, Obj][]) for (const on of ["theme", "funnel"])
      it(`more, ${key} already on a ${on}: ${how}`, () => run(`T03.2 more C older ${on} ${key}, ${how}`, async c => {
        let r: Awaited<ReturnType<typeof ask>>, now: Obj;
        if (on === "theme") {
          const id = await newTheme(), all = await themes(); all[id].looks = old; await kit.env.CACHE.put("lg-funnel-themes", JSON.stringify(all));
          r = await ask("PATCH", `/themes/${id}`, { looks: change }); now = (await themes())[id].looks ?? {};
        } else {
          const q = await quote(); kit.database.prepare("UPDATE leadgen_funnels SET theme_json = ? WHERE public_id = ?").run(JSON.stringify({ looks: old }), q.funnel);
          r = await ask("PUT", `/funnels/${q.funnel}/theme`, { looks: change }); now = funnelTheme(q.funnel).looks ?? {};
        }
        c.note(`${r.status} ${JSON.stringify(now)}${r.status === 200 ? "" : ` "${r.said}"`}`); c.is("status", r.status, 200);
        if (change.headline) c.is("the other look", now.headline?.["text.align"], "center");
        c.is("the older one", now.slot?.[key], "own"); c.is("the look beside it", now.slot?.["place.align"], (change.slot ?? old.slot)["place.align"]);
      }), T);
  }
  it("more, in the editor: another look of a theme that holds place.row@desktop", () => run("T03.2 more C older theme in the editor", async c => {
    const id = await newTheme(), all = await themes(); all[id].looks = { slot: { "place.row@desktop": "own" } }; await kit.env.CACHE.put("lg-funnel-themes", JSON.stringify(all));
    const p = await kit.open(1280, 1000), box = p.locator("[data-lg-custom-styling-text]");
    await visit(p, `${EDITOR}/admin/leadgen/themes?theme=${id}`);
    await until(p, box, async () => { await click(p, "[data-insp-screen=part-defaults]"); await click(p, '[data-insp-tab-btn="Answers"]'); if (!await box.isVisible()) await click(p, 'summary:has-text("Custom styling")'); });
    await typeOver(p, box, ".a{color:red}");
    const came = p.waitForResponse(r => r.request().method() === "PATCH" && r.url().endsWith(`/themes/${id}`)); await click(p, "[data-lg-custom-styling-save]");
    c.is("the save", (await came).status(), 200); await p.context().close();
    const now = (await themes())[id]; c.note(`stored ${JSON.stringify(now.looks)}`);
    c.is("the older one", now.looks?.slot?.["place.row@desktop"], "own"); c.ok("the styling isn't stored", JSON.stringify(now).includes(".a{color:red}"));
  }), T);
});
