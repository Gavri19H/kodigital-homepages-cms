// Batch T238's world, from the page tasks/T238-tester.md alone: the draft funnel Pay with four sections, each a short text and one
// Checkout, over the shop of T74 (a real worker, a real editor, one database in memory). No screen asks for an email.
import { mkdirSync } from "node:fs";
import type { Locator, Page, Route } from "playwright";
import { judge, breakIt } from "./cms-design";
import { byName, check, openAt, openTab, settle, toTop } from "./dyn-t238-pieces";
import { EDITOR, FOUR_PLAN, GUIDE, startShop, text, type Obj } from "./dyn-t74-shop";
import type { Stage, Tab } from "./t39-stage";

export const LONG_NAME = "The Move Together Club membership with everything in it";
export type Name = "BUY" | "LONGBUY" | "SPARE" | "BARE";
export const CHECK = /\/dyn\/check\/section\//;
const all = { plans: true, summary: true, payment: true, guarantee: true };
const CALENDAR = { ...GUIDE, key: "new_3", name: "Calendar", regular_cents: 1999, provider_ref: "price_calendar" };

/** A fresh shop with the four sections laid in Pay. BARE is stored as BUY, then its source goes straight in the database. */
export async function world() {
  const shop = await startShop(), quote = await shop.quote("Pay"), club = await shop.offer("Club", [FOUR_PLAN, GUIDE]);
  // LONG has no keys, so it doesn't go through the shop's offer(), which always stores a pair.
  const long = await shop.send("POST", "/dyn/l8/offers", { name: LONG_NAME, provider: "stripe", mode: "test", status: "active", products: [FOUR_PLAN, GUIDE, CALENDAR], price_lists: [], codes: { from_link: false, items: [] },
    settings: { wallets: { apple_pay: true, google_pay: true, paypal: true, layout: "choice" }, currency: { code: "USD", show: "offer", rates: [] }, labels: [], ltv: { enabled: false, cache_seconds: 0, timeout_ms: 2000 } },
    label_settings: { static: { origin: "fixture" } }, payment_settings: { identity: "email", plan_source: "offer", ltv: { enabled: false } } });
  const spare = await shop.send("POST", "/auctions", { auction_name: "Spare", quote_id: quote.num, status: "active" });
  const make = (name: Name, source: Obj) => { const id = name.toLowerCase();
    return shop.screen(name, [text(id + "_words", "Pick a plan."), { type: "Checkout", question_id: id + "_checkout", props: { mode: "buy", source, show: all, plans_look: "theme", price_shown: "total" } }]); };
  const sections = { BUY: await make("BUY", { offer: club.id }), LONGBUY: await make("LONGBUY", { offer: long.id }), SPARE: await make("SPARE", { auction: spare.public_id }), BARE: await make("BARE", { offer: club.id }) };
  await shop.lay(quote, sections.BUY, [sections.LONGBUY, sections.SPARE, sections.BARE]);
  const bare = shop.stored(sections.BARE); delete bare.find(one => one.type === "Checkout")!.props.source;
  shop.db.prepare("UPDATE leadgen_sections SET content_json = json_set(content_json, '$.components', json(?)) WHERE id = ?").run(JSON.stringify(bare), sections.BARE.id);
  return { shop, quote, long: String(long.id), sections, checkout: (name: Name): Obj => shop.stored(sections[name]).find(one => one.type === "Checkout")! };
}
export type World = Awaited<ReturnType<typeof world>>;
export async function withWorld(body: (w: World) => Promise<void>) { const w = await world(); try { await body(w); } finally { await w.shop.close(); } }

