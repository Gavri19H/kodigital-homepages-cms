// T181: an answer that sets something is removed. All words and finders of the two test files, by what a person sees, and the fresh
// place with the four answers of every trial (adapted from T03 K2). Written from the page of the task (tasks/T181-tester.md) alone.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Locator, Page } from "playwright";
import { EDITOR, openStage, type Obj, type Stage, type Tab } from "./t39-stage";
import { pick } from "./t41-stage";
import { waitForSectionSaved } from "./dyn-look-section-save";
import { picture } from "./cms-design";

process.env.DESIGN_PICS ??= process.env.HAND_PICTURES; // before cms-design writes its first picture
export type { Stage, Tab, Obj, Page, Locator };

/* ---------- the place: a question with four answers, the first three each to a screen of its own ---------- */

export type Answer = { label: string; value: string; id: string; to: string | null };
export type Sets = Record<string, { var: string; value: string }[]>;
export interface Place { id: string; funnel: string; section: string; next: string; answers: Answer[]; sets: Sets }
export const VARS: Record<string, string> = { "Price country": "ready:price_country", Country: "ready:visitor_country", Currency: "ready:price_currency", Plan: "ready:price_plan", Label: "ready:answer_label" };
export const set = (name: string, value: string) => ({ var: VARS[name]!, value });
export const SETS: Sets = { val_red: [set("Price country", "GB")], val_green: [set("Price country", "DE"), set("Label", "Leaf")], val_grey: [set("Currency", "EUR")] };
const HEADS = ["Next screen", "Alpha screen", "Beta screen", "Gamma screen"];
const plain = (n: string): Obj[] => [{ type: "TextBlock", question_id: "x", props: { role: "body", text: `Text of ${n}` } }, { type: "ContinueButton", question_id: "y", props: { label: "Continue" } }];
const question = (answers: Answer[], sets: Sets): Obj[] => [
  { type: "ButtonAnswerGroup", question_id: "q_one", question_key: "one", internal_field: "one", answer_type: "enum", required: true,
    props: { label: "Which one suits you", auto_advance: false, ...((d => Object.keys(d).length ? { dyn: d } : {})({
      ...(answers.some(a => a.to) ? { after_answer: { then: "go_to", go_to: Object.fromEntries(answers.filter(a => a.to).map(a => [a.value, a.to])) } } : {}),
      ...(Object.keys(sets).length ? { answer_sets: sets } : {}) })) },
    choices: answers.map(({ label, value, id }) => ({ label, value, analytics_id: id })) },
  { type: "ContinueButton", question_id: "b", props: { label: "Continue" } }];

export const stageAt = (width: number) => openStage({ runtimeAssets: true, seedOffers: false, usVisitor: true, ordinaryBrowser: true, hasTouch: width === 390 });
let made = 0;
export async function place(s: Stage, sets: Sets = SETS, { screens = true, values }: { screens?: boolean; values?: string[] } = {}): Promise<Place> {
  const q = await s.quote(`Four ${++made}`, [{ headline: "Start", parts: plain("Start") }, ...HEADS.map(h => ({ headline: h, parts: plain(h) }))]);
  const [section, next, a, b, g] = q.sections as [string, string, string, string, string];
  const answers: Answer[] = [{ label: "Red one", value: "val_red", id: "id_red", to: a }, { label: "Green one", value: "val_green", id: "id_green", to: b },
    { label: "Blue one", value: "val_blue", id: "id_blue", to: g }, { label: "Grey one", value: "val_grey", id: "id_grey", to: null }];
  for (const [i, x] of answers.entries()) { if (values) x.value = values[i]!; if (!screens) x.to = null; }
  const content = JSON.stringify({ components: question(answers, sets) });
  if (new Set(answers.map(x => x.value)).size === 4) await s.send("PATCH", `/sections/${section}`, { content_json: content });
  else s.database.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?").run(content, section); // two with one saved value: put into the store itself
  return { id: q.id, funnel: q.funnel, section, next, answers, sets };
}
/** The stored section: every part, the question first. */
export const stored = (s: Stage, at: Place): Obj[] => s.stored(at.section);

