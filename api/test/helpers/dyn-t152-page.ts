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
export const money = (p: Plan) => "$" + (p.cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2 });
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
  if (kept.plans_look !== trial.look || kept.plan_cards_look?.selected !== "outline" || ![undefined, trial.columns].includes(kept.plan_cards_look?.columns_desktop) || // One under another is the server's own standard: it accepts the word and keeps no key
    kept.texts?.plans_label !== "Plans" || kept.products?.length !== shown.length) throw new Error("SET-UP: the checkout wasn't kept as sent: " + JSON.stringify(kept));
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
  const cards = [], missing = [], held = window.__t152 = {}; // the elements themselves, for the planted faults; nothing on the page changes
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
    const spots = []; held[name] = { card, name: w.e, price: cost, spots };
    const round = (s, b, inner, e, x) => { if (b.width < 9 || b.width > 34 || Math.abs(b.width - b.height) > 1.5) return; const c = parseFloat(s.borderTopLeftRadius) || 0; if (!(s.borderTopLeftRadius.endsWith("%") ? c >= 45 : c >= b.width / 2 - 1)) return;
      const line = parseFloat(s.borderTopWidth) > 0 && s.borderTopStyle !== "none" && !clear(s.borderTopColor), ground = !clear(s.backgroundColor) && !/^rgb\\(2[45]\\d, 2[45]\\d, 2[45]\\d\\)$/.test(s.backgroundColor);
      if (!line && !ground && s.boxShadow === "none") return;
      spots.push([e, x]); circles.push({ at: box(b), filled: ground || s.backgroundImage !== "none" || /inset/.test(s.boxShadow) || (line && parseFloat(s.borderTopWidth) >= b.width * 0.25) || inner, paint: [line ? s.borderTopWidth + " " + s.borderTopColor : "no line", s.backgroundColor, s.backgroundImage === "none" ? "" : "picture", s.boxShadow === "none" ? "" : s.boxShadow].filter(Boolean).join(" ") }); };
    for (const e of [card, ...card.querySelectorAll("*")]) { if (!seen(e)) continue; const own = getComputedStyle(e), b = e.getBoundingClientRect();
      if (e.matches("input[type=radio]") && own.appearance !== "none" && own.opacity !== "0" && b.width > 8) { spots.push([e, ""]); circles.push({ at: box(b), filled: e.checked, paint: "the browser's own" }); continue; }
      const dots = [...e.children].some(k => { const c = getComputedStyle(k), q = k.getBoundingClientRect(); return seen(k) && q.width > 2 && (!clear(c.backgroundColor) || k.tagName === "svg"); }) || ["::before", "::after"].some(x => { const c = getComputedStyle(e, x); return !/^(none|normal)$/.test(c.content) && c.display !== "none" && c.opacity !== "0" && c.visibility !== "hidden" && (!clear(c.backgroundColor) || c.content.length > 2 || (parseFloat(c.borderBottomWidth) > 0 && !clear(c.borderBottomColor))); });
      if (e !== card) round(own, b, dots, e, "");
      for (const x of ["::before", "::after"]) { const c = getComputedStyle(e, x); if (/^(none|normal)$/.test(c.content) || c.display === "none" || c.opacity === "0") continue; const edge = c.boxSizing === "border-box" ? 0 : 2 * (parseFloat(c.borderTopWidth) || 0), pw = (parseFloat(c.width) || 0) + edge, ph = (parseFloat(c.height) || 0) + edge;
        const left = c.position === "absolute" ? b.left + (parseFloat(own.borderLeftWidth) || 0) + (parseFloat(c.left) || 0) : x === "::before" ? b.left + (parseFloat(own.borderLeftWidth) || 0) + (parseFloat(own.paddingLeft) || 0) : b.right - (parseFloat(own.paddingRight) || 0) - pw;
        const top = c.position === "absolute" ? b.top + (parseFloat(own.borderTopWidth) || 0) + (parseFloat(c.top) || 0) : b.top + (b.height - ph) / 2;
        round(c, new DOMRect(left, top, pw, ph), false, e, x); } }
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
  await box.evaluate((e: any) => { e.scrollIntoView({ block: "start" }); (globalThis as any).scrollBy(0, -70); }); // the device with Phone and Desktop above it: the plans stand near its top
  await away(p); await still(p);
}
/** Section › Timing › Open full timing. */
export async function timingTab(p: Page): Promise<Locator> {
  await (await there("The tab Timing", visible(p, "[role=tab], [data-insp-tab-btn]").filter({ hasText: exact("Timing") }))).click();
  return there("Open full timing", visible(p, "button, a").filter({ hasText: /^\s*Open full timing/ }));
}

