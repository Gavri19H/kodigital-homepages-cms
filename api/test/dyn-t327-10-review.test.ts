// T327, the review's two findings. T327.1-3: Draft never adds a site to the Google Analytics table that the funnel was never on.
// T327-save-screens-2: one window, a version's own theme, the answer to Save is lost: the next Save of the same window is no "other window".
import type { Page } from "playwright";
import { describe, it } from "vitest";
import { pick, settle, startWorld } from "./helpers/dyn-t117-editor";
import { startRig, type Rig } from "./helpers/dyn-t234-rig";
import { status } from "./helpers/dyn-t260";
import { pressStatus, second, trial, type Checks } from "./helpers/dyn-t327-launch";
import { LINE, TRIAL, book, lineIn, look, open, openTheme, type Obj, type Stage, type Width } from "./helpers/dyn-t327-settings";
import { EDITOR } from "./helpers/t39-stage";
import { addSite } from "./helpers/x06-a2-sqlite";
for (const [n, x] of Object.entries({ EDITOR, addSite, pick, settle, startWorld, startRig, status, second, pressStatus })) if (typeof x === "undefined") throw new Error(`${n} is undefined`);

const WIDTHS: Width[] = [390, 1280];

// ---- T327.1-3: three sites, East, West and North
const three = (w: Rig["w"]) => addSite(w.kit.database as never, "north", "North", "health");
/** East On at join; West and North never. */
async function onOne(width: number): Promise<Rig> { const r = await startRig(width); three(r.w); await r.reload(); return r; }
/** Never on anywhere. */
async function onNone(width: number): Promise<Rig> { const w = await startWorld(width); three(w); return { ...await second({ w } as Rig), close: () => w.close() }; }
const links = (r: Rig) => r.w.kit.database.prepare("SELECT site_id, enabled FROM leadgen_site_quotes ORDER BY site_id").all();
/** The page loaded anew; Data, + Connection, Google Analytics: the sites its table names, as seen, and the sites in the server's own table. */
async function google(r: Rig): Promise<{ seen: string[]; server: string[] }> {
  const { page } = r; await page.goto("about:blank"); await page.goto(r.w.edit); await settle(page); await pick(page, "Data");
  for (const name of ["+ Connection", "Google Analytics"]) {
    const at = page.getByRole("button", { name, exact: true }).or(page.getByRole("button").filter({ has: page.getByText(name, { exact: true }) })).filter({ visible: true }).first();
    if (!await at.count()) throw new Error(`no ${name} under Data`); await at.click(); await settle(page);
  }
  // The caption's own table: the list of connections around it is a table too, with a heading row "Google Analytics".
  const table = page.locator("caption").filter({ visible: true, hasText: /^\s*Measurement ID/ }).first().locator("xpath=..");
  if (!await table.count()) throw new Error("no table Measurement ID at Google Analytics");
  const names = (L: any[]) => L.map(e => e.textContent.trim());
  return { seen: await table.locator('tbody th[scope="row"]').evaluateAll(names),
    server: await page.locator("[data-l11-measurement-ids]").first().evaluate((t: any) => [...t.content.querySelectorAll('tbody th[scope="row"]')].map((e: any) => e.textContent.trim())) };
}
async function draftOnOne(r: Rig, c: Checks): Promise<void> {
  const before = await google(r); c.note("before Draft", { before, stored: links(r) });
  c.is("on at East alone, before Draft: sites in the table", "1, East", before.seen, before.seen.length === 1 && /east/i.test(before.seen[0]!));
  await r.reload(); const sent = await pressStatus(r, "Draft");
  c.is("Draft: stored status and East", { status: "draft", on: false }, { status: status(r), on: r.stored("East").on });
  const after = await google(r); c.note("after Draft", { after, stored: links(r), sent: sent.map(s => `${s.method} ${s.path} ${s.status}`) });
  c.is("after Draft: the same sites in the table", before.seen, after.seen);
  c.is("after Draft: the same sites in the server's table", before.server, after.server);
  c.is("after Draft: sites this funnel was never on", [], after.seen.filter(n => /west|north/i.test(n)));
}
async function draftOnNone(r: Rig, c: Checks): Promise<void> {
  const before = await google(r); c.note("before Draft", { before, stored: links(r), status: status(r) });
  c.is("never on, before Draft: sites in the table", [], before.seen);
  await r.reload(); const sent = await pressStatus(r, "Draft"); c.is("Draft: stored status", "draft", status(r));
  const after = await google(r); c.note("after Draft", { after, stored: links(r), sent: sent.map(s => `${s.method} ${s.path} ${s.status}`) });
  c.is("never on, after Draft: sites in the table", [], after.seen); c.is("never on, after Draft: sites in the server's table", [], after.server);
}