/* ---------- finders ---------- */

export const visible = (area: Page | Locator, css: string) => area.locator(css).filter({ visible: true });
export const standing = async (p: Page) => (await p.locator("body").innerText()).replace(/\s*\n\s*/g, " | ").slice(0, 1500);
export async function there(what: string, item: Locator, timeout = 6000): Promise<Locator> {
  try { await item.first().waitFor({ timeout }); }
  catch { throw new Error(`${what} doesn't stand there. The page reads: ${await standing(item.page())}`); }
  return item.first();
}
export const frame = (p: Page) => p.evaluate("document.fonts.ready.then(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(1)))))");
export function keep(name: string, text: string) {
  const dir = process.env.DESIGN_PICS;
  if (dir) { mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, name), text); }
}
/** The picture; a screen without Inter is pictured all the same and the reason is given back. */
export async function shoot(p: Page, name: string): Promise<string | null> {
  try { await picture(p, name); return null; }
  catch (error) {
    const dir = process.env.DESIGN_PICS;
    if (dir) { mkdirSync(dir, { recursive: true }); await p.screenshot({ path: join(dir, `${name}-${p.viewportSize()!.width}.png`) }); }
    return (error as Error).message;
  }
}

export const PANEL = "[data-insp-entry=part-choice]", TABLE = "[data-insp-entry=part-answers-table]";
/** A finger at 390, a mouse at 1280. */
export const press = (p: Page, item: Locator) => p.viewportSize()!.width === 390 ? item.tap() : item.click();
async function poll<T>(p: Page, look: () => Promise<T>, right: (t: T) => boolean, ms = 6000): Promise<T> {
  for (const end = Date.now() + ms; ;) { const t = await look(); if (right(t) || Date.now() > end) return t; await p.waitForTimeout(100); }
}
async function settle(p: Page) {
  await pick(p, "q_one");
  await there("The label of the first answer", visible(p, `${PANEL} [data-choice-field=label]`));
  await there("Green one's neighbours in the phone", choices(p));
  await frame(p);
}
export async function openAt(s: Stage, at: Place, width: number): Promise<Tab> {
  const p = await s.open(width, width === 390 ? 844 : 900) as Tab;
  await p.goto(`${EDITOR}/admin/leadgen/sections/${at.section}/edit?quote_id=${at.id}&funnel=${at.funnel}`);
  await settle(p);
  return p;
}
export async function reload(p: Page) { await p.reload(); await settle(p); }

/* ---------- the panel ---------- */

const summary = (p: Page, root: string, name: string) => visible(p, `${root} summary`).filter({ hasText: new RegExp(`^\\s*${name}\\s*$`) });
export const isOpen = (s: Locator) => s.evaluate((e: any) => !!e.parentElement.open);
/** A fold of the part itself: the last one of this name (every answer has a More of its own above it). */
export const foldOf = (p: Page, name: string) => summary(p, PANEL, name).last();
export async function openFold(p: Page, name: "More" | "After"): Promise<Locator> {
  const s = await there(`The fold ${name}`, foldOf(p, name));
  if (!await isOpen(s)) await press(p, s);
  if (name === "More") await there("The boxes of When picked, set", visible(p, `${PANEL} fieldset legend`));
  else await there("Goes to under After", visible(p, `${PANEL} select[aria-label^="Goes to, "]`));
  await frame(p);
  return s;
}
const labelsIn = (p: Page, root: string) => visible(p, `${root} [data-choice-field=label]`).evaluateAll((l: any[]) => l.map(e => String(e.value)));
/** Remove under the answer's own More, in the panel or in the full table. `nth`: which one of the answers of this name. */
export async function removeUnderMore(p: Page, label: string, root = PANEL) {
  const was = await labelsIn(p, root), i = was.indexOf(label);
  if (i < 0) throw new Error(`No answer ${label} in the panel, only ${JSON.stringify(was)}`);
  const row = visible(p, `${root} [data-choice-row]`).nth(i), more = row.locator("summary").filter({ hasText: /^\s*More\s*$/, visible: true }).first();
  if (!await isOpen(await there(`More of ${label}`, more))) await press(p, more);
  await press(p, await there(`Remove of ${label}`, row.locator("button").filter({ hasText: /^\s*Remove\s*$/, visible: true })));
  const now = await poll(p, () => labelsIn(p, root), l => l.length === was.length - 1);
  if (now.length !== was.length - 1 || now.includes(label)) throw new Error(`After Remove of ${label} the panel shows ${JSON.stringify(now)}`);
}
export async function openTable(p: Page) {
  await press(p, await there("Full answers table", visible(p, `${PANEL} button, ${PANEL} a`).filter({ hasText: /^\s*Full answers table/ })));
  await there("The full answers table", visible(p, `${TABLE} [data-choice-field=label]`));
}
/** One box of ‘When picked, set’, by the answer's name over it and its own name. */
export const setBox = (p: Page, answer: string, name: string) => visible(p, `${PANEL} fieldset`).filter({ has: p.locator("legend").filter({ hasText: new RegExp(`^\\s*"${answer}"\\s*$`) }) })
  .locator("label").filter({ hasText: new RegExp(`^\\s*${name}\\s*$`) }).locator("input");
