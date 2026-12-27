// T152: the plan cards of a checkout in the Section editor. All words and finders of the two test files, by what a person sees, the
// place of every trial (T74's shop) and one reading of a drawn plan, the same for the visitor's page and for the canvas.
// Written from the page of the task (tasks/T152-tester.md) alone.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Frame, Locator, Page } from "playwright";
import { EDITOR, emailQuestion, go, plansOnly, startShop, text, type Obj, type Shop } from "./dyn-t74-shop";
import { picture } from "./cms-design";

process.env.DESIGN_PICS ??= process.env.HAND_PICTURES; // before cms-design writes its first picture
export type { Frame, Locator, Obj, Page, Shop };
export const HIGH: Record<number, number> = { 390: 844, 1280: 900 };

/* ---------- the place ---------- */

export interface Plan { name: string; weeks: number; cents: number; ref: string }
export const FOUR: Plan = { name: "4-Week", weeks: 4, cents: 2999, ref: "price_four" }, ONE: Plan = { name: "1-Week", weeks: 1, cents: 1599, ref: "price_one" }, TWELVE: Plan = { name: "12-Week", weeks: 12, cents: 7799, ref: "price_twelve" };
export const money = (p: Plan) => `$${(p.cents / 100).toFixed(2)}`;
export interface Trial { look: "cards" | "list" | "theme"; theme?: "list"; columns?: "one_under_another"; plans?: Plan[]; picked?: string }
/** The four trials of the page, and ruling 2: the fifth. */
export const TRIALS = {
  "Cards, the theme's own is List": { look: "cards", theme: "list" },
  "Funnel default, the theme's own is Cards": { look: "theme" },
  "List": { look: "list", columns: "one_under_another" },
  "Funnel default, the theme's own is List": { look: "theme", theme: "list", columns: "one_under_another" },
  "Funnel default, the theme's own is List, Columns on desktop untouched": { look: "theme", theme: "list" },
} satisfies Record<string, Trial>;

export interface Place { shop: Shop; quote: Awaited<ReturnType<Shop["quote"]>>; pay: string; plans: Plan[] }
export async function place(trial: Trial): Promise<Place> {
  const shop = await startShop(), shown = trial.plans ?? [ONE, FOUR, TWELVE], made = [FOUR, ...shown.filter(p => p !== FOUR)];
  shop.side.plans.splice(0, shop.side.plans.length, ...made.map((p, i) => ({ appId: String(i + 1).padStart(24, "1"), ref: p.ref, introRef: p.ref + "_none", name: p.name, weeks: p.weeks, price: { regular: p.cents } })));
  const club = await shop.offer("Club", made.map((p, i) => ({ key: `new_${i + 1}`, name: p.name, kind: "subscription", addon: false, regular_cents: p.cents, interval: { unit: "week", count: p.weeks }, period: { unit: "week", count: p.weeks }, provider_ref: p.ref, labels: [], ...(p !== FOUR && { renews_into: "new_1" }) })));
  const key = (name: string) => { const row = club.products.find((x: Obj) => x.name === name); if (!row) throw new Error(`SET-UP: no product ${name}: ${JSON.stringify(club.products)}`); return String(row.key); };
  const quote = await shop.quote("Club");
  const email = await shop.screen("Email", [text("e_words", "Your email."), emailQuestion, go("e_go")]), bare = [text("p_words", "Pick a plan."), go("p_go")];
  const pay = await shop.screen("Pay", bare), thanks = await shop.screen("Thanks", [text("t_words", "Thank you."), go("t_go")]);
  await shop.lay(quote, email, [pay, thanks]);
  if (trial.theme) await shop.send("PUT", `/funnels/${quote.funnel}/theme`, { theme_json: { version: 1, dyn: { checkout: { plans: trial.theme } } } });
  await shop.send("PATCH", "/sections/" + pay.id, { content_json: { components: [bare[0], { type: "Checkout", question_id: "p_checkout", props: { mode: "buy", source: { offer: club.id }, show: plansOnly, products: shown.map(p => key(p.name)), picked_first: key(trial.picked ?? FOUR.name),
    price_shown: "total", plans_look: trial.look, texts: { plans_label: "Plans" }, plan_cards_look: { selected: "outline", ...(trial.columns && { columns_desktop: trial.columns }) } } }, bare[1]] } });
  const kept = shop.stored(pay)[1]!.props;
  if (kept.plans_look !== trial.look || kept.plan_cards_look?.selected !== "outline" || kept.plan_cards_look?.columns_desktop !== trial.columns || kept.texts?.plans_label !== "Plans" || kept.products?.length !== shown.length) throw new Error("SET-UP: the checkout wasn't kept as sent: " + JSON.stringify(kept));
  shop.live(quote);
  return { shop, quote, pay: pay.ref, plans: shown };
}

/* ---------- finders ---------- */

