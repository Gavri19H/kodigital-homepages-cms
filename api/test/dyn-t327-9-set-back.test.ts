// T327: a very late Save after everything was set back. An operator's Save from "Old" to "Here" is caught on its way; another window saves "There", then "Old" again;
// then the caught request reaches the server unchanged. What it was read from looks the same again, but something was stored after it: it is refused, in no case stored in silence.
// Written from the order alone, blind to the build.
import type { Page } from "playwright";
import { describe, it } from "vitest";
import { hasSqlite } from "./helpers/x06-a2-sqlite";
import { EDITOR } from "./helpers/t39-stage";
import { THEME } from "./helpers/t41-stage";
import { openTwo, planA, saveButton, setPriceA, showPlans, standing, toTop } from "./helpers/dyn-t278";
import { field } from "./helpers/dyn-t242-offer";
import { atDesk, box, fill, LINE, lines, placement, press as pressLead, saveProduct, second, type Desk } from "./helpers/dyn-t327-offers";
import { book, get, kept, lineIn, open, openTheme, press, put, reload, row, win, type Row, type Stage, type Width } from "./helpers/dyn-t327-settings";

type Book = ReturnType<typeof book>;
const TRIAL = { timeout: 60_000 }, N = JSON.stringify;
const short = (e: unknown) => String((e as Error)?.message ?? e).split("\n")[0]!.slice(0, 200);

/** One window of the operator, with the one value this trial is about. */
interface Window { page: Page; type(v: string): Promise<void>; /** Press Save (or Apply) and wait for its end. */ save(): Promise<unknown>; /** Save while the request is caught: the page hears "no connection". */ saveLost?(caught: Caught[]): Promise<void>; box(): Promise<string>; line(): Promise<boolean>; reload(): Promise<void> }
interface Values { old: string; here: string; there: string; own: readonly [string, string]; /** How the value `here` stands in a request's body. */ mark: string }
interface Thing extends Values { stored(): string | Promise<string>; window(): Promise<Window>; /** The window of somebody else. */ other: Window }
interface Kind { what: string; row: string; on(width: Width, body: (t: Thing) => Promise<void>): Promise<void> }

/* ---------- the request on its way ---------- */
interface Caught { method: string; url: string; path: string; headers: Record<string, string>; body: string }
const isWrite = (method: string, url: string) => { const u = new URL(url); return !/^(GET|HEAD|OPTIONS)$/.test(method) && u.pathname.startsWith("/api/admin/") && !/preview|sample-answers|double-count-check/.test(u.pathname); };
/** From now on everything this page sends to be stored is written down whole and goes no further. The latest route of a page is asked first. */
async function catchAll(page: Page): Promise<Caught[]> {
  const caught: Caught[] = [];
  await page.route(u => u.pathname.startsWith("/api/admin/"), async route => {
    const r = route.request();
    if (!isWrite(r.method(), r.url())) return route.fallback();
    caught.push({ method: r.method(), url: r.url(), path: new URL(r.url()).pathname, headers: r.headers(), body: r.postData() ?? "" });
    return route.abort("internetdisconnected").catch(() => {});
  });
  return caught;
}
/** The caught request, unchanged, straight at the server: no control and no script of the page takes part. Back come the status and the words of `error`. That it arrives as it left is checked, not believed. */
async function arrive(page: Page, c: Caught): Promise<{ status: number; says: string }> {
  const came: Caught[] = [], hear = (r: any) => { if (isWrite(r.method(), r.url())) came.push({ method: r.method(), url: r.url(), path: "", headers: r.headers(), body: r.postData() ?? "" }); };
  page.on("request", hear);
  try {
    const [status, says] = await page.evaluate(`(async () => { const r = await fetch(${N(c.url)}, { method: ${N(c.method)}, headers: ${N(c.headers)}, body: ${N(c.body)} || undefined }); const e = (await r.json().catch(() => null))?.error; return [r.status, typeof e === "string" ? e : String(e?.message ?? "")]; })()`) as [number, string];
    const own = (h: Record<string, string>) => N(Object.entries(h).filter(([k]) => /^(if-|x-|content-type$|idempotency)/.test(k)).sort());
    const it = came[0];
    if (came.length !== 1 || it!.method !== c.method || it!.url !== c.url || it!.body !== c.body || own(it!.headers) !== own(c.headers))
      throw new Error(`SET-UP: the caught request did not arrive unchanged (${came.length} sent): left ${own(c.headers)}, came ${it ? own(it.headers) : "nothing"}`);
    return { status, says };
  } finally { page.off("request", hear); }
}

