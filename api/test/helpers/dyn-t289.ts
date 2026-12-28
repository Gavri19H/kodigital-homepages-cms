// T289: the window of an offer rule, on an auction's Offer rules. Written from the page of the order alone.
// The set-up and the page are T249's; boxes are found by the words a person sees, a choice by its bar and its word.
import type { Page } from "playwright";
import { next, openStage, words, type Obj } from "./t39-stage";
import { AUCTION, LINE, LONG, WINDOW, check, here as page, inWindow, look, mark, notWhole, settle, until, type Here, type Rule, type World } from "./dyn-t249";

export { AUCTION, LINE, LONG, WINDOW, type Page };
export const REFUSED = "Changed in another window. Copy your change, reload, then save again.";
/** Longer than the list Redirect to offer, with an address of its own. */
export const LONG_OFFER = "Winter loans for small businesses with more than two years behind them", SHORT_OFFER = "Example B";
export const CONDITION = { groups: [{ field: "utm_source", op: "eq", value: "winter" }] };
const N = JSON.stringify;

/* ---------- the world of one trial ---------- */
export async function world() {
  const s = await openStage({ seedOffers: false, runtimeAssets: true, usVisitor: true });
  const shared = await s.section("First", [words("First"), next()]), own = await s.section("Plans", [words("Plans"), next()]);
  const q = await s.funnel("Fresh start", shared, [own]);
  const offer = async (offer_name: string, banner_url_template: string | null) => {
    const made = await s.send("POST", "/offers", { offer_name, activity: "quote_funnel", vertical: "finance", placements: ["default"], offer_type: "cpl",
      conversion_tracking_method: "s2s_postback", calls_provider_api: false, bid_source: "static", static_bid_value: 5, cap_enabled: false, status: "active", banner_url_template });
    const id = Number(made.id); s.db.prepare("UPDATE leadgen_offers SET banner_url_template = ? WHERE id = ?").run(banner_url_template, id); return id;
  };
  const offers = { long: await offer(LONG_OFFER, "https://partner.example.com/apply?sub={click_id}"), short: await offer(SHORT_OFFER, null) };
  const auction = String((await s.send("POST", "/auctions", { auction_name: AUCTION, quote_id: s.rowId("leadgen_quotes", q.id), status: "active" })).public_id);
  const base = `/variants/${q.variant}/rules`;
  const make = async (rule_name: string, rule_type: string, priority: number, status = "active", more: Obj = {}) =>
    String((await s.send("POST", base, { rule_name, rule_type, priority, status, match_mode: "all", conditions_json: { groups: [] }, ...more })).public_id);
  const winter = await make("Winter", "eligibility", 1), renters = await make("No renters", "disqualification", 3);
  const long = await make(LONG, "auction_entry", 7, "disabled", { conditions_json: CONDITION });
  const rules = () => s.db.prepare("SELECT * FROM leadgen_funnel_rules ORDER BY id").all() as Rule[];
  const one = (id: string) => rules().find(r => r.public_id === id);
  const elsewhere = (id: string, change: Obj) => s.send("PATCH", `${base}/${id}`, change);
  return { s, quote: q.id, auction, winter, renters, long, offers, rules, one, make, elsewhere, first: { winter: one(winter), renters: N(one(renters)) },
    there: (change: Obj) => elsewhere(winter, change),
    close: async () => { try { await s.close(); } finally { s.db.close(); } } };
}
export type World289 = Awaited<ReturnType<typeof world>>;
/** The auction's Offer rules, the version picked. */
export async function here(w: World289, width: number): Promise<Here> { const h = await page(w as unknown as World, width); await h.load(); return h; }

/* ---------- the window ---------- */
const told = new Set<string>();
/** Where today's page has something else than the order's bar or caption: said once in the log. */
const today = (says: string) => { if (!told.has(says)) { told.add(says); console.log("T289 | today's page | " + says); } };
const HELP = `const win = document.querySelector("${WINDOW}"), clean = t => (t || "").replace(/\\s+/g, " ").trim();
  const seen = e => { const r = e.getBoundingClientRect(); return e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && r.width > 1 && r.height > 1; };
  const own = e => clean([...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join(" ")).replace(/\\s*[*:]$/, "");
  const CONTROL = "input:not([type=radio], [type=checkbox], [type=hidden], [type=button], [type=submit]), select, textarea";`;

