import { logicTab, ruleWhere } from "./helpers/dyn-t354-logic";
// T117, last repair: seven panels of the funnel editor have a Save of their own; the Save on top, the dot and '‹ Funnels' know them all.
// Written from ORDER-TABLE.md and from the pages a person sees (two looks at 84042bd46: words, fields, buttons), without the product's code.
import { afterEach, describe, expect, it } from "vitest";
import type { Page } from "playwright";
import { bar, byEdit, field, nameIs, onTop, pick, say, settle, startWorld, type World } from "./helpers/dyn-t117-editor";

interface Panel {
  tab: string; label: string; /** Names a person can read on the panel's tab, its heading or its own button. */ named: RegExp;
  own(page: Page): ReturnType<Page["locator"]>; read(page: Page): Promise<string>; write(page: Page, v: string): Promise<void>; to: string;
  /** Opens what is changed inside the panel; what a person presses there before the panel's own Save. */ inside?(page: Page): Promise<void>; reach?(page: Page): Promise<void>;
}
const box = (get: (page: Page) => Promise<ReturnType<Page["locator"]>> | ReturnType<Page["locator"]>) => ({
  read: async (page: Page) => (await get(page)).inputValue(), write: async (page: Page, v: string) => { await (await get(page)).fill(v); },
});
const first = (sel: string) => (page: Page) => page.locator(sel).filter({ visible: true }).first();
const shares = (page: Page) => page.locator("input[type=number][data-alloc-input]").filter({ visible: true });
const often = (page: Page) => field(page, "How often");
const row = (page: Page) => page.locator('input[type=button][aria-label="Row on · Answer"], input[type=button][aria-label="Row off · Answer"]');
// 4cee1a05b: each site has its own Launch disclosure, fields and Save.
const east = (page: Page) => page.locator("details[data-site-id]").filter({ has: page.locator("[data-site-name]", { hasText: /^East$/ }) });
async function openEast(page: Page) {
  const site = east(page);
  if (!await site.evaluate(e => e.hasAttribute("open"))) await site.locator("summary").click();
}
const PANELS: Record<string, Panel> = {
  Variables: { tab: "Logic", label: "Variables", inside: page => logicTab(page, "Samples"), named: /\bvariables?\b|\bsample values?\b/i, own: first("button[data-l1-save]"), ...box(first('input[aria-label="Sample value for City"]')), to: "Boston" },
  "Pop-up rules": { tab: "Logic", label: "Pop-ups", inside: ruleWhere, named: /\bpop-?ups?\b/i, own: first("button[data-l7-save]"), to: "another",
    read: async page => (await often(page)).inputValue(),
    write: async (page, v) => { const e = await often(page), now = await e.inputValue(), all = await e.locator("option").evaluateAll(L => L.map(o => (o as unknown as { value: string }).value)); await e.selectOption(v === "another" ? all.find(x => x !== now)! : v); } },
  Flow: { tab: "Logic", label: "Flow", named: /\bflow\b/i, own: first("button[data-l12-save]"),
    inside: async page => {
      const details = page.locator("[data-l12-screen] details").filter({ has: page.getByLabel("Name in reports for Details", { exact: true }) }).first();
      if (!await details.evaluate(e => e.hasAttribute("open"))) await details.locator("summary").first().click();
    },
    ...box(page => field(page, "Name in reports for Details")), to: "kept_way" },
  Connectors: { tab: "Data", label: "", named: /\bEvent plan\b/i, own: first("button[data-l11-save]"), to: "off",
    inside: async page => { await page.locator("[data-insp-screen=scr-event-plan]").filter({ visible: true }).first().click(); await settle(page); },
    read: page => row(page).evaluate(e => (e as unknown as { value: string }).value.replace(/[^\w ]/g, "").trim()), write: async page => {
      await page.locator('summary[aria-label="Answer options"]').click();
      const off = (await row(page).getAttribute("aria-label"))?.startsWith("Row off");
      await row(page).click();
      if (off) await page.locator("dialog.studio-confirm").getByRole("button", { name: "Turn off" }).click();
      await settle(page);
    } },
  "A/B shares": { tab: "Launch", label: "A/B", named: /\bA\/B\b|\ballocations?\b|\bshares\b/i, own: page => page.locator("button").filter({ hasText: /^\s*Save allocations\s*$/, visible: true }).first(), to: "70,30",
    read: page => shares(page).evaluateAll(L => L.map(e => (e as unknown as { value: string }).value).join()), write: async (page, v) => { const V = v.split(","); for (let i = 0; i < V.length; i++) await shares(page).nth(i).fill(V[i]!); } },
  Activation: { tab: "Launch", label: "Activation", named: /\bactivation\b/i, inside: openEast, own: page => east(page).locator("button[data-save-activation]"), ...box(page => east(page).getByLabel("Address", { exact: true })), to: "kept-way" },
  Settings: { tab: "Screens", label: "Settings", named: /(?<!\bflow )\bsettings\b/i, own: first("button[data-funnel-settings-save]"), ...box(page => field(page, "Headline")), to: "Kept words" },
};
const NAMES = Object.keys(PANELS), TIMER = "Offer countdown", CALC = "Year number";
/** Opens a stored timer or calculation by its row, unless it stands open. */
const stored = (name: string, form: string) => async (page: Page) => {
  await logicTab(page, name === TIMER ? "Timer" : "Calculation");
  if (await page.locator(form).filter({ visible: true }).count()) return;
  const how = await page.evaluate(`(() => { const L = [...document.querySelectorAll("body *")].filter(e => T117.seen(e) && !e.closest("option, svg") && [...e.childNodes].some(n => n.nodeType === 3 && n.data.trim() === ${JSON.stringify(name)}));
    for (const n of L) { const own = n.closest("button, [role=button], a, summary"); if (own) { own.setAttribute("data-t117-open", ""); return "ok"; } for (let p = n.parentElement, i = 0; p && i < 4; p = p.parentElement, i++) { const b = [...p.querySelectorAll("button")].filter(T117.seen), e = b.find(b => /edit|change|open|✎/i.test(b.innerText + (b.ariaLabel || "") + b.title)); if (e) { e.setAttribute("data-t117-open", ""); return "ok"; } if (b.length) return p.outerHTML.slice(0, 900); } }
    return "no row " + L.length; })()`);
  if (how !== "ok") throw new Error(`set-up: ${name} can't be opened: ${how}`); await page.locator("[data-t117-open]").first().click(); await page.evaluate(`document.querySelectorAll("[data-t117-open]").forEach(e => e.removeAttribute("data-t117-open"))`); await settle(page);
};
/** 'Save values' at once; only when it is grey the form's own button first. */
const first1 = (button: string) => async (page: Page) => { if (await PANELS.Variables!.own(page).isDisabled()) { say("Save values is grey", button); await page.locator(button).filter({ visible: true }).first().click(); await page.waitForTimeout(400); } };
const outcomes = (page: Page) => page.locator("button[data-p15-outcome]").filter({ visible: true });
/** More things to change in the same panels (the reviewer's and the coordinator's finds). */
const MORE: Record<string, Panel> = {
  "Variables, a timer's At zero, also": { ...PANELS.Variables!, to: "Hide timer parts", inside: stored(TIMER, "button[data-p15-outcome]"), reach: first1("button[data-l1-save-timer]"),
    read: async page => !await outcomes(page).count() ? page.locator('select[aria-label="At zero, also"] option:checked').innerText() : (await outcomes(page).evaluateAll(L => L.filter(e => e.getAttribute("aria-pressed") === "true" || e.getAttribute("aria-checked") === "true").map(e => e.textContent!.trim()))).join(), write: async (page, v) => {
      if (!await outcomes(page).count()) { await page.locator('select[aria-label="At zero, also"]').selectOption({ label: v || "Nothing else" }); return; }
      await outcomes(page).filter({ hasText: v || "Nothing else" }).first().click(); } },
  "Variables, a calculation": { ...PANELS.Variables!, to: "0", inside: stored(CALC, "button[data-l1-save-calc]"), reach: first1("button[data-l1-save-calc]"), read: async page => (await field(page, "Round to")).inputValue(), write: async (page, v) => { await (await field(page, "Round to")).selectOption(v); } },
  "Activation, Analytics ID": { ...PANELS.Activation!, to: "G-ABC1234567",
    ...box(page => east(page).getByLabel("Analytics ID", { exact: true })) },
};
const OF = (name: string): Panel => PANELS[name] ?? MORE[name]!, SAVE = /\bsave\b/i, T = { timeout: 420_000 };