/* ---------- the six things ---------- */
const settingsWindow = async (st: Stage, r: Row): Promise<Window> => {
  const w = await win(st);
  return { page: w.page, type: v => put(w.page, r, v), save: () => press(w), box: async () => String(await get(w.page, r)), line: () => lineIn(w.page), reload: () => reload(w) };
};
const setting = (name: string, values: Values): Kind => ({ what: `Settings, ${name}`, row: "T327.1-4", async on(width, body) {
  const st = await open(width), r = row(name);
  try { await body({ ...values, stored: () => String(kept(st, r)), window: () => settingsWindow(st, r), other: await settingsWindow(st, r) }); } finally { await st.close(); }
} });

/** A window of its own at Look, Theme of version B, as openTheme opens its one. The list Preset only offers themes to apply: it opens on "Choose a preset" whatever is stored.
 *  So what the page opened with is read where the page itself reads it: the version's own overrides in its data. */
async function themeWindow(st: Stage, version: string, themes: readonly string[]): Promise<Window> {
  const page = await st.s.open(st.width, st.width === 390 ? 844 : 900) as Page, select = page.locator("#lg-theme-preset-select"), apply = page.locator("#lg-theme-preset-apply");
  page.setDefaultTimeout(6000);
  const ready = async () => {
    const tab = (n: RegExp) => page.locator("[data-insp-tab-btn], [role=tab]").filter({ hasText: n }).filter({ visible: true }).first();
    const unfold = (css: string) => page.evaluate(`(() => { for (let d = document.querySelector(${N(css)})?.closest("details"); d; d = d.parentElement.closest("details")) d.open = true; })()`);
    await tab(/^\s*Look\s*$/).click({ timeout: 10_000 });
    if (await tab(/^\s*Themes?\s*$/).isVisible().catch(() => false)) await tab(/^\s*Themes?\s*$/).click();
    await unfold("#lg-theme-preset-select");
    await page.waitForFunction(`document.querySelector('#lg-theme-preset-select option[value="${themes[1]}"]')`);
    const own = page.locator('[data-override-group="theme"][value="override"]');
    await unfold('[data-override-group="theme"][value="override"]');
    if (await own.count() && !await own.isChecked()) await own.evaluate((e: any) => e.click());
    if (await own.count() && !await own.isChecked()) throw new Error("SET-UP: the page gives this version no theme of its own");
  };
  const load = async () => { await page.goto(`${EDITOR}/admin/leadgen/quotes/${st.quote}/edit?variant=${version}`, { timeout: 15_000 }); await ready(); };
  await load();
  return { page, type: async v => { await select.selectOption(v); }, box: () => page.evaluate(`String(JSON.parse(document.getElementById("lg-quote-data").textContent).overrides?.theme_id ?? "")`) as Promise<string>, line: () => lineIn(page), reload: load,
    async save() {
      const before = await page.evaluate("performance.timeOrigin"); await apply.click();
      await page.waitForFunction(`(performance.timeOrigin !== ${before} && document.readyState === "complete") || !document.getElementById("lg-theme-preset-apply").disabled`, undefined, { timeout: 9000 }).catch(() => {});
      await page.waitForTimeout(500);
      if (await page.evaluate("performance.timeOrigin") !== before) await ready();
    } };
}
const theme: Kind = { what: "the theme of a version", row: "T327.1-9", async on(width, body) {
  const st = await open(width);
  try {
    const t = await openTheme(st); await t.page.close();
    for (const name of ["Dune", "Fjord"]) { // two more, for the own Saves afterwards
      t.themes.push(String((await st.s.send("POST", "/themes", { name, ...THEME }) as any).item.id));
    }
    const [old, here, there, ...more] = t.themes as [string, string, string, string, string], own = [more[0], more[1]] as const;
    const stored = () => String(JSON.parse(st.stored(t.version).version.frame_overrides_json || "{}").theme_id ?? "");
    const window = () => themeWindow(st, t.version, t.themes);
    await body({ old, here, there, own, mark: here, stored, window, other: await window() });
  } finally { await st.close(); }
} };

