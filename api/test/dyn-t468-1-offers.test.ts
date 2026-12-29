import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  EDITOR, editor, go, openStage,
   type Obj, type Page, type Stage, type Tab,
} from "./helpers/t41-stage";
import { button } from "./helpers/t39-stage";
const offers = ["Oak", "Pine"] as const;
type Offer = typeof offers[number];
async function makePair(s: Stage) {
  const quote = await s.send("POST", "/quotes", {
    quote_name: "Trees", funnel_name: "Trees", activity: "quote_funnel", verticals: ["life"], status: "active",
  });
  const pair = await s.send("POST", "/auctions", {
    auction_name: "Pair", quote_id: s.rowId("leadgen_quotes", quote.public_id), status: "active",
  });
  const ids = {} as Record<Offer, string>;
  for (const name of offers) {
    const period = { count: 4, unit: "week" };
    const product = { key: "new_1", kind: "subscription", addon: false, name: name === "Oak" ? "Basic" : "Plus",
      regular_cents: name === "Oak" ? 2499 : 1999, interval: period, period, provider_ref: "price_" + name, labels: [] };
    const made = await s.send("POST", "/dyn/l8/offers", {
      name, provider: "stripe", mode: "live", status: "active", products: [product], price_lists: [],
      codes: { from_link: false, items: [] }, payment_settings: { identity: "email", plan_source: "offer", ltv: { enabled: false } },
      settings: { currency: { code: "USD", show: "offer", rates: [] }, wallets: { apple_pay: false, google_pay: false, paypal: false },
        labels: [], ltv: { enabled: false, cache_seconds: 0, timeout_ms: 2000 } },
    });
    ids[name] = String(made.id);
  }
  return { id: String(pair.public_id), ids };
}

const saveShares = (p: Page) => button(p, "Save shares");
const saved = (p: Page) => p.getByText(/^\s*[✓✔]?\s*Saved\b/i).filter({ visible: true }).first().waitFor();
const offerLink = (p: Page, name: Offer) => p.getByRole("link", { name, exact: true });
const group = (p: Page, name: Offer) => offerLink(p, name).locator(
  'xpath=ancestor::*[.//input[not(@type="hidden")] and .//button[contains(normalize-space(.),"Remove")]][1]');
const share = (p: Page, name: Offer) => group(p, name).locator('input:not([type=hidden]):visible');

async function enter(p: Page, oak: string, pine: string) {
  await share(p, "Oak").fill(oak);
  await share(p, "Pine").fill(pine);
  await share(p, "Pine").press("Tab");
}
async function numbers(p: Page) {
  return Promise.all(offers.map(name => share(p, name).inputValue()));
}
async function setupShares(p: Tab, id: string) {
  await go(p, `${EDITOR}/admin/leadgen/auction/${id}/edit`);
  await p.locator("button:visible").filter({ hasText: /^\s*Offers\s*$/ }).first().click(); // the split's own tab, not the menu's link
  await button(p, /^Product offers in this split/).click();
  await p.waitForURL(url => url.pathname.endsWith(`/dyn/l8/auctions/${id}`));
  await button(p, "Save shares").waitFor();
  async function commit(press: () => Promise<unknown>) {
    const [reply] = await Promise.all([
      p.waitForResponse(r => r.request().method() !== "GET" && new URL(r.url()).pathname.endsWith("/members")),
      press(),
    ]);
    expect(reply.ok(), `setup save ${reply.status()}`).toBe(true);
    await saved(p);
  }
  for (const name of offers) {
    const picker = p.locator("select:visible").filter({ has: p.locator("option").filter({ hasText: name }) }).first();
    const value = await picker.locator("option").filter({ hasText: name }).first().getAttribute("value");
    await picker.selectOption(value!);
    await commit(() => button(p, /^\+?\s*Add\b/i).click());
    await offerLink(p, name).waitFor();
  }
  await enter(p, "0", "100");
  await commit(() => saveShares(p).click());
  await p.reload();
  await offerLink(p, "Pine").waitFor();
}

