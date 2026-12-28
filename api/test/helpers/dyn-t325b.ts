// T325.2, test builder B: the steps on the funnel page. Written from the order page, the manager's decisions and what stands on the
// screen; no product code was read. Things are found by their words, inside the open place. Made-up names only.
import { appendFileSync, mkdirSync } from "node:fs";
import type { Locator, Page } from "playwright";
import { EDITOR, next, openStage, words, type Stage, type Tab } from "./t39-stage";
import { answers, settle } from "./dyn-t325-pieces-b";
import { C, planStart } from "./dyn-t129-page";

export const DIR = process.env.DESIGN_PICS ?? "/tmp/hand-pictures/design";
export function say(file: string, text: string) { mkdirSync(DIR, { recursive: true }); appendFileSync(`${DIR}/${file}`, text + "\n"); console.log(text); }
export async function picture(p: Page, name: string) { mkdirSync(DIR, { recursive: true }); await p.screenshot({ path: `${DIR}/${name}.png` }); }

export interface World { id: string; east: string; west: string; url: string; theme: string }
let made = 0;
/** One funnel with a shared first page and two funnels of its own, East and West, and one saved theme nobody uses. */
export async function world(s: Stage): Promise<World> {
  const n = ++made, name = `Cover ${n}`;
  const a = await s.section(`Welcome ${n}`, [words("Hello"), next()]), b = await s.section(`Details ${n}`, [words("More"), next(2)]);
  const q = await s.funnel(name, a, [b]);
  await s.send("PATCH", `/funnels/${q.funnel}`, { funnel_name: "East" });
  const west = await s.send("POST", `/quotes/${q.id}/funnels`, { funnel_name: "West" });
  const westId = String(west.public_id ?? west.funnel?.public_id);
  const theme = String((await s.send("POST", "/themes", { name: `Harbour ${n}`, roles: { brand_primary: "#1B3A5C", accent: "#E85D26", page_bg: "#F5F7FA", card: "#FFFFFF", text: "#1A1F36", success: "#0E7C3A", error: "#D32F2F" },
    typography: { headline_font: "Newsreader", body_font: "Inter", base_px: 16 }, controls: { field_height: "medium", button_size: "m", corners: "rounded" } })).item.id);
  return { id: q.id, east: q.funnel, west: westId, url: `${EDITOR}/admin/leadgen/quotes/${q.id}/edit?funnel=${q.funnel}`, theme };
}

/** What can be pressed or changed now, as a person reads it; one line each. */
export const inventory = (p: Page): Promise<string[]> => p.evaluate(`(() => {
  const see = e => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && e.getBoundingClientRect().width > 0;
  const t = e => (e?.innerText ?? "").replace(/\\s+/g, " ").trim().slice(0, 60), out = [];
  for (const e of document.querySelectorAll("button, a, summary, input, select, textarea, [role=tab], [role=status], [role=alert], h1, h2, h3")) {
    if (!see(e)) continue;
    const r = e.getBoundingClientRect(), c = e.closest("[data-insp-control]"), label = e.getAttribute("aria-label") || t(e.labels?.[0]) || e.title || "";
    const more = e.tagName === "SELECT" ? " {" + [...e.options].slice(0, 6).map(o => o.text + (o.selected ? "*" : "")).join("|") + "}" : e.tagName === "INPUT" ? " <" + e.type + "=" + e.value + ">" : "";
    out.push(e.tagName.toLowerCase() + (e.id ? "#" + e.id : "") + " '" + (e.tagName === "SELECT" ? "" : t(e)) + "' [" + label + "]" + more + (c ? " @" + c.getAttribute("data-insp-control") : "") + (e.disabled ? " off" : "") + " y" + Math.round(r.top));
  }
  return out; })()`);

