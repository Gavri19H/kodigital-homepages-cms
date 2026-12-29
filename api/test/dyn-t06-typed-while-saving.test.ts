// T06.1: a change typed while a save runs isn't lost (contract, section 27 rule 10; X97 (13)).
// Four places save: the section editor, the theme editor, the funnel page's own Save (its name and its layout go two ways, so
// two rows) and the custom styling box. Every place gets the same demands, in a real browser, with the mouse and the keyboard:
// the server takes a save at once, its ANSWER is held back: until the test releases it after typing or trying to leave.
import { afterAll, onTestFinished, beforeAll, describe, expect, it } from "vitest";
import { chromium, type Browser, type BrowserContext, type Locator, type Page } from "playwright";
import admin from "../src/admin/router";
import { FUNNEL, SEC, seed } from "./helpers/dyn-look-s6-apply";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { next, text } from "./helpers/dyn-look-editor-page";
import { ctxCapture, makeKvStub } from "./helpers/leadgen-analytics-harness";
import { addSite, call, env, hasSqlite } from "./helpers/x06-a2-sqlite";
import { openPlace } from "./helpers/quote-tabs";

const HOST = "https://editor.invalid", QUOTE = "lgq_" + "61".padStart(26, "0"), SLOW = 5_000, REST = 1_500;
const sleep = (ms: number) => new Promise<void>(done => setTimeout(done, ms));
let browser: Browser, context: BrowserContext, db: ReturnType<typeof seed>, theme = "";

// ---- the server: every save is worked off at once; `hold` says how long its answer stays away
type Save = { n: number; what: string; status: number; refused: string; answered: boolean };
let saves: Save[] = [], order: number[] = [], hold: ((n: number) => Promise<unknown>) | null = null;
const fresh = () => { saves = []; order = []; hold = null; };
const asked = async (n: number, ms = 4_000) => { for (let t = 0; saves.length < n && t < ms; t += 50) await sleep(50); return saves.length >= n; };
/** No save on its way, and none for a moment longer. */
const quiet = async () => {
  for (let calm = 0, t = 0; calm < REST && t < 20_000; t += 50) { await sleep(50); calm = saves.every(s => s.answered) ? calm + 50 : 0; }
};
/** Every answer waits for `go`, 5 seconds at most. */
function holdAll() {
  let release!: () => void;
  const gate = new Promise<void>(done => { release = done; });
  hold = () => gate;
  onTestFinished(() => release());
  return () => { hold = null; release(); };
}

beforeAll(async () => {
  if (!hasSqlite) return;
  db = seed();
  await markNewerEngine(db, FUNNEL);
  await call(db, "PATCH", "/api/admin/leadgen/sections/" + SEC.a, { content_json: { components: [text("q_text", "Words"), next()] } });
  const CACHE = Object.assign(makeKvStub().kv, { list: async () => ({ keys: [], list_complete: true, cacheStatus: null }) });
  const bindings = { ...env(db), CACHE };
  const ask = async (path: string, init: RequestInit) => {
    const { ctx, promises } = ctxCapture();
    Object.assign(ctx, { exports: { PublicPage: { purgeTags: async () => ({ success: true }) } } });
    const res = await admin.request(path, init, bindings, ctx);
    await Promise.all(promises);
    return res;
  };
  const made = await ask("/api/admin/leadgen/themes", { method: "POST", headers: { "content-type": "application/json", "X-Look-Version": "1" }, body: JSON.stringify({
    name: "Made up", roles: { brand_primary: "#1B3A5C", accent: "#2E6BB0", page_bg: "#FFFFFF", card: "#FFFFFF", text: "#1A1F36", success: "#0E7C3A", error: "#B23A2C" },
    typography: { headline_font: "Newsreader", body_font: "Inter", base_px: 16 }, controls: { field_height: "medium", button_size: "m", corners: "rounded" } }) });
  if (!made.ok) throw new Error("set-up: no theme: " + (await made.text()).slice(0, 400));
  theme = ((await made.json()) as any).item.id;
  browser = await chromium.launch();
  context = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
  context.setDefaultTimeout(15_000);
  await context.route("**/*", async route => {
    const req = route.request(), url = new URL(req.url());
    if (url.origin !== HOST) return route.abort();
    // Previews, checks and plans are posted too, but store nothing.
    const save = req.method() !== "GET" && !/\/(preview|check-save|plan|validate)$/.test(url.pathname);
    const mine: Save | null = save ? { n: saves.length + 1, what: req.method() + " " + url.pathname.split("/").slice(4).join("/"), status: 0, refused: "", answered: false } : null;
    const list = saves, late = hold;
    if (mine) list.push(mine);
    const res = await ask(url.pathname + url.search, { method: req.method(), headers: req.headers(), body: req.postData() ?? undefined });
    const body = Buffer.from(await res.arrayBuffer());
    if (mine) { mine.status = res.status; mine.refused = res.ok ? "" : body.toString().slice(0, 200); if (late) await late(mine.n); }
    await route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body }).catch(() => {}); // the page may be gone
    if (mine) { mine.answered = true; if (list === saves) order.push(mine.n); }
  });
}, 120_000);
afterAll(async () => { await browser?.close(); db?.close(); });

