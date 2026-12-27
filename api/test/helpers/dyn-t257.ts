// T257: an auction's Offer rules, an answer that comes late. Own pieces only; everything else comes from ./dyn-t249.
// "In the window" and "above the list" are read by their place on the page, never by an id of the message.
import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { WINDOW, check, nameBox, notWhole, row, settle, until, type Here, type Page } from "./dyn-t249";

const N = JSON.stringify;
export const tell = (words: string) => { process.stdout.write(words + "\n"); };
/** One more line in BROKEN.md; what another case or run wrote there stays. */
export function note(rule: string, what: string, says: string) {
  const dir = process.env.DESIGN_PICS; if (!dir) return;
  mkdirSync(dir, { recursive: true }); appendFileSync(join(dir, "BROKEN.md"), `${rule} | ${what} | red: ${says.replace(/\s+/g, " ")}\n`);
}

/** Every request has its answer and no new one comes for 600 ms. */
export async function rest(h: Here, ms = 8000) {
  let n = -1, since = Date.now(); const end = since + ms;
  while (Date.now() < end) {
    if (h.log.length !== n || h.log.some(e => !e.status)) { n = h.log.length; since = Date.now(); } else if (Date.now() - since >= 600) break;
    await h.p.waitForTimeout(100);
  }
  await settle(h.p);
}

/* ---------- the way through the window ---------- */
export const newButton = (p: Page) => p.locator("button, a").filter({ hasText: /^\s*\+\s*New rule\s*$/i, visible: true });
export async function newRule(p: Page) {
  check(await newButton(p).count() >= 1, "set-up: a button + New rule", await p.locator("button:visible").allInnerTexts());
  await newButton(p).first().click(); await nameBox(p).waitFor(); await settle(p);
}
export async function priorityBox(p: Page) {
  const win = p.locator(WINDOW), named = win.getByLabel(/^\s*priority/i).filter({ visible: true }); if (await named.count() === 1) return named;
  const number = win.locator("input[type=number]").filter({ visible: true });
  check(await number.count() === 1, "set-up: one Priority box in the window", (await win.innerHTML()).replace(/\s+/g, " ").slice(0, 1500)); return number;
}
/** As in dyn-t249-2-design, state edit-full. */
export async function addCondition(p: Page) {
  await p.locator(`${WINDOW} button:visible`, { hasText: "+ Add condition" }).last().click();
  await p.locator("[aria-label=Field]:visible").selectOption("utm_source"); await p.locator("[aria-label=Condition]:visible").selectOption("eq"); await p.locator(".lg-rb-value:visible").fill("winter");
}
export const CARET = 3;
export async function draft(p: Page, name: string) {
  await nameBox(p).fill(name); await nameBox(p).evaluate((e: any, at: number) => { e.focus(); e.setSelectionRange(at, at); }, CARET);
}