let w: World;
afterEach(async () => { await w?.close(); });

/** A draft with something to change in each panel: two shares, a pop-up rule, a connection that sends at every answer. */
async function open(width: number): Promise<Page> {
  w = await startWorld(width); const { kit, page } = w, db = kit.database;
  const one = (sql: string) => db.prepare(sql).get() as Record<string, string>;
  const details = one("SELECT id, public_id FROM leadgen_sections WHERE section_name = 'Details'"), funnel = one("SELECT public_id FROM leadgen_funnels ORDER BY id LIMIT 1").public_id;
  const popup = await kit.send("POST", "/sections", { section_name: "Offer box", headline_text: "Offer box", activity: "quote_funnel", vertical: "health", status: "active", continue_mode: "button", display_mode: "popup",
    content_json: { components: [{ type: "ContinueButton", question_id: "go_box", props: { label: "Continue" } }] } });
  await kit.send("PUT", "/variants/" + one("SELECT public_id FROM leadgen_funnel_variants ORDER BY id LIMIT 1").public_id, { pages: [{ slots: [{ kind: "fixed", section_id: details.id }] }, { slots: [{ kind: "fixed", section_id: popup.id }] }] });
  await kit.send("PUT", "/dyn/l7/settings?quote=" + w.id, { rules: [{ id: "exit", popup: popup.public_id, trigger: { kind: "back_press" }, where: [details.public_id], once: false }] });
  const at = `/dyn/l11/quotes/${w.id}/connectors`, now = await kit.send("GET", at), id = "11111111-1111-4111-8111-111111111111";
  await kit.send("PUT", at, { v: 1, connectors: [{ id, name: "Partner one", kind: "web", web: { method: "POST", url: "https://partner.example/in", headers: [], body: "json" } }],
    plan: [{ moment: "answer", cells: [{ key: "cell-answer", connector_id: id, event: "answer", rules: {}, fields: [{ name: "moment", source: { const: "answer" } }] }] }], ...("revision" in now && { revision: now.revision }) });
  // The second share as an operator adds it: create, start, add; the page asks for its words in prompts.
  await byEdit(w); await pick(page, "Launch", "A/B");
  await page.locator("button").filter({ hasText: /^\s*Create A\/B test/, visible: true }).click(); await page.locator("[data-start-experiment]:visible").click(); await settle(page);
  await page.evaluate(`window.prompt = (q, d) => /0 and 100|share|percent|%|traffic|allocation/i.test(q) ? "50" : d || "B"`);
  await page.locator("#lg-add-variant:enabled").click(); await expect.poll(() => (db.prepare("SELECT COUNT(*) AS n FROM leadgen_funnel_variants").get() as { n: number }).n, { message: "set-up: a second share", timeout: 10_000 }).toBe(2);
  const V = db.prepare("SELECT public_id FROM leadgen_funnel_variants ORDER BY id").all() as { public_id: string }[];
  await kit.send("PUT", `/funnels/${funnel}/traffic`, { shares: { [V[0]!.public_id]: 5000, [V[1]!.public_id]: 5000 } });
  await again(); return page;
}
async function again() { w.stay = false; for (const url of ["about:blank", w.edit]) await w.page.goto(url).catch(async () => { await w.page.waitForTimeout(1500); await w.page.goto(url); }); await settle(w.page); await bar(w.page); w.asked.length = 0; }
const to = async (name: string) => { await pick(w.page, OF(name).tab, OF(name).label); await OF(name).inside?.(w.page); };
/** A stored timer and a stored calculation, made by hand as an operator does. */
async function withTimer(width: number): Promise<Page> {
  const page = await open(width); await to("Variables"); const press = (sel: string) => page.locator(sel).filter({ visible: true }).first().click();
  await logicTab(page, "Timer");
  await press("button[data-l1-new-timer]"); await settle(page); await (await field(page, "Timer name")).fill(TIMER); await (await field(page, "Starts when")).selectOption({ label: "Details first shows" }); await (await field(page, "Minutes")).fill("5"); await press("button[data-l1-save-timer]"); await settle(page);
  await logicTab(page, "Calculation");
  await press("button[data-l1-new-calc]"); await settle(page); await (await field(page, "Calculation name")).fill(CALC); await (await field(page, "Value")).selectOption("ready:current_year"); await press("button[data-l1-save-calc]"); await settle(page);
  await press("button[data-l1-save]"); await page.waitForTimeout(1500); const now = await w.kit.ask("/api/admin/leadgen/dyn/l1/variables?quote_id=1", { method: "GET" }).then((r: { text(): Promise<string> }) => r.text());
  if (!now.includes(TIMER) || !now.includes(CALC)) throw new Error("set-up: not stored: " + JSON.stringify({ now: now.slice(0, 300), sent: w.writes.slice(-3), form: (await page.evaluate("T117.panel()") as string).split(" | ").slice(-60) })); await again(); return page;
}
const start = (width: number, name: string) => /^Variables, /.test(name) ? withTimer(width) : open(width);
const DIR = process.env.HAND_PICTURES;
const photo = async (page: Page, name: string) => { if (DIR) await page.screenshot({ path: `${DIR}/save-${name.toLowerCase().replace(/\W+/g, "-")}-${page.viewportSize()!.width}.png` }); };

