import { it } from "vitest";
import type { Locator, Page } from "playwright";
import * as plans from "./helpers/dyn-t152-page";
import { closeBrowser } from "./helpers/dyn-t74-shop";
import { openShop } from "./helpers/dyn-t29-shop";
import * as money from "./helpers/dyn-t244-offer";
import * as auction from "./helpers/dyn-t249";
import * as late from "./helpers/dyn-t257";
import * as fresh from "./helpers/dyn-t258-new-offer";
import * as more from "./helpers/dyn-t264-more-offer";
import * as sites from "./helpers/dyn-t234-rig";
import { pick } from "./helpers/dyn-t117-editor";
import { startTrial, overFaults, readOver, type Trial } from "./helpers/dyn-t260";
import * as kinds from "./helpers/dyn-t272-kinds";
import { passed, parts, type WantList } from "./helpers/dyn-t272";
import * as launch from "./helpers/dyn-t272-launch";
import * as rules from "./helpers/dyn-t289";
import * as design from "./helpers/dyn-t289d";
import * as url from "./helpers/dyn-t301";

type Width = 390 | 1280;
type Row = Record<string, any>;
type Reading = { save: any; panel: any; store: any; canvas: any; visitor: any };
type Check = (ok: unknown, why: string) => void;
type Step = (screen: string, pressed: string, act: (r: Reading, check: Check) => Promise<void>) => Promise<void>;
const clean = (v: unknown) => String(v instanceof Error ? v.message : v).replaceAll("|", "/").replace(/\s+/g, " ").trim();
const wait = 15_000;
async function until(test: () => Promise<unknown>, why: string) {
  const end = Date.now() + wait;
  do {
    if (await test()) return;
    await new Promise(resolve => setTimeout(resolve, 120));
  } while (Date.now() < end);
  throw Error(why);
}
async function stable<T>(read: () => Promise<T>, ready: (v: T) => boolean) {
  let previous = "", value!: T;
  await until(async () => {
    value = await read();
    const key = JSON.stringify(value);
    const done = ready(value) && previous === key;
    previous = key;
    return done;
  }, "drawing never settled");
  return value;
}
function hand(task: string, name: string, run: (width: Width, step: Step) => Promise<void>) {
  for (const width of [390, 1280] as const) it([task, width, name].join(" "), async () => {
    const failures: string[] = [];
    const step: Step = async (screen, pressed, act) => {
      const r: Reading & { ERROR?: string } = { save:null, panel:null, store:null, canvas:null, visitor:null };
      const errors: string[] = [];
      const check: Check = (ok, why) => { if (!ok) errors.push(clean(why)); };
      try { await act(r, check); } catch (e) { check(false, "Step failed because " + clean(e)); }
      if (errors.length) {
        r.ERROR = errors.join(", ").slice(0, 420);
        failures.push(screen + " " + r.ERROR);
      }
      const start = ["HAND", task, screen, width, pressed].map(clean).join("|") + "|";
      const json = () => JSON.stringify(r).replaceAll("|", "\\u007c");
      for (const key of ["panel","canvas","visitor","store","save"] as const) {
        if (start.length + json().length < 2900) break;
        const s = JSON.stringify(r[key] ?? null);
        if (s.length > 395) r[key] = clean(s).slice(0, 365) + "…";
      }
      process.stdout.write(start + json() + "\n");
    };
    try { await run(width, step); }
    catch (e) { await step(name, "Open or close editor", async () => { throw e; }); }
    if (failures.length) throw Error(failures.join("\n").slice(0, 1500));
  }, 150_000);
}
const visible = (l: Locator) => l.filter({visible:true}).first();
const words = (p: Page | Locator, name: string) => visible(p.getByText(name, {exact:true}));

// T152 measures the first drawing. Each pair starts from its own saved Club.
hand("T152.1", "Plan cards and list", async (width, step) => {
  const device = width === 390 ? "Phone" : "Desktop";
  const brief = (d: plans.Drawing) => d.cards.map(c =>
    [c.name, c.price, c.box.x, c.box.y, c.box.w, c.corner, c.priceWeight, c.frame !== d.cards[0]?.frame, c.circles.map(o => o.filled)]);
  try {
    for (const list of [false,true]) {
      const kind = list ? "List" : "Cards";
      await step("Pay " + kind, "Continue with email then open " + device + " and full timing for explicit and inherited " + kind, async (r, check) => {
        r.panel = []; r.store = []; r.canvas = []; r.visitor = [];
        for (const trial of list ? [plans.TRIALS.List, plans.TRIALS["Funnel default, the theme's own is List"]]
          : [plans.TRIALS["Cards, the theme's own is List"], plans.TRIALS["Funnel default, the theme's own is Cards"]]) {
          const at = await plans.place(trial);
          let editor: Page | undefined;
          try {
            const row = at.shop.db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id=?").get(at.pay) as Row;
            const props = JSON.parse(row.content_json).components[1].props;
            r.store.push([props.plans_look,props.plan_cards_look]);
            check(props.plans_look === trial.look, "stored plans look changed");
            const height = width === 390 ? 844 : 900;
            const v = await at.shop.visitor(at.quote,width,async page => {
              page.setDefaultTimeout(wait);
              await page.setViewportSize({width,height});
            });
            await v.typeInto("q_email",v.email);
            await v.press("Continue");
            await words(v.page,"Pick a plan.").waitFor();
            await plans.still(v.page);
            const ready = (d: plans.Drawing) => !d.missing.length && d.cards.length === 3 && d.width === width;
            const visitor = await stable(() => plans.read(v.page,at.plans),ready);
            r.visitor.push(brief(visitor));
            const judge = (d: plans.Drawing) => {
              const issues = list ? plans.asList(d) : plans.asCards(d);
              check(!issues.length,issues.join(", "));
            };
            judge(visitor);
            await v.close();
            const op = await at.shop.editor(width,{height,regular:true,runtime:true});
            const p = editor = op.page;
            p.setDefaultTimeout(wait);
            await p.goto(op.path(at.pay,at.quote.ref));
            await p.locator("#lg-studio-canvas-frame").waitFor();
            const section = p.locator("[data-outline-row=section]").first();
            await section.waitFor({state:"attached"});
            if (!await section.isVisible()) await visible(p.locator("[data-rail-tab=layers]")).click();
            await section.click();
            for (const timing of [false,true]) {
              if (timing) {
                await visible(p.locator("[role=tab],[data-insp-tab-btn]").filter({hasText:plans.exact("Timing")})).click();
                await visible(p.locator("[data-timing-open]")).click();
                await visible(p.locator("button").filter({hasText:/^\s*▶?\s*Play\s*$/})).waitFor();
              }
              const size = visible(p.locator("button,[role=radio],label").filter({hasText:plans.exact(device)}));
              await size.click();
              await plans.away(p);
              const iframe = visible(p.locator("iframe"));
              await iframe.waitFor();
              const d = await stable(async () => {
                const frame = await (await iframe.elementHandle())?.contentFrame();
                if (!frame) return null;
                return plans.read(frame,at.plans).catch(() => null);
              }, x => !!x && ready(x));
              if (!d) throw Error("Canvas no longer present");
              r.panel.push([timing ? "Full timing before Play" : clean(await section.innerText()),await size.innerText(),d.width]);
              r.canvas.push(brief(d));
              judge(d);
              const issues = plans.against(d,visitor);
              check(!issues.length,issues.join(", "));
            }
          } finally {
            await editor?.context().close().catch(() => {});
            await at.shop.close();
          }
        }
      });
    }
  } finally { await closeBrowser(); }
});