// ---- the places
type Field = { show(p: Page): Promise<unknown>; at(p: Page): Locator; value(n: number): string };
type Place = { url(): string; a: Field; b: Field; save(p: Page): Locator; saveB?(p: Page): Locator; twice?: Field; link(p: Page): Promise<Locator> };
const nowhere = async () => {}, visible = (p: Page, css: string) => p.locator(css).locator("visible=true").first();
const colour = (n: number) => "#" + (100_000 + n * 1_111), themeUrl = () => `/admin/leadgen/themes?theme=${theme}&funnel=${FUNNEL}`;
const code = (name: string): Field => ({ show: p => visible(p, "[data-insp-screen=theme-colours]").click(), at: p => p.locator(`input[aria-label="${name} colour value"]`), value: colour });
const box: Field = {
  async show(p) {
    if (await p.locator("[data-lg-custom-styling-text]").isVisible()) return;
    await visible(p, "[data-insp-screen=part-defaults]").click();
    await visible(p, '[data-insp-tab-btn="Answers"]').click();
    await p.locator("[data-lg-custom-styling] summary").click();
    await p.waitForTimeout(REST); // the stored text comes a moment after the box
  },
  at: p => p.locator("[data-lg-custom-styling-text]"), value: n => `.made${n}{color:red}`,
};
const funnelName: Field = { async show(p) { await openPlace(p, "builder"); await visible(p, '[data-insp-tab-btn="Name"]').click(); }, at: p => visible(p, 'input[aria-label="Name"]'), value: n => "Name " + n };
const backLabel: Field = { async show(p) { await openPlace(p, "templates"); await p.locator("[data-tplbox-pick=back]").click(); }, at: p => visible(p, 'input[data-frame-key="back.label"]'), value: n => "Back " + n };
const sidebar = async (p: Page) => visible(p, 'a[href="/admin/leadgen"]');
const funnels = async (p: Page) => visible(p, '.lg-editor-head a[href="/admin/leadgen/quotes"]');
const quoteUrl = () => `/admin/leadgen/quotes/${QUOTE}/edit`, quoteSave = (p: Page) => p.locator("#lg-variant-save"), themeSave = (p: Page) => visible(p, "[data-insp-host-save]");

const PLACES: Record<string, Place> = {
  "section editor": {
    url: () => `/admin/leadgen/sections/${SEC.a}/edit?quote_id=61`, save: p => p.locator("#lg-section-save"), link: async p => visible(p, 'a[href="/admin/leadgen/sections"]'),
    a: { show: p => p.locator("[data-outline-row=part]").first().click(), at: p => visible(p, 'textarea[aria-label="Text"]'), value: n => "Words " + n },
    b: { show: p => p.locator("[data-outline-current-section]").click(), at: p => p.locator("#lg-section-headline"), value: n => "Title " + n },
  },
  "theme editor": { url: themeUrl, save: themeSave, link: sidebar, a: code("Text"), b: code("Page") },
  "funnel page, name": { url: quoteUrl, save: quoteSave, link: funnels, a: funnelName, b: backLabel },
  "funnel page, layout": { url: quoteUrl, save: quoteSave, link: funnels, a: backLabel, b: funnelName },
  // The box holds one text and has its own Save; the other field on its page is the theme's, stored by the theme's Save.
  "custom styling box": { url: themeUrl, save: p => p.locator("[data-lg-custom-styling-save]"), saveB: themeSave, link: sidebar, a: box, b: code("Text"), twice: box },
};