export async function newRule(p: Page) {
  await p.locator("button, a").filter({ hasText: /^\s*\+?\s*New rule\s*$/, visible: true }).first().click();
  await p.locator(WINDOW).filter({ visible: true }).waitFor(); await box(p, "Rule name"); await settle(p);
}
/** Edit of the rule with this name; it waits until the window shows it. */
export const edit = (h: Here, name: string) => h.edit(name);

const OLD_BOX: Record<string, string> = { "Rule name": "name", "Priority": "priority", "Rule type": "type", "Seconds": "seconds", "Redirect to offer": "offer", "Redirect %": "redirect-pct" };
/** The box or list under this SEEN caption; null when neither the caption nor today's box is in sight. */
export async function findBox(p: Page, caption: string) {
  const at = p.locator(`[data-t289-box=${N(caption)}]`);
  const found = await p.evaluate(`(() => { ${HELP}
    for (const e of document.querySelectorAll('[data-t289-box=${N(caption)}]')) e.removeAttribute("data-t289-box"); if (!win) return false;
    const names = [...win.querySelectorAll("*")].filter(e => !e.closest("option, select, textarea, svg, button, script, style") && own(e) === ${N(caption)} && seen(e));
    for (const e of names) { const label = e.closest("label"); let c = label && label.control;
      if (!c && e.id) c = win.querySelector('[aria-labelledby~="' + e.id + '"]');
      for (let x = e; !c && x && x !== win; x = x.parentElement) c = [...x.querySelectorAll(CONTROL)].find(seen);
      if (c && c.matches(CONTROL) && seen(c)) { c.setAttribute("data-t289-box", ${N(caption)}); return true; } }
    return false; })()`) as boolean;
  if (found) return at;
  const old = OLD_BOX[caption] ? p.locator("#lg-frr-" + OLD_BOX[caption]).filter({ visible: true }) : null;
  if (!old || !await old.count()) return null;
  today(`no caption "${caption}" over its box; taken by #lg-frr-${OLD_BOX[caption]}`); return old;
}
export async function box(p: Page, caption: string) {
  const it = await until(p, () => findBox(p, caption), Boolean, 3000); check(it, `the box "${caption}" in the window`, await inside(p)); return it;
}
export const inside = (p: Page) => p.evaluate(`(document.querySelector("${WINDOW}")?.innerText || "no window").replace(/\\s+/g, " ").slice(0, 500)`) as Promise<string>;
export const type = async (p: Page, caption: string, value: string | number) => (await box(p, caption)).fill(String(value));

export const BARS = { "Match": ["Match all", "Match any"], "Status": ["Active", "Disabled"], "When to redirect": ["Before the auction", "After the offer"], "Visitor sees": ["Banner", "Animation"] } as const;
export type Bar = keyof typeof BARS;
/** The same choice on today's page: [round button or list, its value]. */
const OLD_PICK: Record<string, [string, string?]> = { "Match all": ["#lg-frr-match", "all"], "Match any": ["#lg-frr-match", "any"], "Active": ["#lg-frr-status", "active"], "Disabled": ["#lg-frr-status", "disabled"],
  "Before the auction": ["#lg-frr-timing-now"], "After the offer": ["#lg-frr-timing-after"], "Banner": ["#lg-frr-display-banner"], "Animation": ["#lg-frr-display-animation"] };
/** The choices of a bar that are in sight, marked data-t289-pick, and which of them is picked. A label over a round button counts only if it says exactly the word. */
const bar = (p: Page, group: Bar) => p.evaluate(`(() => { ${HELP}
  for (const e of document.querySelectorAll("[data-t289-pick]")) e.removeAttribute("data-t289-pick"); if (!win) return [];
  return ${N(BARS[group])}.flatMap(word => { const e = [...win.querySelectorAll("button, [role=radio], [role=button], label")].find(e => clean(e.innerText) === word && seen(e) && (!e.matches("label") || e.control?.type === "radio"));
    if (!e) return []; e.setAttribute("data-t289-pick", word); const radio = e.matches("label") ? e.control : null;
    const said = radio ? String(radio.checked) : e.getAttribute("aria-pressed") ?? e.getAttribute("aria-checked") ?? e.getAttribute("aria-selected");
    return [{ word, on: said === null ? getComputedStyle(e).backgroundColor === "rgb(27, 58, 92)" : said === "true" }]; }); })()`) as Promise<{ word: string; on: boolean }[]>;
