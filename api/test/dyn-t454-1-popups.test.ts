import { afterAll, beforeAll, describe, expect } from "vitest";
import { check, widths } from "./helpers/dyn-t454-cases";
import { design } from "./helpers/dyn-t454-design";
import { withRows, type Setting } from "./helpers/dyn-t309-table";
import { open, openTheme } from "./helpers/dyn-t327-settings";
import { button, editSection, go, next, openStage, until, words } from "./helpers/t39-stage";
import { openPlace } from "./helpers/quote-tabs";
import { closeBrowser, EARLY, emailQuestion, FOUR_PLAN, go as action, plansOnly, startShop, text, type Shop, type Operator } from "./helpers/dyn-t74-shop";

const move: Setting = { task:"T309.2", name:"Adjust position", slug:"fine-tune-position-up-to-48-px-each-way",
  parts:["exit-offer"], run: async () => {} };
for (const [i,width] of widths.entries()) describe("piece " + (8+i), () => {
  check(16, "Move Exit offer from Pop-up → one saved move on canvas and page", width, async () => {
    await withRows(["exit-offer"], move, async row => {
      await row.p.setViewportSize({width,height:900});
      const base = await row.scene();
      row.body.dyn.exit_offer.nudge = { x:8, y:4 };
      await row.seed(row.body);
      await row.reload();
      const panel = row.p.locator('[data-outline-view="part-popup"]').first();
      await panel.evaluate((e:any) => e.click());
      const style = row.p.locator('[data-insp-entry="part-popup"]:visible');
      await style.locator('[data-insp-tab-btn="Style"]').click();
      const adjust = style.locator('[data-insp-control$="/fine-tune-position-up-to-48-px-each-way"]');
      await adjust.evaluate((e:any) => {
        for (let d=e.closest("details");d;d=d.parentElement.closest("details")) d.open=true;
      });
      const before = await adjust.innerText();
      await adjust.getByRole("button",{name:"→",exact:true}).click();
      await row.save(false);
      await row.reload();
      const saved = await row.f.read();
      const moves = [saved.dyn.exit_offer?.nudge, saved.dyn.popup_part?.nudge].filter(Boolean);
      expect(moves, "Exit offer and Pop-up must share a position").toHaveLength(1);
      expect(before).toMatch(/8\s*px.*4\s*px/i);
      expect(moves[0].x).toBeGreaterThan(8);
      expect(moves[0].y).toBe(4);
      const scene = await row.scene();
      for (const [key,v] of Object.entries(scene)) {
        expect([v.part.x-base[key]!.part.x,v.part.y-base[key]!.part.y],key).toEqual([moves[0].x,4]);
      }
      await design(row.p,"exit-offer");
    });
  });
  check(18, "Put pop-up first → warn in Pop-ups and explain own page in Studio", width, async () => {
    const s = await openStage();
    try {
      const popup = await s.section("Membership details and payment options", [words("Your plan"), next(1)], { activity:"Readers",display_mode:"popup" });
      const end = await s.section("Second", [words("Thank you"), next(2)], {activity:"Readers"});
      const f = await s.funnel("Spring",popup,[end],"Readers");
      const p = await s.open(width,900);
      await go(p,f.edit);
      // T354.1.1 The add action follows the rules.
      await until(p,button(p,"+ Add pop-up rule"),()=>openPlace(p,"dyn-popups"));
      const warning = await p.locator("body").innerText();
      await design(p,"popup-warning",false);
      await go(p,editSection(popup,f.id));
      await p.locator("[data-outline-current-section]:visible").first().click();
      expect(warning).toMatch(/first page/i);
      expect(await p.locator("body").innerText()).toMatch(/own page,? after (?:its|the) screen/i);
      await design(p,"popup-help");
    } finally { await s.close(); s.db.close(); }
  });
});

for (const [i,width] of widths.entries()) describe("piece " + (10+i), () => {
  let stage: Awaited<ReturnType<typeof open>>, theme: Awaited<ReturnType<typeof openTheme>>;
  beforeAll(async () => {
    stage = await open(width);
    theme = await openTheme(stage);
  },60_000);
  afterAll(async () => { await stage?.close(); });
  const panel = async () => {
    const p = theme.page;
    const tab = p.getByText(/^Pop-ups$/i).filter({visible:true}).last();
    const control = (slug:string) => p.locator('[data-insp-control="theme-popups/pop-up-frame/' + slug + '"]');
    if (!await control("shape").isVisible()) await tab.click();
    return control;
  };
  check(15,"Open Look on version B → Side drawer in Shape",width,async () => {
    const control = await panel();
    expect(await control("shape").textContent()).toContain("Side drawer");
    await design(theme.page,"drawer",false);
  });
  check(19,"Enter 960 in Width on desktop → no 720 cap",width,async () => {
    const control = await panel();
    const input = control("width-on-desktop").locator("input").first();
    await input.fill("960");
    await input.blur();
    expect(await input.inputValue()).toBe("960");
    expect(await input.evaluate((e:any)=>e.checkValidity())).toBe(true);
    await design(theme.page,"desktop-width",false);
  });
});