const leadWindow = (d: Desk): Window => ({ page: d.p as Page, type: async v => { await fill(d, "Placement label", v); }, save: () => pressLead(d, "Save"), box: async () => (await box(d, "Placement label")).inputValue(),
  line: async () => await lines(d, LINE) > 0, reload: () => d.go() });
const label: Kind = { what: "a lead offer's Placement label", row: "T327.1-5", on: (width, body) => atDesk(width, null, async d =>
  body({ old: "Old", here: "Here", there: "There", own: ["One", "Two"], mark: '"Here"', stored: () => placement(d.w), window: async () => leadWindow(await second(d)), other: leadWindow(d) })) };

const product = (what: string, line: string, values: Values, type: (p: Page, v: string) => Promise<void>, read: (p: Page) => Promise<string>, stored: (o: any) => string): Kind => ({ what, row: line, async on(width, body) {
  const two = await openTwo(width);
  try {
    two.there.on("dialog", q => { void q.accept().catch(() => {}); });
    const at = (page: Page): Window => ({ page, type: v => type(page, v), save: () => saveProduct(two, page), box: () => read(page), line: async () => (await standing(page)).count > 0,
      async reload() { await page.reload(); await saveButton(page).first().waitFor(); await showPlans(page); },
      // A caught request never comes to the stage, so its end is seen on the page.
      async saveLost(caught) {
        await toTop(page); await saveButton(page).first().click();
        for (const end = Date.now() + 8000; Date.now() < end && !caught.length;) await page.waitForTimeout(50);
        for (const end = Date.now() + 5000; Date.now() < end && (await standing(page)).saving;) await page.waitForTimeout(50);
        await page.waitForTimeout(500);
      } });
    let opened = false;
    await body({ ...values, stored: async () => stored(await two.stored()), other: at(two.page), async window() {
      if (opened) throw new Error("SET-UP: this stage has one second window"); opened = true;
      const w = at(two.there); await w.reload(); return w; // it was opened before the list Sale was stored
    } });
  } finally { await two.close(); }
} });

const KINDS: Kind[] = [
  setting("Headline", { old: "Old", here: "Here", there: "There", own: ["One", "Two"], mark: '"Here"' }),
  setting("Facebook pixel ID", { old: "111111111111111", here: "222222222222222", there: "333333333333333", own: ["444444444444444", "555555555555555"], mark: "222222222222222" }),
  theme,
  label,
  product("the product offer's name", "T327.1-8", { old: "Shop", here: "Here", there: "There", own: ["One", "Two"], mark: '"Here"' },
    async (p, v) => { await showPlans(p); await field(p, "Offer name").fill(v); }, async p => { await showPlans(p); return field(p, "Offer name").inputValue(); }, o => String(o.name)),
  product("a product offer's price", "T327.1-7", { old: "24.99", here: "21.99", there: "27.99", own: ["22.49", "23.49"], mark: "2199" },
    (p, v) => setPriceA(p, v), async p => { await showPlans(p); return field(planA(p), "Regular price").inputValue(); }, o => (Number(o.products?.[0]?.regular_cents) / 100).toFixed(2)),
];

