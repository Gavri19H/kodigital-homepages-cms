import { describe } from "vitest";
import type { Locator } from "playwright";
import { visit, widths, type Check } from "./helpers/dyn-t441-cases";
import { design, field, rect } from "./helpers/dyn-t441-screen";
import { more, openWorld, plans, saveButton, settle, showPlans, showPrices } from "./helpers/dyn-t244-offer";
import { LONG_PLAN } from "./helpers/dyn-t342-b";
import { add } from "./helpers/dyn-t282";
import { choose as pick, picked } from "./helpers/dyn-t283-payment";
import { pressSave } from "./helpers/dyn-t275-number";
import { LINE, LOST, SAVED } from "./helpers/dyn-t278";
import { openWire, REFUSED, save, setPriceA } from "./helpers/dyn-t344-offer";

const line = (card: Locator) => card.locator(":scope > .form-help:visible").allInnerTexts().then(a => a.join(" ").trim());
const trial = "Trial 7 days, USD 9.99 · then 24.99 / 4 weeks";

// S0-1129, S0-1144: at 390 exactly these three have 6 px at the sides, so that they share one row; every other button keeps 5 x 12.
const THREE = ["Add product label", "Remove product", "Browse IDs"];
/** The look of the open plan: takes back the 5 x 12 finding for the three at 390, and for nothing else. */
export const planLook = (width: number, check: Check): Check => (pressed, saw, expected, ok) => check(pressed, saw, expected,
  ok || width === 390 && expected === "Look" && THREE.some(name => saw === `button inside 5px x 6px instead of 5 x 12: ${name}`));
/** [words, left, right] of the three. */
export function planSides(width: number, sides: string[][], check: Check) {
  if (width === 390) check("sides of the three", sides, "6px left and right", JSON.stringify(sides) === JSON.stringify(THREE.map(name => [name, "6px", "6px"])));
}

describe("piece 2", () => {
  for (const width of widths) visit(width, [4,10,11,12,13], async row => {
    const w = await openWorld(width), p = w.page, plan = plans(p).first();
    const open = async () => {
      await showPlans(p);
      if (!await field(plan,"count").isVisible()) await more(plan).click();
      await settle(p);
    };
    try {
      await open();
      await row(4, "Plans More", async check => {
        const unit = p.getByRole("group",{name:"Period unit",exact:true}).filter({visible:true}).first();
        const heights = [(await rect(field(plan,"count"))).height, unit && (await rect(unit)).height];
        check("Billing period / Period unit", heights, "equal box and choice bar heights", heights[0] === heights[1]);
      });
      await row(10, "Plans More", async check => {
        for (const [key, name] of [["provider_ref","Price ID"],["intro_provider_ref","Intro price ID"]] as const) {
          const at = field(plan,key), spoken = await at.ariaSnapshot();
          const visible = await at.locator("..").getByText(name,{exact:true}).isVisible();
          check(key, {spoken,visible}, name + " visible and spoken", visible && await at.and(plan.getByRole("textbox",{name, exact:true})).count() === 1);
        }
      });
      await row(12,"Plans More",async check => {
        const buttons = plan.locator("button:visible").filter({hasText:/Add product label|Remove product|Browse IDs|Add label|Remove plan/i});
        const positions = await buttons.evaluateAll((es:any[]) => es.map(e => [e.textContent,e.getBoundingClientRect().top]));
        check("actions",positions,"Browse IDs beside the other two actions",positions.length === 3 && positions.some(a => a[0] === "Browse IDs") && new Set(positions.map(a => a[1])).size === 1);
      });
      await row(11,"Plans",async check => {
        await field(plan,"product_name").fill(LONG_PLAN);
        const ground = await p.evaluate(() => (globalThis as any).getComputedStyle((globalThis as any).document.body).backgroundColor);
        check("open",ground,"#EDF0F4",ground === "rgb(237, 240, 244)");
        if (width === 1280) {
          const menu = await p.getByRole("link",{name:/Product offers/i}).filter({visible:true}).first().evaluate((e:any) =>
            [(globalThis as any).getComputedStyle(e).fontFamily,(globalThis as any).getComputedStyle(e).backgroundColor]);
          check("picked menu",menu,"Inter on light blue",/Inter/.test(menu[0]) && menu[1] === "rgb(234, 240, 246)");
        }
        await design(plan,"plans",planLook(width,check));
        planSides(width, await plan.locator("button:visible").evaluateAll((es:any[],three) => es.filter(e => three.includes(e.innerText.trim())).map(e => {
          const s = (globalThis as any).getComputedStyle(e);
          return [e.innerText.trim(),s.paddingLeft,s.paddingRight];
        }),THREE), check);
      });
      await row(11,"Edit regular price",async check => {
        await field(plan,"regular").fill("34.56"); await settle(p);
        const text = await line(plan);
        check("34.56",text,"34.56 before Save",text.includes("34.56") && !text.includes("24.99"));
        await field(plan,"regular").fill("24.99");
      });
      await row(13,"Trial",async check => {
        await field(plan,"first").fill("9.99"); await field(plan,"trial_days").fill("7");
        await p.keyboard.press("Tab");
        const n = await pressSave(w), after = await line(plan);
        check("Save", [n,after], trial, n === 1 && after === trial);
        await w.reload(); await open();
        const loaded = await line(plan);
        check("reload",loaded,trial,loaded === trial && loaded === after);
      });
      await row(12,"Kind",async check => {
        await pick(p,"Kind","One-time"); await settle(p);
        const text = await line(plan);
        check("One-time",text,"USD 9.99 once immediately", text === "USD 9.99 once");
        await saveButton(p).click(); await settle(p);
        const bar = p.getByRole("group",{name:"Kind",exact:true}).filter({visible:true}).first();
        const invalid = bar && await bar.evaluate((e:any) => e.matches('[aria-invalid=true]') || [...e.querySelectorAll('[aria-invalid=true]')].some(x=>x.checkVisibility()));
        check("Save without Add-on",await p.locator("[aria-invalid=true]:visible").allTextContents(),"refusal on visible Kind bar",!!invalid);
      });
      await row(11,"One-time",async check => {
        const unit = await picked(p,"Period unit");
        check("Period unit",unit,"One-time",unit.join("") === "One-time");
      });
    } finally { await w.close(); }
  });
});