async function reveal(control: Locator) {
  await control.waitFor({state:"attached"});
  const tab = control.locator("xpath=ancestor::*[@data-insp-tab][1]");
  if (await tab.count()) {
    const key = await tab.getAttribute("data-insp-tab");
    const pick = visible(control.page().locator('[data-insp-tab-btn="' + key + '"]'));
    if (await pick.getAttribute("aria-selected") !== "true") await pick.click();
  }
  for (const group of await control.locator("xpath=ancestor::details").all()) {
    if (await group.getAttribute("open") === null) await group.locator(":scope > summary").click();
  }
  await control.waitFor();
  return control;
}
const hostSave = (p: Page) => visible(p.locator("[data-insp-host-save]"));
const dirty = (p: Page) => visible(p.locator('[title="Unsaved changes"]')).isVisible();
const product = (p: Page) => p.locator("[data-l8-product]").first();
const price = (p: Page, which = "regular") => product(p).locator('[name="'+which+'"]');
const offerName = (p: Page) => visible(p.getByLabel("Offer name",{exact:true}));
const hostLine = (p: Page) => visible(p.locator("[data-insp-host-status]"));
async function savedOffer(width: Width, lose = false) {
  const bodies: string[] = [];
  const shop = await openShop({priceRepair:{width, withAppId:false, async save(body,_match,run) {
    bodies.push(body);
    const answer = await run();
    return lose && bodies.length === 1 ? null : answer;
  }}});
  try {
    const p = (await shop.offerEditor("stripe")).page;
    p.setDefaultTimeout(wait);
    const stored = async () => {
      const doc = JSON.parse(await shop.storedOffer("stripe"));
      return {name:doc.name, regular:doc.products[0].regular_cents, first:doc.products[0].first_cents ?? null,
        rates:doc.settings?.currency?.rates ?? []};
    };
    return {p, bodies, stored, doc:async () => JSON.parse(await shop.storedOffer("stripe")), close:() => shop.close()};
  } catch (e) { await shop.close(); throw e; }
}
async function stopped(p: Page, box: Locator, typed: string, line: string, check: Check) {
  const copies = p.getByText(line,{exact:true}).filter({visible:true});
  await copies.nth(1).waitFor();
  const focus = await box.evaluate(el => el === el.ownerDocument.activeElement);
  const value = await box.inputValue();
  const dot = await dirty(p);
  const bottom = await box.evaluate(el => el.getBoundingClientRect().bottom);
  const under = await copies.evaluateAll((els,y) => els.some(el =>
    !el.closest("[data-insp-host-status]") && el.getBoundingClientRect().top >= y-1),bottom);
  const status = clean(await hostLine(p).innerText());
  check(focus && value === typed && dot && under && status.includes(line), "Refusal at box and Save for " + typed);
  return {value,focus,dot,under,status};
}
async function confirmed(p: Page) {
  await until(async () => (await hostLine(p).allInnerTexts()).join("").includes("Saved.") && !await dirty(p), "Save never confirmed");
  return clean(await hostLine(p).innerText());
}
hand("T220.1","Offer box limits",async (width,step) => {
  const decimal = "Decimals: enter a whole number from 0 to 4.";
  const regular = "Regular price: use up to two decimals.";
  const first = "First price: use up to two decimals.";
  for (const trial of ["rates","prices","retry"]) {
    const retry = trial === "retry", prices = trial === "prices";
    await step(prices ? "Plans and prices" : "Payment currency display", prices ?
      "Save 29.999 from Payment then blank then 29.99 with First price 9.999 then clear First price and Save" :
      retry ? "Save Spring then fold Decimals 5 and Save from Plans then correct to 2 and Save" :
      "Add GB GBP rate 0.8 then Enter 1.5 Save minus one and 5 then Enter 2", async (r,check) => {
      const {p,bodies,stored,close} = await savedOffer(width,retry);
      try {
        r.panel = {stops:[]}; r.save = []; r.store = [];
        const save = hostSave(p);
        const stop = async (box: Locator, value: string, line: string, enter = false) => {
          const n = bodies.length;
          if (enter) await box.press("Enter"); else await save.click();
          r.panel.stops.push(await stopped(p,box,value,line,check));
          const current = await stored();
          r.store.push(current);
          r.save.push({stopped:bodies.length-n});
          check(n === bodies.length && current.regular === 2499 && !current.rates.length,"Invalid value reached Save");
        };
        if (retry) {
          await offerName(p).fill("Spring");
          await save.click();
          const lost = "Save not confirmed. Try again.";
          await words(p,lost).waitFor();
          r.save.push(lost);
          check(await dirty(p) && (await stored()).name === "Spring" && bodies.length === 1,"Lost reply or dirty dot missing");
        }
        const digits = p.locator('[data-l8-rate] [name=decimals]').first();
        if (prices) {
          await price(p).fill("29.999");
          await visible(p.locator('[data-insp-tab-btn="Payment"]')).click();
          await stop(price(p),"29.999",regular);
          await price(p).fill("");
          await stop(price(p),"","Enter a regular price.");
          await price(p).fill("29.99");
          await price(p,"first").fill("9.999");
          await stop(price(p,"first"),"9.999",first);
          await price(p,"first").fill("");
        } else {
          await (await reveal(p.locator('label:has(input[name=show_prices][value=visitor])'))).click();
          await words(p,"Add rate").click();
          for (const [label,v] of Object.entries({Country:"GB",Currency:"GBP",Rate:"0.8"}))
            await visible(p.getByLabel(label,{exact:true})).fill(v);
          for (const v of retry ? ["5"] : ["1.5","-1","5"]) {
            await digits.fill(v);
            if (retry) {
              await digits.locator("xpath=ancestor::details[1]/summary").click();
              await reveal(price(p));
            }
            await stop(digits,v,decimal,v === "1.5");
          }
          await digits.fill("2");
        }
        const n = bodies.length;
        if (trial === "rates") await digits.press("Enter"); else await save.click();
        r.save.push({status:await confirmed(p),requests:bodies.length-n});
        check(bodies.length-n === (retry ? 2 : 1) && (!retry || bodies[0] === bodies[1]),"Unexpected Save or replay");
        const doc = await stored();
        r.store.push(doc);
        const rate = doc.rates[0];
        check(prices ? doc.regular === 2999 && doc.first === null :
          rate?.country === "GB" && rate.currency === "GBP" && rate.rate === 0.8 && rate.decimals === 2 &&
          (!retry || doc.name === "Spring"),"Stored correction differs");
        for (const line of [decimal,regular,first,"Enter a regular price.","Save not confirmed. Try again."])
          check(!await words(p,line).isVisible(),"Refusal remained after Save");
        await p.reload();
        await hostSave(p).waitFor();
        const box = await reveal(prices ? price(p) : digits);
        r.panel.reopened = [await box.inputValue(),await dirty(p)];
        check(r.panel.reopened[0] === (prices ? "29.99" : "2") && !r.panel.reopened[1],"Reopened correction differs");
      } finally { await close(); }
    });
  }
});