/* ---------- the steps, one line each ---------- */
async function steps(b: Book, k: Kind, t: Thing) {
  const tell = (what: string, ok: unknown, wanted: unknown, saw: unknown) => b.say(`set back: ${k.what}: ${what}`, ok, wanted, saw);
  /** Another window, or later the operator's own, stores a value; false = the trial can't go on. */
  const store = async (w: Window, v: string, what: string) => {
    await w.type(v); const sent = await w.save(), now = await t.stored();
    tell(what, now === v, `stored ${v}`, now === v ? now : { stored: now, sent, says: ((await w.page.evaluate("document.body.innerText").catch(() => "")) as string).split("\n").filter(x => /not saved|try again|another window/i.test(x)).slice(0, 3) });
    return now === v;
  };
  return { tell, store,
    async start() { const now = await t.stored(); if (now === t.old) { tell("step 0, before anything", true, `stored ${t.old}`, now); return; }
      if (!await store(t.other, t.old, "step 0, before anything")) throw new Error("SET-UP: the first value is not stored"); await t.other.reload(); },
    /** The operator types Here and presses; the request is caught whole, the page hears "no connection", the window is closed. */
    async caught() {
      const w = await t.window(), list = await catchAll(w.page), shown = await w.box();
      tell("the operator's window opens with", shown === t.old, t.old, shown);
      await w.type(t.here); await (w.saveLost ? w.saveLost(list) : w.save());
      await w.page.close();
      const mine = list.filter(c => c.body.includes(t.mark)), now = await t.stored();
      tell("step 1, the operator's Save is caught on its way", mine.length > 0 && now === t.old, `a request with ${t.here}; stored ${t.old}`, { caught: list.map(c => `${c.method} ${c.path.replace("/api/admin/leadgen", "")}${c.headers["if-match"] ? " if-match" : ""}`), with: mine.length, stored: now });
      if (!mine.length) throw new Error("SET-UP: no caught request carries the operator's value");
      return list;
    },
    /** Everything caught, in its order. The answers of those that carry the operator's value are what counts. */
    async late(list: Caught[]) {
      const all: { status: number; mine: boolean; says: string }[] = [];
      for (const c of list) all.push({ ...await arrive(t.other.page, c), mine: c.body.includes(t.mark) });
      return all;
    },
  };
}
const run = (k: Kind, more: string, width: Width, body: (s: Awaited<ReturnType<typeof steps>>, t: Thing) => Promise<void>) =>
  it(`${k.row} set back: ${k.what}${more} ${width}`, TRIAL, async () => {
    const b = book(k.row, width);
    try { await k.on(width, async t => body(await steps(b, k, t), t)); } catch (e) { b.say(`set back: ${k.what}${more}: the trial runs to its end`, false, "no stop", short(e)); }
    b.end();
  });
const setBack = async (s: Awaited<ReturnType<typeof steps>>, t: Thing) => {
  await s.start(); const list = await s.caught();
  await t.other.reload();
  if (!await s.store(t.other, t.there, "step 2, another window saves")) throw new Error("SET-UP: the other window's value is not stored");
  if (!await s.store(t.other, t.old, "step 3, it is set back")) throw new Error("SET-UP: the value is not set back");
  const got = await s.late(list), mine = got.filter(g => g.mine), now = await t.stored();
  s.tell("step 4, the caught Save arrives", mine.every(g => g.status >= 400 && g.status <= 499), "refused, 400 to 499", got.map(g => `${g.status}${g.mine ? "" : " (without the value)"} ${g.says}`.trim()));
  s.tell("step 4, the store", now === t.old, `still ${t.old}`, now);
  await t.other.reload(); const shown = await t.other.box();
  s.tell("after a reload the page shows", shown === t.old, t.old, shown);
};

describe.skipIf(!hasSqlite)("T327 set back", () => {
  for (const k of KINDS) {
    for (const width of [390, 1280] as const) run(k, "", width, setBack);
    // The trial is worth something: the very same request is a good one as long as nobody else saved.
    run(k, ", let through before anybody else saved", 1280, async (s, t) => {
      await s.start(); const got = await s.late(await s.caught()), now = await t.stored();
      s.tell("let through at once: the answer", got.every(g => g.status === 200), 200, got.map(g => g.status === 200 ? "200" : `${g.status} ${g.says}`));
      s.tell("let through at once: the store", now === t.here, t.here, now);
    });
    run(k, ", then two own Saves in a row", 390, async (s, t) => {
      await setBack(s, t);
      for (const [i, v] of t.own.entries()) {
        await s.store(t.other, v, `own Save ${i + 1} after the late one`);
        const line = await t.other.line(); s.tell(`own Save ${i + 1}: no sentence about another window`, !line, "none", line ? LINE : "none");
      }
    });
  }
});