describe("piece 3", () => {
  for (const width of widths) visit(width,[14,15,11],async row => {
    const w = await openWorld(width), p = w.page;
    try {
      await showPrices(p);
      const prices = p.locator('[data-insp-tab="Prices"]:visible'), list = p.locator("[data-l8-pricelist]:visible").first();
      await row(15,"Prices",async check => {
        for (const name of ["Price lists","Codes"]) {
          const count = await prices.getByText(name,{exact:true}).filter({visible:true}).count();
          check(name,count,"one title",count === 1);
        }
        const size = await p.getByText(/Not in a traffic split with other offers/).filter({visible:true}).first().evaluate((e:any)=>(globalThis as any).getComputedStyle(e).fontSize);
        check("no split",size,"11.5px",size === "11.5px");
        await design(prices,"prices",check);
      });
      await row(14,"Prices",async check => {
        for (const [noun, selector] of [["price list","[data-l8-pricelist]"],["code","[data-l8-code]"]] as const) {
          await add(p,noun);
          const button = p.locator("button:visible").filter({hasText:new RegExp("^\\s*\\+?\\s*Add "+noun+"\\s*$","i")}).first();
          const caption = (await button.innerText()).trim(), b = await rect(button), last = await rect(prices.locator(selector).last());
          check("Add "+noun,[caption,b.y,last.end],"+ Add under last row",/^\+\s*Add /.test(caption) && b.y >= last.end);
        }
        const arrow = await more(list).evaluate((e:any) => {
          const css = (globalThis as any).getComputedStyle(e);
          return [css.listStyleType,(globalThis as any).getComputedStyle(e,"::before").content,(globalThis as any).getComputedStyle(e,"::after").content,
            [...e.children].some(c => c.getBoundingClientRect().right >= e.getBoundingClientRect().right-16)];
        });
        check("More",arrow,"arrow on right",arrow[0] === "none" && (arrow[2] !== "none" || !!arrow[3]));
      });
      await row(11,"Prices More",async check => {
        if (!await list.count()) await add(p,"price list");
        if (!await list.locator("details[open]").count()) await more(list).click();
        const kind = (await picked(p,"List kind")).join(" ");
        check("List kind",kind,"sale label of up to three words",/sale/i.test(kind) && kind.split(/\s+/).length<=3);
        for (const name of ["starts_at","ends_at"]) {
          const shape = await field(list,name).evaluate((e:any)=>[(globalThis as any).getComputedStyle(e).fontFamily,(globalThis as any).getComputedStyle(e).fontSize,e.getBoundingClientRect().height]);
          check(name,shape,"Inter 11.5px at standard box height",String(shape[0]).includes("Inter") && shape[1] === "11.5px" && shape[2] === (await rect(field(list,"list_name"))).height);
        }
        await design(list,"list-more",check);
      });
    } finally { await w.close(); }
  });
});

describe("piece 4", () => {
  for (const width of widths) visit(width,[12],async row => {
    const w = await openWire(width), {page:p,two} = w;
    try {
      await row(12,"Edit price",async check => {
        await setPriceA(p,"19.99"); w.refuseNext();
        const refused = await save(p,REFUSED), plan = plans(p).first();
        check("refused Save",[refused,await line(plan)],REFUSED+" and typed 19.99",!refused && (await line(plan)).includes("19.99") && !(await p.locator("body").innerText()).includes("x".repeat(50)));
        w.offline(true);
        const lost = await save(p,LOST); w.offline(false);
        check("offline Save",lost,LOST,!lost);
        const traffic: string[] = [];
        p.on("request",r=>{if (/\/dyn\/l8\/offers\//.test(r.url())) traffic.push(r.method());});
        const reply = await save(p,SAVED,2);
        check("Save twice after reconnect",[traffic,reply],"read first and write once",!reply && traffic[0] === "GET" && traffic.filter(m=>m!=="GET").length === 1);
        await two.reload(); await showPlans(p);
        check("reload",await line(plan),"19.99", (await line(plan)).includes("19.99"));
      });
      await row(12,"Lost answer",async check => {
        w.offline(false); await setPriceA(p,"17.99"); two.loseNext();
        const before = two.asked.length, lost = await save(p,LOST);
        const reply = await save(p,SAVED);
        check("Save",[reply,two.asked.slice(before)],"confirmed from storage without replay",!lost && !reply && two.asked.length === before+1 && (await two.stored()).products[0].regular_cents === 1799);
      });
      await row(12,"Second window",async check => {
        await setPriceA(p,"11.99");
        await two.store(o=>{o.products[0].regular_cents=1599;},"other price");
        const reply = await save(p,LINE);
        check("Save stale plan",[reply,await line(plans(p).first())],LINE+" with draft kept",!reply && (await two.stored()).products[0].regular_cents === 1599 && (await line(plans(p).first())).includes("11.99"));
      });
    } finally { await two.close(); }
  });
});