export const visible = (area: Page | Frame | Locator, css: string) => area.locator(css).filter({ visible: true });
export const exact = (words: string) => new RegExp(`^\\s*${words.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*$`);
export const standing = async (p: Page | Frame) => (await p.locator("body").innerText()).replace(/\s*\n\s*/g, " | ").slice(0, 1500);
export async function there(what: string, item: Locator, timeout = 8000): Promise<Locator> {
  try { await item.first().waitFor({ timeout }); }
  catch { throw new Error(`${what} doesn't stand there. The page reads: ${await standing(item.page())}`); }
  return item.first();
}
export const still = (p: Page | Frame) => p.evaluate("document.fonts.ready.then(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(1)))))");
export async function poll<T>(p: Page, look: () => Promise<T>, right: (t: T) => boolean, ms = 8000): Promise<T> {
  for (const end = Date.now() + ms; ;) { const t = await look(); if (right(t) || Date.now() > end) return t; await p.waitForTimeout(150); }
}
export const away = (p: Page) => p.mouse.move(1, p.viewportSize()!.height - 1);
export function keep(name: string, words: string) {
  const dir = process.env.DESIGN_PICS;
  if (dir) { mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, name), words); }
}
/** The picture; a screen with a fault that `picture` names is pictured all the same and the reason is given back. */
export async function shoot(p: Page, name: string): Promise<string | null> {
  try { await picture(p, name); return null; }
  catch (error) {
    const dir = process.env.DESIGN_PICS;
    if (dir) { mkdirSync(dir, { recursive: true }); await p.screenshot({ path: join(dir, `${name}-${p.viewportSize()!.width}.png`) }); }
    return (error as Error).message;
  }
}

/* ---------- the visitor ---------- */

/** Pay as a new visitor sees it: a fresh private window, a signed test visit, a new email, Continue once. */
export async function visit(at: Place, width: number, name?: string): Promise<{ page: Page; drawn: Drawing; close(): Promise<void> }> {
  const v = await at.shop.visitor(at.quote, width, page => page.setViewportSize({ width, height: HIGH[width]! }));
  await v.typeInto("q_email", v.email); await v.press("Continue");
  await there("‘Pick a plan.’ on the visitor's page", v.page.getByText("Pick a plan.").filter({ visible: true }));
  const drawn = await settled(v.page, v.page, at.plans);
  if (name) await v.page.screenshot({ path: file(`${name}-${width}.png`) });
  return { page: v.page, drawn, close: v.close };
}
const file = (name: string) => { const dir = process.env.DESIGN_PICS; if (!dir) return undefined; mkdirSync(dir, { recursive: true }); return join(dir, name); };

/* ---------- the editor ---------- */

export type Device = "Phone" | "Desktop";
/** The Section editor on Pay, the Section picked, nothing pointed at. */
export async function edit(at: Place, width: number): Promise<Page> {
  const op = await at.shop.editor(width, { height: HIGH[width]!, regular: true, runtime: true }), p = op.page;
  if (width === 390) await (await p.context().newCDPSession(p)).send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  await p.goto(op.path(at.pay, at.quote.ref));
  await there("The canvas", visible(p, "#lg-studio-canvas-frame"));
  const row = p.locator("[data-outline-row=section]").first();
  await row.waitFor({ state: "attached" });
  if (!await row.isVisible()) await visible(p, '[data-rail-tab="layers"]').first().click();
  await row.click(); await away(p);
  return p;
}
/** The drawing in the Section editor or in the open timing window: its frame, once it is ready. */
export async function canvas(p: Page, device?: Device, area = "body"): Promise<{ frame: Frame; box: Locator }> {
  if (device) await (await there(`The choice ${device}`, visible(p, `${area} button, ${area} [role=radio], ${area} label`).filter({ hasText: exact(device) }))).click();
  await away(p);
  const box = await there("The drawing", visible(p, `${area} iframe`)), wide = device === "Desktop";
  const inner = async () => (await (await box.elementHandle())!.contentFrame())!;
  await poll(p, async () => Number(await (await inner()).evaluate("innerWidth").catch(() => 0)), w => device ? (w >= 900) === wide : w > 0);
  const frame = await inner();
  await there("‘Pick a plan.’ on the canvas", frame.getByText("Pick a plan.").filter({ visible: true }));
  return { frame, box };
}

/* ---------- a drawn plan, read the same way wherever it stands ---------- */

export interface Box { x: number; y: number; w: number; h: number }
export interface Card { name: string; price: string; box: Box; painted: boolean; corner: string; frame: string; ground: string; nameAt: Box; nameType: string; nameWeight: number; priceAt: Box; priceType: string; priceWeight: number;
  circles: { at: Box; filled: boolean; paint: string }[]; badge: string }
