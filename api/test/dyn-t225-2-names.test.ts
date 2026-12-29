// T225.2: the names in the window "Insert a value" and its search. Written from the batch page alone.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { valueButtons } from "./helpers/dyn-value-button";
import { openStage, type Stage, type Tab } from "./helpers/t39-stage";
import { NONE, T, WIDTHS, canvasText, checked, design, lineLook, openPlan, openWindow, planted, read, rowsWhole, seen, type, walk, type Win } from "./dyn-t225-page";

/** THE NAMES (S0, 27 Dec): today, from now on. */
const NAMES: Record<string, string> = {
  "Device (mobile or desktop)": "Device type", "Region / state (code)": "Region code", "Region / state": "Region", "Came from (referrer)": "Came from", "Screen id": "Screen ID",
  "Seconds on this screen": "Screen seconds", "Seconds in the funnel": "Funnel seconds", "Label set by an answer": "Answer label", "Position in ranked list": "List position", "Items shown in ranked list": "List items",
  "Plan length in days": "Plan length", "Offer selection method": "Offer method", "Coupon id (payment provider)": "Provider coupon ID", "First or returning purchase": "Purchase kind",
  "Came back from payment without paying": "Left payment", "Bought an add-on on this visit": "Add-on bought", "Final predicted value after add-ons": "Final predicted value", "Measurement ID of this site": "Measurement ID",
  "All ad details (first and latest)": "All ad details", "Visitor id": "Visitor ID", "Discount code from the link": "Link discount code", "Referral code from the link": "Link referral code",
  "Screen name for reports": "Report screen name", "A/B version name for reports": "Report version name", "Facebook click id": "Facebook click ID", "Google click id": "Google click ID", "TikTok click id": "TikTok click ID",
  "Facebook browser id": "Facebook browser ID", "AppLovin click id (aleid)": "AppLovin click ID", "AppLovin click id (alart)": "AppLovin alternate ID"
};
/** Today's list as at 4bd70550a: group, today's name, example. Recorded from the window itself, never from the code. */
// No example where it follows the date, and none for Months left: the page gives it a new one (3.33).
const TODAY: [group: string, name: string, example: string][] = [
  ["Earlier answers", "Motivation", ""],
  ["Ready-made", "Today", ""],
  ["Ready-made", "This year", ""],
  ["Ready-made", "Country", "US"],
  ["Ready-made", "Region / state (code)", "CA"],
  ["Ready-made", "Region / state", "California"],
  ["Ready-made", "City", "Los Angeles"],
  ["Ready-made", "Device", "Mobile"],
  ["Ready-made", "Device (mobile or desktop)", "mobile"],
  ["Ready-made", "Operating system", "iOS"],
  ["Ready-made", "Language", "English"],
  ["Ready-made", "Page address", "/lg"],
  ["Ready-made", "Came from (referrer)", "https://example.com/"],
  ["Ready-made", "Browser", "Safari"],
  ["Ready-made", "A/B variant", "A"],
  ["Ready-made", "Screen number", "2"],
  ["Ready-made", "Screen id", "results"],
  ["Ready-made", "Questions answered", "3"],
  ["Ready-made", "Seconds on this screen", "12"],
  ["Ready-made", "Seconds in the funnel", "60"],
  ["Ready-made", "Label set by an answer", "Example"],
  ["Ranked list", "Position in ranked list", "1"],
  ["Ranked list", "Items shown in ranked list", "5"],
  ["Checkout", "Chosen plan", "Weekly walking plan"],
  ["Checkout", "Plan ID", "lgpi_01J9W5TBHJ2WVSVKBK3X9W3N9A"],
  ["Checkout", "Plan key", "four"],
  ["Checkout", "Today's price", "29"],
  ["Checkout", "Regular price", "36.25"],
  ["Checkout", "Plan length in days", "28"],
  ["Checkout", "Discount percentage", "20"],
  ["Checkout", "Currency", "USD"],
  ["Checkout", "Offer status", "available"],
  ["Checkout", "Has purchased", "false"],
  ["Checkout", "Transaction ID", "sub_plan"],
  ["Checkout", "Amount charged", "29"],
  ["Checkout", "Charged currency", "USD"],
  ["Checkout", "Add-on name", "Move Club Coaching"],
  ["Checkout", "Add-on amount", "14.95"],
  ["Checkout", "Payment provider", "stripe"],
  ["Checkout", "Offer selection method", "fixed"],
  ["Checkout", "Link code", "SOURCE20"],
  ["Checkout", "Link code type", "discount"],
  ["Checkout", "Coupon id (payment provider)", "Z4OV52SU"],
  ["Checkout", "Plan type", "4_week"],
  ["Checkout", "First or returning purchase", "first"],
  ["Checkout", "Payment method", "card"],
  ["Checkout", "Last payment error", "Card declined"],
  ["Checkout", "Card funding type", "credit"],
  ["Checkout", "Predicted value", "93"],
  ["Checkout", "Came back from payment without paying", "false"],
  ["Checkout", "Bought an add-on on this visit", "false"],
  ["Checkout", "Final predicted value after add-ons", "112"],
  ["App account", "Account email", "alex@example.com"],
  ["App account", "Already a customer", "false"],
  ["App account", "App user ID", "customer-123"],
  ["Visitor", "Session ID", "ec37e808-99ac-4b4a-9e0a-0dbe22c35015"],
  ["Visitor", "Device ID", "5a109159-b0a2-46c0-8fb6-7b980d0db2a3"],
  ["Visit", "Measurement ID of this site", "G-AB12CD34EF"],
  ["Visit", "All ad details (first and latest)", "source, campaign and click ids"],
  ["Visit", "Visitor id", "visitor-123"],
  ["Visit", "Test visit", "false"],
  ["Visit", "Discount code from the link", "WELCOME10"],
  ["Visit", "Referral code from the link", "WALK2026"],
  ["Visit", "Screen name for reports", "Example"],
  ["Visit", "A/B version name for reports", "Example"],
  ["Ad tracking", "First ad source", "Instagram"],
  ["Ad tracking", "First ad medium", "Social"],
  ["Ad tracking", "First ad campaign", "Spring walking plan"],
  ["Ad tracking", "First ad content", "Walking video"],
  ["Ad tracking", "First ad term", "walking"],
  ["Ad tracking", "Latest ad source", "Instagram"],
  ["Ad tracking", "Latest ad medium", "Social"],
  ["Ad tracking", "Latest ad campaign", "Spring walking plan"],
  ["Ad tracking", "Latest ad content", "Walking video"],
  ["Ad tracking", "Latest ad term", "walking"],
  ["Ad tracking", "Facebook click id", "click-123"],
  ["Ad tracking", "Google click id", "click-123"],
  ["Ad tracking", "TikTok click id", "click-123"],
  ["Ad tracking", "AppLovin click id (aleid)", "click-123"],
  ["Ad tracking", "AppLovin click id (alart)", "click-123"],
  ["Ad tracking", "Facebook browser id", "fb.1.1700000000000.123"],
  ["Ad tracking", "Facebook click cookie", "fb.1.1700000000000.example"],
  ["Calculations", "Months left", ""]
];