hand("T244.1","Comma prices",async (width,step) => {
  for (const target of [money.regular(),money.firstPrice(),money.inSale(),money.regular(1)]) {
    const extra = target.plan === 1, sale = target.name === "Price";
    const screen = extra ? "Add product" : sale ? "Sale list More" : "Plan A " + target.name;
    await step(screen,extra ? "Add Extra B and Save add-on at 9,99" :
      "Save ambiguous and invalid prices then type 29,99 and 1.299,00 paste 2,499.00 and spaced 29,99" +
      (sale ? " then reopen Sale and Save 14,99" : target.name === "Regular price" ? " using Enter then double Save 19,99 and retype" : ""),
      async (r,check) => {
        const {p,bodies,doc,close} = await savedOffer(width);
        try {
          r.save = []; r.panel = {refused:[],reopened:[]}; r.store = [];
          const save = hostSave(p);
          const box = () => target.box(p);
          const cents = async () => target.cents(await doc());
          if (extra) await money.addExtra(p);
          else await target.prepare(p);
          const before = await cents();
          const lines = new Set<string>();
          if (!extra) for (const [amount,reason] of [
            ["1,299",money.like],["12,50,00",money.like],["$29.99",money.like],["1.000",money.twoDecimals],
            ["29.999",money.twoDecimals],["-5",money.least],["90071992547410",money.most],
          ] as const) {
            const line = reason(target.name);
            lines.add(line);
            await money.typeIn(p,box(),amount);
            await save.click();
            const seen = await stopped(p,box(),amount,line,check);
            r.panel.refused.push([seen.value,seen.status,seen.focus,seen.dot]);
            check(!bodies.length && await cents() === before,"Refused price written " + amount);
          }
          r.save.push({requestsBeforeCorrection:bodies.length});
          r.store.push(before);
          const regular = !extra && target.name === "Regular price";
          async function take(typed: string, shown: string, how = "type") {
            const n = bodies.length;
            await (how === "paste" ? money.pasteIn : money.typeIn)(p,box(),typed);
            if (how === "Enter") await box().press("Enter");
            else {
              await p.keyboard.press("Tab");
              check(await box().inputValue() === shown,"Leaving " + typed);
              if (how === "twice") await save.dblclick();
              else await save.click();
            }
            const status = await confirmed(p);
            if (how === "Enter") await p.keyboard.press("Tab");
            await target.show(p);
            const stored = await cents();
            r.store.push(stored);
            r.save.push([status,bodies.length-n]);
            check(bodies.length === n+1 && stored === Math.round(Number(shown)*100),"Save count or cents for " + typed);
            check(await box().inputValue() === shown && !await dirty(p),"After Save " + typed);
            for (const line of lines) check(!await words(p,line).isVisible(),"Price warning remained");
            await p.reload();
            await hostSave(p).waitFor();
            await target.show(p);
            const reopened = await box().inputValue();
            r.panel.reopened.push([typed,reopened]);
            check(reopened === shown,"Reopened " + typed);
          }
          if (extra) return await take("9,99","9.99");
          await take("29,99","29.99",regular ? "Enter" : "type");
          await take("1.299,00","1299.00");
          await take("2,499.00","2499.00","paste");
          await take(" 29,99 ","29.99","paste");
          if (sale) await take("14,99","14.99");
          if (regular) {
            await take("19,99","19.99","twice");
            const n = bodies.length;
            await money.typeIn(p,box(),"19,99");
            await p.keyboard.press("Tab");
            await until(async () => !await dirty(p) && await save.isDisabled(),"Unchanged price marked dirty");
            r.panel.again = [await box().inputValue(),await dirty(p),await save.isEnabled()];
            check(r.panel.again[0] === "19.99" && n === bodies.length,"Same price sent twice");
          }
        } finally { await close(); }
      });
  }
});

async function reloadRules(p: Page, quote: string, funnel: string, name: string) {
  await p.reload();
  await p.locator("#lg-frr-quote").selectOption(quote);
  await p.locator("#lg-frr-funnel").selectOption({label:funnel});
  await p.locator("#lg-frr-variant").selectOption({label:"A"});
  await auction.row(p,name).waitFor();
}

hand("T257.1","Late rule answers",async (width,step) => {
  for (const twice of [false,true]) await step("Auction offer rules",twice ?
    "New rule Autumn then double click Save rule" :
    "Save Autumn then Cancel and Save My draft over No renters or as new then repeat edit after Priority minus one",
    async (r,check) => {
      r.panel = []; r.save = []; r.store = [];
      for (const mode of twice ? ["double"] : ["edit","new","refused"]) {
        const w = await auction.world();
        let hold: Awaited<ReturnType<typeof auction.answers>> | undefined;
        try {
          const h = await auction.here(w,width,async tab => {
            hold = await auction.answers(w.s,tab,(method,path) => method === "POST" && path.endsWith("/rules"));
          });
          const p = h.p, refused = mode === "refused", add = mode === "new";
          p.setDefaultTimeout(wait);
          await h.load();
          const panel: Row = {mode};
          r.panel.push(panel);
          const before = (await late.view(p)).outside.map(x => x.text);
          const name = auction.nameBox(p), save = auction.inWindow(p,"Save rule");
          await late.newButton(p).first().click();
          await name.fill("Autumn");
          if (refused) await p.locator("#lg-frr-priority").fill("-1");
          hold!.way = "late";
          if (twice) await save.dblclick(); else await save.click();
          await until(async () => hold!.asked[0]?.status,"First request never arrived");
          const status = hold!.asked[0]!.status;
          check(refused ? status >= 400 && status < 500 : status >= 200 && status < 300,"Autumn status " + status);
          if (!twice) {
            await auction.inWindow(p,"Cancel").click();
            await name.waitFor({state:"hidden"});
            if (add) await late.newButton(p).first().click();
            else await auction.inRow(p,"No renters","Edit").click();
            await name.fill("My draft");
            const was = await late.view(p);
            hold!.release();
            await until(async () => h.writes()[0]?.status,"Late reply missing");
            await late.rest(h,wait);
            const now = await late.view(p,before);
            panel.afterAnswer = [now.title,now.name,now.outside,await auction.row(p,"Autumn").count()];
            const faults = late.windowFaults(now,was);
            check(!faults.length && now.name === "My draft" && now.title === (add ? "New rule" : "Edit rule"),
              "Late reply changed draft " + faults.join(", "));
            check(panel.afterAnswer[3] === (refused ? 0 : 1),"Autumn count behind window");
            if (now.open) await save.click();
          } else hold!.release();
          await name.waitFor({state:"hidden"});
          await late.rest(h,wait);
          panel.red = (await late.view(p,before)).outside;
          check(refused ? panel.red.length === 1 && panel.red[0].above : !panel.red.length,"Unexpected red lines above rules");
          const sent = h.writes();
          r.save.push(sent.map(x => [x.method,x.status]));
          r.store.push(w.rules().map(auction.short));
          check(sent.length === (twice ? 1 : 2) && sent.at(-1)!.status >= 200 && sent.at(-1)!.status < 300,"Save rule request count or status");
          const expected = {Winter:1, Autumn:refused ? 0 : 1, "No renters":add || twice ? 1 : 0, "My draft":twice ? 0 : 1};
          check(w.one(w.renters)?.rule_name === (add || twice ? "No renters" : "My draft"),"Wrong rule replaced");
          await reloadRules(p,w.quote,"Fresh start",twice ? "Autumn" : "My draft");
          panel.reopened = await late.list(p,Object.keys(expected));
          for (const [label,count] of Object.entries(expected))
            check(panel.reopened[label] === count && w.rules().filter(x => x.rule_name === label).length === count,"Rule count for " + label);
        } catch (e) { check(false,mode + " could not finish " + clean(e)); }
        finally { hold?.release(); await w.close(); }
      }
    });
});