/* ---------- what stands there, by place ---------- */
export interface Words { text: string; red: boolean; under: boolean }
export interface View { open: boolean; title: string; name: string; focus: boolean; caret: string; inside: Words[]; outside: { text: string; above: boolean }[]; rows: number }
/** `before`: red words that stood there already. `mark`: put data-t249-line on each new red line outside the window. */
export const view = (p: Page, before: string[] = [], mark = false) => p.evaluate(`(() => {
  const before = ${N(before)}, clean = t => (t || "").replace(/\\s+/g, " ").trim(), box = e => e.getBoundingClientRect();
  const seen = e => { const r = box(e); return e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && r.width > 1 && r.height > 1; };
  const q = (css, root) => [...(root || document).querySelectorAll(css)].filter(seen), own = e => clean([...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join(" "));
  const red = e => { const m = getComputedStyle(e).color.match(/[\\d.]+/g).map(Number); return m[3] !== 0 && m[0] >= 150 && m[1] <= 90 && m[2] <= 90; };
  const win = q("${WINDOW}")[0], name = document.querySelector("#lg-frr-name"), open = !!win && !!name && win.contains(name) && seen(name);
  const rows = q("[data-frr-row]"), first = rows.length ? Math.min(...rows.map(r => box(r).top)) : NaN;
  const all = q("body *").filter(e => own(e) && !e.closest("option, script, style, svg"));
  const inside = open ? all.filter(e => win.contains(e)) : [];
  const title = open ? q("h1, h2, h3, h4, h5, h6, [role=heading]", win)[0] || inside.filter(e => /[a-z]/i.test(own(e))).sort((a, b) => box(a).top - box(b).top)[0] : null;
  const named = open ? q("button", win).filter(b => /^(Save rule|Cancel|Delete)$/i.test(clean(b.innerText))) : [], low = Math.max(...named.map(b => box(b).bottom));
  const lines = new Set(); for (const e of all) { if (win && win.contains(e) || e.closest("[data-frr-row]") || !red(e)) continue;
    let b = e; while (getComputedStyle(b).display === "inline" && b.parentElement && red(b.parentElement)) b = b.parentElement;
    if (!before.includes(clean(b.innerText))) lines.add(b); }
  if (${mark}) { for (const e of document.querySelectorAll("[data-t249-line]")) e.removeAttribute("data-t249-line"); for (const e of lines) e.setAttribute("data-t249-line", ""); }
  if (title) { for (const e of document.querySelectorAll("[data-t257-title]")) e.removeAttribute("data-t257-title"); title.setAttribute("data-t257-title", ""); }
  return { open, title: title ? clean(title.innerText) : "", name: open ? name.value : "", focus: open && document.activeElement === name, caret: open ? name.selectionStart + "-" + name.selectionEnd : "",
    inside: inside.map(e => ({ text: own(e), red: red(e), under: named.length > 0 && box(e).top >= low - 1 })),
    outside: [...lines].map(e => ({ text: clean(e.innerText), above: box(e).bottom <= first + 1 })), rows: rows.length };
})()`) as Promise<View>;
export const LINES = "[data-t249-line]";

/** Words that came into the window: red ones anywhere, others only under its buttons (there a refusal stands). */
export const cameIn = (v: View, was: View) => v.inside.filter(x => (x.red || x.under) && !was.inside.some(y => y.text === x.text)).map(x => x.text);

/** The second window after the late answer, held against what stood there before it. Empty = right. */
export function windowFaults(v: View, was: View): string[] {
  if (!v.open) return ["the late answer closed the second window, the draft is gone with it"];
  const out: string[] = [], more = cameIn(v, was);
  if (v.title !== was.title) out.push(`the title was "${was.title}", now "${v.title}"`);
  if (v.name !== was.name) out.push(`the name box held "${was.name}", now "${v.name}"`);
  if (!v.focus || v.caret !== was.caret) out.push(`the name box had the caret at ${was.caret}, now focus ${v.focus}, caret ${v.caret}`);
  if (more.length) out.push(`a refusal stands inside the second window: ${N(more)}`);
  return out;
}
/** The one red line above the list once no window is open. Empty = right. */
export async function lineFaults(p: Page, before: string[]): Promise<string[]> {
  const v = await view(p, before, true), all = N(v.outside), at = p.locator(LINES);
  if (!v.outside.length) return ["no red line above the list"];
  if (v.outside.length > 1) return [`${v.outside.length} red lines outside the window, not one: ${all}`];
  const out: string[] = []; if (!v.outside[0]!.above) out.push(`the red line doesn't stand above the list: ${all}`);
  const hidden = await notWhole(at); if (hidden) out.push(`the red line isn't seen: ${hidden}`);
  return out;
}
/** How often each name stands in the list. */
export async function list(p: Page, names: string[]) { const out: Record<string, number> = {}; for (const n of names) out[n] = await row(p, n).count(); return out; }
export async function listFaults(p: Page, want: Record<string, number>, when: string, total?: number): Promise<string[]> {
  const read = async () => ({ names: await list(p, Object.keys(want)), rows: (await view(p)).rows }), right = (g: Awaited<ReturnType<typeof read>>) => N(g.names) === N(want) && (total === undefined || g.rows === total);
  const got = await until(p, read, right, 3000); return right(got) ? [] : [`the list ${when}: wanted ${N(want)}${total === undefined ? "" : ` in ${total} rows`}, saw ${N(got)}`];
}
export const posts = (h: Here, name: string) => h.writes().filter(e => e.method === "POST" && /\/rules$/.test(e.path) && (e.body ?? "").includes(name));
export const postFaults = (h: Here, name: string) => posts(h, name).length === 1 ? [] : [`${posts(h, name).length} POSTs of ${name}, not one: ${N(posts(h, name).map(e => e.status))}`];
