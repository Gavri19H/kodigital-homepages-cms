import { afterAll, describe, it } from "vitest";
import type { Page } from "playwright";
import { closeBrowser, openShop } from "./helpers/t29-shop";
import { closeBrowser as closeEditor } from "./helpers/dyn-t74-shop";
import { studioControl } from "./helpers/part-style";
import { screenPage } from "./helpers/t29-operator";
import { judge, picture } from "./helpers/cms-design";
import { checks, design, only, open, panel, pick, reach, reload, shoot, warnings, withWorld } from "./helpers/dyn-t238-shop";
import { settle } from "./helpers/dyn-t238-pieces";
import { check, report, type Results } from "./helpers/dyn-t442-result";

afterAll(async () => { await closeEditor(); await closeBrowser(); });
const widths = [390, 1280] as const;
const sources = "**/dyn/l8/checkout-sources*";
async function look(p: Page, name: string, width: number) {
  await shoot(p, "T442-" + name, width);
  const failures = await design(p, name);
  if (failures.length) throw Error("Open " + name + " → saw " + failures.join(" | ") + ", expected CMS design");
}
for (const width of widths) describe("piece 1", () => {
  it("T442.1-1 S0:CHECKOUT-AUCTION-CUSTOM " + width, () => withWorld(async w => {
    const p = await open(w, "SPARE", width), errors: Results = {};
    const source = panel(p).locator("#l9-source");
    for (const failed of [false, true]) {
      if (failed) {
        await p.route(sources, r => r.fulfill({status:503,json:{}}));
        await reload(p);
      }
      await source.focus();
      await settle(p);
      const selected = await source.evaluate((e:any) => [e.value, e.selectedOptions[0]?.textContent, e.selectedOptions[0]?.disabled]);
      const words = selected[1] + " " + await panel(p).innerText();
      check(errors,"auction","Open Spare, sources " + (failed ? "offline" : "online"),selected,"Spare with a no offer note",
        selected[0] === "auction:" + w.checkout("SPARE").props.source.auction && /Spare/.test(selected[1]) && /no (?:product )?offers?\b/i.test(words) && (failed || !selected[2]));
    }
    report(errors,"auction");
  }), 120000);

  it("T442.1-2 S0:CHECKOUT-WARNINGS-SMALL " + width, () => withWorld(async w => {
    const rows: Results = {};
    let release!: () => void, phase = 0;
    const gate = new Promise<void>(done => { release = done; });
    const findings = [
      {rule:"space_twice",message:"“LONGBUY”: a part has its own “Space above and below” and a Spacer next to it, so both spaces add up. Remove the Spacer, or set that space back to “Section gap”."},
      {rule:"timer_unreadable",message:"Timer digits are hard to read on this theme (2:1, needs 4.5:1)"}
    ].map(row => ({...row, key:row.rule, level:"warning", tab:"style", section:w.sections.LONGBUY.ref, qid:"longbuy_checkout"}));
    const p = await open(w,"LONGBUY",width, at => checks(at,async r => {
      if (!phase) await gate;
      return r.fulfill(phase === 1 ? {status:500,json:{}} : {json:{findings:phase ? [] : findings}});
    }));
    const top = () => panel(p).locator("summary").filter({hasText:/^\s*Order summary/}).first().evaluate((e:any) => e.getBoundingClientRect().top - e.closest("[data-insp-root]").getBoundingClientRect().top);
    let before: number;
    try { await only(p,["More"]); before = await top(); } finally { release(); }
    for(let i=0;i<100 && (await warnings(p)).rows.length!==2;i++) await p.waitForTimeout(50);
    await settle(p);
    const after = await top(), saw = await warnings(p);
    check(rows,"warnings","Load two warnings",[before,after],"Order summary stationary",Math.abs(before-after)<=1);
    check(rows,"warnings","Read both rows",saw.seen,"two complete warnings of up to three words",
      saw.rows.length===2 && saw.rows.every(r => r.whole && r.words.trim().split(/\s+/).length<=3));
    phase=1;
    await reload(p);
    await only(p,["More"]);
    const again = panel(p).getByText("Try again",{exact:true}).filter({visible:true});
    await again.waitFor();
    phase=2;
    await again.press("Enter");
    await again.waitFor({state:"hidden"});
    await settle(p);
    const active = await p.evaluate("document.activeElement.tagName+' '+document.activeElement.innerText.slice(0,60)");
    check(rows,"warnings","Try again → no findings",active,"More summary focused",/^SUMMARY\s+More/.test(String(active)) && !(await warnings(p)).rows.length);
    report(rows,"warnings");
  }),120000);

  it("T442.1-3 S0:CHECKOUT-EDIT-JUMP " + width, () => withWorld(async w => {
    const p = await open(w,"LONGBUY",width);
    const edit = panel(p).getByText("Edit",{exact:true}).filter({visible:true}).first();
    const dest = "/admin/leadgen/dyn/l8/offers/" + w.long;
    await edit.click();
    const places = () => p.context().pages().flatMap(tab => tab.frames().map(frame => new URL(frame.url() || "about:blank").pathname));
    for(let n=0;n<100 && !places().includes(dest);n++) await p.waitForTimeout(50);
    if (!places().includes(dest)) throw Error("Edit selected product → opened "+places().join(", ")+" expected "+dest);
  }),120000);
  it("T442.1 design Checkout longest " + width, () => withWorld(async w => {
    const p = await open(w,"LONGBUY",width);
    await look(p,"checkout",width);
    await reach(p,"Payment methods");
    await look(p,"methods",width);
  }),120000);
});