/* ---------- what must stand there ---------- */

const near = (a: number, b: number, by = 1) => Math.abs(a - b) <= by, right = (b: Box) => b.x + b.w, low = (b: Box) => b.y + b.h, mid = (b: Box) => b.x + b.w / 2, middle = (b: Box) => b.y + b.h / 2;
const at = (b: Box) => `${b.x}/${b.y} ${b.w}x${b.h}`;
/** Both rows: each plan once with its own price, only the picked one with another outline, ‘Plans’ for screen readers only. */
export function everyPlan(d: Drawing, plans: Plan[], picked = FOUR.name): string[] {
  const says: string[] = [], rest = d.cards.filter(c => c.name !== picked), one = d.cards.find(c => c.name === picked);
  if (d.missing.length) says.push(`not on the page: ${JSON.stringify(d.missing)}`);
  for (const p of plans) { if (d.times[p.name] !== 1) says.push(`${p.name} stands there ${d.times[p.name]} times`); if (d.prices[money(p)] !== 1) says.push(`${money(p)} stands there ${d.prices[money(p)]} times`); }
  if (d.cards.some(c => !c.painted)) says.push(`a plan without a card of its own: ${d.cards.filter(c => !c.painted).map(c => c.name)}`);
  if (new Set(rest.map(c => c.frame)).size > 1 || one && rest.some(c => c.frame === one.frame)) says.push(`not only ${picked} is outlined: ${JSON.stringify(d.cards.map(c => [c.name, c.frame]))}`);
  if (d.label.seen) says.push("the word ‘Plans’ can be seen, it is for screen readers only");
  if (d.label.read !== 1) says.push(`screen readers find ‘Plans’ ${d.label.read} times`);
  return says;
}
/** Row 1: 1-Week and 4-Week side by side and equally wide, 12-Week below the first, names centred above bold prices. */
export function asCards(d: Drawing): string[] {
  const says = everyPlan(d, [ONE, FOUR, TWELVE]), [one, four, twelve] = [ONE, FOUR, TWELVE].map(p => d.cards.find(c => c.name === p.name));
  if (!one || !four || !twelve) return says;
  if (!near(one.box.y, four.box.y) || four.box.x < right(one.box) + 3) says.push(`1-Week and 4-Week don't stand side by side: ${at(one.box)} and ${at(four.box)}`);
  if (!near(one.box.w, four.box.w)) says.push(`1-Week is ${one.box.w} wide, 4-Week ${four.box.w}`);
  if (!near(twelve.box.x, one.box.x) || twelve.box.y < low(one.box) + 3) says.push(`12-Week doesn't stand below the first: ${at(one.box)} and ${at(twelve.box)}`);
  for (const c of [one, four, twelve]) {
    if (!near(mid(c.nameAt), mid(c.box), 1.5) || !near(mid(c.priceAt), mid(c.box), 1.5)) says.push(`${c.name}: name or price isn't centred in its card: ${at(c.nameAt)}, ${at(c.priceAt)} in ${at(c.box)}`);
    if (low(c.nameAt) > c.priceAt.y + 1) says.push(`${c.name}: the name doesn't stand above the price: ${at(c.nameAt)}, ${at(c.priceAt)}`);
    if (c.priceWeight < 600) says.push(`${c.name}: the price isn't bold, ${c.priceWeight}`);
  }
  return says;
}
/** Row 2: one column of three full rows, each with a circle left, the name beside it, the price right; only 4-Week's circle filled. */
export function asList(d: Drawing): string[] {
  const says = everyPlan(d, [ONE, FOUR, TWELVE]), all = [ONE, FOUR, TWELVE].map(p => d.cards.find(c => c.name === p.name)), [one] = all;
  if (!one || all.some(c => !c)) return says;
  const cards = all as Card[];
  if (cards.some(c => !near(c.box.x, one.box.x) || !near(c.box.w, one.box.w)) || cards.some((c, i) => i > 0 && c.box.y < low(cards[i - 1]!.box) + 3) || d.go && one.box.w < d.go.w - 1) says.push(`not one column of full rows: ${cards.map(c => at(c.box)).join(", ")}, Continue ${d.go && at(d.go)}`);
  for (const c of cards) {
    const [dot] = c.circles;
    if (c.circles.length !== 1 || !dot) { says.push(`${c.name} has ${c.circles.length} circles`); continue; }
    if (right(dot.at) > c.nameAt.x || c.nameAt.x - right(dot.at) > 24 || !near(middle(dot.at), middle(c.nameAt), 4) || dot.at.x < c.box.x || dot.at.x - c.box.x > 24) says.push(`${c.name}: the circle doesn't stand left with the name beside it: ${at(dot.at)}, ${at(c.nameAt)} in ${at(c.box)}`);
    if (c.priceAt.x < right(c.nameAt) + 3 || right(c.box) - right(c.priceAt) > 32 || !near(middle(c.priceAt), middle(c.nameAt), 6)) says.push(`${c.name}: the price doesn't stand right: ${at(c.priceAt)} in ${at(c.box)}`);
    if (dot.filled !== (c.name === FOUR.name)) says.push(`${c.name}: its circle is ${dot.filled ? "filled" : "empty"}, ${dot.paint}`);
  }
  return says;
}
/** The canvas against the visitor's page, both without scale and at one width: places, sizes, gaps, corners, outlines, type, circles. */
export function against(d: Drawing, v: Drawing): string[] {
  const says: string[] = [], same = (what: string, a: Box | null, b: Box | null) => { if (!a || !b) { if (a !== b) says.push(`${what}: ${a ? at(a) : "nothing"}, the visitor sees ${b ? at(b) : "nothing"}`); } else if ((["x", "y", "w", "h"] as const).some(k => !near(a[k], b[k]))) says.push(`${what} stands at ${at(a)}, on the visitor's page at ${at(b)}`); };
  if (d.width !== v.width) says.push(`the canvas is ${d.width} wide, the visitor's page ${v.width}`);
  same("‘Pick a plan.’", d.intro, v.intro); same("Continue", d.go, v.go);
  if (JSON.stringify(d.cards.map(c => c.name)) !== JSON.stringify(v.cards.map(c => c.name))) says.push(`plans ${JSON.stringify(d.cards.map(c => c.name))}, the visitor sees ${JSON.stringify(v.cards.map(c => c.name))}`);
  for (const c of d.cards) {
    const o = v.cards.find(x => x.name === c.name); if (!o) continue;
    same(`${c.name}'s card`, c.box, o.box); same(`${c.name}'s name`, c.nameAt, o.nameAt); same(`${c.name}'s price`, c.priceAt, o.priceAt);
    for (const [what, k] of [["corners", "corner"], ["outline", "frame"], ["ground", "ground"], ["name", "nameType"], ["price", "priceType"], ["price's weight", "priceWeight"], ["small words", "badge"]] as const) if (c[k] !== o[k]) says.push(`${c.name}: ${what} ${c[k] || "nothing"}, the visitor sees ${o[k] || "nothing"}`);
    if (c.circles.length !== o.circles.length) says.push(`${c.name}: ${c.circles.length} circles, the visitor sees ${o.circles.length}`);
    else c.circles.forEach((x, i) => { same(`${c.name}'s circle`, x.at, o.circles[i]!.at); if (x.paint !== o.circles[i]!.paint) says.push(`${c.name}: circle ${x.paint}, the visitor sees ${o.circles[i]!.paint}`); });
  }
  return says;
}
/** The names the editor paints over the canvas, and the words and controls each one covers. */
export const nameTags = (f: Frame): Promise<{ name: string; covers: string[] }[]> => f.locator("body").evaluate((body: any) => {
  const d = body.ownerDocument, w = d.defaultView, seen = (e: any) => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && e.getBoundingClientRect().width > 1;
  const said = (e: any) => String(w.getComputedStyle(e, "::after").content).replace(/^(none|normal)$/, "").replace(/^attr\(.*\)$/, e.getAttribute("aria-label") ?? "").replace(/^"|"$/g, "") || e.textContent.trim();
  const tags = [...d.querySelectorAll("[data-selection-chrome], [data-part-tag], [data-part-name], [data-t152-tag]")].filter((e: any) => seen(e) && said(e) && !e.querySelector("[data-selection-chrome]"));
  const words: any[] = [], walk = d.createTreeWalker(body, 4);
  while (walk.nextNode()) { const n = walk.currentNode, e = n.parentElement; if (!n.data.trim() || !seen(e) || e.closest("style, script, [data-selection-chrome], [data-part-tag], [data-part-name], [data-t152-tag]")) continue; const r = d.createRange(); r.selectNodeContents(n); words.push([n.data.trim(), r.getBoundingClientRect()]); }
  return tags.map((t: any) => { const a = t.getBoundingClientRect(); return { name: said(t), covers: words.filter(([, b]) => Math.min(a.right, b.right) - Math.max(a.left, b.left) >= 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) >= 1).map(x => x[0]) }; });
});