/** The open place of a tab row: presses the tab over it, then the one named below it. */
export async function goTo(p: Page, over: string, under?: string) {
  for (const name of under ? [over, under] : [over]) {
    const tab = p.locator("button, a, [role=tab]").filter({ visible: true, hasText: new RegExp(`^\\s*${name}\\s*$`) });
    await tab.first().click(); await settle(p); await p.waitForTimeout(250);
  }
}
export type { Locator, Stage, Tab };
export { openStage };

// ---- the steps ----
export const isWrite = (m: string, path: string) => m !== "GET" && !/preview|\/plan\b|check|compare|double-count/.test(path);
/** Save on top: the one drawn highest. */
export const topSave = (p: Page) => p.getByRole("button", { name: "Save", exact: true }).filter({ visible: true }).first();
export const press = (p: Page | Locator, name: string) => p.getByRole("button", { name, exact: true }).filter({ visible: true });
/** A list by the word in front of it. */
export const list = (p: Page, name: string): Locator => p.locator("label").filter({ visible: true, hasText: new RegExp(`^\\s*${name}`) }).locator("select")
  .or(p.locator(`select[aria-label="${name}"]`)).filter({ visible: true }).first();
export const chosen = (l: Locator): Promise<string> => l.evaluate((e: any) => e.selectedOptions[0]?.text.trim() ?? "");
/** Unsaved, as a person sees it: the orange dot or the word. */
export const unsaved = (p: Page): Promise<boolean> => p.evaluate(`[...document.querySelectorAll(".studio-unsaved, [role=status], [role=alert]")].some(e => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
  && e.getBoundingClientRect().width > 0 && (e.matches(".studio-unsaved") || /unsaved/i.test(e.innerText)))`);
/** The piece answers(), with its list kept on the page: the piece notes a status at the LAST request sent, so a write that another one
 *  overtook keeps status 0 in p.sent although it was answered (run j1, 3a at 390). calm() therefore reads this list too. */
export async function hear(s: Stage, p: Tab, mine: Parameters<typeof answers>[2], refusal?: () => Response) {
  const a = await answers(s, p, mine, refusal); (p as any).heard = a.asked; return a; }
/** Waits until no write is under way and none has come for `quiet` ms. */
export async function calm(p: Tab, quiet = 900) {
  const heard = (): { path: string; body: string; status: number }[] => (p as any).heard ?? [];
  const ended = (w: { path: string; body: string; status: number }) => { if (w.status) return true; const same = (x: { path: string; body: string }) => x.path.split("?")[0] === w.path.split("?")[0] && x.body === w.body;
    return heard().filter(x => x.status && same(x)).length >= p.sent.filter(same).length; };
  let n = -1, since = Date.now();
  for (const end = Date.now() + 20_000; Date.now() < end; await p.waitForTimeout(60)) {
    const now = p.sent.length * 1000 + p.sent.filter(ended).length;
    if (now !== n) { n = now; since = Date.now(); } else if (Date.now() - since > quiet && p.sent.every(ended)) return;
  }
  throw new Error("the page's writes never ended: " + JSON.stringify(p.sent.filter(w => !ended(w)).map(w => [w.method, w.path, w.status])));
}
/** Every sentence about saving that stands on the page now, with its height on the screen. */
export const lines = (p: Page): Promise<string[]> => p.evaluate(`(() => { const out = [], w = document.createTreeWalker(document.body, 4);
  for (let n; (n = w.nextNode());) { const e = n.parentElement, t = n.data.replace(/\\s+/g, " ").trim();
    if (!t || e.closest("button, a, option, script, style") || !/\\bsaved\\b|not confirmed|unsaved|own Save|100 ?%|another window|not saved|enter a number|x{20}/i.test(t)) continue;
    if (!e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue; const r = e.getBoundingClientRect(); if (r.width > 1) out.push(t + " @y" + Math.round(r.top)); }
  return out; })()`);