/** The word picked in a bar, "not there" when no such choice is in sight. */
export async function picked(p: Page, group: Bar): Promise<string> {
  const now = await bar(p, group); if (now.length) return now.filter(c => c.on).map(c => c.word).join(" + ") || "none";
  for (const word of BARS[group]) { const [css, value] = OLD_PICK[word]!, e = p.locator(css); if (!await e.count()) continue;
    if (value ? await e.isVisible() && await e.inputValue() === value : await e.evaluate((r: any) => r.checked && r.parentElement.checkVisibility())) return word; }
  return "not there";
}
/** Today's round button: itself where it is drawn, else its words, else (drawn by its row alone) the button pressed in the page. */
async function round(p: Page, css: string, word: string) {
  const e = p.locator(css); if (await e.isVisible()) return e.check();
  const its = p.locator(`label:has(${css}), label[for="${css.slice(1)}"]`).filter({ visible: true }); if (await its.count()) return its.first().click();
  const row = await until(p, () => e.evaluate((r: any) => r.parentElement.checkVisibility()), Boolean, 2000); check(row, `"${word}" in sight`, await inside(p));
  today(`"${word}" has no words of its own to press; its round button is pressed in the page`); await e.evaluate((r: any) => r.click());
}
/** Picks in a bar by its words. On today's page the same choice in its list or by its round button, said in the log. */
export async function pick(p: Page, group: Bar, word: string) {
  check((BARS[group] as readonly string[]).includes(word), `${group} has the choice ${word}`, BARS[group]);
  if (group === "Status") await setMore(p, true);
  if ((await bar(p, group)).some(c => c.word === word)) await p.locator(`[data-t289-pick=${N(word)}]`).click();
  else { const [css, value] = OLD_PICK[word]!, e = p.locator(css); check(await e.count(), `"${word}" of ${group} in the window`, await inside(p));
    today(`no bar ${group}: "${word}" ${value ? "picked in its list" : "by its round button"}`); if (value) await e.selectOption(value); else await round(p, css, word); }
  const now = await until(p, () => picked(p, group), x => x === word, 2000); check(now === word, `${group} shows ${word} after the press`, now);
}
export async function pickType(p: Page, name: "Eligibility" | "Disqualification" | "Auction entry" | "Redirect to offer") {
  await (await box(p, "Rule type")).selectOption({ label: name }); await settle(p); }
export async function pickOffer(p: Page, id: number) { await (await box(p, "Redirect to offer")).selectOption(String(id)); }
export async function addCondition(p: Page, field = "utm_source", op = "eq", value = "winter") {
  await inWindow(p, "\\+ Add condition").last().click();
  await p.locator("[aria-label=Field]:visible").last().selectOption(field); await p.locator("[aria-label=Condition]:visible").last().selectOption(op); await p.locator(".lg-rb-value:visible").last().fill(value);
}

/** The fold More: "none" when the window has none. */
export const more = (p: Page) => p.evaluate(`(() => { ${HELP} if (!win) return "none";
  const e = [...win.querySelectorAll("summary, button, [role=button]")].find(e => /^\\W*More\\W*$/.test(clean(e.innerText)) && seen(e)); if (!e) return "none"; e.setAttribute("data-t289-more", "");
  return (e.matches("summary") ? e.parentElement.open : e.getAttribute("aria-expanded") === "true") ? "open" : "closed"; })()`) as Promise<"open" | "closed" | "none">;
export async function setMore(p: Page, open: boolean) {
  const want = open ? "open" : "closed", now = await more(p); if (now === "none") return today("no fold More"); if (now === want) return;
  await p.locator("[data-t289-more]").click(); const after = await until(p, () => more(p), x => x === want, 2000); check(after === want, `More ${want} after the press`, after); await settle(p);
}

export const saveRule = (h: Here, want: "412" | "stored" = "stored") => h.send(() => inWindow(h.p, "Save rule").click(), want);
export async function cancel(p: Page) { await inWindow(p, "Cancel").click(); await p.locator(WINDOW).waitFor({ state: "hidden" }); }