export async function typeOver(p: Page, box: Locator, words: string) {
  await press(p, box); await p.keyboard.press("ControlOrMeta+a"); await p.keyboard.press("Backspace"); await p.keyboard.type(words, { delay: 5 });
}
export const labelBox = async (p: Page, label: string) => visible(p, `${PANEL} [data-choice-field=label]`).nth((await labelsIn(p, PANEL)).indexOf(label));
export async function typeSavedValue(p: Page, label: string, value: string) {
  const row = visible(p, `${PANEL} [data-choice-row]`).nth((await labelsIn(p, PANEL)).indexOf(label));
  await press(p, row.locator("summary").filter({ hasText: /^\s*More\s*$/, visible: true }).first());
  await typeOver(p, await there(`Saved value of ${label}`, row.locator("[data-choice-field=value]").filter({ visible: true })), value);
  await p.keyboard.press("Tab");
}
export const NAMES = ["Price country", "Country", "Currency", "Plan", "Label"];
export type Group = [answer: string, sets: string[], odd?: string[]];
/** ‘When picked, set’ as a person reads it: one group per answer, only the boxes with something in them. */
export const groups = (p: Page): Promise<Group[]> => visible(p, `${PANEL} fieldset`).evaluateAll((l: any[], names: string[]) => l.filter(f => /^\s*".*"\s*$/.test(f.querySelector("legend")?.textContent ?? "")).map(f => {
  const boxes = [...f.querySelectorAll("label")].filter((e: any) => e.checkVisibility()).map((e: any) => [e.textContent.trim(), e.querySelector("input")?.value ?? "no box"]);
  const own = boxes.map(b => b[0]), out: any = [f.querySelector("legend").textContent.trim().slice(1, -1), boxes.filter(b => b[1]).map(b => b.join(" "))];
  if (JSON.stringify(own) !== JSON.stringify(names)) out.push(own);
  return out;
}), NAMES);
export interface Shown { answers: unknown[]; groups: Group[] }
/** Everything the panel shows of the answers: each one's label, saved value, Analytics ID and screen, and the groups. */
export async function shown(p: Page): Promise<Shown> {
  const rows = visible(p, `${PANEL} [data-choice-row]`), n = await rows.count(), answers: unknown[][] = [];
  for (let i = 0; i < n; i++) {
    const more = rows.nth(i).locator("summary").filter({ hasText: /^\s*More\s*$/, visible: true }).first();
    if (!await isOpen(more)) await press(p, more);
    const read = async (f: string) => (await there(`${f} of answer ${i + 1}`, rows.nth(i).locator(`[data-choice-field=${f}]`).filter({ visible: true }))).inputValue();
    answers.push([await read("label"), await read("value"), await read("analytics_id")]);
  }
  await openFold(p, "After");
  for (const a of answers) a.push(await (await there(`Goes to of ${a[0]}`, visible(p, `${PANEL} select[aria-label="Goes to, ${a[0]}"]`))).inputValue() || null);
  await openFold(p, "More");
  return { answers, groups: await groups(p) };
}