/** Collects what is wrong and goes on, so that one row says all it has found. */
export function row(name: string, width: number) {
  const bad: string[] = [], changed: string[] = [];
  return { bad,
    /** A step corrected after run j2: named in the end row (the assertions are those of run j2). */
    corrected(what: string) { changed.push(what); },
    is(what: string, got: unknown, want: unknown) { if (JSON.stringify(got) !== JSON.stringify(want)) bad.push(`${what}: wanted ${JSON.stringify(want)}, saw ${JSON.stringify(got)}`); },
    async step(what: string, body: () => Promise<unknown>) { try { await body(); } catch (e) { bad.push(`STEP ${what}: ${String(e).replace(/\s+/g, " ").slice(0, 420)}`); } },
    end(sent?: Tab) { say(`rows-${width}.txt`, `${name} | ${bad.length ? "RED " + bad.join(" || ") : "green"}${changed.length ? " | corrected step: " + changed.join("; ") : ""}${sent ? " | sent " + sent.sent.map(w => `${w.method} ${w.path} ${w.status}`).join(", ") : ""}`); return bad; } };
}
/** A planted fault: what `check` says after `change` that it didn't say before; taken out again. Goes into BROKEN.md. */
export async function planted(after: string, width: number, check: () => Promise<string[]>, change: () => Promise<unknown>, undo: () => Promise<unknown>): Promise<string> {
  const before = await check(); await change(); const heard = (await check()).filter(x => !before.includes(x)); await undo();
  say("BROKEN.md", `${after} | PLANTED ${width} | ${heard.length ? "red: " + heard[0]!.slice(0, 200) : "NOT HEARD"}`);
  return heard.length ? "" : `the planted fault of ${after} was not heard`;
}
/** Opens one part of Look, Templates, Settings. */
export async function settingsPart(p: Page, name: string) { await goTo(p, "Look", "Templates"); await press(p, "Settings").last().click(); await settle(p); await press(p, name).first().click(); await settle(p); await p.waitForTimeout(300); }
/** The Save of the open place: 'Save settings' where it stands, else Save on top. */
export const ownSave = async (p: Page) => { const own = p.getByRole("button", { name: "Save settings" }).filter({ visible: true }); return await own.count() ? own.first() : topSave(p); };
/** Changes the first setting of the open part, `turn` picks the value; its name, or "" when the part has none. */
export async function changeOne(p: Page, turn: number): Promise<string> {
  const all = p.locator("[data-insp-control] select, [data-insp-control] input[type=text], [data-insp-control] input[type=number]").filter({ visible: true });
  for (let i = 0, n = await all.count(); i < n; i++) {
    const e = all.nth(i); if (!await e.isEnabled()) continue;
    const name = await e.evaluate((x: any) => (x.getAttribute("aria-label") || x.labels?.[0]?.innerText || x.name || "a setting").trim().slice(0, 40)), kind = await e.evaluate((x: any) => x.tagName + ":" + x.type + ":" + x.options?.length);
    if (kind.startsWith("SELECT")) { if (Number(kind.split(":")[2]) < 3) continue; await e.selectOption({ index: turn % 2 ? 1 : 2 }); }
    else if (/colour/i.test(name)) { await e.fill(turn % 2 ? "#112233" : "#223344"); await e.press("Tab"); } else if (kind.includes("number")) { await e.fill(String(10 + turn)); await e.press("Tab"); } else continue;
    await p.waitForTimeout(450); return name; }
  return "";
}
/** Every value of a request's body by its path. */
export function leaves(body: string): Record<string, string> { const out: Record<string, string> = {};
  const walk = (v: any, at: string) => { if (v && typeof v === "object") for (const k of Object.keys(v)) walk(v[k], at + "/" + k); else out[at] = JSON.stringify(v); }; walk(JSON.parse(body || "{}"), ""); return out; }