const TABS = "[data-insp-tab-btn]", PANEL = "[data-insp-root]:visible";
export const tab = (p: Page, name: string) => openTab(p, TABS, name);
export const panel = (p: Page) => p.locator(PANEL).first();
/** Opens a section with the proven openAt and picks its Checkout in Layers (at 390 behind its own tab). */
export async function open(w: World, name: Name, width: number, before?: (p: Page) => Promise<unknown>): Promise<Page> {
  const stage = { open: async (wide: number, height: number) => (await w.shop.editor(wide, { height, runtime: true })).page } as unknown as Stage;
  const p = await openAt(stage, `${EDITOR}/admin/leadgen/sections/${w.sections[name].ref}/edit?quote_id=${w.quote.ref}`, width, "[data-outline-row], [data-rail-tab=layers]", before && ((at: Tab) => before(at)));
  await pick(p); return p;
}
const WAY_IN = 20_000; // a busy computer takes its time on the way in
export async function pick(p: Page) {
  const row = p.locator("[data-outline-row]").filter({ hasText: /Checkout/ }).first(); await row.waitFor({ state: "attached", timeout: WAY_IN });
  for (let i = 0; i < 20 && !await row.isVisible(); i++) { await p.locator('[data-rail-tab="layers"]').click().catch(() => {}); await p.waitForTimeout(200); }
  await row.click({ timeout: WAY_IN }); await panel(p).waitFor({ timeout: WAY_IN }); await p.waitForTimeout(500); await settle(p);
}
export const reload = async (p: Page) => { await p.reload(); await pick(p); };

/** The words one sees of a fold's name, without a number behind it. */
export interface Fold { name: string; open: boolean; depth: number }
export const folds = (p: Page): Promise<Fold[]> => panel(p).evaluate((root: any) => [...root.querySelectorAll("details")].filter((d: any) => d.querySelector(":scope > summary")?.checkVisibility()).map((d: any) => {
  let depth = 0; for (let up = d.parentElement?.closest("details"); up && root.contains(up); up = up.parentElement?.closest("details")) depth++;
  return { name: d.querySelector(":scope > summary").innerText.replace(/\s+/g, " ").trim(), open: d.open, depth }; }));
const bareName = (name: string) => name.replace(/[ (]*\d+\)?$/, "").replace(/^[▸▾›\s]+|[▸▾›\s]+$/g, "");
/** Presses each of these folds open, as a person does; a fold that isn't there is the page's fault only if `must`. */
export async function only(p: Page, names: string[], must = true) {
  for (const name of names) {
    const all = panel(p).locator("summary:visible"), seen = (await all.allInnerTexts()).map(one => bareName(one.replace(/\s+/g, " ").trim())), at = seen.indexOf(name);
    if (at < 0) { check(!must, `a fold "${name}"`, seen); continue; }
    if (!await all.nth(at).evaluate((e: any) => e.parentElement.open)) { await all.nth(at).click(); await p.waitForTimeout(250); }
  }
  await settle(p);
}
/** Presses every other fold shut, for a picture that shows only these open. */
export async function shutOthers(p: Page, keep: string[]) {
  for (let i = 0; i < 20; i++) { const all = panel(p).locator("summary:visible"), at = await all.evaluateAll((es: any[], stay) => es.findIndex(e => e.parentElement.open && !stay.includes(e.innerText.replace(/\s+/g, " ").trim().replace(/[ (]*\d+\)?$/, ""))), keep);
    if (at < 0) return settle(p); await all.nth(at).click(); await p.waitForTimeout(200); }
}
export const mouseAway = (p: Page) => p.mouse.move(0, 0);