async function newOffer(width: Width, blank = false) {
  const w = await fresh.openWorld(width);
  w.page.setDefaultTimeout(wait);
  if (blank) {
    try { await w.page.reload(); await fresh.save(w.page).waitFor(); }
    catch (e) { await w.close(); throw e; }
  }
  return w;
}
async function foldAll(p: Page) {
  const open = p.locator("#l8-offer details[open] > summary:visible");
  for (let i = await open.count(); i > 0; i--) await open.last().click();
}
async function newStop(w: fresh.World, box: Locator, typed: string, line: string, check: Check, leave = false) {
  const p = w.page;
  await reveal(box);
  await money.typeIn(p,box,typed);
  if (!leave) await foldAll(p);
  await fresh.save(p).click();
  await until(async () => w.sent.length || await words(p,line).isVisible() ||
    await p.evaluate("window.__t258.length"),"No warning for " + typed);
  check(!w.sent.length,"Invalid offer sent");
  const seen = await more.look(box,line);
  const inView = await box.evaluate(el => {
    const b = el.getBoundingClientRect();
    return b.top >= 0 && b.bottom <= el.ownerDocument.defaultView!.innerHeight && b.width > 0;
  });
  check(seen.focus && seen.value === typed && seen.under && seen.copies === 2 && !!seen.save &&
    !seen.bubble && inView && seen.own && seen.open.length === 1, "Stopped at " + line + " " + JSON.stringify(seen));
  if (!seen.own) await reveal(box);
  return {typed,requests:w.sent.length,line:seen.red.find(x => x === line),atSave:seen.save,open:seen.open,focus:seen.focus,inView,bubble:seen.bubble};
}
async function createOffer(w: fresh.World, r: Reading, check: Check, how: "Enter"|"double"|"Save" = "Save") {
  const p = w.page;
  if (how === "Enter") await p.keyboard.press("Enter");
  else {
    await foldAll(p);
    if (how === "double") await fresh.save(p).dblclick();
    else await fresh.save(p).click();
  }
  await hostSave(p).waitFor();
  r.save = {requests:w.sent.length,refused:w.refused,opened:new URL(p.url()).pathname.split("/").pop()};
  const made = await p.evaluate(async before => {
    const html = await (await fetch("/admin/leadgen/dyn/l8/offers")).text();
    const ids = Array.from(html.matchAll(/l8\/offers\/(lgpo_\w+)/g), match => match[1]!);
    return [...new Set(ids)].filter(id => !before.includes(id));
  },w.before);
  r.save.created = made.length;
  check(w.sent.length === 1 && !w.refused && made.length === 1 && made[0] === r.save.opened,"Expected one new offer");
  await p.reload();
  await hostSave(p).waitFor();
  await product(p).waitFor();
  const doc = await p.evaluate(async path => (await fetch("/api" + path)).json(),new URL(p.url()).pathname) as Row;
  r.panel.reopened = [await offerName(p).inputValue(),await product(p).locator("[name=product_name]").inputValue()];
  check(doc.name === "Shop" && r.panel.reopened[0] === doc.name && r.panel.reopened[1] === doc.products[0].name,"Saved offer names differ");
  return doc;
}

hand("T264.1","Closed More on new offers",async (width,step) => {
  for (const mode of ["list","period","rename"]) {
    const period = mode === "period", rename = mode === "rename";
    await step(period ? "Plan B More" : "Sale price list", period ?
      "Save Billing period 60 then correct to 4 and try Trial days minus one then Save 7" :
      rename ? "Add Sale before Plan A rename Gold then Save 1,299 and Enter 29,99" :
      "Close More and Save invalid prices then type 1.299,00 and 29,99 and double click Save offer",async (r,check) => {
      const w = await newOffer(width,rename), p = w.page;
      try {
        r.panel = {warnings:[]};
        if (period) {
          await fresh.addProduct(p,1,"Plan B","9.99");
          const second = p.locator("[data-l8-product]").nth(1);
          const count = second.locator("[name=count]"), trial = second.locator("[name=trial_days]");
          r.panel.warnings.push(await newStop(w,count,"60","Billing period: enter a whole number from 1 to 52.",check));
          await count.fill("4");
          r.panel.warnings.push(await newStop(w,trial,"-1","Trial days: enter a whole number, 0 or more.",check,true));
          check(!await product(p).locator("details[open]").count(),"Plan A also open");
          await trial.fill("7");
          const doc = await createOffer(w,r,check);
          const b = doc.products[1];
          r.store = [b.name,b.interval,b.trial_days];
          await reveal(trial);
          r.panel.days = await trial.inputValue();
          check(b.interval.count === 4 && b.trial_days === 7 && r.panel.days === "7","Plan B correction missing");
        } else {
          if (rename) await offerName(p).fill("Shop");
          await more.addList(p);
          if (rename) await fresh.addProduct(p,0,"Plan A","24.99");
          const sale = p.locator("[data-l8-pricelist]").first();
          const box = sale.locator("[name=price]").first();
          await (await reveal(sale.locator("[name=item_ref]").first())).fill("SALE1");
          if (rename) {
            await product(p).locator("[name=product_name]").fill("Gold");
            await p.keyboard.press("Tab");
          }
          const caption = clean(await box.locator("xpath=ancestor::label[1]").innerText());
          r.panel.caption = caption;
          const name = rename ? "Gold" : "Plan A";
          check(caption.includes(name) || (await sale.innerText()).includes(name),"List lacks " + name);
          for (const [value,why] of [["1,299",money.like],["29.999",money.twoDecimals],["-5",money.least],["90071992547410",money.most]] as const) {
            r.panel.warnings.push(await newStop(w,box,value,why(caption),check));
            if (rename) break;
          }
          if (!rename) {
            await money.typeIn(p,box,"1.299,00");
            await p.keyboard.press("Tab");
            r.panel.grouped = await box.inputValue();
            check(r.panel.grouped === "1299.00","Grouped price conversion");
          }
          await money.typeIn(p,box,"29,99");
          if (!rename) {
            await p.keyboard.press("Tab");
            check(await box.inputValue() === "29.99","Comma conversion");
          }
          const doc = await createOffer(w,r,check,rename ? "Enter" : "double");
          r.store = more.inList(doc as more.Offer);
          await reveal(box);
          r.panel.price = await box.inputValue();
          check(doc.products[0].name === name && r.store.coupon === "SALE1" && r.store.cents === 2999 &&
            r.panel.price === "29.99","New list lost price or coupon");
        }
      } finally { await w.close(); }
    });
  }
});