/** One group more, put there by the test. */
export const plantGroup = (p: Page) => visible(p, `${PANEL} fieldset`).filter({ has: p.locator("legend").filter({ hasText: /^\s*".*"\s*$/ }) }).first().evaluate((f: any) => { f.after(f.cloneNode(true)); });

/* ---------- the canvas ---------- */

const phone = (p: Page) => p.frameLocator("#lg-studio-canvas-frame");
export const choices = (p: Page) => phone(p).locator("[data-lg-choice]").filter({ visible: true });
export const drawn = (p: Page) => choices(p).allInnerTexts().then(l => l.map(t => t.trim()));
const gone = async (p: Page, label: string) => { const now = await poll(p, () => drawn(p), l => l.length > 0 && !l.includes(label)); if (now.includes(label) || !now.length) throw new Error(`After deleting ${label} the phone shows ${JSON.stringify(now)}`); };
export const tool = (p: Page, name: string) => visible(p, "[data-studio-selection-toolbar] button").filter({ hasText: new RegExp(`^\\s*${name}\\s*$`) });
export async function pickOnCanvas(p: Page, label: string) {
  const one = await there(`${label} in the phone`, choices(p).filter({ hasText: new RegExp(`^\\s*${label}\\s*$`) }));
  // The phone is drawn anew after something was typed: a press that falls into it is lost, a person presses again.
  for (let n = 1; n <= 3; n++) {
    await one.scrollIntoViewIfNeeded(); await press(p, one);
    if (await tool(p, "Delete").first().waitFor({ timeout: 2000 }).then(() => true, () => false)) { if (n > 1) console.log(`NOTE: ${label} was picked by press ${n} at ${p.viewportSize()!.width}`); return; }
  }
  await there(`Delete in the tool row of ${label}`, tool(p, "Delete"), 500);
}
export async function deleteOnCanvas(p: Page, label: string, how: "key" | "tool") {
  await pickOnCanvas(p, label);
  if (how === "key") await p.keyboard.press("Delete"); else await press(p, tool(p, "Delete").first());
  await gone(p, label);
}
/** The line that names what was deleted. */
export const line = (p: Page, label: string) => visible(p, "[role=status]").filter({ hasText: new RegExp(`^\\s*${label} deleted\\b`) }).filter({ has: p.getByRole("button", { name: "Undo", exact: true }) });
export async function undo(p: Page, label: string) {
  const l = await there(`The line ‘${label} deleted’ with Undo`, line(p, label));
  await press(p, l.getByRole("button", { name: "Undo", exact: true }));
  const now = await poll(p, () => drawn(p), t => t.includes(label));
  if (!now.includes(label)) throw new Error(`After Undo the phone shows ${JSON.stringify(now)}`);
}

/* ---------- Save, and what stands on the page after it ---------- */