/** Every painted text of an area, line by line from top to bottom, with where it stands and how it looks. */
export interface Word { text: string; tag: string; left: number; right: number; top: number; bottom: number; size: string; weight: string; color: string }
export const painted = (area: Locator): Promise<Word[]> => area.evaluate((root: any) => { const w = globalThis as any, out: any[] = [], walk = w.document.createTreeWalker(root, 4);
  for (let n; (n = walk.nextNode());) { const e = n.parentElement; if (!n.data.trim() || e.closest("svg, script, style, option") || !e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
    const range = w.document.createRange(); range.selectNodeContents(n); const b = range.getBoundingClientRect(); if (b.width < 1 || b.height < 1) continue; const s = w.getComputedStyle(e);
    out.push({ text: n.data.replace(/\s+/g, " ").trim(), tag: e.tagName.toLowerCase(), left: b.left, right: b.right, top: b.top, bottom: b.bottom, size: s.fontSize, weight: s.fontWeight, color: s.color }); }
  return out; });

/** The whole panel, no pointer on a row, nothing half scrolled: the window grows to the panel's end for the picture. */
export async function shoot(p: Page, screen: string, width: number) {
  const dir = process.env.PICS; if (!dir) return; mkdirSync(dir, { recursive: true });
  await mouseAway(p); const inner = p.locator("[data-insp-tab]:visible").first(); await toTop(inner); // at 1280 the panel scrolls by itself
  const end = await inner.evaluate((e: any) => e.getBoundingClientRect().bottom + (globalThis as any).scrollY).catch(() => 0);
  await p.setViewportSize({ width, height: Math.min(4500, Math.max(width === 390 ? 844 : 900, Math.round(end) + 60)) }); await p.waitForTimeout(400); await toTop(inner);
  await p.screenshot({ path: `${dir}/${screen}-${width}.png` }); await p.setViewportSize({ width, height: width === 390 ? 844 : 900 }); await settle(p);
}

/** Known and changed elsewhere (the manager's list): never a fault here. */
const KNOWN = /From the offer|Layout|If payment fails|Custom \(kept\)|Check this part|Used in|focus|Starts|Entrance|Loop|\{\+\}|Funnel look|Beside next part|Use for funnel|Use theme|PayPro · not this offer/i; // the two buttons of Funnel look; the last line of From the offer
const T239 = "Words: a hint on 2 lines: Add a part below this one to place them side by side."; // the hint under Beside next part belongs to T239
/** A name a person typed may end in … in Offer from when its box is as wide as its setting and the whole name can be reached: where, or "". */
const longName = (p: Page): Promise<{ shown: string; reached: string }> => p.evaluate((name: string) => { const w = globalThis as any, e = [...w.document.querySelectorAll("#l9-source")].find((x: any) => x.checkVisibility()) as any, o = e?.selectedOptions?.[0], shown = (o?.text ?? "").trim();
  if (!shown.includes(name)) return { shown, reached: "" }; const field = e.closest("[data-insp-control]") ?? e.parentElement, s = w.getComputedStyle(field), room = field.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight);
  if (e.getBoundingClientRect().width < room - 2 || w.getComputedStyle(e).textOverflow !== "ellipsis") return { shown, reached: "" };
  return { shown, reached: e.title.includes(name) ? "its title" : "the open list's own entry" }; }, LONG_NAME);
/** What breaks a design rule in this region, without the known list, plus a planted fault the same measuring must see (into BROKEN.md). */
export async function design(p: Page, screen: string, root = PANEL.replace(":visible", ""), panelSpacing = true): Promise<string[]> {
  await mouseAway(p); await toTop(p.locator("[data-insp-tab]:visible").first()); const mark = async () => { await p.evaluate(`document.querySelectorAll("[data-t238]").forEach(e => e.removeAttribute("data-t238")); [...document.querySelectorAll(${JSON.stringify(root)})].find(e => e.checkVisibility())?.setAttribute("data-t238", "")`); };
  await mark(); const region = { root: "[data-t238]", panelSpacing };
  const out = (await judge(p, region)).map(f => `${f.rule}: ${f.says}`).filter(one => !KNOWN.test(one) && one !== T239 && !/stands past the edge: Content$/.test(one)); // the tabs' left edge
  const long = await longName(p); if (long.reached) { const at = out.findIndex(one => one === `Phone and computer: cut off in its box: ${long.shown.slice(0, 40)}`); if (at >= 0) { out.splice(at, 1); console.log(`${screen}: Offer from ends in …, its whole name is in ${long.reached}`); } }
  const sideways = await p.evaluate(`document.documentElement.scrollWidth - document.documentElement.clientWidth`) as number; if (sideways > 0) out.push(`Phone and computer: the page is ${sideways} px too wide`);
  const noticed = await breakIt(p, region, "Look", `${screen}: words of 19 px`, `{ const e = document.createElement("div"); e.id = "t238-break"; e.textContent = "Planted"; e.style.cssText = "font-size:19px!important"; document.querySelector("[data-t238]").prepend(e); }`, `document.getElementById("t238-break")?.remove()`);
  if (!noticed) out.push("the check didn't see the fault planted in it"); return out;
}
/** A stand-in for the section's checks; the Checks menu's (scope=quotes) goes through. */
export async function checks(p: Page, answer: (route: Route, nth: number) => Promise<unknown>) { const asked: string[] = [];
  await p.route(u => CHECK.test(u.pathname) && u.searchParams.get("scope") !== "quotes", async route => { asked.push(route.request().url()); await answer(route, asked.length); }); return asked; }

