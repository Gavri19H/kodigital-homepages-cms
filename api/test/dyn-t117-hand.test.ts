// T117, last repair: seven panels of the funnel editor have a Save of their own; the Save on top, the dot and '‹ Funnels' know them all.
// Written from ORDER-TABLE.md and from the pages a person sees (two looks at 84042bd46: words, fields, buttons), without the product's code.
import { afterEach, describe, expect, it } from "vitest";
import type { Page } from "playwright";
import { bar, byEdit, field, nameIs, onTop, pick, say, settle, startWorld, type World } from "./helpers/dyn-t117-editor";

interface Panel {
  tab: string; label: string; /** Names a person can read on the panel's tab, its heading or its own button. */ named: RegExp;
  own(page: Page): ReturnType<Page["locator"]>; read(page: Page): Promise<string>; write(page: Page, v: string): Promise<void>; to: string;
}
const box = (get: (page: Page) => Promise<ReturnType<Page["locator"]>> | ReturnType<Page["locator"]>) => ({
  read: async (page: Page) => (await get(page)).inputValue(), write: async (page: Page, v: string) => { await (await get(page)).fill(v); },
});
const first = (sel: string) => (page: Page) => page.locator(sel).filter({ visible: true }).first();
const shares = (page: Page) => page.locator("input[type=number][data-alloc-input]").filter({ visible: true });
const often = (page: Page) => field(page, "How often");
const row = first('input[type=button][aria-label="Row on · Answer"], input[type=button][aria-label="Row off · Answer"]');
const PANELS: Record<string, Panel> = {
  Variables: { tab: "Logic", label: "Variables", named: /\bvariables?\b|\bsample values?\b/i, own: first("button[data-l1-save]"), ...box(first('input[aria-label="Sample value for City"]')), to: "Boston" },
  "Pop-up rules": { tab: "Logic", label: "Pop-ups", named: /\bpop-?ups?\b/i, own: first("button[data-l7-save]"), to: "another",
    read: async page => (await often(page)).inputValue(),
    write: async (page, v) => { const e = await often(page), now = await e.inputValue(), all = await e.locator("option").evaluateAll(L => L.map(o => (o as unknown as { value: string }).value)); await e.selectOption(v === "another" ? all.find(x => x !== now)! : v); } },
  Flow: { tab: "Logic", label: "Flow", named: /\bflow\b/i, own: first("button[data-l12-save]"), ...box(page => field(page, "Name in reports for Details")), to: "kept_way" },
  Connectors: { tab: "Data", label: "", named: /\bconnect(or|ion)s?\b|\bData\b/i, own: first("button[data-l11-save]"), to: "off",
    read: page => row(page).evaluate(e => (e as unknown as { value: string }).value.replace(/[^\w ]/g, "").trim()), write: async page => { await row(page).click(); } },
  "A/B shares": { tab: "Launch", label: "A/B", named: /\bA\/B\b|\ballocations?\b|\bshares\b/i, own: page => page.locator("button").filter({ hasText: /^\s*Save allocations\s*$/, visible: true }).first(), to: "70,30",
    read: page => shares(page).evaluateAll(L => L.map(e => (e as unknown as { value: string }).value).join()), write: async (page, v) => { const V = v.split(","); for (let i = 0; i < V.length; i++) await shares(page).nth(i).fill(V[i]!); } },
  Activation: { tab: "Launch", label: "Activation", named: /\bactivation\b/i, own: first("button[data-save-activation]"), ...box(first('input[aria-label="Address for East"]')), to: "kept-way" },
  Settings: { tab: "Screens", label: "Settings", named: /(?<!\bflow )\bsettings\b/i, own: first("button[data-funnel-settings-save]"), ...box(page => field(page, "Lander headline")), to: "Kept words" },
};
const NAMES = Object.keys(PANELS), SAVE = /\bsave\b/i, T = { timeout: 420_000 };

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
const to = (name: string) => pick(w.page, PANELS[name]!.tab, PANELS[name]!.label);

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
const about = (L: string[], name: string) => L.filter(t => PANELS[name]!.named.test(t) && SAVE.test(t));
/** '‹ Funnels', and staying when it asks. */
async function asks(page: Page): Promise<boolean> { w.asked.length = 0; w.stay = true; await onTop(page, "Back"); await page.waitForTimeout(1200); w.stay = false; if (!w.asked.length) await page.waitForURL(u => !/\/edit/.test(u.pathname), { timeout: 5000 }).then(() => settle(page)).catch(() => {}); return w.asked.length > 0; }
/** The panel's own Save under a person's hand. "" or why it can't be pressed. */
async function ownSave(page: Page, name: string): Promise<string> {
  const b = PANELS[name]!.own(page); if (!await b.count()) return "there is no own Save to see"; if (await b.isDisabled()) return "the own Save is grey";
  try { await b.click({ timeout: 4000 }); } catch (e) { return "the own Save can't be reached: " + String(e).replace(/\s+/g, " ").slice(0, 300); } await page.waitForTimeout(1500); await settle(page); return "";
}
type Found = { kind: string; saw: string }[];