// ---- a person's hands and eyes
let count = 0;
const squeeze = (s: string) => s.replace(/\s+/g, " ").trim(), plain = (s: string) => s.replace(/[\s;]/g, "").toLowerCase();
async function open(place: Place): Promise<Page> {
  for (const old of context.pages()) await old.close();
  fresh();
  const p = await context.newPage();
  await p.goto(HOST + place.url());
  await (place.saveB ?? place.save)(p).waitFor({ state: "attached" });
  await p.waitForTimeout(REST);
  return p;
}
async function type(p: Page, field: Field, words: string) {
  await field.show(p);
  await field.at(p).click();
  await p.keyboard.press("ControlOrMeta+A");
  await p.keyboard.type(words, { delay: 15 });
}
/** The mouse on the button, whatever state it is in: a press on a button that is off does nothing, as for a person. */
async function press(p: Page, button: Locator) {
  await button.scrollIntoViewIfNeeded();
  const at = (await button.boundingBox())!;
  await p.mouse.click(at.x + at.width / 2, at.y + at.height / 2);
}
const read = async (p: Page, field: Field) => { await field.show(p); return field.at(p).inputValue(); };
/** What the page says: 'unsaved' counts anywhere on the open page unless it is hidden, "Saved." where it stands on the screen. The later words are not saved yet: a bare "Saved." that still stands there
 *  covers them, also beside a list of changes. "Saved, newer changes are not saved yet" in one sentence would be right. */
const says = async (p: Page) => {
  const words = await p.evaluate(() => {
    const d = (globalThis as any).document, w = d.createTreeWalker(d.body, 4), out: { t: string; seen: boolean }[] = [];
    const onScreen = (el: any) => { const r = el.getBoundingClientRect(), top = d.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!top && (el.contains(top) || top.contains(el)); };
    while (w.nextNode()) {
      const el = w.currentNode.parentElement;
      if (!/^(SCRIPT|STYLE|TEMPLATE|OPTION)$/.test(el.tagName) && w.currentNode.data.trim() && el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) out.push({ t: w.currentNode.data.trim(), seen: onScreen(el) });
    }
    return out;
  });
  const open = words.map(w => w.t).filter(t => /unsaved|not (yet )?saved|not been saved|^save \d+ changes?$/i.test(t)), done = words.filter(w => w.seen).map(w => w.t).filter(t => /^\W*(all )?(changes )?saved\W*$/i.test(t));
  return { unsaved: open.length > 0, saved: done.length > 0, words: [...open, ...done].join(" / ") };
};
async function reload(p: Page, place: Place): Promise<Page> {
  p.on("dialog", d => d.accept().catch(() => {}));
  await p.goto(HOST + place.url());
  await (place.saveB ?? place.save)(p).waitFor({ state: "attached" });
  await p.waitForTimeout(REST);
  return p;
}
const tell = (name: string, demand: string, seen: object) => console.log(`T06 | ${name} | ${demand} | ${JSON.stringify(seen)} | saves ${saves.map(s => `${s.n} ${s.what} ${s.status} ${s.refused}`).join(", ")} | answered ${order.join(",")}`);

/** First text, Save, and while its answer is away `then` types on; then the answer comes. */
async function typedDuring(name: string, demand: string, later: "a" | "b") {
  const place = PLACES[name]!, p = await open(place), first = place.a.value(++count), second = place[later].value(++count);
  await type(p, place.a, first);
  const go = holdAll();
  await press(p, place.save(p));
  const went = await asked(1);
  await type(p, place[later], second);
  const during = saves.length === 1 && !saves[0]!.answered;
  go();
  await quiet();
  const said = await says(p), stays = await place[later].at(p).inputValue(), sent = saves.length;
  await press(p, (later === "b" && place.saveB ? place.saveB : place.save)(p));
  await asked(sent + 1, 3_000);
  await quiet();
  await reload(p, place);
  const stored = { a: await read(p, place.a), b: later === "b" ? await read(p, place.b) : "" };
  tell(name, demand, { went, during, first, second, stays, said, stored });
  expect({ "the save ran while the words were typed": went && during }, "set-up").toEqual({ "the save ran while the words were typed": true });
  expect({ "stays in the field": plain(stays), "says unsaved": said.unsaved, "'Saved' covers it": said.saved, "stored by the next save": [plain(stored.a), plain(stored.b)] })
    .toEqual({ "stays in the field": plain(second), "says unsaved": true, "'Saved' covers it": false, "stored by the next save": later === "a" ? [plain(second), ""] : [plain(first), plain(second)] });
}

/** Two presses on Save, a change before each; the first answer comes last (or after 5 seconds, when the second save waits for it). */
async function pressedTwice(name: string, demand: string) {
  const place = PLACES[name]!, p = await open(place), first = place.a.value(++count), other = place.twice ?? place.b;
  const second = place.twice ? first + " " + place.a.value(++count) : other.value(++count);
  await type(p, place.a, first);
  hold = async n => { if (n === 1) for (let t = 0; t < SLOW && !saves[1]?.answered; t += 50) await sleep(50); if (n === 1) await sleep(300); };
  await press(p, place.save(p));
  const went = await asked(1);
  await type(p, other, second);
  const during = saves.length === 1 && !saves[0]!.answered;
  await press(p, place.save(p));
  await quiet();
  const said = await says(p);
  await reload(p, place);
  const stored = place.twice ? [await read(p, place.a)] : [await read(p, place.a), await read(p, place.b)];
  tell(name, demand, { went, during, first, second, said, stored });
  expect({ "the first save ran at the second press": went && during }, "set-up").toEqual({ "the first save ran at the second press": true });
  expect(stored.map(plain), "after a reload").toEqual(place.twice ? [plain(second)] : [plain(first), plain(second)]);
}