/** Orange dots right behind the funnel's name. */
const dots = async (page: Page) => { await bar(page); return page.evaluate(`(() => { const B = document.querySelector("[data-t117=bar]"), n = B.querySelector("[data-t117-name]").getBoundingClientRect();
  return [...B.querySelectorAll("*")].filter(e => { const r = e.getBoundingClientRect(), c = getComputedStyle(e).backgroundColor.match(/[0-9.]+/g).map(Number); return T117.seen(e) && r.width <= 12 && r.height <= 12 && c[3] !== 0 && c[0] > 190 && c[1] > 80 && c[1] < 190 && c[2] < 90 && Math.abs(r.top + r.height / 2 - n.top - n.height / 2) < 8 && r.left >= n.left && r.left - n.right < 14; }).length; })()`) as Promise<number>; };
const dotIs = async (page: Page, on: boolean) => { for (let i = 0; i < 20; i++) { if (!!await dots(page) === on) return true; await page.waitForTimeout(150); } return false; };
/** Everything a person reads that isn't a button, a tab or a label of a field; a sentence with a bold word or a link in it counts whole. */
const lines = (page: Page) => page.evaluate(`[...new Set([...document.querySelectorAll("body *")].filter(e => T117.seen(e) && !e.closest("button, select, option, script, style, svg, label") && [...e.childNodes].some(n => n.nodeType === 3 && n.data.trim())).map(e => e.innerText.replace(/\\s+/g, " ").trim()).filter(t => t && t.length < 300))]`) as Promise<string[]>;
/** Save on top; what is new to read during the next 2.4 seconds. */
async function topSave(page: Page, before = [] as string[]): Promise<string[]> {
  const was = before.length ? before : await lines(page), heard = new Set<string>(); await onTop(page, "Save");
  for (let i = 0; i < 12; i++) { for (const t of await lines(page)) if (!was.includes(t)) heard.add(t); await page.waitForTimeout(200); }
  return [...heard];
}
const about = (L: string[], name: string) => L.filter(t => OF(name).named.test(t) && SAVE.test(t));
/** '‹ Funnels', and staying when it asks. */
async function asks(page: Page): Promise<boolean> { w.asked.length = 0; w.stay = true; await onTop(page, "Back"); await page.waitForTimeout(1200); w.stay = false; if (!w.asked.length) await page.waitForURL(u => !/\/edit/.test(u.pathname), { timeout: 5000 }).then(() => settle(page)).catch(() => {}); return w.asked.length > 0; }
/** The panel's own Save under a person's hand. "" or why it can't be pressed. */
async function ownSave(page: Page, name: string): Promise<string> {
  await OF(name).reach?.(page); const b = OF(name).own(page); if (!await b.count()) return "there is no own Save to see"; if (await b.isDisabled()) return "the own Save is grey";
  try { await b.click({ timeout: 4000 }); } catch (e) { return "the own Save can't be reached: " + String(e).replace(/\s+/g, " ").slice(0, 300); } await page.waitForTimeout(1500); await settle(page); return "";
}
type Found = { kind: string; saw: string }[];