/** Puts a fault on a plan that was read, inline and important: its card, name, price or circle. Undone by the same call without a value. */
export async function plant(f: Page | Frame, plan: string, on: "card" | "name" | "price" | "circle", css: Record<string, string> | null): Promise<void> {
  await f.evaluate(([plan, on, css]: any) => {
    const w = globalThis as any;
    if (css === null) { for (const [e, was] of w.__t152was ?? []) e.setAttribute("style", was); w.__t152was = []; w.document.querySelectorAll("[data-t152-fault]").forEach((e: any) => e.remove()); w.document.querySelectorAll("[data-t152-spot]").forEach((e: any) => e.removeAttribute("data-t152-spot")); return; }
    const held = w.__t152?.[plan]; if (!held) throw new Error("no plan " + plan + " was read");
    const e = on === "circle" ? held.spots[0][0] : held[on];
    if (on === "circle" && held.spots[0][1]) { const s = w.document.createElement("style"); s.setAttribute("data-t152-fault", ""); e.setAttribute("data-t152-spot", ""); s.textContent = `[data-t152-spot]:not(#a#b)${held.spots[0][1]} { ${Object.entries(css).map(([k, v]) => `${k}: ${v} !important`).join(";")} }`; w.document.head.append(s); return; }
    for (const x of css["font-weight"] ? [e, ...e.querySelectorAll("*")] : [e]) { (w.__t152was ??= []).push([x, x.getAttribute("style") ?? ""]); x.style.setProperty("transition", "none", "important"); for (const [k, v] of Object.entries(css)) x.style.setProperty(k, v as string, "important"); }
  }, [plan, on, css] as const);
}