// ---- T327-save-screens-2: Look, Theme, "Override for this variant", the colours Success and Accent: what a version keeps of its own.
// (The number boxes, Corner radius and the like, show and save the funnel's theme also while that switch is on.)
const FIRST = "success", MORE = "accent", A = "brand_secondary", B = "error", C = "text_primary", D = "text_muted", THERE = "border";
const over = (st: Stage, version: string): Obj => JSON.parse(st.stored(version).version.frame_overrides_json || "{}");
const keptAt = (st: Stage, version: string, role: string): string => String(over(st, version).theme?.palette?.[role] ?? "nothing");
/** The version's own theme, open at Look, Theme with its switch on "for this variant". */
async function toTheme(page: Page, st: Stage, version: string): Promise<void> {
  await page.goto("about:blank"); await page.goto(`${EDITOR}/admin/leadgen/quotes/${st.quote}/edit?variant=${version}`, { timeout: 15000 }); await show(page);
}
async function show(page: Page): Promise<void> {
  const tab = (n: RegExp) => page.locator("[data-insp-tab-btn], [role=tab]").filter({ hasText: n }).filter({ visible: true }).first();
  await tab(/^\s*Look\s*$/).click({ timeout: 10000 });
  if (await tab(/^\s*Themes?\s*$/).isVisible().catch(() => false)) await tab(/^\s*Themes?\s*$/).click();
  const own = '[data-override-group="theme"][value="override"]';
  for (const css of [own, `[data-theme-role="${FIRST}"]`, `[data-theme-role="${MORE}"]`]) {
    await page.locator(css).first().waitFor({ state: "attached" });
    await page.evaluate(`(() => { for (let d = document.querySelector(${JSON.stringify(css)})?.closest("details"); d; d = d.parentElement.closest("details")) d.open = true; })()`);
  }
  if (!await page.locator(own).first().isChecked()) await page.locator(own).first().evaluate((e: any) => e.click());
}
const strip = (role: string) => `[data-theme-role="${role}"] [data-role-strip="palette.${role}"]`;
/** The colour that is marked as chosen for this one, "nothing" when none is. */
const marked = (page: Page, role: string): Promise<string> => page.locator(`${strip(role)} [data-role-pick]`).evaluateAll((L: any[]) => L.find(e => e.getAttribute("aria-pressed") === "true")?.getAttribute("data-role-pick") ?? "nothing");
/** Open the colour's menu, pick, close it. */
async function type(page: Page, role: string, v: string): Promise<void> {
  const row = page.locator(`[data-theme-role="${role}"]`), at = page.locator(`${strip(role)} [data-role-pick="${v}"]`);
  if (!await row.isVisible()) await show(page);
  if (!await at.isVisible()) await row.locator("summary").first().click();
  await at.click(); if (await at.isVisible()) await row.locator("summary").first().click();
  if (await marked(page, role) !== v) throw new Error(`${role} doesn't take ${v}: ${await marked(page, role)}`);
}
/** The editor's own Save at the top; back when nothing runs any more. Gives the answers to the writes of the version ("lost" when cut). */
async function save(page: Page, version: string): Promise<string[]> {
  const L: string[] = []; let busy = Date.now(), open = 0;
  const mine = (q: any) => q.method() === "PUT" && new URL(q.url()).pathname.endsWith(`/variants/${version}`), api = (q: any) => /\/api\/admin\//.test(q.url());
  const start = (q: any) => { if (api(q)) { open++; busy = Date.now(); } }, end = (q: any) => { if (api(q)) { open--; busy = Date.now(); } };
  const answer = (a: any) => { if (mine(a.request())) L.push(String(a.status())); }, failed = (q: any) => { if (mine(q)) L.push("lost"); end(q); };
  page.on("request", start); page.on("requestfinished", end); page.on("requestfailed", failed); page.on("response", answer);
  try {
    await page.locator("#lg-variant-save").filter({ visible: true }).first().click();
    for (const last = Date.now() + 15_000; Date.now() < last; await page.waitForTimeout(100)) {
      const off = await page.evaluate(`document.readyState !== "complete" || !!document.getElementById("lg-variant-save")?.disabled`).catch(() => true);
      if (off) busy = Date.now(); if (open <= 0 && Date.now() - busy > 1200) break;
    }
  } finally { page.off("request", start); page.off("requestfinished", end); page.off("requestfailed", failed); page.off("response", answer); }
  return L;
}
/** A is stored; B is typed and saved, stored by the server, and its answer never comes. */
async function lostAtB(st: Stage, b: ReturnType<typeof book>) {
  const t = await openTheme(st), { page, version } = t, note = (what: string, x: unknown) => process.stdout.write(`[T327 save-screens-2 ${st.width} ${what}] ${JSON.stringify(x)}\n`);
  await st.s.send("PUT", `/variants/${version}`, { frame_overrides_json: { theme_id: t.themes[0], theme: { palette: { [FIRST]: A } } } });
  await toTheme(page, st, version);
  const groups = await page.locator("[data-override-group]").evaluateAll((E: any[]) => [...new Set(E.map(e => e.getAttribute("data-override-group")))]);
  if (groups.every(g => g === "theme")) b.notHere("the header has no 'Override for this variant' of its own; the editor offers it for the theme alone"); else note("groups with an override", groups);
  b.say("before all: the colour shows what is stored", await marked(page, FIRST) === A, A, await marked(page, FIRST));
  let cut = 0;
  await page.route(new RegExp(`/api/admin/leadgen/variants/${version}$`), async r => {
    const q = r.request(); if (q.method() !== "PUT" || cut) return r.fallback();
    cut++; await st.s.ask(new URL(q.url()).pathname, { method: "PUT", headers: q.headers(), body: q.postData() }); return r.abort();
  });
  await type(page, FIRST, B); const sent = await save(page, version);
  note("Save of B", { sent, line: await look(page), stored: over(st, version) });
  if (!cut || keptAt(st, version, FIRST) !== B) throw new Error(`set-up: B is stored and its answer lost; cut ${cut}, stored ${keptAt(st, version, FIRST)}, ${sent}`);
  b.say("the answer is lost: what was typed stays", await marked(page, FIRST) === B, B, await marked(page, FIRST));
  return { page, version, note };
}