/** Opens More and, where the fold isn't in it, After too: how a person looks for a fold. */
export async function reach(p: Page, fold: string) { await only(p, ["More"]); if (!(await folds(p)).some(one => bareName(one.name) === fold)) await only(p, ["After"], false); await only(p, [fold]); }

const LABEL = "summary, label, legend, th, h3, h4, h5, .form-label";
/** The names in one open fold from top to bottom, its inner folds closed: their names and the names of the settings beside them. */
export const namesIn = (p: Page, fold: string): Promise<string[]> => panel(p).evaluate((root: any, [name, css]: string[]) => { const words = (e: any) => e.innerText.replace(/\s+/g, " ").trim();
  const d = [...root.querySelectorAll("details")].find((x: any) => x.open && x.checkVisibility() && words(x.querySelector(":scope > summary")).replace(/[ (]*\d+\)?$/, "") === name);
  if (!d) return ["no open fold " + name]; const own = d.querySelector(":scope > summary");
  return [...d.querySelectorAll(css)].filter((e: any) => e !== own && (e.matches("summary") ? e.parentElement.parentElement.closest("details") : e.closest("details")) === d && e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && e.getBoundingClientRect().height > 1 && !e.parentElement.closest(css) && words(e))
    .sort((a: any, b: any) => a.getBoundingClientRect().top - b.getBoundingClientRect().top).map(words); }, [fold, LABEL]);