function wanted(t: Trial, state: kinds.State, open: boolean, expanded = false): WantList {
  const one = (no: number, text: string, fix = ""): kinds.Line =>
    ({no,text,level:no === 6 ? "Warning" : "Error",fix,offer:""});
  const blocked = state === "blocked";
  return {open,blocked,check:kinds.CHECK[state],own:kinds.ways(t.r).FUN,
    lines:blocked ? [one(12,kinds.SHARED),one(15,kinds.NO_PAGE,"?")] : state === "warned" ? [one(6,kinds.LANDER)] : [],
    folds:blocked ? [] : [passed(expanded)]};
}
const toggleCheck = (p: Page) => visible(p.locator("[data-check-toggle]"));
async function status(p: Page) {
  if (!await toggleCheck(p).isVisible()) await visible(p.locator('button,[role=tab]').filter({hasText:/^\s*Status\s*$/})).click();
  await toggleCheck(p).waitFor();
}
async function findings(p: Page, want: WantList, check: Check) {
  const v = await launch.view(p);
  const bad = launch.listFaults(v,want);
  check(!bad.length,bad.join(", "));
  const {lines,folds} = parts(v);
  return {state:v.check?.state,button:v.check?.button,lines:lines.map(x => x.text),
    folds:folds.map(x => [x.row.text,x.under.length])};
}
const foldCheck = (p: Page, i = 0) => p.locator("[data-check-fold] summary:visible").nth(i).click();
async function turnOnWest(p: Page) {
  await sites.open(p,"West");
  await sites.see(p,'T234.mark(T234.toggle("West"), "switch")');
  const toggle = p.locator("[data-t234-switch]");
  if (!await sites.see(p,'T234.is(T234.toggle("West"))')) {
    const label = toggle.locator("xpath=ancestor::label[1]");
    await (await label.isVisible() ? label : toggle).click();
    await until(() => sites.see(p,'T234.is(T234.toggle("West"))'),"West did not switch on");
  }
  await sites.set(p,"West",{address:"west1"});
}
hand("T272.1","Launch check findings",async (width,step) => {
  await step("Launch Status","Open close and reopen Check and passed rows then reload all three states",async (r,check) => {
    r.panel = {};
    for (const state of ["clean","warned","blocked"] as const) {
      const t = await startTrial(state,width), rig = t.r, p = rig.page;
      try {
        p.setDefaultTimeout(wait);
        kinds.setState(rig,state); // starting pages only, before this trial's first load
        const log = r.panel[state] = [] as any[];
        for (const again of [false,true]) {
          await rig.reload();
          await status(p);
          await findings(p,wanted(t,state,false),check);
          await toggleCheck(p).click();
          log.push(await findings(p,wanted(t,state,true),check));
          if (state !== "blocked") {
            await foldCheck(p);
            const all = await findings(p,wanted(t,state,true,true),check);
            log.push(all.folds);
            await foldCheck(p);
          }
          if (!again) for (const open of [false,true]) {
            await toggleCheck(p).click();
            await findings(p,wanted(t,state,open),check);
          }
        }
      } catch (e) { check(false,state + " check failed " + clean(e)); }
      finally { await rig.close(); }
    }
  });
  await step("West site and Status","Save West at west1 and Publish anyway then open both folds close one retry Save and enable Opening lander before publishing again",async (r,check) => {
    const t = await startTrial("West",width), rig = t.r, p = rig.page;
    try {
      p.setDefaultTimeout(wait);
      const a = kinds.answer(rig);
      const inspect = (open?: boolean[]) => findings(p,{check:"Blocked · 3 errors",blocked:true,open:true,lines:a.lines,
        folds:a.folds.map((f,i) => ({...f,open:open?.[i]}))},check);
      await turnOnWest(p);
      const refusal = kinds.refuseOnce(rig);
      r.save = [(await sites.save(rig,"West",{once:true})).map(x => x.status)];
      r.store = [rig.stored("West")];
      check(refusal.used() && r.save[0].includes(409) && !r.store[0].on,"West should still be off");
      await toggleCheck(p).waitFor();
      r.panel = {blocked:await inspect([false,false]),notice:(await readOver(p)).texts};
      const bad = await overFaults(t,kinds.REFUSED);
      check(!bad.length,bad.join(", "));
      await foldCheck(p);
      await foldCheck(p,1);
      r.panel.open = (await inspect([true,true])).folds;
      await foldCheck(p);
      await inspect([false,true]);
      await toggleCheck(p).click();
      await sites.tab(p,"Sites");
      await sites.open(p,"West");
      const n = rig.sent.length;
      await sites.see(p,'T234.mark(T234.button("West", "Save"), "save")');
      await p.locator("[data-t234-save]").click();
      await toggleCheck(p).waitFor();
      r.panel.retry = (await inspect()).state;
      r.save.push({retryRequests:rig.sent.length-n});
      check(n === rig.sent.length && rig.stored("West").raw === r.store[0].raw,"West retry wrote changes");
      await rig.reload();
      // Change the warning in another window. West first learns about it from Save.
      const other = await rig.w.fresh();
      other.setDefaultTimeout(wait);
      await pick(other,"Screens","Funnel");
      const settings = visible(other.locator("[data-funnel-settings-save]"));
      if (!await settings.isVisible()) await sites.tab(other,"Settings");
      await settings.waitFor();
      const lander = other.locator("#lg-lander-enabled");
      if (!await lander.isVisible()) await other.locator('[data-fs-fold="lander"] summary:visible').click();
      await lander.check();
      const [reply] = await Promise.all([
        other.waitForResponse(a => a.request().method() === "PUT" && a.url().includes("/variants/")),
        settings.click(),
      ]);
      r.save.push({lander:reply.status()});
      check(reply.ok() && !!rig.w.kit.database.prepare("SELECT 1 FROM leadgen_funnel_variants WHERE lander_enabled=1").get(),
        "Opening lander did not save");
      await p.bringToFront();
      await turnOnWest(p);
      r.save.push((await sites.save(rig,"West",{once:true})).map(x => x.status));
      await status(p);
      if (await toggleCheck(p).getAttribute("aria-expanded") !== "true") await toggleCheck(p).click();
      r.panel.saved = await findings(p,wanted(t,"warned",true),check);
      const west = rig.stored("West");
      r.store.push(west);
      check(west.on && west.address === "west1","West not stored at west1");
      await rig.reload();
      await sites.open(p,"West");
      r.panel.reopened = await sites.shown(p,"West");
      check(r.panel.reopened.on && r.panel.reopened.address === "west1","West changed after reload");
    } finally { await rig.close(); }
  });
});