/** One walk of a person through one panel: points 1, 2, 3 and 8. */
async function walk(page: Page, name: string, hurt: (after: "change" | "stored") => Promise<void> = async () => {}): Promise<Found> {
  const P = PANELS[name]!, F: Found = [], no = (kind: string, saw: unknown = "") => F.push({ kind, saw: typeof saw === "string" ? saw : JSON.stringify(saw) });
  await to(name); if (!await dotIs(page, false)) no("clean at first", "a dot before anything was changed");
  const was = await P.read(page); await P.write(page, P.to); const now = await P.read(page); if (now === was) throw new Error(`set-up: ${name} stays ${was}`);
  await hurt("change"); if (!await dotIs(page, true)) no("dot on");
  const said = await topSave(page); if (!about(said, name).length) no("line names it", said); if (said.includes("Saved.")) no("no plain Saved.", said); if (said.some(t => /\b(an)?other tab\b/i.test(t))) no("no other tab", said);
  await to(name); if (await P.read(page) !== now) no("value stands", await P.read(page)); if (!await dotIs(page, true)) no("dot on after the Save on top");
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
  const P = PANELS[name]!, F: Found = []; await to(name); const was = await P.read(page); await P.write(page, P.to); if (!await dotIs(page, true)) F.push({ kind: "dot on", saw: "" });
  await P.write(page, was); expect(await P.read(page), "set-up: taken back").toBe(was); await hurt();
  if (!await dotIs(page, false)) F.push({ kind: "taken back: dot off", saw: "the dot stays" }); if (await asks(page)) F.push({ kind: "taken back: no question", saw: w.asked.join() }); return F;
}
/** Point 5: the server says no, or no answer comes. */
async function refused(page: Page, name: string, how: "refused" | "lost" | "let through", hurt = async () => {}): Promise<Found> {
  const P = PANELS[name]!, F: Found = []; let met = 0; await to(name); await P.write(page, P.to); const now = await P.read(page);
  const stop = async (route: any) => { const r = route.request(); if (r.method() === "GET" || !/\/admin\//.test(r.url()) || /preview|check|validate/.test(r.url())) return route.fallback(); met++;
    return how === "refused" ? route.fulfill({ status: 500, contentType: "application/json", body: '{"error":"not now"}' }) : how === "lost" ? route.abort("connectionreset") : route.fallback(); };
  await page.route("**/*", stop); const why = await ownSave(page, name); await page.unroute("**/*", stop); if (why) return [{ kind: "own Save", saw: why }]; if (!met) F.push({ kind: "own Save", saw: "sends nothing" });
  await hurt(); if (!await dotIs(page, true)) F.push({ kind: how + ": dot stays", saw: "no dot" }); if (await P.read(page) !== now) F.push({ kind: how + ": value stands", saw: await P.read(page) });
  if (!await asks(page)) F.push({ kind: how + ": Funnels asks", saw: "" }); return F;
}
/** Point 6. */
async function two(page: Page, a: string, b: string, hurt: (after: "both" | "one") => Promise<void> = async () => {}): Promise<Found> {
  const F: Found = []; for (const n of [a, b]) { await to(n); await PANELS[n]!.write(page, PANELS[n]!.to); } await hurt("both");
  const both = await topSave(page); for (const n of [a, b]) if (!about(both, n).length) F.push({ kind: "both named", saw: `${n} isn't in ${JSON.stringify(both)}` });
  await to(a); const why = await ownSave(page, a); if (why) return [...F, { kind: "own Save", saw: why }]; if (!await dotIs(page, true)) F.push({ kind: "dot for the other", saw: "no dot" });
  await hurt("one"); await topSave(page); const all = await lines(page), still = all.filter(t => /unsaved|own save|not saved|save (it|them|there|in|under)/i.test(t));
  if (!about(all, b).length) F.push({ kind: "the other named", saw: JSON.stringify(still) }); if (about(still, a).length) F.push({ kind: "only the other named", saw: JSON.stringify(about(still, a)) }); return F;
}
/** Point 7. */
async function withName(page: Page, name: string, hurt: () => Promise<void> = async () => {}): Promise<Found> {
  const F: Found = []; await nameIs(page, "Summer"); await to(name); await PANELS[name]!.write(page, PANELS[name]!.to); await hurt(); const said = await topSave(page);
  for (let i = 0; i < 20 && w.stored() !== "Summer"; i++) await page.waitForTimeout(200); if (w.stored() !== "Summer") F.push({ kind: "name stored", saw: w.stored() });
  if (!about(said, name).length) F.push({ kind: "name and panel: named", saw: JSON.stringify(said) }); if (said.includes("Saved.")) F.push({ kind: "name and panel: no plain Saved.", saw: JSON.stringify(said) }); return F;
}

it("look 1280", T, async () => { const page = await open(1280); let seen = w.writes.length;
  const look = async (what: string) => { await settle(page); const d = await page.evaluate(`(() => { const F = [...document.querySelectorAll("input:not([type=hidden]), select, textarea")].filter(T117.seen).map(e => [e.type, e.getAttribute("aria-label") || e.labels?.[0]?.innerText || e.placeholder, e.tagName === "SELECT" ? [...e.options].map(o => o.value + "=" + o.text).join("/").slice(0, 200) + "@" + e.value : e.type === "checkbox" ? e.checked : e.value, Object.keys(e.dataset).filter(k => !/t117/.test(k)).join()].join("~")).filter(t => !/Sample value|Row on/.test(t));
    const B = [...document.querySelectorAll("button, summary")].filter(T117.seen).map(e => (e.innerText || e.ariaLabel || "").trim().replace(/\\s+/g, " ").slice(0, 40) + (e.disabled ? "(off)" : "") + "{" + Object.keys(e.dataset).filter(k => !/t117/.test(k)).join() + "}"); return { F, B: B.slice(12) }; })()`); say("look " + what, { d, w: w.writes.slice(seen).map(x => [x.method, x.path.slice(-50), x.body.slice(0, 500)]) }); seen = w.writes.length; };
  const go = async (what: string, f: () => Promise<unknown>) => { try { await f(); } catch (e) { say("look " + what + " STOPPED", String(e).slice(0, 300)); } await look(what); };
  await go("popups", () => to("Pop-up rules"));
  await go("activation", () => to("Activation")); for (const t of ["Per site", "Live funnel", "Status"]) await go("activation " + t, () => page.locator("[data-insp-tab-btn]:visible").filter({ hasText: t }).click());
  await again(); await to("Variables"); await go("timer", () => page.locator("[data-l1-new-timer]:visible").click());
  await go("timer saved", async () => { await page.locator("[data-l1-save]:visible").first().click(); await page.waitForTimeout(1500); });
  await again(); await to("Variables"); await go("timer again", async () => {});
  await go("calc", () => page.locator("[data-l1-new-calc]:visible").click()); await go("calc saved", async () => { await page.locator("[data-l1-save]:visible").first().click(); await page.waitForTimeout(1500); });
  say("look stored", await w.kit.ask("/api/admin/leadgen/dyn/l1/variables?quote_id=1", { method: "GET" }).then((r: any) => r.text())); });