let stage: Stage;
beforeAll(async () => { stage = await openStage({ runtimeAssets: true }); }, T);
afterAll(async () => { await stage?.close(); });

function names(w: Win): string[] {
  const out: string[] = [], got = w.rows.map(r => r.name);
  const missing = Object.values(NAMES).filter(n => !got.includes(n)), old = Object.keys(NAMES).filter(n => got.includes(n));
  if (missing.length) out.push(`${missing.length} new names are missing: ${missing.join(", ")}`);
  if (old.length) out.push(`${old.length} old names are still there: ${old.join(", ")}`);
  const long = got.filter(n => n.split(" ").length > 3 && !old.includes(n));
  if (long.length) out.push(`more than three words: ${long.join(", ")}`);
  if (!missing.includes("AppLovin click ID") && !missing.includes("AppLovin alternate ID") && got.indexOf("AppLovin click ID") > got.indexOf("AppLovin alternate ID")) out.push("AppLovin alternate ID stands before AppLovin click ID");
  const months = w.rows.find(r => r.name === "Months left");
  if (months?.whole !== "Months left · 3.33") out.push(`Months left reads ${JSON.stringify(months?.whole)}, not "Months left · 3.33"`);
  return out;
}
/** Each value of today's list, under its new name: in its old group, with its old example. */
function kept(w: Win, list: typeof TODAY): string[] {
  const out: string[] = [];
  for (const [g, today, example] of list) {
    const row = w.rows.find(r => r.name === (NAMES[today] ?? today)) ?? w.rows.find(r => r.name === today);
    if (!row) { out.push(`${today} is gone`); continue; }
    if (row.group.toLowerCase() !== g.toLowerCase()) out.push(`${row.name} stands in ${row.group}, not in ${g}`);
    if (/…$/.test(row.example) && example.startsWith(row.example.slice(0, -1)) && row.title.includes(example)) continue; // shortened in the text itself, whole in the title
    if (example && row.example !== example) out.push(`${row.name}: its example is ${JSON.stringify(row.example)}, not ${JSON.stringify(example)}`);
  }
  return out;
}
const found = (w: Win, want: string[], groups?: string[]) => [
  ...(JSON.stringify(w.rows.map(r => r.name)) === JSON.stringify(want) ? [] : [`${JSON.stringify(w.boxValue)} finds ${JSON.stringify(w.rows.map(r => r.name))}, not ${JSON.stringify(want)}`]),
  ...(!groups || JSON.stringify(w.groups.map(g => g.t.toLowerCase())) === JSON.stringify(groups) ? [] : [`${JSON.stringify(w.boxValue)}: the groups are ${JSON.stringify(w.groups.map(g => g.t))}`]),
  ...(w.others.length ? [`${JSON.stringify(w.boxValue)}: beside them ${JSON.stringify(w.others.map(o => o.t))}`] : [])];