// Inspect actual painted controls. A missing fold must not keep the old form
// from being exercised where its inputs are already in sight.
const groups = ["Codes","Wallets","Currency display","Purchase labels","Value forecast","Payment settings","Static labels","Keys"];
async function offerLayout(p: Page, stage: string, check: Check) {
  const v = await p.evaluate(({stage,groups}) => {
    const {document,innerWidth} = globalThis as any;
    const all = (css: string) => Array.from<any>(document.querySelectorAll(css)).filter(e => e.getClientRects().length && e.checkVisibility());
    const box = (e: any) => e.getBoundingClientRect();
    const txt = (e: any): string => e.innerText.replace(/\s+/g," ").trim();
    const title = all("#l8-offer-title")[0]!, back = all(".builder-head a")[0]!;
    const saves = all("button").filter(e => txt(e) === "Save offer");
    const row = [back,title,...saves].filter(Boolean);
    const header = row.length === 3 && txt(title) === "New product offer" && txt(back).includes("‹") &&
      Math.max(...row.map(e => box(e).top)) < Math.min(...row.map(e => box(e).bottom)) &&
      box(back).right <= box(title).left && box(title).right <= box(saves[0]!).left &&
      row.every(e => box(e).left >= 0 && box(e).right <= innerWidth && e.scrollWidth <= e.clientWidth+1);
    const folds = all("#l8-offer summary").filter(e => groups.includes(txt(e)));
    const widths = [...new Set(all("#l8-fields .card").map(e => Math.round(box(e).width)))];
    const missing = ["Offer name","Provider","Mode","Products","Price lists"].filter(t =>
      !all("#l8-offer .form-label,#l8-offer h2,#l8-offer legend").some(e => txt(e) === t));
    const bars = ["Provider","Mode",...(stage === "empty" ? [] : ["Kind","List kind"]),
      ...(stage === "all" ? ["Payment methods","Show prices in","Period unit","Add-on route","Payment value forecast"] : [])];
    const plain = bars.filter(t => {
      const label = all("#l8-offer legend,#l8-offer .form-label").find(e => txt(e) === t);
      return !label || !Array.from<any>(label.parentElement.querySelectorAll("*")).some(e =>
        e.checkVisibility() && document.defaultView.getComputedStyle(e).backgroundColor === "rgb(27, 58, 92)");
    });
    const switches = all('#l8-offer input[type=checkbox]').filter(e => {
      const label = e.closest("label");
      return !label || box(e).left < box(label).left + box(label).width/2;
    }).map(e => e.getAttribute("name"));
    const long = all("#l8-offer .form-label,#l8-offer .form-help").filter(e => {
      if (/^(Use the value forecast|Wait at most \(ms\)|Choose a quote)/.test(txt(e))) return false;
      if (e.matches(".form-label")) return txt(e).split(" ").length > 3;
      const range = document.createRange(); range.selectNodeContents(e);
      return new Set(Array.from<any>(range.getClientRects()).map(r => Math.round(r.y))).size > 1;
    }).map(txt);
    const names = all("[data-l8-pricelist] *").filter(e => txt(e) === "Plan A");
    const pair = ["Price","Coupon or ID"].every(t => all("[data-l8-pricelist] .form-label").some(e =>
      txt(e) === t && names.some(n => box(n).bottom <= box(e).top+1)));
    return {stage,header,widths,missing,plain,switches,long:long.slice(0,3),pair,overflow:document.documentElement.scrollWidth-innerWidth,
      folds:folds.map(e => [txt(e),e.parentElement!.hasAttribute("open")]),last:folds.length ? box(folds.at(-1)!).bottom : null};
  },{stage,groups});
  check(v.header && v.overflow <= 0 && v.widths.length === 1 && !v.missing.length,stage + " header, cards or width");
  check(v.folds.length === 8 && groups.every(g => v.folds.some(([name,open]) =>
    name === g && open === (stage === "all" && !/labels/.test(g)))),stage + " eight folds");
  if (stage === "empty" && p.viewportSize()!.width === 1280) check(v.last && v.last <= 900,"Keys below window");
  check(!v.plain.length && !v.switches.length && !v.long.length && (stage === "empty" || v.pair),
    stage + " bars, switches, captions or list labels");
  return v;
}
const named = (p: Page, name: string) => p.locator('#l8-offer [name="'+name+'"]').first();
async function tick(p: Page, name: string) {
  const field = named(p,name);
  const label = await reveal(field.locator("xpath=ancestor::label[1]"));
  if (!await field.isChecked()) await label.click();
}
hand("T282.1","New product offer form",async (width,step) => {
  await step("New product offer","Open Sale More and all settings then start fresh and Save one time add-on with Link codes EUR app address and static label",async (r,check) => {
    const w = await newOffer(width,true), p = w.page;
    try {
      r.panel = {layouts:[]};
      r.panel.layouts.push(await offerLayout(p,"empty",check));
      await offerName(p).fill("Shop");
      await fresh.addProduct(p,0,"Plan A","24.99");
      await more.addList(p);
      await reveal(named(p,"price"));
      r.panel.layouts.push(await offerLayout(p,"list",check));
      for (const g of [...groups.filter(g => !/labels/.test(g)),"More"]) {
        const summaries = p.locator("#l8-offer details:not([open]) > summary:visible").filter({hasText:new RegExp("^\\s*"+g+"\\s*$")});
        for (let n = await summaries.count(); n; n--) await summaries.first().click();
      }
      for (const label of ["Add product label","Add code","Add rate"]) {
        if (label === "Add rate" && !await words(p,label).isVisible())
          await visible(p.locator('label:has([name=show_prices][value=visitor])')).click();
        if (await words(p,label).isVisible()) await words(p,label).click();
      }
      r.panel.layouts.push(await offerLayout(p,"all",check));
      await p.reload();
      await fresh.save(p).waitFor();
      await offerName(p).fill("Shop");
      await fresh.addProduct(p,0,"Plan A","24.99");
      const kind = named(p,"kind");
      if (await kind.isVisible()) await kind.selectOption("one_time");
      else await words(p,"One-time").click();
      await tick(p,"addon");
      await reveal(named(p,"count"));
      r.panel.period = await named(p,"unit").inputValue();
      check(r.panel.period === "once","One time period missing");
      await tick(p,"from_link");
      await (await reveal(named(p,"offer_currency"))).fill("EUR");
      await (await reveal(named(p,"app_api_base"))).fill("https://app.example");
      await (await reveal(p.locator('[data-l8-action=add-static-label]').first())).click();
      await named(p,"static_name").fill("origin");
      await named(p,"static_value").fill("spring");
      const doc = await createOffer(w,r,check), plan = doc.products[0];
      r.store = [doc.mode,plan.kind,plan.addon,plan.interval.unit,plan.regular_cents,doc.codes.from_link,
        doc.settings.currency.code,doc.payment_settings?.app_api_base,doc.label_settings?.static?.origin];
      check(JSON.stringify(r.store) === JSON.stringify(["test","one_time",true,"once",2499,true,"EUR","https://app.example","spring"]),
        "Stored settings differ");
      r.panel.saved = [await named(p,"kind").inputValue(),await named(p,"addon").isChecked(),
        await (await reveal(named(p,"offer_currency"))).inputValue(),await (await reveal(named(p,"static_value"))).inputValue()];
      check(r.panel.saved.join() === "one_time,true,EUR,spring","Reopened settings differ");
    } finally { await w.close(); }
  });
  await step("More and Value forecast","Close More on Billing period 60 then Save 4 with Cache seconds 9999 then correct to 60",async (r,check) => {
    const w = await newOffer(width), p = w.page;
    try {
      r.panel = {stops:[]};
      for (const [name,bad,good] of [["count","60","4"],["cache_seconds","9999","60"]] as const) {
        const box = await reveal(named(p,name));
        await box.fill(bad);
        await foldAll(p);
        await fresh.save(p).click();
        await until(async () => await box.evaluate(e => e.ownerDocument.activeElement === e) || !!w.sent.length,"No focus after refusal");
        const seen = await box.evaluate(e => {
          const document = e.ownerDocument;
          const line = document.getElementById(e.getAttribute("aria-errormessage") || "");
          const status = document.querySelector("#l8-offer-status")!;
          const text = line?.innerText.trim();
          const head = document.querySelector(".builder-head")!.getBoundingClientRect();
          const rgb = line && document.defaultView.getComputedStyle(line).color.match(/\d+/g)?.map(Number);
          return {open:!!e.closest("details[open]"),text,red:!!rgb && rgb[0] > rgb[1] && rgb[0] > rgb[2],
            under:!!line && line.getBoundingClientRect().top >= e.getBoundingClientRect().bottom-1,
            same:!!text && text === status.innerText.trim(),atHead:Math.abs(status.getBoundingClientRect().top-head.bottom) < 25,
            lines:line ? Math.round(line.offsetHeight/parseFloat(document.defaultView.getComputedStyle(line).lineHeight)) : 0};
        });
        r.panel.stops.push(seen);
        check(!w.sent.length && seen.open && seen.red && seen.same && seen.atHead && seen.under && seen.lines > 0 && seen.lines <= 2,
          "Hidden " + name + " refusal or head warning missing");
        await (await reveal(box)).fill(good);
      }
      const doc = await createOffer(w,r,check);
      r.store = {period:doc.products[0].interval.count,cache:doc.settings.ltv.cache_seconds};
      r.panel.cache = await (await reveal(named(p,"cache_seconds"))).inputValue();
      check(r.store.period === 4 && r.store.cache === 60 && r.panel.cache === "60","Cache seconds after reload");
    } finally { await w.close(); }
  });
});