/** Tries to leave; "asked" by the browser's dialog or by one of the page's own, "left" without a question. The answer is to stay. */
async function leave(p: Page, place: Place, way: "link" | "close"): Promise<string> {
  let question = "";
  p.on("dialog", d => { question = d.type(); d.dismiss().catch(() => {}); });
  const own = () => p.evaluate(() => [...(globalThis as any).document.querySelectorAll("dialog[open], [role=dialog], [role=alertdialog]")].filter((e: any) => e.checkVisibility()).map((e: any) => e.textContent.trim()).join(" ")).catch(() => "");
  const was = p.url(), before = await own();
  if (way === "link") await (await place.link(p)).click({ noWaitAfter: true });
  else await p.close({ runBeforeUnload: true });
  for (let t = 0; t < 2_000 && !question; t += 100) await sleep(100);
  if (p.isClosed() || p.url() !== was) return question ? "asked, then left all the same" : "left";
  const dialog = await own();
  return question || (dialog !== before && /leav|unsaved|discard|not saved/i.test(dialog)) ? "asked" : "nothing happened";
}
async function leaving(name: string, demand: string) {
  const place = PLACES[name]!, seen: Record<string, string> = {};
  for (const way of ["link", "close"] as const) for (const state of ["untouched", "save runs", "unsaved"] as const) {
    const p = await open(place);
    let go = () => {};
    if (state === "untouched") await place.a.show(p);
    else await type(p, place.a, place.a.value(++count));
    if (state === "save runs") { go = holdAll(); await press(p, place.save(p)); if (!await asked(1)) seen[`${state}, set-up`] = "no save went out"; }
    seen[`${state}, ${way}`] = await leave(p, place, way);
    if (state === "save runs" && (saves.length !== 1 || saves[0]!.answered)) seen[`${state}, set-up`] = "the save was over";
    go();
  }
  tell(name, demand, seen);
  expect(seen).toEqual({ "untouched, link": "left", "untouched, close": "left", "save runs, link": "asked", "save runs, close": "asked", "unsaved, link": "asked", "unsaved, close": "asked" });
}

