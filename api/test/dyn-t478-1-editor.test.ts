import { expect, vi } from "vitest";
import { afterAll, beforeAll, describe, it } from "vitest";
import { EDITOR, button, field, go, next, openStage, press, put, run, seen, until, words, type Case, type Page, type Stage } from "./helpers/t39-stage";
import { openPlace } from "./helpers/quote-tabs";

let s: Stage, q: Awaited<ReturnType<Stage["funnel"]>>;
/** Every visible place that shows an address of one of the sites: the address, once per place. */
const links = (p: Page): Promise<string[]> => p.evaluate(() => {
  const out: string[] = [], d = (globalThis as any).document;
  for (const e of d.querySelectorAll("body *")) {
    if (/^(SCRIPT|STYLE|TEMPLATE|OPTION)$/.test(e.tagName) || !e.checkVisibility({ checkVisibilityCSS: true })) continue;
    const own = [...e.childNodes].filter((n: any) => n.nodeType === 3).map((n: any) => n.data).join(""), text = `${own} ${/^(INPUT|TEXTAREA)$/.test(e.tagName) ? e.value : ""}`;
    out.push(...(text.match(/https?:\/\/(one|two|three)\.test[^\s"'<>]*/g) ?? []));
  }
  return out;
});
/** The box of one address: the largest that holds no other address of the page. */
async function boxOf(p: Page, url: string) {
  const mark = `m${Math.random().toString(36).slice(2)}`;
  await p.evaluate(([u, m]) => {
    const d = (globalThis as any).document, text = (e: any) => `${e.textContent} ${[e, ...e.querySelectorAll("input,textarea")].map((x: any) => x.value ?? "").join(" ")}`;
    const own = (e: any) => [...e.childNodes].some((n: any) => n.nodeType === 3 && n.data.includes(u)) || (e.value ?? "").includes?.(u);
    let e = [...d.querySelectorAll("body *")].find((x: any) => !/^(SCRIPT|STYLE|TEMPLATE)$/.test(x.tagName) && own(x) && x.checkVisibility());
    const all = (x: any) => new Set(text(x).match(/https?:\/\/(one|two|three)\.test[^\s"'<>]*/g) ?? []).size;
    while (e?.parentElement && all(e.parentElement) <= 1) e = e.parentElement;
    e?.setAttribute("data-t39", m);
  }, [url, mark] as const);
  return p.locator(`[data-t39="${mark}"]`);
}
async function openFlow(p: Page, url: string, screenLinks = false) {
  await go(p, url);
  // T120 opens Flow on Visits and links. Test links has its own toggle.
  const testLinks = p.locator('button[data-insp-screen="scr-test-links"]:visible');
  await until(p, testLinks, () => openPlace(p, "dyn-flow"));
  if (screenLinks) {
    const tab = p.locator('[data-insp-tab-btn="Links to a screen"]:visible');
    if (!await tab.isVisible()) await p.locator('[data-insp-screen="fn-visits"]:visible').click();
    await tab.click();
    await p.locator('[data-l12-part="links"]:visible').waitFor();
  } else {
    if (await testLinks.getAttribute("aria-pressed") !== "true") await testLinks.click();
    await button(p, "Make a test link").waitFor();
  }
}
async function makeLinks(p: Page) {
  await press(p, "Make a test link");
  for (let i = 0; i < 40 && !(await links(p)).some(l => l.includes("?")); i++) await p.waitForTimeout(150);
  await p.waitForTimeout(400);
  return links(p);
}
const copied = (p: Page) => p.evaluate(() => (globalThis as any).__copied as string[]);
import { atDesk, fill, press as pressBid, offer, boxed, nap, T } from "./helpers/dyn-t312";
const BASE = { calls_provider_api: 0, bid_source: "static", static_bid_value: 12.5, static_bid_currency: "USD", static_order: 1, status: "active", static_logo_url: null, clickout_meta_conversion: 1, clickout_meta_dataset_id: "1234567890",
  clickout_meta_event_name: "Lead", clickout_meta_value: 7.5, banner_url_template: "https://partner.example/c?cid={click_id}", static_fallback_banner_url: "https://partner.example/backup" };
for (const width of [390,1280] as const) describe(width===390?"piece 5":"piece 6",()=>{
  let s: Stage, q: Awaited<ReturnType<Stage["funnel"]>>;
  beforeAll(async()=>{
    s = await openStage();
    q = await s.funnel("Walk", await s.section("Welcome", [words("Good to see you."), next(1)]), [await s.section("Second", [words("The second page."), next(2)])]);
    s.link("one", q.id, "walk"); s.link("two", q.id, null); s.link("three", q.id, "walk", false);
  },120_000);
  afterAll(async()=>{await s?.close();});
  it(`T478.1-14 S0:TEST-LINK-COPY ${width}`,async()=>{
    const p=await s.open(width,800);
    try {
      await openFlow(p,q.edit);
      const before=await links(p);
      const urls=(await makeLinks(p)).filter(u=>!before.includes(u));
      expect(urls.map(u=>new URL(u).host).sort(),"Make a test link, expected both active sites").toEqual(["one.test","two.test"]);
      for(const url of urls){
        const row=await boxOf(p,url),site=new URL(url).hostname;
        const caption=(await row.innerText()).replaceAll(url,"");
        expect.soft(caption,"Before copying expected visible site "+site).toContain(site);
        const copy=row.getByRole("button",{name:/copy/i});
        expect.soft(await copy.count(),"Expected a Copy button for "+site).toBe(1);
        if(await copy.count()===1) {
          await copy.click();
          expect.soft((await copied(p)).at(-1),"Pressed Copy for "+site).toBe(url);
        }
      }
    } finally {await p.context().close();}
  },120_000);
  it(`T478.1-15 S0:POPUP-RULE-ADD-BUTTON ${width}`,async()=>{
    const p=await s.open(width,800);
    try {
      await go(p,q.edit);
      await openPlace(p,"dyn-popups");
      const add=p.locator("[data-l7-add]:visible"),save=p.locator("[data-l7-save]:visible");
      await add.waitFor();
      const found=await add.evaluate(a=>{
        const root=a.closest("form")??a.parentElement!.parentElement!;
        const table=root.querySelector("table"),save=root.querySelector("[data-l7-save]")!;
        return {plus:a.textContent?.trim().startsWith("+"),link:a.matches('a,[role=link]')||getComputedStyle(a).backgroundColor==="rgba(0, 0, 0, 0)"&&!a.classList.contains("btn-secondary"),
          below:!!table&&a.getBoundingClientRect().top>=table.getBoundingClientRect().bottom,
          right:Math.abs((table??root).getBoundingClientRect().right-save.getBoundingClientRect().right)<2};
      });
      expect.soft(found,"Opened Pop-ups, expected + link below table and Save flush right").toEqual({plus:true,link:true,below:true,right:true});
      expect(await save.innerText()).toBe("Save");
    } finally {await p.context().close();}
  },120_000);
});

import { stageAt, frame } from "./helpers/dyn-t181-page";
import { trial, panel, unfold, limit } from "./helpers/dyn-t213-page";
for(const width of [390,1280] as const) describe(width===390?"piece 9":"piece 10",()=>{
  it(`T478.1-24 S0:BIG31-PRICE-BOX-BREAKS ${width}`, async()=>{
    try {
      await atDesk(width,BASE,async d=>{
        const errors:string[]=[];
        d.p.on("pageerror",e=>errors.push(e.message));
        const name="Fixed price (bid)";
        const fixed=d.p.locator('input[name="bid_source"][value="static"]').first();
        const alternate=d.p.locator('input[name="bid_source"]:not([value="static"])').first();
        if(await alternate.count()){
          await alternate.evaluate((e:any)=>e.click());
          await fixed.evaluate((e:any)=>e.click());
        }
        for(const words of ["1.30","1.300","12.50","12.500"]){
          const box=await fill(d,name,words);
          await box.press("Tab");
          await nap(300);
          const save=d.p.locator("[data-insp-host-save]:visible").first();
          const bad=words.endsWith("00");
          if(await save.isEnabled()) await pressBid(d,"Save");
          await nap(300);
          const result=await boxed(d,name);
          expect.soft(errors.join(", "),"Typed "+words+", expected no page error").toBe("");
          expect.soft(Number(offer(d.w).static_bid_value),"Save "+words+" expected stored amount").toBe(Number(words));
          if(bad) expect.soft(JSON.stringify(result),"Typed "+words+", expected a precision reason beside the box").toMatch(/1299\.00|two decimal|2 decimal/i);
        }
      });
    } finally {vi.restoreAllMocks();}
  },T);
  it(`T478.1-12 S0:SHOW-IT-AS-CUSTOM-KEPT ${width}`,async()=>{
    const stage=await stageAt(width);
    try {
      await trial(stage,width,"HELD",async p=>{
        await unfold(p);
        const area=panel(p);
        await area.getByText("More formats",{exact:true}).first().click();
        const exact=area.locator("select").filter({has:p.locator('option[value="date_month_caps"]')}).first();
        await exact.selectOption("date_month_caps");
        await frame(p);
        const show=area.getByText("Show it as",{exact:true}).first().locator("..");
        const chosen=await show.evaluate((e:any)=>[...e.querySelectorAll("select, [aria-pressed=true], [aria-checked=true]")].map((x:any)=>x.selectedOptions?.[0]?.textContent||x.innerText));
        expect.soft(chosen,"Picked MAR, expected named Show it as option").toContain("MAR");
        const links=p.locator("[data-m08-plan-link=plan]:visible");
        const add=p.locator("[data-m08-plan-link=add]:visible");
        const a=await links.first().boundingBox({timeout:1500}),b=await add.first().boundingBox({timeout:1500});
        expect(a&&b&&Math.abs(a.y+a.height/2-b.y-b.height/2),"Event plan and Add event centres must line up").toBeLessThanOrEqual(1);
      });
    } finally {await stage.close();}
  },limit);
});