async function ruleEditor(w: rules.World289,width: Width) {
  const h = await auction.here(w as unknown as auction.World,width);
  h.p.setDefaultTimeout(wait);
  await h.load();
  return h;
}
async function editRule(h: auction.Here, name: string) {
  await auction.inRow(h.p,name,"Edit").click();
  await until(async () => await auction.nameBox(h.p).inputValue() === name,"Rule name never loaded");
}
async function saveRule(h: auction.Here, conflict = false) {
  const n = h.log.length;
  await auction.inWindow(h.p,"Save rule").click();
  await until(async () => h.writes(n)[0]?.status,"Save rule had no reply");
  if (conflict) await words(h.p,rules.REFUSED).waitFor();
  else await auction.nameBox(h.p).waitFor({state:"hidden"});
  return h.writes(n).map(x => x.status);
}
hand("T289.1","Offer rule window",async (width,step) => {
  await step("New and Edit rule","Save Autumn with Priority 5 and Match any for winter as Disabled then as a timed redirect then Edit Match all Cancel and Edit",async (r,check) => {
    r.save = []; r.panel = []; r.store = [];
    for (const redirect of [false,true]) {
      const w = await rules.world();
      try {
        const h = await ruleEditor(w,width), p = h.p;
        const panel: Row = {views:[]};
        r.panel.push(panel);
        const measure = async (view: design.View) => {
          await auction.settle(p);
          await design.mark(p);
          const bad = await design.rowFindings(p,view);
          panel.views.push([view,await rules.more(p),bad.map(x => x.says).slice(0,2)]);
          check(!bad.length,view + " " + bad.map(x => x.says).join(", "));
        };
        await late.newButton(p).first().click();
        await auction.nameBox(p).waitFor();
        if (!redirect) {
          await measure("new");
          await rules.setMore(p,true);
          await measure("new, More opened");
          await rules.setMore(p,false);
        }
        await rules.type(p,"Rule name","Autumn");
        await rules.type(p,"Priority",5);
        await rules.pickType(p,redirect ? "Redirect to offer" : "Disqualification");
        if (redirect) {
          await rules.pickOffer(p,w.offers.long);
          await measure("redirect before");
          await rules.pick(p,"When to redirect","After the offer");
          await measure("redirect after");
          await rules.type(p,"Seconds",7);
          await rules.pick(p,"Visitor sees","Animation");
          await rules.type(p,"Redirect %",50);
        }
        await rules.pick(p,"Match","Match any");
        await rules.addCondition(p);
        if (!redirect) await rules.pick(p,"Status","Disabled");
        const sent = await saveRule(h);
        r.save.push(sent);
        const rows = w.rules().filter(x => x.rule_name === "Autumn"), a = rows[0] as Row;
        const state = redirect ? "active" : "disabled";
        check(sent.length === 1 && sent[0]! >= 200 && sent[0]! < 300 && rows.length === 1,"Expected one Autumn");
        r.store.push([auction.short(rows[0]),a.match_mode,a.conditions_json,a.target_offer_id,a.redirect_pct,a.redirect_show_seconds,a.redirect_display]);
        const condition = JSON.stringify(a.conditions_json);
        check(a.priority === 5 && a.match_mode === "any" && a.status === state &&
          a.rule_type === (redirect ? "redirect_direct_offer" : "disqualification") &&
          ["utm_source","eq","winter"].every(x => condition.includes(x)) &&
          (!redirect || (a.target_offer_id === w.offers.long && a.redirect_pct === 50 && a.redirect_show_seconds === 7 &&
          a.redirect_display === "animation")),"Autumn was stored differently");
        const before = JSON.stringify(w.rules()), n = h.log.length;
        await h.load();
        await editRule(h,"Autumn");
        const shown = panel.reopened = await rules.shows(h,w);
        check(shown.name === "Autumn" && shown.priority === "5" && shown.conditions === "utm_source eq winter" &&
          shown.match === "Match any" && (redirect ? shown.type === "Redirect to offer" && shown.status === "Active" &&
          shown.more === "closed" && shown.when === "After the offer" && shown.sees === "Animation" && shown.seconds === "7" &&
          shown.offer === rules.LONG_OFFER && shown.percent === "50" :
          shown.type === "Disqualification" && shown.status === "Disabled" && shown.more === "open"),"Wrong Edit settings");
        await rules.pick(p,"Match","Match all");
        await rules.cancel(p);
        await editRule(h,"Autumn");
        const after = await rules.shows(h,w);
        panel.afterCancel = after.match;
        check(JSON.stringify(shown) === JSON.stringify(after) && !h.writes(n).length && before === JSON.stringify(w.rules()),"Cancel changed rule");
      } catch (e) { check(false,"Autumn trial failed " + clean(e)); }
      finally { await w.close(); }
    }
  });
  await step("Edit rule in two windows","Rename to Autumn two then Save Priority 9 elsewhere then Save original draft",async (r,check) => {
    const w = await rules.world();
    try {
      const h = await ruleEditor(w,width), other = await ruleEditor(w,width);
      await editRule(h,rules.LONG);
      await rules.type(h.p,"Rule name","Autumn two");
      const typed = await rules.shows(h,w);
      await editRule(other,rules.LONG);
      await rules.type(other.p,"Priority",9);
      const saved = await saveRule(other), before = JSON.stringify(w.rules());
      const refused = await saveRule(h,true);
      r.save = {saved,refused};
      r.panel = {draft:await rules.shows(h,w),warning:await words(h.p,rules.REFUSED).innerText()};
      r.store = auction.short(w.one(w.long));
      const fault = await rules.lineFault(h.p);
      check(!fault,fault);
      check(saved.length === 1 && saved[0]! < 300 && refused.join() === "412" && JSON.stringify(typed) === JSON.stringify(r.panel.draft)
        && before === JSON.stringify(w.rules()) && w.one(w.long)?.priority === 9 && w.one(w.long)?.rule_name === rules.LONG,
        "Conflict changed draft or saved name");
      await other.load();
      await editRule(other,rules.LONG);
      r.panel.savedPriority = await other.p.locator("#lg-frr-priority").inputValue();
      check(r.panel.savedPriority === "9","Priority changed after reload");
    } finally { await w.close(); }
  });
});