/** What still says that something is wrong or unsaved. Nothing = []. */
export const trouble = (p: Page): Promise<string[]> => p.evaluate(() => {
  const w = globalThis as any, out: string[] = [], seen = (e: any) => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && e.getBoundingClientRect().width > 1;
  let checks = 0;
  for (const e of w.document.querySelectorAll("body *")) {
    if (/^(SCRIPT|STYLE|OPTION|TEMPLATE)$/.test(e.tagName) || !seen(e)) continue;
    const own = [...e.childNodes].filter((n: any) => n.nodeType === 3).map((n: any) => n.data).join(" ").replace(/\s+/g, " ").trim();
    if (e.tagName === "BUTTON" && /^Checks\b/.test(own)) { checks++; if (/\d/.test(own)) out.push(`Checks says ${own}`); }
    if (e.matches("[data-studio-dirty-indicator]")) out.push("the dot of unsaved changes");
    if (!own) continue;
    if (/Check this part|Check the marked|Not saved|not confirmed/i.test(own)) out.push(`‘${own}’`);
    else if (w.getComputedStyle(e).color === "rgb(192, 57, 43)" && !e.closest("button, a, summary")) out.push(`red line ‘${own}’`);
    else if (e.closest("[role=alert]")) out.push(`alert ‘${own}’`);
  }
  if (checks !== 1) out.push(`${checks} buttons Checks`);
  return [...new Set(out)];
});
/** Waits until nothing is wrong; what is still wrong after that is given back. */
export const quiet = (p: Page) => poll(p, () => trouble(p), t => !t.length, 5000);
/** One press on Save. The answers are read here, at the server's side: a page that loads again loses them. */
export async function save(s: Stage, p: Page, at: Place): Promise<{ replies: string[]; ok: boolean; saved: boolean }> {
  const replies: string[] = []; let ok = false;
  s.hook.beforeReply = async (w, res) => {
    if (w.method !== "PATCH" || !w.path.split("?")[0]!.endsWith(`/sections/${at.section}`)) return;
    ok = res.ok; replies.push(res.ok ? String(res.status) : `${res.status} ${(await res.text()).slice(0, 400)}`);
  };
  const saved = waitForSectionSaved(p, 10_000).then(() => true, () => false);
  await press(p, await there("Save", visible(p, "#lg-section-save")));
  await poll(p, async () => replies.length, n => n > 0, 8000);
  const said = ok && await saved;
  if (ok) await frame(p); else await p.waitForTimeout(500);
  delete s.hook.beforeReply;
  return { replies, ok, saved: said };
}

/* ---------- what must stand there ---------- */

/** Letter for letter, only the order of the keys of an object doesn't count. */
export const same = (v: unknown): string => JSON.stringify(v, (_k, x) => x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map(k => [k, x[k]])) : x);
/** The stored section before, without these answers (by place), and with nothing left behind of a saved value that no answer has any more. */
export function without(before: Obj[], places: number[]): Obj[] {
  const parts = structuredClone(before), q = parts[0]!, dyn = q.props.dyn;
  q.choices = q.choices.filter((_: unknown, i: number) => !places.includes(i));
  const left = new Set(q.choices.map((c: Obj) => c.value));
  if (dyn) {
    const go = dyn.after_answer?.go_to;
    for (const map of [go, dyn.answer_sets]) for (const k of Object.keys(map ?? {})) if (!left.has(k)) delete map[k];
    if (dyn.answer_sets && !Object.keys(dyn.answer_sets).length) delete dyn.answer_sets;
    if (!Object.keys(dyn).length) delete q.props.dyn;
  }
  return parts;
}
/** What the panel has to show for a stored section. */
export function panelOf(parts: Obj[]): Shown {
  const q = parts[0]!, dyn = q.props.dyn ?? {}, own = (map: Obj | undefined, k: string) => map && Object.hasOwn(map, k) ? map[k] : null;
  return { answers: q.choices.map((c: Obj) => [c.label, c.value, c.analytics_id, own(dyn.after_answer?.go_to, c.value)]),
    groups: q.choices.map((c: Obj) => { const sets = own(dyn.answer_sets, c.value) ?? []; return [c.label, NAMES.flatMap(n => sets.filter((x: Obj) => x.var === VARS[n]).map((x: Obj) => `${n} ${x.value}`))]; }) };
}

/* ---------- places on the screen, for the design checks of our own ---------- */

/** Names a part of the page for the measuring. */
export const mark = async (item: Locator, name: string) => { await item.evaluate((e: any, n: string) => { e.ownerDocument.querySelectorAll(`[data-t181="${n}"]`).forEach((x: any) => x.removeAttribute("data-t181")); e.setAttribute("data-t181", n); }, name); return `[data-t181="${name}"]`; };
/** Brings a thing to the top of what is seen, as a person scrolls to it. */
export const toTop = async (p: Page, item: Locator) => { await item.evaluate((e: any) => e.scrollIntoView({ block: "start" })); await frame(p); };
export interface Rect { left: number; top: number; right: number; bottom: number }
export const rect = async (item: Locator): Promise<Rect> => item.evaluate((e: any) => { const r = e.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }; });
/** What is seen of a thing: its box, cut by every box around it that clips (the phone's document is higher than the phone). */
const cutRect = (item: Locator): Promise<Rect> => item.evaluate((e: any) => { const b = e.getBoundingClientRect(), r = { left: b.left, top: b.top, right: b.right, bottom: b.bottom };
  for (let up = e.parentElement; up && up !== e.ownerDocument.body; up = up.parentElement) if (/hidden|clip|auto|scroll/.test((globalThis as any).getComputedStyle(up).overflowY)) { const c = up.getBoundingClientRect(); r.top = Math.max(r.top, c.top); r.bottom = Math.min(r.bottom, c.bottom); r.left = Math.max(r.left, c.left); r.right = Math.min(r.right, c.right); }
  return r; });