/** The first words painted in an open fold under its own name. */
export const firstLine = (p: Page, fold: string): Promise<string> => panel(p).evaluate((root: any, name: string) => { const w = globalThis as any, words = (e: any) => e.innerText.replace(/\s+/g, " ").trim();
  const d = [...root.querySelectorAll("details")].find((x: any) => x.open && x.checkVisibility() && words(x.querySelector(":scope > summary")).replace(/[ (]*\d+\)?$/, "") === name); if (!d) return "no open fold " + name;
  const walk = w.document.createTreeWalker(d, 4), own = d.querySelector(":scope > summary");
  for (let n; (n = walk.nextNode());) if (n.data.trim() && !own.contains(n) && !n.parentElement.closest("script, style, option") && n.parentElement.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return n.data.trim(); return ""; }, fold);

/** One setting by the name one sees, in the tab that stands open. */
export async function setting(p: Page, name: string): Promise<Locator> {
  const all = p.locator("[data-insp-control]:visible"), names = await all.evaluateAll((es: any[]) => es.map(e => { const l = [...e.querySelectorAll(".form-label, label, legend")].find((x: any) => x.checkVisibility() && x.innerText.trim()); return l ? l.innerText.replace(/\s+/g, " ").trim() : ""; }));
  const hit = names.flatMap((one, i) => one === name ? [i] : []); check(hit.length === 1, `one setting "${name}"`, names.filter(Boolean)); return all.nth(hit[0]!); }
export interface Choice { words: string; on: boolean; cut: boolean; top: number }
/** The choices of a bar or a list as they are drawn. */
export const choices = (one: Locator): Promise<Choice[]> => one.evaluate((e: any) => { const list = e.querySelector("select");
  if (list) return [...list.options].map((o: any) => ({ words: o.text.replace(/\s+/g, " ").trim(), on: o.selected, cut: false, top: 0 }));
  return [...e.querySelectorAll("button, [role=radio]")].filter((b: any) => b.checkVisibility()).map((b: any) => ({ words: b.innerText.replace(/\s+/g, " ").trim(), on: b.getAttribute("aria-pressed") === "true" || b.getAttribute("aria-checked") === "true", cut: b.scrollWidth > b.clientWidth + 1, top: Math.round(b.getBoundingClientRect().top) })); });
export async function choose(one: Locator, words: string) { const list = one.locator("select"); if (await list.count()) await list.selectOption({ label: words }, { timeout: 3000 }); else await (await byName(one, words, "button, [role=radio]")).click(); await one.page().waitForTimeout(300); }

/** One warning as it is drawn: the ! in its round, the words, the link at the right, the line above it. */
export interface Row { words: string; title: string; whole: boolean; dots: boolean; lines: number; text: string; bang: string; link: string; linkLook: string; inside: number; sameLine: boolean; lineAbove: string }
export const warnings = (p: Page): Promise<{ named: boolean; rows: Row[]; seen: string[] }> => panel(p).evaluate((root: any) => { const w = globalThis as any, d0 = w.document, box = (e: any) => e.getBoundingClientRect(), css = (e: any, pseudo?: string) => w.getComputedStyle(e, pseudo);
  const vis = (e: any) => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && box(e).width > 0;
  const more = [...root.querySelectorAll("details")].find((x: any) => x.open && x.checkVisibility() && /^More( ?\(\d+\))?$/.test(x.querySelector(":scope > summary").innerText.trim())); if (!more) return { named: false, rows: [], seen: ["More isn't open"] };
  const leaves: any[] = [], walk = d0.createTreeWalker(more, 4); let named = false, going = false, head: any;
  for (let n; (n = walk.nextNode());) { const e = n.parentElement, t = n.data.replace(/\s+/g, " ").trim(); if (!t || e.closest("script, style, option") || !vis(e)) continue;
    if (t === "Warnings") { named = going = true; head = e; continue; } if (going && (e.closest("summary") || e.closest(".form-label"))) break; if (going) leaves.push({ e, t, n }); }
  const links = leaves.filter(x => /^(Fix ?›|Try again)$/.test(x.t)), ruler = [...d0.querySelectorAll("#l9-source")].find(vis), edge = ruler ? box(ruler).right : 0;
  const item = (x: any) => { let up = x.e; while (up.parentElement && up.parentElement !== more && !links.some(o => o !== x && up.parentElement.contains(o.e)) && !up.parentElement.contains(head) && !/Order summary/.test(up.parentElement.innerText)) up = up.parentElement; return up; };
  const look = (e: any) => { const s = css(e); return `${s.fontSize} ${s.fontWeight} ${s.color}`; };
  const rows = links.map((x, i) => { const it = item(x), mine = leaves.filter(o => it.contains(o.e) && o !== x && o.t !== "!"), words = mine[0]?.e ?? it, range = d0.createRange(); if (mine[0] && words.contains(x.e)) range.selectNode(mine[0].n); else range.selectNodeContents(words); // the words apart from the link
    const tops: number[] = []; for (const b of range.getClientRects()) if (b.width > 0 && !tops.some(t => Math.abs(t - b.top) < 5)) tops.push(b.top);
    let bang = "none"; for (const e of [it, ...it.querySelectorAll("*")]) for (const pseudo of [undefined, "::before", "::after"]) { const s = css(e, pseudo), sign = pseudo ? s.content.replace(/"/g, "") : e.children.length ? "" : e.textContent.trim(); if (sign !== "!") continue;
      const wide = pseudo ? parseFloat(s.width) : box(e).width, high = pseudo ? parseFloat(s.height) : box(e).height; bang = `${Math.round(wide * 2) / 2}x${Math.round(high * 2) / 2} ${parseFloat(s.borderTopLeftRadius) >= 7 || /%/.test(s.borderTopLeftRadius) ? "round" : "corners " + s.borderTopLeftRadius} ${s.color} on ${s.backgroundColor}`; }
    const before = i ? item(links[i - 1]) : null, border = (e: any, side: string) => { const s = css(e); return parseFloat(s["border" + side + "Width"]) >= 0.5 && s["border" + side + "Style"] !== "none" ? s["border" + side + "Color"] : ""; };
    const cut = words.scrollWidth > words.clientWidth + 1, lb = box(x.e), wb = range.getBoundingClientRect(); range.selectNodeContents(x.e);
    return { words: mine.map(o => o.t).join(" "), title: (words.closest("[title]") && it.contains(words.closest("[title]")) ? words.closest("[title]") : it.querySelector("[title]"))?.getAttribute("title") ?? "", whole: !cut, dots: css(words).textOverflow === "ellipsis" && css(words).overflowX !== "visible", lines: tops.length, text: look(words), bang, link: x.t, linkLook: look(x.e),
      inside: ruler ? Math.round((edge - range.getBoundingClientRect().right) * 2) / 2 : NaN, sameLine: Math.min(lb.bottom, wb.bottom) - Math.max(lb.top, wb.top) > 5, lineAbove: before ? border(it, "Top") || border(before, "Bottom") || "none" : "first" }; });
  return { named, rows, seen: leaves.map(x => x.t) }; });