for (const width of widths) describe("piece 2", () => {
  const rows: Results = {};
  let run: Promise<void> | undefined;
  const measure = () => run ??= withWorld(async w => {
    const id = w.long;
    let lost = true, on = true, list = 0, detail = 0;
    const p = await open(w,"LONGBUY",width, async at => {
      await at.route(/\/dyn\/l8\/(checkout-sources|offers\/[^/?]+)(\?|$)/, async route => {
        const menu = route.request().url().includes("checkout-sources");
        if (menu) list++; else detail++;
        if (lost) return route.fulfill({status:503,json:{}});
        const response = await route.fetch(), json = await response.json();
        const offer = menu ? json.offers.find((o:any) => o.id===id) : json;
        const wallets = offer?.settings?.wallets ?? offer?.wallets;
        if (wallets) wallets.apple_pay = on;
        await route.fulfill({response,json});
      });
    });
    await reach(p,"Payment methods");
    const group = panel(p).locator("details").filter({has:p.locator(":scope > summary",{hasText:/Payment methods/})}).last();
    const again = group.getByText("Try again",{exact:true});
    await again.waitFor();
    const live = async (pattern:RegExp) => group.locator('[role=status],[role=alert],[aria-live]:not([aria-live=off])').filter({hasText:pattern}).count();
    const failed = await live(/not loaded|failed|unavailable/i);
    check(rows,"keyboard","Payment methods fail",failed,"one failure announcement",failed===1);
    lost=false;
    await again.press("Enter");
    await group.getByText("Card",{exact:true}).waitFor();
    const first = group.locator("[data-part-rows] li").first();
    const success = await live(/card|loaded|ready|available/i);
    check(rows,"keyboard","Enter on Try again",[success,await p.locator(":focus").first().evaluate((e:any)=>e.outerHTML.slice(0,100))],
      "one success announcement and focus on Card",success===1 && await first.evaluate((e:any)=>e.contains(e.ownerDocument.activeElement)));
    const apple = () => group.locator("li").filter({hasText:"Apple Pay"}).innerText();
    const was = await apple();
    await p.locator('[data-outline-qid="longbuy_words"] [data-outline-row]').first().click();
    on=false; list=detail=0;
    await pick(p);
    await reach(p,"Payment methods");
    await settle(p);
    for (let i=0;i<100 && !/Off/.test(await apple());i++) await p.waitForTimeout(50);
    const now = await apple();
    check(rows,"fresh","Turn off Apple Pay elsewhere and reselect Checkout",{was,now,list,detail},
      "On → Off with one catalogue read and no offer read",/On/.test(was) && /Off/.test(now) && list===1 && detail===0);
  });
  it("T442.1-4 S0:CHECKOUT-METHODS-STALE " + width,async()=>{await measure(); report(rows,"fresh");},120000);
  it("T442.1-5 S0:CHECKOUT-METHODS-KEYBOARD " + width,async()=>{await measure(); report(rows,"keyboard");},120000);
});

for (const width of widths) describe("piece 3", () => {
  it("T442.1-7 S0:COUNTRY-REFUSED-ELSEWHERE " + width,async()=>{
    const shop = await openShop({asksCountry:true,pounds:true});
    try {
      const editor = await screenPage(shop,shop.screens.country,"shop_country",width), p = editor.tab;
      const box = async () => {
        await p.locator('[data-insp-entry]:visible [data-insp-tab-btn="Content"]').click();
        return studioControl(editor.whenPicked("UK","Price country")).reveal();
      };
      const input = await box(), rows: Results = {};
      await input.fill("G1"); await p.keyboard.press("Tab");
      const status = await editor.save();
      const local = await input.evaluate((e:any) => {
        const area = e.closest("fieldset"), doc=e.ownerDocument;
        const save=doc.querySelector("#lg-section-save"), rect=save.getBoundingClientRect();
        return [area.innerText,save.contains(doc.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2)),e.value];
      });
      check(rows,"country","Save UK → G1",{status,local},"two-letter country refusal beside G1 and Save uncovered",
        !status.some(s=>s<300) && /two-letter country code/i.test(local[0]) && local[1] && local[2]==="G1" && !JSON.stringify(shop.stored(shop.screens.country)).includes("G1"));
      await picture(p,"T442-country-"+width);
      const design = await judge(p,{root:"[data-insp-entry]",panelSpacing:true});
      check(rows,"country","Read refusal",design,"CMS design",!design.length);
      await input.fill("GB"); await p.keyboard.press("Tab"); await editor.save(); await editor.reload();
      const stored = await (await box()).inputValue();
      check(rows,"country","Correct and reload",stored,"GB",stored==="GB");
      report(rows,"country");
    } finally { await shop.close(); }
  },120000);
});

describe("piece 12",()=>{
  for(const width of [641,768,900,1024]) it("T442.1 longest warning and methods "+width,()=>withWorld(async w=>{
    const p=await open(w,"LONGBUY",width);
    await reach(p,"Payment methods");
    await look(p,"longest",width);
  }),120000);
});