describe("T327, the review's findings", () => {
  for (const width of WIDTHS) {
    it(`T327.1-3 Google Analytics names the same sites after Draft, on at one of three ${width}`, { timeout: 120_000 }, () => trial("T327.1-3", width, onOne, draftOnOne));
    it(`T327.1-3 Google Analytics names no site after Draft, never on anywhere ${width}`, { timeout: 120_000 }, () => trial("T327.1-3", width, onNone, draftOnNone));

    it(`T327-save-screens-2 one window, a version's own theme: the answer is lost, then another value and Save ${width}`, TRIAL, async () => {
      const st = await open(width), b = book("T327-save-screens-2", width);
      try {
        const { page, version, note } = await lostAtB(st, b);
        await type(page, FIRST, C); const sent = await save(page, version); note("Save of C", { sent, line: await look(page), stored: over(st, version) });
        b.say("C after the lost answer: stored", keptAt(st, version, FIRST) === C, C, keptAt(st, version, FIRST));
        b.say("C after the lost answer: no word of another window", !await lineIn(page), "no such sentence", await lineIn(page) ? LINE : "none");
        await toTheme(page, st, version);
        b.say("after a reload the colour shows C", await marked(page, FIRST) === C, C, await marked(page, FIRST));
        await type(page, MORE, D); const more = await save(page, version); note("Save of D", { sent: more, line: await look(page), stored: over(st, version) });
        b.say("one more own change: stored", keptAt(st, version, MORE) === D, D, keptAt(st, version, MORE));
        b.say("one more own change: C stays stored", keptAt(st, version, FIRST) === C, C, keptAt(st, version, FIRST));
        b.say("one more own change: no word of another window", !await lineIn(page), "no such sentence", await lineIn(page) ? LINE : "none");
        b.end();
      } finally { await st.close(); }
    });
    it(`T327-save-screens-2 counter row: the answer is lost and another window really stored something else ${width}`, TRIAL, async () => {
      const st = await open(width), b = book("T327-save-screens-2", width);
      try {
        const { page, version, note } = await lostAtB(st, b), now = over(st, version);
        await st.s.send("PUT", `/variants/${version}`, { frame_overrides_json: { ...now, theme: { ...now.theme, palette: { ...now.theme.palette, [FIRST]: THERE } } } });
        if (keptAt(st, version, FIRST) !== THERE) throw new Error("set-up: the other window's value isn't stored: " + JSON.stringify(over(st, version)));
        await type(page, FIRST, C); const sent = await save(page, version); note("Save of C over another window", { sent, line: await look(page), stored: over(st, version) });
        b.say("another window in between: the page says it", await lineIn(page), LINE, (await look(page)) || "no line");
        b.say("another window in between: its value stays stored", keptAt(st, version, FIRST) === THERE, THERE, keptAt(st, version, FIRST));
        b.say("another window in between: what was typed stays", await marked(page, FIRST) === C, C, await marked(page, FIRST));
        b.end();
      } finally { await st.close(); }
    });
  }
});