/* ---------- places on the screen, for the design checks of our own ---------- */

export const mark = async (item: Locator, name: string) => { await item.evaluate((e: any, n: string) => { e.ownerDocument.querySelectorAll(`[data-t152="${n}"]`).forEach((x: any) => x.removeAttribute("data-t152")); e.setAttribute("data-t152", n); }, name); return `[data-t152="${name}"]`; };
export interface Rect { left: number; top: number; right: number; bottom: number }
export const rect = async (item: Locator): Promise<Rect> => item.evaluate((e: any) => { const r = e.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }; });
/** What is seen of a thing: its box, cut by every box around it that clips. */
export const cutRect = (item: Locator): Promise<Rect> => item.evaluate((e: any) => { const b = e.getBoundingClientRect(), r = { left: b.left, top: b.top, right: b.right, bottom: b.bottom };
  for (let up = e.parentElement; up && up !== e.ownerDocument.body; up = up.parentElement) if (/hidden|clip|auto|scroll/.test((globalThis as any).getComputedStyle(up).overflowY)) { const c = up.getBoundingClientRect(); r.top = Math.max(r.top, c.top); r.bottom = Math.min(r.bottom, c.bottom); r.left = Math.max(r.left, c.left); r.right = Math.min(r.right, c.right); }
  return r; });
/** The whole side panel: the first box around the settings that is wider than they are. */
export async function wholePanel(p: Page): Promise<string> {
  await (await there("The panel", visible(p, "[data-insp-entry]"))).evaluate((e: any) => { const w = e.getBoundingClientRect().width; let up = e; while (up.parentElement && up.getBoundingClientRect().width < w + 4) up = up.parentElement;
    e.ownerDocument.querySelectorAll('[data-t152="panel"]').forEach((x: any) => x.removeAttribute("data-t152")); up.setAttribute("data-t152", "panel"); });
  return '[data-t152="panel"]';
}
/** A mark or word and the button beside it: 3 px or more between them. */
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

/** What the Tab key would stop at inside the plans that were read last. */
export const tabStops = (f: Frame): Promise<string[]> => f.evaluate(() => Object.values((globalThis as any).__t152 ?? {}).flatMap((h: any) => [h.card, ...h.card.querySelectorAll("*")]).filter((e: any) => e.tabIndex >= 0 && !e.disabled && !e.closest("[inert]") && e.checkVisibility()).map((e: any) => e.outerHTML.slice(0, 160)));