/** Only the theme editor's Save takes a second press while the first runs (X121). */
const SECOND = "a second press on Save while the first runs";
const DEMANDS = {
  "typed on in the SAME field during the save": (n: string, d: string) => typedDuring(n, d, "a"),
  "typed in ANOTHER field during the save": (n: string, d: string) => typedDuring(n, d, "b"),
  [SECOND]: pressedTwice,
  "leaving asks first": leaving,
};
// ---- a second press while a save runs: something else typed, or another funnel picked, by then: nothing is sent by itself.
// Save is off then and no press is remembered (X121): dyn-t13-save-off-while-saving.
const yes = (p: Page) => p.getByRole("button", { name: /^Save for all$/ }).locator("visible=true").first();
/** Does a live funnel use the section? Then its Save asks first. */
const live = (on: boolean) => {
  if (!db.prepare("SELECT 1 FROM leadgen_site_quotes WHERE quote_id = 61").get()) {
    addSite(db, "visitor", "Example", "finance");
    db.prepare("INSERT INTO domains (site_id, hostname, status) VALUES ('visitor', 'visitor.example', 'active')").run();
    db.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled) VALUES ('visitor', 61, 1)").run();
  }
  db.prepare("UPDATE leadgen_site_quotes SET enabled = ? WHERE quote_id = 61").run(on ? 1 : 0);
};
/** First text, Save (and the yes), its answer held; second text, Save again. */
async function twoPresses(place: Place, asks: boolean) {
  const p = await open(place), first = place.a.value(++count), second = place.a.value(++count);
  await type(p, place.a, first);
  const go = holdAll();
  await press(p, place.save(p));
  if (asks) { await yes(p).waitFor(); await press(p, yes(p)); }
  const went = await asked(1);
  await type(p, place.a, second);
  await press(p, place.save(p));
  return { p, first, second, go, ran: () => went && saves.length === 1 && !saves[0]!.answered };
}
async function typedAfter(name: string, demand: string, asks: boolean) {
  const place = PLACES[name]!, { p, first, second, go, ran } = await twoPresses(place, asks), third = place.a.value(++count);
  await type(p, place.a, third);
  const during = ran();
  go();
  await quiet();
  const focus = await place.a.at(p).evaluate((el: any) => el.ownerDocument.activeElement === el), stays = await place.a.at(p).inputValue();
  const said = await says(p), on = await place.save(p).isEnabled(), question = await yes(p).count() > 0, sent = saves.length;
  await reload(p, place);
  const stored = await read(p, place.a);
  tell(name, demand, { during, first, second, third, stays, focus, on, question, said, sent, stored });
  // The styling box may send the text of the second press by itself; never the third one.
  const mine = place.twice ? [first, second] : [first];
  expect({ during, stays: plain(stays), focus, "Save is on": on, question, "says unsaved": said.unsaved, "'Saved' covers it": said.saved, "sent by itself": sent <= mine.length, "stored is what was pressed": mine.map(plain).includes(plain(stored)) })
    .toEqual({ during: true, stays: plain(third), focus: true, "Save is on": true, question: false, "says unsaved": true, "'Saved' covers it": false, "sent by itself": true, "stored is what was pressed": true });
}
async function otherFunnel(name: string, demand: string) {
  const OTHER = "lgf_" + "62".padStart(26, "0"), label = (id: string) => /"label":"([^"]*)"/.exec((db.prepare("SELECT frame_config_json AS f FROM leadgen_funnels WHERE public_id = ?").get(id) as any).f ?? "")?.[1] ?? "";
  db.prepare("INSERT INTO leadgen_funnels (id, public_id, quote_id, funnel_name, status) VALUES (62, ?, 61, 'Second', 'active')").run(OTHER);
  db.prepare("INSERT INTO leadgen_funnel_variants (id, public_id, funnel_id, variant_label, traffic_allocation_bp) VALUES (62, ?, 62, 'A', 10000)").run("lgn_" + "62".padStart(26, "0"));
  await markNewerEngine(db, OTHER);
  const place = PLACES[name]!, { p, first, second, go, ran } = await twoPresses(place, false);
  p.on("dialog", d => { d.accept().catch(() => {}); });
  const pick = p.locator("#lg-tpl-target-select");
  await pick.selectOption(OTHER);
  const question = p.getByRole("dialog", { name: "Leave without saving?", exact: true });
  await question.waitFor();
  const told = await question.getByText("Your changes here are not saved.", { exact: true }).filter({ visible: true }).count();
  await question.getByRole("button", { name: "Stay", exact: true }).click();
  await question.waitFor({ state: "hidden" });
  const during = ran(), picked = await pick.inputValue() === OTHER;
  go();
  await quiet();
  const sent = saves.length, said = await says(p);
  // T325.2 keeps the first funnel and the later edit on Stay.
  const kept = await read(p, place.a);
  await reload(p, place);
  await backLabel.show(p);
  await pick.selectOption(FUNNEL);
  const stored = await read(p, place.a), other = label(OTHER);
  tell(name, demand, { during, picked, kept, told, first, second, sent, said, stored, other });
  expect({ during, picked, "still in its field": kept, "told why": told, sent, stored, "the other funnel has it": [first, second].includes(other) })
    .toEqual({ during: true, picked: false, "still in its field": second, "told why": 1, sent: 1, stored: first, "the other funnel has it": false });
}
const ON = "typed on after the second press", PICKED = "another funnel picked after the second press";
const PRESSES: [string, string, boolean, (n: string, d: string, asks: boolean) => Promise<void>][] = [
  ["section editor", ON, true, typedAfter],
  ...["section editor", "funnel page, name", "funnel page, layout", "custom styling box"].map(n => [n, ON, false, typedAfter] as [string, string, boolean, typeof typedAfter]),
  ["funnel page, layout", PICKED, false, otherFunnel],
];

describe.skipIf(!hasSqlite)("T06.1 a change typed while a save runs isn't lost", () => {
  it.each(Object.keys(PLACES).flatMap(place => Object.keys(DEMANDS)
    .filter(demand => place === "theme editor" || demand !== SECOND).map(demand => [place, demand] as const)))("%s: %s", async (place, demand) => {
    await DEMANDS[demand as keyof typeof DEMANDS](place, demand);
  }, 150_000);
  it.each(PRESSES)("%s: %s (used by a live funnel: %s)", async (place, demand, asks, run) => {
    if (asks) live(true);
    try { await run(place, demand + (asks ? ", live" : ""), asks); } finally { if (asks) live(false); }
  }, 150_000);
});