export interface Drawing { width: number; intro: Box; label: { read: number; seen: number }; times: Record<string, number>; prices: Record<string, number>; cards: Card[]; missing: string[]; go: Box | null }
/** Runs in the page: names with their prices, in the order of `plans`; every place from the left edge and from the top of ‘Pick a plan.’ */
const READ = `(plans => {
  const d = document, r1 = n => Math.round(n * 10) / 10, squeeze = s => s.replace(/\\s+/g, "");
  const seen = e => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }), clear = c => c === "transparent" || /, 0\\)$/.test(c);
  const rects = n => { const r = d.createRange(); r.selectNodeContents(n); return r.getBoundingClientRect(); };
  const words = [], walk = d.createTreeWalker(d.body, 4);
  while (walk.nextNode()) { const n = walk.currentNode, e = n.parentElement; if (!n.data.trim() || e.closest("script, style, template, noscript")) continue; const b = rects(n), own = e.getBoundingClientRect();
    words.push({ n, e, t: n.data.trim(), b, shows: seen(e) && b.width > 2 && b.height > 2 && own.width > 2 && own.height > 2 && !/inset\\(50%\\)|inset\\(100%\\)|rect\\(0/.test(getComputedStyle(e).clipPath + getComputedStyle(e).clip) }); }
  const drawn = words.filter(w => w.shows), intro = drawn.find(w => w.t === "Pick a plan."), y0 = intro ? intro.b.top : 0;
  const box = b => ({ x: r1(b.left), y: r1(b.top - y0), w: r1(b.width), h: r1(b.height) });
  const type = e => { const s = getComputedStyle(e); return [s.fontFamily.split(",")[0].replace(/"/g, ""), s.fontSize, s.fontWeight, s.color].join(" "); };
  const paints = e => { const s = getComputedStyle(e); return !clear(s.backgroundColor) || s.backgroundImage !== "none" || s.boxShadow !== "none" || (parseFloat(s.borderTopWidth) > 0 && s.borderTopStyle !== "none" && !clear(s.borderTopColor)) || (s.outlineStyle !== "none" && parseFloat(s.outlineWidth) > 0); };
  const edge = s => [parseFloat(s.borderTopWidth) && s.borderTopStyle !== "none" ? s.borderTopWidth + " " + s.borderTopStyle + " " + s.borderTopColor : "no line", s.outlineStyle !== "none" && parseFloat(s.outlineWidth) ? "outline " + s.outlineWidth + " " + s.outlineColor : "", s.boxShadow === "none" ? "" : s.boxShadow].filter(Boolean).join(" + ");
  const cards = [], missing = [];
  for (const [name, price] of plans) {
    let found = null;
    for (const w of drawn.filter(w => w.t === name)) { let up = w.e; while (up && !squeeze(up.innerText || "").includes(price)) up = up.parentElement;
      if (up && !drawn.some(o => o !== w && up.contains(o.e) && plans.some(([n]) => n !== name && o.t === n))) { found = [w, up]; break; } }
    if (!found) { missing.push(name + " with " + price); continue; }
    const [w, small] = found; let card = null;
    for (let up = small; up && up !== d.body && !drawn.some(o => up.contains(o.e) && (o === intro || plans.some(([n]) => n !== name && o.t === n))); up = up.parentElement) if (paints(up)) card = up;
    const painted = !!card; card = card || small;
    let cost = small; for (let k; (k = [...cost.children].find(c => squeeze(c.innerText || "").includes(price)));) cost = k;
    const costWords = drawn.filter(o => cost.contains(o.e) && /\\d/.test(o.t)), s = getComputedStyle(card), circles = [];
    const round = (s, b, inner) => { if (b.width < 9 || b.width > 34 || Math.abs(b.width - b.height) > 1.5) return; const c = parseFloat(s.borderTopLeftRadius) || 0; if (!(s.borderTopLeftRadius.endsWith("%") ? c >= 45 : c >= b.width / 2 - 1)) return;
      const line = parseFloat(s.borderTopWidth) > 0 && s.borderTopStyle !== "none" && !clear(s.borderTopColor), ground = !clear(s.backgroundColor) && !/^rgb\\(2[45]\\d, 2[45]\\d, 2[45]\\d\\)$/.test(s.backgroundColor);
      if (!line && !ground && s.boxShadow === "none") return;
      circles.push({ at: box(b), filled: ground || s.backgroundImage !== "none" || /inset/.test(s.boxShadow) || (line && parseFloat(s.borderTopWidth) >= b.width * 0.25) || inner, paint: [line ? s.borderTopWidth + " " + s.borderTopColor : "no line", s.backgroundColor, s.backgroundImage === "none" ? "" : "picture", s.boxShadow === "none" ? "" : s.boxShadow].filter(Boolean).join(" ") }); };
    for (const e of [card, ...card.querySelectorAll("*")]) { if (!seen(e)) continue; const own = getComputedStyle(e), b = e.getBoundingClientRect();
      if (e.matches("input[type=radio]") && own.appearance !== "none" && own.opacity !== "0" && b.width > 8) { circles.push({ at: box(b), filled: e.checked, paint: "the browser's own" }); continue; }
      const dots = [...e.children].some(k => { const c = getComputedStyle(k), q = k.getBoundingClientRect(); return seen(k) && q.width > 2 && (!clear(c.backgroundColor) || k.tagName === "svg"); }) || ["::before", "::after"].some(x => { const c = getComputedStyle(e, x); return !/^(none|normal)$/.test(c.content) && c.display !== "none" && c.opacity !== "0" && c.visibility !== "hidden" && (!clear(c.backgroundColor) || c.content.length > 2 || (parseFloat(c.borderBottomWidth) > 0 && !clear(c.borderBottomColor))); });
      if (e !== card) round(own, b, dots);
      for (const x of ["::before", "::after"]) { const c = getComputedStyle(e, x); if (/^(none|normal)$/.test(c.content) || c.display === "none" || c.opacity === "0") continue; const edge = c.boxSizing === "border-box" ? 0 : 2 * (parseFloat(c.borderTopWidth) || 0), pw = (parseFloat(c.width) || 0) + edge, ph = (parseFloat(c.height) || 0) + edge;
        const left = c.position === "absolute" ? b.left + (parseFloat(own.borderLeftWidth) || 0) + (parseFloat(c.left) || 0) : x === "::before" ? b.left + (parseFloat(own.borderLeftWidth) || 0) + (parseFloat(own.paddingLeft) || 0) : b.right - (parseFloat(own.paddingRight) || 0) - pw;
        const top = c.position === "absolute" ? b.top + (parseFloat(own.borderTopWidth) || 0) + (parseFloat(c.top) || 0) : b.top + (b.height - ph) / 2;
        round(c, new DOMRect(left, top, pw, ph), false); } }
    const heavy = l => Math.max(0, ...l.map(o => Number(getComputedStyle(o.e).fontWeight)));
    cards.push({ name, price, box: box(card.getBoundingClientRect()), painted, corner: s.borderTopLeftRadius, frame: edge(s), ground: s.backgroundColor, nameAt: box(w.b), nameType: type(w.e), nameWeight: heavy([w]), priceAt: box(rects(cost)), priceType: type(costWords.length ? costWords[costWords.length - 1].e : cost), priceWeight: heavy(costWords), circles,
      badge: drawn.filter(o => card.contains(o.e) && o !== w && !cost.contains(o.e)).map(o => o.t).join(" / ") });
  }
  const all = squeeze(d.body.innerText || ""), last = [...d.querySelectorAll("button, a")].find(e => seen(e) && e.textContent.trim() === "Continue");
  const readers = [...d.querySelectorAll("[aria-label]")].filter(e => e.getAttribute("aria-label").trim() === "Plans" && e.checkVisibility()).length + words.filter(o => !o.shows && o.t === "Plans").length;
  return { width: innerWidth, intro: intro ? box(intro.b) : null, label: { read: readers, seen: drawn.filter(o => o.t === "Plans").length }, times: Object.fromEntries(plans.map(([n]) => [n, drawn.filter(o => o.t === n).length])), prices: Object.fromEntries(plans.map(([, p]) => [p, all.split(p).length - 1])), cards, missing, go: last ? box(last.getBoundingClientRect()) : null };
})`;
export const read = (f: Page | Frame, plans: Plan[]): Promise<Drawing> => f.evaluate(`${READ}(${JSON.stringify(plans.map(p => [p.name, money(p)]))})`) as Promise<Drawing>;
/** Waits until every plan stands there with its price and nothing moves any more; what stands there after eight seconds is given back as it is. */
export async function settled(p: Page, f: Page | Frame, plans: Plan[]): Promise<Drawing> {
  await still(f);
  let was = "";
  return poll(p, () => read(f, plans), now => { const same = JSON.stringify(now) === was; was = JSON.stringify(now); return same && !now.missing.length; });
}
/** Brings the plans into sight, as a person scrolls to them. */
export async function toPlans(p: Page, box: Locator, frame: Frame) {
  await box.evaluate((e: any) => e.scrollIntoView({ block: "center" }));
  await frame.getByText("Pick a plan.").filter({ visible: true }).first().evaluate((e: any) => e.scrollIntoView({ block: "start" }));
  await away(p); await still(p);
}
/** Section › Timing › Open full timing. */
export async function timingTab(p: Page): Promise<Locator> {
  await (await there("The tab Timing", visible(p, "[role=tab], [data-insp-tab-btn]").filter({ hasText: exact("Timing") }))).click();
  return there("Open full timing", visible(p, "button, a").filter({ hasText: /^\s*Open full timing/ }));
}