for (const [i,width] of widths.entries()) describe("piece " + (12+i), () => {
  let shop:Shop, op:Operator, q:Awaited<ReturnType<Shop["quote"]>>, pay:Awaited<ReturnType<Shop["screen"]>>;
  beforeAll(async () => {
    shop = await startShop();
    q = await shop.quote("North");
    const offer = await shop.offer("Move Together",[FOUR_PLAN],[EARLY]);
    const first = await shop.screen("Email",[text("e_words","Your address."),emailQuestion,action("e_go")]);
    pay = await shop.screen("Membership",[text("p_words","Pick a plan."),action("p_go")]);
    await shop.lay(q,first,[pay,await shop.screen("Thanks",[text("t_words","Thank you."),action("t_go")])]);
    await shop.send("PATCH","/sections/"+pay.id,{content_json:{components:[
      text("p_words","Pick a plan."),{type:"Checkout",question_id:"p_checkout",props:{
        mode:"buy",source:{offer:offer.id},show:plansOnly,plans_look:"theme",price_shown:"total"
      }},action("p_go")
    ]}});
    shop.live(q);
    op = await shop.editor(width);
  },90_000);
  afterAll(async () => {await shop?.close(); await closeBrowser();},30_000);
  check(2,"Open membership without referral → no friend banner",width,async () => {
    const v = await shop.visitor(q,width);
    try {
      await v.typeInto("q_email",v.email);
      await v.press("Continue");
      await v.page.getByText("Pick a plan.",{exact:true}).filter({visible:true}).first().waitFor();
      expect(await v.reads()).not.toMatch(/Your friend gave you .*off your membership/i);
    } finally { await v.close(); }
  });
  check(14,"Open button action → create checkout sheet without leaving action",width,async () => {
    await op.open(pay.ref,q.ref);
    await op.layer(/Button/);
    await op.tab("Content");
    const area=op.page.locator(".studio-cell-inspector");
    const select=area.locator("select:visible").filter({has:op.page.locator("option",{hasText:/Open (?:a )?pop-up/i})}).first();
    const option=await select.locator("option").filter({hasText:/Open (?:a )?pop-up/i}).first().innerText();
    await select.selectOption({label:option.trim()});
    expect(await area.innerText()).toMatch(/(?:New|Create|Add) (?:a )?(?:pop-up|checkout sheet)/i);
    await design(op.page,"new-checkout");
  });
  check(14,"Pick Scratch → After reveal creates a new reward sheet",width,async () => {
    await op.open(pay.ref,q.ref);
    const p=op.page;
    const scratch=p.getByText(/^Scratch(?: card| reward)?$/i).filter({visible:true}).first();
    await scratch.click();
    const area=p.locator(".studio-cell-inspector");
    expect(await area.textContent()).toMatch(/After reveal/i);
    expect(await area.textContent()).toMatch(/Open reward sheet/i);
    expect(await area.textContent()).toMatch(/(?:New|Create|Add) (?:a )?(?:reward sheet|pop-up)/i);
    await design(p,"scratch");
  });
  check(14,"Checkout sale price → create a timer and link its end",width,async () => {
    await op.open(pay.ref,q.ref);
    await op.layer(/Checkout/);
    await op.tab("Content");
    const area=op.page.locator(".studio-cell-inspector");
    await area.getByText(/^\+ New timer$/i).first().click();
    expect(await area.textContent()).toMatch(/Sale price until[\s\S]*ends/i);
    await design(op.page,"sale-timer");
  });
  check(20,"Select another offer → authorization names that offer and Continue waits six seconds",width,async () => {
    const results:string[]=[];
    for (const name of ["Harbour Fitness","Meadow Walking"]) {
      const selected=await shop.offer(name,[FOUR_PLAN],[EARLY]);
      const checkout={type:"Checkout",question_id:"p_checkout",props:{mode:"buy",source:{offer:selected.id},
        show:plansOnly,plans_look:"theme",price_shown:"total"}};
      const sentence={type:"TextBlock",question_id:"t_authorize",props:{role:"body",text:"I authorize {{v:brand}}",
        dyn:{vars:{spans:{brand:{var:"ready:offer_name"}}}}}};
      await shop.send("PATCH","/sections/"+pay.id,{continue_timing:{mode:"timer",seconds:6},content_json:{
        components:[sentence,checkout,action("p_go")]}});
      const v=await shop.visitor(q,width);
      try {
        await v.typeInto("q_email",v.email);
        await v.press("Continue");
        await v.page.getByText(/I authorize/).filter({visible:true}).first().waitFor();
        const copy=await v.reads();
        const start=Date.now();
        const goOn=v.named("Continue");
        if (await goOn.isVisible() && await goOn.isEnabled()) results.push("Continue available immediately");
        await goOn.click();
        const elapsed=Date.now()-start;
        if (elapsed<5500 || elapsed>7500) results.push("Continue after "+elapsed+" ms");
        if (!copy.includes("I authorize "+name)) results.push("expected "+name+" in "+copy.slice(0,120));
      } finally {await v.close();}
    }
    expect(results.join(" | ")).toBe("");
  });
});