/** The whole side panel: the first box around the part's settings that is wider than they are, edge to edge. */
export async function wholePanel(p: Page, root: string): Promise<string> {
  await visible(p, root).first().evaluate((e: any) => { const w = e.getBoundingClientRect().width; let up = e; while (up.parentElement && up.getBoundingClientRect().width < w + 4) up = up.parentElement;
    e.ownerDocument.querySelectorAll('[data-t181="panel"]').forEach((x: any) => x.removeAttribute("data-t181")); up.setAttribute("data-t181", "panel"); });
  return '[data-t181="panel"]';
}
/** Layout: list, phone and settings from left to right, on a phone one under the other; the six things on top; the canvas on Phone. */
export async function layout(p: Page): Promise<string[]> {
  const says: string[] = [], [list, middle, panel] = [await rect(visible(p, ".studio-rail-tabs").first()), await cutRect(visible(p, "#lg-studio-canvas-frame").first()), await rect(visible(p, "[data-insp-entry]").first())];
  const right = p.viewportSize()!.width === 390 ? list.bottom <= middle.top + 1 && middle.bottom <= panel.top + 1 : list.right <= middle.left + 1 && middle.right <= panel.left + 1;
  if (!right) says.push(`list, phone and settings stand at ${JSON.stringify([list, middle, panel].map(r => [r.left, r.top, r.right, r.bottom].map(Math.round)))}`);
  const top = await visible(p, ".studio-topbar :is(a, button, input, span)").evaluateAll((l: any[]) => l.map(e => [e.id === "lg-section-name" ? "NAME" : "", e.hasAttribute("data-studio-status") ? "STATUS" : "", e.innerText, e.getAttribute("aria-label")].filter(Boolean).join(" ").replace(/\s+/g, " ")));
  for (const [what, t] of [["Back", /‹/], ["the name", /^NAME/], ["the status", /^STATUS/], ["Checks", /^Checks/], ["Preview", /▶/], ["Save", /^Save$/]] as const) if (!top.some(x => t.test(x))) says.push(`${what} doesn't stand on top: ${JSON.stringify(top)}`);
  const on = await visible(p, '[data-canvas-switch="mobile"], [data-canvas-viewport="mobile"], button').filter({ hasText: /^\s*Phone\s*$/ }).first().evaluate((e: any) => (globalThis as any).getComputedStyle(e).backgroundColor);
  if (on !== "rgb(27, 58, 92)") says.push(`Phone isn't the picked one, its ground is ${on}`);
  return says;
}
/** Canvas: the name of what is picked covers no words and no control; with nothing pointed at and nothing picked no name shows. */
export const nameTags = (p: Page): Promise<{ name: string; covers: string[] }[]> => phone(p).locator("body").evaluate((body: any) => {
  const d = body.ownerDocument, w = d.defaultView, seen = (e: any) => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && e.getBoundingClientRect().width > 1;
  const said = (e: any) => String(w.getComputedStyle(e, "::after").content).replace(/^(none|normal)$/, "").replace(/^attr\(.*\)$/, e.getAttribute("aria-label") ?? "").replace(/^"|"$/g, "") || e.textContent.trim();
  const tags = [...d.querySelectorAll("[data-selection-chrome], [data-part-tag], [data-part-name], [data-t181-tag]")].filter((e: any) => seen(e) && said(e) && !e.querySelector("[data-selection-chrome]"));
  const words: any[] = [], walk = d.createTreeWalker(body, 4);
  while (walk.nextNode()) { const n = walk.currentNode, e = n.parentElement; if (!n.data.trim() || !seen(e) || e.closest("style, script, [data-selection-chrome], [data-t181-tag]")) continue; const r = d.createRange(); r.selectNodeContents(n); words.push([n.data.trim(), r.getBoundingClientRect()]); }
  for (const e of d.querySelectorAll("button, input, select, textarea")) if (seen(e) && !e.closest("[data-selection-chrome]")) words.push([`the control ${e.textContent.trim()}`, e.getBoundingClientRect()]);
  return tags.map((t: any) => { const a = t.getBoundingClientRect(); return { name: said(t), covers: words.filter(([, b]) => Math.min(a.right, b.right) - Math.max(a.left, b.left) >= 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) >= 1).map(x => x[0]) }; });
});
/** A mark or word and the button beside it: 3 px or more between them, wanted 4 to 8 (hole: more than 16 only between a line's words and its button). */
export const tight = (p: Page, root: string): Promise<string[]> => p.evaluate((css: string) => {
  const d = (globalThis as any).document, out: string[] = [], seen = (e: any) => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && e.getBoundingClientRect().width > 1;
  for (const R of d.querySelectorAll(css)) {
    const pieces: any[] = [], walk = d.createTreeWalker(R, 4);
    while (walk.nextNode()) { const n = walk.currentNode, e = n.parentElement; if (!n.data.trim() || !seen(e) || e.closest("button, a, select, option, style, script")) continue; const r = d.createRange(); r.selectNodeContents(n); pieces.push([n.data.trim(), r.getBoundingClientRect()]); }
    const buttons = [...R.querySelectorAll("button, a, input, select")].filter(seen).map((e: any) => [(e.innerText || e.getAttribute("aria-label") || e.tagName).trim(), e.getBoundingClientRect(), true, e.matches("[role=tab], [aria-pressed]") ? e.parentElement : null]);
    for (const [name, b, , bar] of buttons) for (const [other, a, both, bar2] of [...pieces, ...buttons] as any[]) { // the choices of one bar and the tabs of one row touch each other, that is right
      if (a === b || bar && bar === bar2 || Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) < 4) continue;
      const gap = a.left >= b.right - 1 ? a.left - b.right : b.left >= a.right - 1 && !both ? b.left - a.right : null;
      if (gap !== null && gap < 3) out.push(`${Math.round(gap * 10) / 10} px between ‘${name.slice(0, 30)}’ and ‘${other.slice(0, 30)}’`);
    }
  }
  return [...new Set(out)];
}, root);
/** Whole and in reach: inside the window, nothing over it, and it lies over nothing that is to be read or pressed in the phone. */
export async function inReach(p: Page, item: Locator, what: string): Promise<string[]> {
  const r = await rect(item), size = p.viewportSize()!, says: string[] = [];
  if (r.left < 0 || r.top < 0 || r.right > size.width || r.bottom > size.height) says.push(`${what} doesn't stand whole in the window: ${JSON.stringify(r)}`);
  const over = await item.evaluate((e: any) => [e, ...e.querySelectorAll("button")].flatMap((x: any) => { const b = x.getBoundingClientRect(), t = e.ownerDocument.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); return !t || !(e === t || e.contains(t)) ? [`${(x.innerText || x.tagName).trim()} is under ${t?.tagName} ${t?.className}`] : []; }));
  says.push(...over);
  const f = await rect(visible(p, "#lg-studio-canvas-frame").first()), frameEl = await visible(p, "#lg-studio-canvas-frame").first().evaluate((e: any) => e.getBoundingClientRect().width / e.offsetWidth);
  const below = await choices(p).or(phone(p).getByRole("button", { name: "Continue", exact: true })).evaluateAll((l: any[]) => l.map(e => { const b = e.getBoundingClientRect(); return [e.textContent.trim(), b.left, b.top, b.right, b.bottom]; }));
  for (const [name, a, b, c, d] of below as [string, number, number, number, number][]) if (f.left + a * frameEl < r.right && f.left + c * frameEl > r.left && f.top + b * frameEl < r.bottom && f.top + d * frameEl > r.top) says.push(`${what} lies over ${name}`);
  return says;
}