// ---- steps of the second hand-over (test builder B2) ----
/** A funnel's whole row in the store. */
export const stored = (s: Stage, funnel: string): Record<string, unknown> => s.db.prepare("SELECT * FROM leadgen_funnels WHERE public_id = ?").get(funnel) as Record<string, unknown>;
/** The funnel list of Look, Themes: a button that opens it, its choices under it. */
export const themesPicker = (p: Page) => p.locator("summary").filter({ visible: true, hasText: /^\s*(East|West)\s*$/ }).first();
export async function pickInThemes(p: Page, name: string) {
  const choice = p.locator("button, [role=option]").filter({ visible: true, hasText: new RegExp(`^\\s*${name}\\s*$`) }).first();
  if (!await choice.count()) { await themesPicker(p).click(); await choice.waitFor({ timeout: 3000 }); }
  await choice.click();
}
export const templatesPicker = (p: Page) => p.getByRole("combobox").filter({ visible: true, has: p.locator("option", { hasText: "West" }) }).first();
export const question = (p: Page) => p.getByText("Leave without saving?", { exact: true }).filter({ visible: true });
/** A new connection under Data, Funnel connections; it stands in the page alone. */
export async function addConnection(p: Page, name: string) {
  await goTo(p, "Data"); await press(p, "Funnel connections").first().click(); await press(p, "+ Connection").click(); await press(p, "Google Ads").click();
  await p.locator("input[name=name]").filter({ visible: true }).fill(name); await p.locator("input[name=tag_id]").filter({ visible: true }).fill("AW-" + [...name].reduce((n, c) => n * 7 + c.charCodeAt(0), 1) % 900000);
  await press(p, "Done").click(); await p.waitForTimeout(500);
}
/** One connection already stored, so that the plan has a cell to change (the picture test's step, before the page opens). */
export function plantPine(s: Stage, quote: string) {
  const { id } = s.db.prepare("SELECT id FROM leadgen_quotes WHERE public_id = ?").get(quote) as { id: number };
  s.db.prepare("DELETE FROM leadgen_dyn_quote_settings WHERE quote_id = ? AND area = 'connectors'").run(id);
  s.db.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (?, 'connectors', ?)").run(id, JSON.stringify({ v: 1, connectors: [C.Pine], plan: [], secret_answers: [] }));
}
/** The cell of Funnel started and Pine gets the event Start, by the picture test's proven step; it stands in the page alone. */
export async function changeCell(p: Page) {
  await goTo(p, "Data"); await press(p, "Event plan").first().click(); await p.waitForTimeout(500); await planStart(p); await p.waitForTimeout(500);
}
/** The line that names what is still open (decision 21), and all words of the page in one row, however the line is built. */
export const openLine = (p: Page) => p.getByText(/own Save|Unsaved changes in|Unsaved: /).filter({ visible: true }).last();
export const wordsOf = async (p: Page) => (await p.locator("body").innerText()).replace(/\s+/g, " ");
export const ONE = (place: string) => `Unsaved changes in ${place}. They have a Save of their own.`;

// ---- steps corrected after run j2 (test builder B3) ----
/** A saved theme's own fonts can't go into a funnel's copy: the page asks first. Waits up to `ms` for the question and presses Continue. */
export async function continueCopy(p: Page, ms: number): Promise<boolean> {
  const go = p.locator("dialog, [role=dialog]").filter({ visible: true, hasText: /Create a copy of this theme/ }).getByRole("button", { name: "Continue", exact: true }).first();
  for (const end = Date.now() + ms; ; await p.waitForTimeout(100)) { if (await go.isVisible()) { await go.click(); return true; } if (Date.now() >= end) return false; }
}
/** Holds the tab's own storing of a theme before it reaches the store, until go(); `log` has what happened in its order. */
export async function holdTheme(p: Page) {
  const t0 = Date.now(), it = { go: () => {}, log: [] as string[], mark(what: string) { it.log.push(`${what} ${Date.now() - t0} ms`); } };
  const gate = new Promise<void>(done => { it.go = done; });
  await p.route(/\/funnels\/[^/]+\/theme(\?|$)/, async route => { if (route.request().method() === "PUT") { it.mark("PUT theme"); await gate; } await route.fallback(); });
  return it;
}