/** One walk of a person through one panel: points 1, 2, 3 and 8. */
async function walk(page: Page, name: string, hurt: (after: "change" | "stored") => Promise<void> = async () => {}): Promise<Found> {
  const P = OF(name), F: Found = [], no = (kind: string, saw: unknown = "") => F.push({ kind, saw: typeof saw === "string" ? saw : JSON.stringify(saw) });
  await to(name); if (!await dotIs(page, false)) no("clean at first", "a dot before anything was changed");
  const was = await P.read(page); await P.write(page, P.to); const now = await P.read(page); if (now === was) throw new Error(`set-up: ${name} stays ${was}`);
  await hurt("change"); if (!await dotIs(page, true)) no("dot on");
  const said = await topSave(page); if (!about(said, name).length) no("line names it", said); if (said.includes("Saved.")) no("no plain Saved.", said); if (said.some(t => /\b(an)?other tab\b/i.test(t))) no("no other tab", said);
  await photo(page, name); await to(name); if (await P.read(page) !== now) no("value stands", await P.read(page)); if (!await dotIs(page, true)) no("dot on after the Save on top");
  if (!await asks(page)) { no("Funnels asks"); await again(); await to(name); await P.write(page, P.to); }
  await to(name); if (await P.read(page) !== now) no("value stands after staying", await P.read(page));
  const why = await ownSave(page, name); if (why) { no("own Save", why); return F; }
  const left = about(await lines(page), name).filter(t => said.includes(t)); if (left.length) no("line gone", left); if (!await dotIs(page, false)) no("dot gone");
  const then = await topSave(page); if (NAMES.some(n => about(then, n).length)) no("nothing named once stored", then);
  if (!(await lines(page)).includes("Saved.") && !then.includes("Saved.")) no("Saved. when nothing is unsaved", then);
  if (await asks(page)) no("no question once stored", w.asked);
  await hurt("stored"); await again(); await to(name); if (await P.read(page) !== now) no("stored", `${await P.read(page)} instead of ${now} after a reload`);
  return F;
}
/** Point 4. */
async function back(page: Page, name: string, hurt = async () => {}): Promise<Found> {
  const P = OF(name), F: Found = []; await to(name); const was = await P.read(page); await P.write(page, P.to); if (!await dotIs(page, true)) F.push({ kind: "dot on", saw: "" });
  await P.write(page, was); expect(await P.read(page), "set-up: taken back").toBe(was); await hurt();
  if (!await dotIs(page, false)) F.push({ kind: "taken back: dot off", saw: "the dot stays" }); if (await asks(page)) F.push({ kind: "taken back: no question", saw: w.asked.join() }); return F;
}
/** Point 5: the server says no, or no answer comes. */
async function refused(page: Page, name: string, how: "refused" | "lost" | "let through", hurt = async () => {}): Promise<Found> {
  const P = OF(name), F: Found = []; let met = 0; await to(name); await P.write(page, P.to); const now = await P.read(page);
  const stop = async (route: any) => { const r = route.request(); if (r.method() === "GET" || !/\/admin\//.test(r.url()) || /preview|check|validate/.test(r.url())) return route.fallback(); met++;
    return how === "refused" ? route.fulfill({ status: 500, contentType: "application/json", body: '{"error":"not now"}' }) : how === "lost" ? route.abort("connectionreset") : route.fallback(); };
  await page.route("**/*", stop); const why = await ownSave(page, name); await page.unroute("**/*", stop); if (why) return [{ kind: "own Save", saw: why }]; if (!met) F.push({ kind: "own Save", saw: "sends nothing" });
  await hurt(); if (!await dotIs(page, true)) F.push({ kind: how + ": dot stays", saw: "no dot" }); if (await P.read(page) !== now) F.push({ kind: how + ": value stands", saw: await P.read(page) });
  if (!await asks(page)) F.push({ kind: how + ": Funnels asks", saw: "" }); return F;
}
/** Point 6. */
async function two(page: Page, a: string, b: string, hurt: (after: "both" | "one") => Promise<void> = async () => {}): Promise<Found> {
  const F: Found = []; for (const n of [a, b]) { await to(n); await PANELS[n]!.write(page, PANELS[n]!.to); } await hurt("both");
  // T325 uses one compact warning for multiple panels. Both names must be on that line.
  const both = await topSave(page);
  const label = (n: string) => n === "Connectors" ? "Event plan" : PANELS[n]!.label;
  if (!both.some(line => line === `Unsaved: ${label(a)}, ${label(b)}.` || line === `Unsaved: ${label(b)}, ${label(a)}.`))
    F.push({ kind: "both named", saw: `${label(a)} and ${label(b)} expected in ${JSON.stringify(both)}` });
  await photo(page, a + " and " + b); await to(a); const why = await ownSave(page, a); if (why) return [...F, { kind: "own Save", saw: why }]; if (!await dotIs(page, true)) F.push({ kind: "dot for the other", saw: "no dot" });
  await hurt("one"); await topSave(page); const all = await lines(page), still = all.filter(t => /unsaved|own save|not saved|save (it|them|there|in|under)/i.test(t));
  if (!about(all, b).length) F.push({ kind: "the other named", saw: JSON.stringify(still) }); if (about(still, a).length) F.push({ kind: "only the other named", saw: JSON.stringify(about(still, a)) }); return F;
}
/** Point 7. */
async function withName(page: Page, name: string, hurt: () => Promise<void> = async () => {}): Promise<Found> {
  const F: Found = []; await nameIs(page, "Summer"); await to(name); await OF(name).write(page, OF(name).to); await hurt(); const said = await topSave(page);
  for (let i = 0; i < 20 && w.stored() !== "Summer"; i++) await page.waitForTimeout(200); if (w.stored() !== "Summer") F.push({ kind: "name stored", saw: w.stored() });
  if (!about(said, name).length) F.push({ kind: "name and panel: named", saw: JSON.stringify(said) }); if (said.includes("Saved.")) F.push({ kind: "name and panel: no plain Saved.", saw: JSON.stringify(said) }); return F;
}

/** 'Saved.' goes at the next change and at the next press on a tab; what was refused stays to read. */
async function savedGoes(page: Page, names: string[], hurt: () => Promise<void> = async () => {}): Promise<Found> {
  const F: Found = [], there = async (t: string) => (await lines(page)).some(l => l === t), gone = async () => { for (let i = 0; i < 15; i++) { if (!await there("Saved.")) return true; await page.waitForTimeout(150); } return false; };
  for (const name of names) {
    await again(); await to(name); if (!(await topSave(page)).includes("Saved.")) F.push({ kind: "Saved. at first", saw: name }); await hurt();
    await OF(name).write(page, OF(name).to); if (!await gone()) F.push({ kind: "Saved. gone at a change", saw: name }); if (!await dotIs(page, true)) F.push({ kind: "dot on", saw: name });
  }
  await again(); await pick(page, "Launch", "Analytics"); await topSave(page); await hurt(); await pick(page, "Look"); if (!await gone()) F.push({ kind: "Saved. gone at a tab", saw: "" }); return F;
}
// T325 treats a 500 as an unconfirmed save, even when the server sent an error body.
const UNCONFIRMED = "Save not confirmed. Try again.";
async function refusalStays(page: Page, hurt: () => Promise<void> = async () => {}): Promise<Found> {
  const no = (route: any) => route.request().method() === "PATCH" ? route.fulfill({ status: 500, contentType: "application/json", body: '{"error":"not now"}' }) : route.fallback(), F: Found = [];
  await nameIs(page, "Summer"); await page.route("**/*", no); const said = await topSave(page); await page.unroute("**/*", no); if (!said.includes(UNCONFIRMED)) F.push({ kind: "refusal at first", saw: JSON.stringify(said) });
  await to("Variables"); await OF("Variables").write(page, "Boston"); await hurt(); await page.waitForTimeout(600); const all = await lines(page); if (!all.includes(UNCONFIRMED)) F.push({ kind: "refusal stays", saw: JSON.stringify(all.slice(0, 12)) }); return F;
}
const right = (F: Found) => expect(F, JSON.stringify(F)).toEqual([]);
for (const width of [390, 1280]) describe(`T117.5 at ${width}`, () => {
  for (const name of NAMES) {
    it(`T117.5 row 1 ${width} ${name}: named by the Save on top, dot, question, own Save, stored`, T, async () => right(await walk(await open(width), name)));
    it(`T117.5 row 4 ${width} ${name}: changed and taken back by hand`, T, async () => right(await back(await open(width), name)));
    for (const how of ["refused", "lost"] as const) it(`T117.5 row 5 ${width} ${name}: the own Save ${how}`, T, async () => right(await refused(await open(width), name, how)));
    it(`T117.5 row 7 ${width} ${name}: with a changed funnel name`, T, async () => right(await withName(await open(width), name)));
  }
  for (const name of Object.keys(MORE)) {
    it(`T117.5 row 1 ${width} ${name}: named by the Save on top, dot, question, own Save, stored`, T, async () => right(await walk(await start(width, name), name)));
    it(`T117.5 row 4 ${width} ${name}: changed and taken back by hand`, T, async () => right(await back(await start(width, name), name)));
  }
  it(`T117.5 row 4 ${width} Pop-up rules: shape, colour and screens changed and set back`, T, async () => {
    const page = await open(width), F: Found = [], pickIt = async (word: string, v: string) => { await (await field(page, word)).selectOption(v); }, tick = async (word: string) => { await (await field(page, word)).click(); };
    const does: [string, (() => Promise<void>)[]][] = [["Shape", [() => pickIt("Shape", "card"), () => pickIt("Shape", "")]], ["Panel colour", [() => pickIt("Panel colour", "text_primary"), () => pickIt("Panel colour", "")]],
      ["a screen unticked and ticked", [() => tick("Details"), () => tick("Details")]], ["two screens in another order", [() => tick("Welcome"), () => tick("Details"), () => tick("Details"), () => tick("Welcome")]]];
    for (const [what, steps] of does) { await again(); await to("Pop-up rules");
      if (/Shape|colour/.test(what)) await logicTab(page, "Opens");
      else await page.locator("[data-l7-screens]:visible summary").click();
      let on = false; for (const s of steps) { await s(); if (s !== steps[steps.length - 1]) on = await dotIs(page, true); } if (!on) F.push({ kind: "dot on", saw: what }); if (!await dotIs(page, false)) F.push({ kind: "taken back: dot off", saw: what }); if (await asks(page)) F.push({ kind: "taken back: no question", saw: what }); }
    right(F);
  });
  it(`T117.5 row 8 ${width} Saved. goes at the next change in each panel and at the next tab`, T, async () => right(await savedGoes(await open(width), NAMES)));
  it(`T117.5 row 8 ${width} a refusal stays at the next change`, T, async () => right(await refusalStays(await open(width))));
  NAMES.forEach((a, i) => { const b = NAMES[(i + 1) % NAMES.length]!; it(`T117.5 row 6 ${width} ${a} and ${b}`, T, async () => right(await two(await open(width), a, b))); });
});

// The breaks: Flow (and Settings beside it) stand right without them; each plants one fault in the loaded page or in a reply, and the same check must see it.
const NEAR = (js: string) => `(() => { const run = () => { ${js} }; run(); setInterval(run, 15); })()`;
const ADD = (text: string) => `document.addEventListener("click", e => { if (e.target.closest("[data-t117=bar] button")?.innerText.trim() === "Save") setTimeout(() => { const p = document.createElement("p"); p.textContent = ${JSON.stringify(text)}; p.style.cssText = "position:fixed;left:20px;bottom:20px;z-index:99999;background:#fff"; document.body.append(p); }, 100); }, true)`;
// The line can have a sentence in an element of its own ("Save not confirmed. Try again."): its words are changed text by text.
const UNNAME = NEAR(`for (const e of document.querySelectorAll("body *")) if (!e.closest("button, script, style") && e.textContent.length < 300 && /save/i.test(e.textContent)) for (const n of e.childNodes) if (n.nodeType === 3 && /flow/i.test(n.data)) n.data = n.data.replace(/flow/ig, "something");`);
const NODOT = NEAR(`for (const e of document.querySelectorAll(".studio-unsaved")) e.style.visibility = "hidden";`);
const DOT = NEAR(`const n = document.querySelector("[data-t117-name]"), B = document.querySelector("[data-t117=bar]"); if (n && B) { let d = document.getElementById("t117-dot"); if (!d) { d = document.createElement("span"); d.id = "t117-dot"; } if (d.parentElement !== B) B.append(d); const r = n.getBoundingClientRect(); d.style.cssText = "position:fixed;width:8px;height:8px;background:rgb(224,138,30);left:" + (r.right + 2) + "px;top:" + (r.top + r.height / 2 - 4) + "px"; }`);
const QUIET = `addEventListener("beforeunload", e => e.stopImmediatePropagation(), true); window.confirm = () => true;`;
const ASK = `addEventListener("beforeunload", e => { e.preventDefault(); e.returnValue = "x"; })`;
const EMPTY = (label: string) => `for (const e of document.querySelectorAll('input[data-t117-field="${label}"]')) e.value = "gone"`, FLOW = "Name in reports for Details";
describe("T117.5 breaks at 1280", () => {
  const sees = (F: Found, ...kinds: string[]) => { say("break " + kinds.join(), F); for (const k of kinds) expect(F.map(f => f.kind), JSON.stringify(F)).toContain(k); };
  const js = (code: string, when: string) => async (at: string) => { if (at === when) await w.page.evaluate(code); };
  for (const [what, code, kinds] of [["the line without the name", UNNAME, ["line names it"]], ["a plain Saved.", ADD("Saved."), ["no plain Saved."]], ["another tab", ADD("Unsaved changes in another tab."), ["no other tab"]], ["no dot", NODOT, ["dot on"]],
    ["a value lost by the Save on top", `document.addEventListener("click", e => { if (e.target.closest("[data-t117=bar] button")?.innerText.trim() === "Save") setTimeout(() => { ${EMPTY(FLOW)} }, 300); }, true)`, ["value stands"]],
    ["the line stays", ADD("Flow has its own Save."), ["line gone"]], ["the dot stays", DOT, ["dot gone"]], ["always a question", ASK, ["no question once stored"]]] as const)
    it(`T117.5 break row 1: ${what}`, T, async () => sees(await walk(await open(1280), "Flow", js(code, "change")), ...kinds));
  it("T117.5 break row 1: no question", T, async () => { const page = await open(1280); await page.addInitScript({ content: QUIET }); await again(); sees(await walk(page, "Flow"), "Funnels asks"); });
  it("T117.5 break row 1: the reload shows the old value", T, async () => { const page = await open(1280); sees(await walk(page, "Flow", async at => { if (at !== "stored") return;
    await page.route("**/*", async route => { const r = route.request(); if (r.method() !== "GET" || !/\/admin\//.test(r.url())) return route.fallback(); const res = await w.kit.ask(new URL(r.url()).pathname + new URL(r.url()).search, { method: "GET", headers: r.headers() });
      const headers = Object.fromEntries(res.headers); delete headers["content-length"]; const raw = Buffer.from(await res.arrayBuffer()); return route.fulfill({ status: res.status, headers, body: /json|html/.test(headers["content-type"] ?? "") ? raw.toString("utf8").replaceAll("kept_way", "") : raw }); }); }), "stored"); });
  it("T117.5 break row 4: dot and question stay", T, async () => sees(await back(await open(1280), "Flow", async () => { await w.page.evaluate(DOT); await w.page.evaluate(ASK); }), "taken back: dot off", "taken back: no question"));
  it("T117.5 break row 5: the server stores it after all", T, async () => sees(await refused(await open(1280), "Flow", "let through"), "let through: dot stays", "let through: Funnels asks"));
  it("T117.5 break row 5: the value gone after the refusal", T, async () => sees(await refused(await open(1280), "Flow", "refused", async () => { await w.page.evaluate(EMPTY(FLOW)); }), "refused: value stands"));
  it("T117.5 break row 6: one of two isn't named", T, async () => sees(await two(await open(1280), "Flow", "Settings", js(UNNAME, "both")), "both named"));
  it("T117.5 break row 6: the stored one is named again", T, async () => sees(await two(await open(1280), "Flow", "Settings", js(ADD("Flow has unsaved changes: use its own Save."), "one")), "only the other named"));
  it("T117.5 break row 8: Saved. stays", T, async () => { const page = await open(1280); sees(await savedGoes(page, ["Flow"], async () => { await page.evaluate(`(() => { const p = document.createElement("p"); p.textContent = "Saved."; p.style.cssText = "position:fixed;left:20px;bottom:20px;z-index:99999"; document.body.append(p); })()`); }), "Saved. gone at a change", "Saved. gone at a tab"); });
  it("T117.5 break row 8: the refusal goes", T, async () => { const page = await open(1280); sees(await refusalStays(page, async () => { await page.evaluate(NEAR(`for (const e of document.querySelectorAll("body *")) if (!e.children.length && e.textContent.trim() === ${JSON.stringify(UNCONFIRMED)}) e.textContent = "";`)); }), "refusal stays"); });
  it("T117.5 break row 1: the first press on Save values doesn't store At zero", T, async () => { const page = await withTimer(1280), name = Object.keys(MORE)[0]!; sees(await walk(page, name, async at => { if (at === "change") await page.route("**/*", route => /l1\/variables/.test(route.request().url()) && route.request().method() !== "GET" ? route.fulfill({ status: 500, contentType: "application/json", body: '{"error":"not now"}' }) : route.fallback()); }), "stored"); });
  it("T117.5 break row 7: the name is refused, the line without the panel", T, async () => { const page = await open(1280); sees(await withName(page, "Flow", async () => { await page.evaluate(UNNAME); await page.route("**/*", route => route.request().method() === "PATCH" ? route.fulfill({ status: 500, contentType: "application/json", body: '{"error":"not now"}' }) : route.fallback()); }), "name stored", "name and panel: named"); });
});