hand("T301.1","Allowed URL approval",async (width,step) => {
  for (const approve of [true,false]) await step("Redirect before the auction",approve ?
    "Save unapproved URL close fold and press twice then approve Save Edit switch off Cancel reopen and clear" :
    "Save unapproved URL then add and remove a letter then Save with empty box or spaces",async (r,check) => {
    r.panel = []; r.store = []; r.save = [];
    for (const way of approve ? ["switch"] : ["empty","spaces"]) {
      const w = await url.approvedWorld();
      try {
        const h = await ruleEditor(w,width), p = h.p;
        const box = p.locator("#lg-frr-redirect-url");
        const panel: Row = {way,refused:[],edits:[]};
        r.panel.push(panel);
        const refuse = async (twice = false) => {
          const n = h.log.length, before = JSON.stringify(w.rules());
          const save = auction.inWindow(p,"Save rule");
          if (twice) await save.dblclick(); else await save.click();
          await words(p,url.LINE).waitFor();
          const s = await url.state(p);
          const faults = await url.lineTold(p,s);
          panel.refused.push([s.fold,s.switch,s.lines.map(x => x.text)]);
          r.save.push({refusedRequests:h.writes(n).length});
          check(!faults.length,faults.map(x => x.says).join(", "));
          const diff = url.differ(await url.form(h,w),url.TYPED);
          check(!diff.length && !h.writes(n).length && before === JSON.stringify(w.rules()),
            "Refusal sent or changed draft " + diff.join(", "));
        };
        const verify = async (on: boolean) => {
          const rows = w.rules().filter(x => x.rule_name === "Autumn");
          const a = rows[0] as Row;
          r.store.push([rows.length,a.redirect_url,a.redirect_url_allowlisted,a.target_offer_id,a.redirect_pct]);
          check(rows.length === 1 && (a.redirect_url ?? "") === (on ? url.ADDRESS : "") &&
            !!a.redirect_url_allowlisted === on && a.target_offer_id === w.offers.long && a.redirect_pct === 50,
            "Stored redirect differs");
          await editRule(h,"Autumn");
          const s = await url.state(p);
          check(!s.lines.length && (!on || s.fold === "open"),"Edit did not open with approved URL");
          await url.setFold(p,true);
          const f = await url.form(h,w);
          panel.edits.push([f.name,f.when,f.percent,f.fold,f.switch,f.address]);
          const diff = url.differ(f,{...url.TYPED,address:on ? url.ADDRESS : "",switch:on ? "on" : "off"});
          check(!diff.length,diff.join(", "));
        };
        const submit = async (on: boolean) => {
          await words(p,url.LINE).waitFor({state:"hidden"});
          const sent = await saveRule(h);
          r.save.push(sent);
          check(sent.length === 1 && sent[0]! >= 200 && sent[0]! < 300,"Save rule failed");
          await h.load();
          await verify(on);
        };
        await url.fillNew(h,w);
        await refuse();
        if (approve) {
          await url.setFold(p,false);
          await refuse(true);
        }
        await box.press("End");
        for (const key of ["x","Backspace"]) {
          await box.press(key);
          const s = await url.state(p);
          check(!!s.line && s.address === url.ADDRESS + (key === "x" ? key : ""),"Warning lost while typing " + key);
        }
        if (approve) await url.setSwitch(p,true);
        else await box.fill(way === "empty" ? "" : "   ");
        check(!h.writes().length,"Sent before Save rule");
        await submit(approve);
        if (approve) {
          await url.setSwitch(p,false);
          await refuse();
          await rules.cancel(p);
          await verify(true);
          await url.setSwitch(p,false);
          await box.fill("");
          await submit(false);
        }
      } catch (e) { check(false,way + " trial failed " + clean(e)); }
      finally { await w.close(); }
    }
  });
});