/** Everything the window shows; Status is read with More open, and More is left as it was. */
export async function shows(h: Here, w: World289) {
  const { p } = h, value = async (caption: string) => { const b = await findBox(p, caption); return b ? b.inputValue() : "not there"; };
  const was = await more(p); await setMore(p, true); const status = await picked(p, "Status"); if (was === "closed") await setMore(p, false);
  const typeBox = await box(p, "Rule type"), offer = await value("Redirect to offer");
  const conditions = await p.locator(WINDOW).evaluate((e: any) => { const all = (css: string) => [...e.querySelectorAll(css)].filter((x: any) => x.checkVisibility()).map((x: any) => x.value);
    const fields = all("[aria-label=Field]"), ops = all("[aria-label=Condition]"), values = all(".lg-rb-value"); return fields.map((f: string, i: number) => [f, ops[i], values[i]].join(" ")).join("; "); });
  return { more: was, name: await value("Rule name"), priority: await value("Priority"), type: await typeBox.evaluate((e: any) => e.selectedOptions[0]?.text.trim() ?? "none") as string,
    match: await picked(p, "Match"), status, conditions, when: await picked(p, "When to redirect"), sees: await picked(p, "Visitor sees"), seconds: await value("Seconds"),
    offer: offer === String(w.offers.long) ? LONG_OFFER : offer === String(w.offers.short) ? SHORT_OFFER : offer, percent: await value("Redirect %") };
}
export type Shown = Awaited<ReturnType<typeof shows>>;

/* ---------- what is stored ---------- */
const pairs = (x: unknown): string[] => { const o = typeof x === "string" ? JSON.parse(x) : x; if (!o || typeof o !== "object") return [];
  return "field" in o ? [[(o as Obj).field, (o as Obj).op, (o as Obj).value].join(" ")] : Object.values(o).flatMap(v => typeof v === "object" ? pairs(v) : []); };
/** The rule without what every rule has of its own: its numbers and its times. */
const whole = (r: Rule): Obj => Object.fromEntries(Object.entries(r).filter(([k]) => !/^(id|public_id|.*_at)$/.test(k)).map(([k, v]) => [k, k === "conditions_json" ? pairs(v).join("; ") : v]));
/** The same rule sent by the API, read and taken out again: every column as it must be stored. */
export async function wanted(w: World289, rule_name: string, rule_type: string, priority: number, more: Obj): Promise<Obj> {
  const id = await w.make(rule_name, rule_type, priority, "active", { conditions_json: CONDITION, ...more }), row = whole(w.one(id)!);
  w.s.db.prepare("DELETE FROM leadgen_funnel_rules WHERE public_id = ?").run(id); return row;
}
/** "" when the rule is stored once and in every column as wanted. */
export function storedFault(w: World289, want: Obj): string {
  const mine = w.rules().filter(r => r.rule_name === want.rule_name); if (mine.length !== 1) return `${String(want.rule_name)} is stored ${mine.length} times, not once`;
  const got = whole(mine[0]!); return Object.keys({ ...want, ...got }).filter(k => N(got[k]) !== N(want[k])).map(k => `${k} is stored as ${N(got[k])}, not ${N(want[k])}`).join("; ");
}

/* ---------- the refusal ---------- */
/** "" when the line stands once, whole, red, under the window's buttons. */
export async function lineFault(p: Page): Promise<string> {
  if (!await until(p, () => mark(p, REFUSED), Boolean, 4000)) return `the line "${REFUSED}" doesn't stand there; the window says: ${await inside(p)}`;
  await settle(p); const o = await look(p, REFUSED, true), out: string[] = [];
  if (!o.open || !o.inWindow) out.push("the line isn't in the open window"); if (o.count !== 1) out.push(`the line stands ${o.count} times`);
  if (!(o.gap >= 0)) out.push(`the line isn't under the buttons: ${o.gap} px from their lower edge`); if (o.colour !== "#c0392b") out.push(`the line is ${o.colour}, not #c0392b`);
  const at = p.locator("[data-t249-line]"), cut = await at.count() === 1 ? await notWhole(at) : "marked more than once"; if (cut) out.push("the line isn't whole in sight: " + cut); return out.join("; ");
}

/* ---------- the three states of CMS DESIGN; the page is loaded, no window open ---------- */
export const STATES = {
  "NEW": async (h: Here) => { await newRule(h.p); },
  "REDIRECT": async (h: Here) => { await newRule(h.p); await pickType(h.p, "Redirect to offer"); await pick(h.p, "When to redirect", "After the offer"); await settle(h.p); },
  /** The rule with the longest name, Disabled, one condition, its Priority changed elsewhere, Save rule refused. */
  "EDIT": async (h: Here, w: World289) => { await edit(h, LONG); await w.elsewhere(w.long, { priority: 9 }); await saveRule(h, "412");
    check(await until(h.p, () => mark(h.p, REFUSED), Boolean, 4000), "the refusal in the window", await inside(h.p)); await settle(h.p); },
};