/** Types and waits until the list stands still. */
async function searched(p: Tab, words: string): Promise<Win> {
  await type(p, words); let last = "", still = 0;
  return seen(p, w => { const now = JSON.stringify([w.boxValue, w.rows.map(r => r.name), w.others.map(o => o.t)]); still = now === last ? still + 1 : 0; last = now; return w.boxValue === words && still >= 4; }, `the list for ${words}`);
}

describe.each(WIDTHS)("%ipx", width => {
  it("T364.4-11 value finder requires the whole visible button", async () => {
    const p = await stage.open(width);
    try {
      const area = p.locator("body");
      for (const html of ["", "<button hidden>{+}</button>", "<button style='opacity:0'>Insert value</button>",
        "<button aria-label='Insert value'>Insert</button>", "<button>Insert value here</button>", "<button>More {+}</button>"]) {
        await p.setContent(html + "<button>Format</button>");
        await expect(valueButtons(area), html).rejects.toThrow("No visible value button");
      }
      for (const word of ["{+}", "Insert value"]) {
        await p.setContent(`<button>Format</button><button>${word}</button>`);
        const found = await valueButtons(area);
        expect(found).toHaveLength(1);
        expect(await found[0]!.innerText()).toBe(word);
      }
    } finally { await p.context().close(); }
  }, T);
  it("T225.2 row 1 every new name in its group, no old one, each on one line and whole, the examples as they were", () => {
    let p: Tab | undefined;
    return checked("T225.2 row 1", () => p, async c => {
      p = await openPlan(stage, await walk(stage), width);
      const q = p, w = await openWindow(q);
      if (process.env.DESIGN_PICS) { mkdirSync(join(process.env.DESIGN_PICS, "red"), { recursive: true }); writeFileSync(join(process.env.DESIGN_PICS, "red", "list.json"), w.rows.map(r => JSON.stringify([r.group, r.name, r.example, r.screen, r.title, r.cut])).join("\n")); }
      c.all(names(w)); c.all(rowsWhole(w));
      const cookie = w.rows.find(r => r.name === "Facebook click cookie");
      c.ok("Facebook click cookie is there", !!cookie);
      if (width === 390 && cookie) c.ok("at 390 the example of Facebook click cookie ends in …", cookie.cut && cookie.dots, cookie);
      const all = async () => { const x = await read(q); return [...names(x), ...rowsWhole(x)]; };
      const rename = (from: string, to: string): [string, string] => [`{ const e = rowEls.find(r => clean(r.innerText).startsWith(${JSON.stringify(from)})), t = pieces(e)[0].node; window.__t225 = [t, t.data]; t.data = t.data.replace(${JSON.stringify(from)}, ${JSON.stringify(to)}); }`, "window.__t225[0].data = window.__t225[1];"];
      await planted(q, c, "Words", `T225.2 row 1, ${width}: a name of five words`, ...rename("Months left", "Months that are still left"), all);
      await planted(q, c, "Phone and computer", `T225.2 row 1, ${width}: a value on two lines`, `{ const e = rowEls.find(r => clean(r.innerText).startsWith('Months left')); window.__t225 = [e, e.getAttribute('style')]; for (const x of [e, ...e.querySelectorAll('*')]) { x.style.setProperty('white-space', 'normal', 'important'); } e.style.setProperty('width', '70px', 'important'); e.style.setProperty('min-width', '0', 'important'); }`,
        "{ const [e, s] = window.__t225; for (const x of e.querySelectorAll('*')) x.style.removeProperty('white-space'); s ? e.setAttribute('style', s) : e.removeAttribute('style'); }", all);
      await q.context().close();
    });
  }, T);

  describe("the list as at 4bd70550a", () => {
    // Today's groups, names and examples, a part a case. Until they are recorded each part is red and prints what the window holds.
    const PARTS = 5; let got: Promise<Win> | undefined;
    const list = () => got ??= (async () => { const p = await openPlan(stage, await walk(stage), width); try { return await openWindow(p); } finally { await p.context().close(); } })();
    it.each(Array.from({ length: PARTS }, (_, i) => i))("T225.2 row 1 today's names, groups and examples, part %i", part => checked("T225.2 row 1 list", () => undefined, async c => {
      const w = await list();
      if (TODAY.length) { const size = Math.ceil(TODAY.length / PARTS); return c.all(kept(w, TODAY.slice(part * size, (part + 1) * size))); }
      let last = ""; const line = w.rows.map(r => { const g = r.group === last ? "" : `[${r.group}] `; last = r.group; return `${g}${r.name}=${r.example}`; }).join("; ");
      throw new Error(`not recorded (${line.length}): ${line.slice(part * 820, (part + 1) * 820)}`);
    }), T);
  });

  it("T225.2 row 2 the search finds a group, a new name, both Facebook clicks, and nothing for zzz", () => {
    let p: Tab | undefined;
    return checked("T225.2 row 2", () => p, async c => {
      p = await openPlan(stage, await walk(stage), width);
      const q = p; await openWindow(q);
      await c.step("earlier", async () => { c.all(found(await searched(q, "earlier"), ["Motivation"], ["earlier answers"])); });
      await c.step("device type", async () => { c.all(found(await searched(q, "device type"), ["Device type"])); });
      await c.step("facebook click", async () => {
        const w = await searched(q, "facebook click"), order = w.rows.map(r => r.name).sort().reverse(); // the page gives no order of the two
        c.is("facebook click finds", order, ["Facebook click cookie", "Facebook click ID"].sort().reverse());
        c.is("facebook click: other lines", w.others.map(o => o.t), []);
        if (w.rows.length) await planted(q, c, "Words", `T225.2 row 2, ${width}: a third value for facebook click`, `const n = rowEls[0].cloneNode(true); n.setAttribute('data-t225-more', ''); rowEls[0].after(n);`, "document.querySelector('[data-t225-more]')?.remove();", async () => found(await read(q), w.rows.map(r => r.name)));
      });
      await c.step("zzz", async () => { c.all(lineLook(await searched(q, "zzz"), NONE).filter(f => !/px, not|colour|weight/.test(f))); }); // its look is T225.1 row 2
      await q.context().close();
    });
  }, T);

  for (const [screen, words] of [["values-search", "facebook click"], ["values-none", "zzz"]] as const) describe(screen, () => {
    design(screen, width, async () => {
      const page = await openPlan(stage, await walk(stage), width), phone = await canvasText(page);
      await openWindow(page); await searched(page, words);
      return { page, phone };
    }, "");
  });
});