// Playwright visibility alone accepts a box outside the window and a number with its first digit clipped.
// Inspect the whole offer before focusing anything. Scroll down only, never bring an x coordinate into view.
async function inSight(p: Page, wanted: string[]) {
  expect.soft(await numbers(p)).toEqual(wanted);
  for (const name of offers) {
    const row = group(p, name);
    expect.soft(await row.getByRole("link", { name: /^(Oak|Pine)$/ }).count(), name).toBe(1);
    const report = await row.evaluate(async (root: any, name) => {
      const doc = root.ownerDocument, w = doc.defaultView;
      const visible = (e: any) => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && e.getClientRects().length;
      const field = [...root.querySelectorAll("input")].find(visible);
      const link = [...root.querySelectorAll("a")].find(e => visible(e) && e.innerText.trim() === name);
      const remove = [...root.querySelectorAll("button")].find(e => visible(e) && /Remove/i.test(e.innerText));
      const parts: [string, any][] = [["offer", link], ["share", field], ["remove", remove]];
      for (const word of ["Stripe", "Live"]) {
        const re = new RegExp("\\b" + word + "\\b", "i");
        const at = [...root.querySelectorAll("*")].reverse().find(e => visible(e) && re.test(e.innerText));
        parts.push([word, at]);
      }
      const issues: string[] = [], boxes: Record<string, number[]> = {};
      // Desktop uses the matching column heading. On phones the heading is clipped
      // and the input cell draws its own label. Check its box along with the input.
      const cell = field.closest("td");
      const heading = cell?.closest("table")?.tHead?.rows[0]?.cells[cell.cellIndex];
      const before = cell && w.getComputedStyle(cell, "::before");
      const shareText = /^Share\s*%$/i;
      const drawn = (css: any) => css.display !== "none" && css.visibility === "visible"
        && Number(css.opacity) > 0 && parseFloat(css.fontSize) > 0 && css.color !== "rgba(0, 0, 0, 0)";
      const hasText = (e: any) => e && visible(e) && drawn(w.getComputedStyle(e)) && shareText.test(e.innerText.trim());
      if (before && drawn(before) && shareText.test(before.content.replace(/^["']|["']$/g, "")))
        parts.push(["Share %", cell]);
      else if (hasText(cell)) parts.push(["Share %", cell]);
      else if (hasText(heading)) parts.push(["Share %", heading]);
      else issues.push("missing visible Share % label");
      const bottom = Math.max(...parts.filter(([, e]) => e).map(([, e]) => e.getBoundingClientRect().bottom));
      if (bottom > w.innerHeight) {
        w.scrollBy({ top: Math.ceil(bottom - w.innerHeight + 12), behavior: "instant" });
        await new Promise<void>(resolve => w.requestAnimationFrame(() => resolve()));
      }
      for (const [what, e] of parts) {
        if (!e || !visible(e)) { issues.push(what + " missing"); continue; }
        const r = e.getBoundingClientRect();
        boxes[what] = [r.left, r.top, r.right, r.bottom];
        if (r.left < -0.5 || r.top < -0.5 || r.right > w.innerWidth + 0.5 || r.bottom > w.innerHeight + 0.5)
          issues.push(what + " outside viewport");
        for (let a = e.parentElement; a && a !== doc.body; a = a.parentElement) {
          const css = w.getComputedStyle(a), b = a.getBoundingClientRect();
          if (css.overflowX !== "visible" && (r.left < b.left - 0.5 || r.right > b.right + 0.5))
            issues.push(what + " clipped horizontally");
          if (css.overflowY !== "visible" && (r.top < b.top - 0.5 || r.bottom > b.bottom + 0.5))
            issues.push(what + " clipped vertically");
          if (a.scrollLeft) issues.push("horizontal scroll");
        }
        const front = doc.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        if (!e.contains(front)) issues.push(what + " covered");
        if (e.scrollWidth > e.clientWidth + 1 && e.clientWidth) issues.push(what + " overflows");
      }
      if (w.scrollX) issues.push("window scrolled sideways");
      const ctx = doc.createElement("canvas").getContext("2d"), css = w.getComputedStyle(field);
      ctx.font = css.font || css.fontSize + " " + css.fontFamily;
      const room = field.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight);
      const digits = ctx.measureText(field.value).width;
      if (room < digits || field.scrollLeft) issues.push("digits clipped");
      return { boxes, room, digits, issues };
    }, name);
    console.log("T83.2", name, report);
    expect.soft(report.issues, name).toEqual([]);
    expect.soft(await share(p, name).isEditable(), name).toBe(true);
    expect.soft(await button(row, /Remove/i).isEnabled(), name).toBe(true);
  }
}
import { showPartner, clickBox, openLead, cardBox, press, savedFaults, reload } from "./helpers/dyn-t270";
import { typeIn } from "./helpers/dyn-t244-offer";
import { spring } from "./helpers/dyn-t430-events";
import { inWorld, opened, js, TAG } from "./helpers/dyn-t129-page";

for (const [i,width] of ([375,390,1280] as const).entries()) describe("piece " + (3+i), () => {
  let s:Stage, p:Tab, pair:Awaited<ReturnType<typeof makePair>>;
  beforeAll(async () => {
    s = await openStage({ seedOffers: false, hasTouch: true });
    pair = await makePair(s);
    p = await editor(s, width);
    await p.addInitScript(() => { (globalThis as Obj).history.scrollRestoration = "manual"; });
    await setupShares(p, pair.id);
  }, 90000);
  afterAll(async () => { await s?.close(); });
  it(`T468.1-2 P10:R7-301 both shares before focus ${width}`, async () => {
    expect(p.viewportSize()?.width).toBe(width);
    await inSight(p, ["0","100"]);
  });
  if(width===375)return;
  it(`T468.1-1 P10:R7-477 split picker, IDs, shares and visitor ${width}`, async () => {
    const saved = await s.send("GET","/dyn/l8/auctions/"+pair.id);
    for (const name of offers) {
      const href = await offerLink(p,name).getAttribute("href");
      expect.soft(href, name+" picked").toContain(pair.ids[name]);
      expect.soft(JSON.stringify(saved)).toContain(pair.ids[name]);
    }
    await p.locator("#l8-country").fill("US");
    await p.locator("#l8-visitor").fill("trees-468");
    const [reply] = await Promise.all([p.waitForResponse(r=>r.url().endsWith("/try")),button(p,"Try").click()]);
    expect(reply.status()).toBe(200);
    expect((await reply.json()).offer.name).toBe("Pine");
    await p.locator("[data-l8-try-result]").filter({hasText:/Pine.*(Selected by share|Only eligible offer)/}).waitFor();
  },20000);
  it(`T468.1-3 P10:R7-427 subscription, trial, renewal, one-time add-on and sale ${width}`, async () => {
    const a = await editor(s,width);
    try {
      const url = "/dyn/l8/offers/"+pair.ids.Oak;
      await go(a, EDITOR+"/admin/leadgen"+url);
      const products = a.locator("[data-l8-product]");
      const basic = products.first();
      const expand = async () => {
        const more = basic.locator("details:not([open])>summary:visible");
        if(await more.count()) await more.first().click();
      };
      await expand();
      await basic.locator("[name=unit]").selectOption("month");
      await basic.locator("[name=trial_days]").fill("7");
      await basic.locator("[name=first]").fill("5");
      await button(a,"Add product").click();
      const extra = products.last();
      await extra.locator("[name=product_name]").fill("Guide");
      await extra.locator("[name=kind]").selectOption("one_time");
      await extra.locator("[name=addon]").check();
      await extra.locator("[name=regular]").fill("2.50");
      const [reply] = await Promise.all([a.waitForResponse(r=>r.request().method()==="PUT"&&r.url().endsWith(url)),
        button(a,"Save offer").first().click()]);
      expect(reply.status(),(await reply.text()).slice(0,140)).toBe(200);
      const row = await s.send("GET",url);
      expect((row.offer??row).products).toMatchObject([
        {kind:"subscription",first_cents:500,trial_days:7,interval:{unit:"month"}},
        {kind:"one_time",addon:true,regular_cents:250,interval:{unit:"once"}}
      ]);
      await a.reload(); await expand();
      expect(await basic.locator("[name=trial_days]").inputValue()).toBe("7");
      expect(await extra.locator("[name=addon]").isChecked()).toBe(true);
    } finally { await a.close(); }
  },60000);
});

for (const [i,width] of ([390,1280] as const).entries()) describe("piece "+(6+i), () => {
  it(`T468.1-9 P10:R8-124 lead bid and partner price ${width}`,async()=>{
    const l=await openLead(width);
    try {
      await typeIn(l.page,cardBox(l.page),"19,99");
      const result=await press(l,"19,99","");
      expect(savedFaults(result,19.99)).toEqual([]);
      await reload(l);
      expect((await cardBox(l.page).inputValue()).replace(",",".")).toBe("19.99");
      await showPartner(l); await typeIn(l.page,await clickBox(l),"9.25");
      expect(savedFaults(await press(l,"9.25 per click",""),19.99,9.25)).toEqual([]);
    } finally { await l.close(); }
  },60000);
  it(`T468.1-4 P10:R7-469 event plan row, column and screen choices ${width}`,async()=>{
    const w=await spring(width);
    try {
      const row=w.grid.locator("tr").filter({hasText:"Purchase"});
      for(const scope of [row.locator("th").first(), w.grid.locator("thead th").filter({hasText:"Shop"})]){
        const toggle=scope.locator('input[type=checkbox],[role=switch],[aria-pressed]').first();
        const state=()=>toggle.evaluate((e:any)=>e.checked??e.getAttribute("aria-checked")??e.getAttribute("aria-pressed"));
        const on=await state(); await toggle.click(); expect(await state()).not.toEqual(on);
        await toggle.click(); expect(await state()).toEqual(on);
      }
      await row.getByText("Red",{exact:true}).click();
      const screens=w.p.getByText(/specific screens|choose screens|selected screens/i).filter({visible:true}).first();
      await screens.click();
      await w.p.getByText("Details",{exact:true}).filter({visible:true}).first().click();
      await button(w.p,"Save cell").click();
      await w.p.locator("[data-l11-save]:visible").click();
      await w.p.locator("[data-l11-status]:visible").filter({hasText:/Saved/}).waitFor();
    } finally {await w.close();}
  },90000);
  it(`T468.1-17 P10:R8-176 site-wide, read-only postbacks and Conversions ${width}`,()=>inWorld(width,{have:["Post"]},async(_w,page)=>{
    if (await js<boolean>(page, `T129.hit(T129.folds(T129.root()).find(f => /^site connections/i.test(T129.text(f)) && !T129.isOpen(f)))`)) { await page.locator("[data-t129-hit]").click(); await page.waitForTimeout(300); }
    const read = async () => { const t = await js<string[]>(page, `["larch", "birch"].map(n => { const e = T129.q("*").find(e => new RegExp("^" + n + "\\\\b", "i").test(T129.own(e))); if (!e) return n + " isn't there"; let p = e; while (p.parentElement && !/\\b(on|off)\\b/i.test(T129.text(p).replace(/connection/ig, "")) && T129.text(p).length < 80) p = p.parentElement; return T129.text(p).slice(0, 80); })`);
      return [/\bon\b/i.test(t[0]!) && !/\boff\b/i.test(t[0]!) ? "" : "larch (stored on) reads: " + t[0], /\boff\b/i.test(t[1]!) ? "" : "birch (stored 0) reads: " + t[1]].filter(Boolean); };
    expect(await read()).toEqual([]);
    const link=page.getByRole("link",{name:/Conversions/i}).filter({visible:true}).first();
    const region=link.locator("xpath=ancestor::*[contains(.,'Larch') or contains(.,'larch')][1]");
    expect(await region.count()).toBe(1);
    expect(await region.locator("input:enabled,select:enabled,textarea:enabled,[role=switch]").count()).toBe(0);
    const destination=await link.getAttribute("href");
    expect(destination).toMatch(/conversion/i);
    await link.click();
    await page.waitForURL(url=>url.href.includes(destination!));
  }),60000);
  it(`T468.1-18 P10:R8-175 one read-only site measurement ID across both editors ${width}`,()=>inWorld(width,{have:["Moss","Adler"]},async(w,page)=>{
    for(const name of ["Moss","Adler"]){
      await opened(w,name);
      const box=page.locator("[data-l11-editor]:visible");
      expect(await box.innerText()).toContain(TAG);
      expect(await box.getByRole("link",{name:/Publish|Per site/i}).count()).toBeGreaterThan(0);
      expect(await js(page,`Array.from(T129.box().querySelectorAll("input,textarea,select,[contenteditable=true]")).filter(e=>!e.disabled&&!e.readOnly&&(/measurement[ _-]*id|ga4_measurement_id/i.test([e.name,e.id,e.placeholder,e.getAttribute("aria-label"),e.closest("label")?.innerText].join(" "))||e.value===${JSON.stringify(TAG)})).map(e=>e.outerHTML.slice(0,100))`)).toEqual([]);
    }
  }),60000);
});
import "./helpers/dyn-t468-timer";
