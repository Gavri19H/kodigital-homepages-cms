import { it } from "vitest";
import type { Page, Locator } from "playwright";
import { stores } from "./helpers/t41-stage";
import * as title from "./helpers/dyn-t156-title";

type Width = 390 | 1280;
type Row = Record<string, any>;
type Reading = { save: any; panel: any; store: any; canvas: any; visitor: any; ERROR?: string };
type Step = (pressed: string, action: (r: Reading) => Promise<void>) => Promise<void>;
const clean = (v: unknown) => String(v instanceof Error ? v.message : v).replace(/\s+/g," ").replaceAll("|","/").trim();
function check(ok: unknown, why: string) {
  if (!ok) throw Error(why);
}
async function poll<T>(read: () => Promise<T>, ready: (v:T) => boolean, why: string, twice = false) {
  let previous: string | undefined;
  const end = Date.now() + 15000;
  do {
    const value = await read();
    const key = JSON.stringify(value);
    if (ready(value) && (!twice || previous === key)) return value;
    previous = ready(value) ? key : undefined;
    await new Promise(resolve => setTimeout(resolve, 120));
  } while (Date.now() < end);
  throw Error(why);
}
function hand(task: string, screen: string, walk: (width: Width, step: Step) => Promise<void>) {
  for (const width of [390,1280] as const) it(`${task} ${width} ${screen}`, async () => {
    const failures: string[] = [];
    let started = false;
    const step: Step = async (pressed, action) => {
      started = true;
      const r: Reading = {save:null,panel:null,store:null,canvas:null,visitor:null};
      try { await action(r); }
      catch (e) {
        r.ERROR = "Could not finish step — " + clean(e).slice(0,480);
        failures.push(pressed + " — " + r.ERROR);
      }
      const prefix = ["HAND",task,screen,width,clean(pressed)].join("|")+"|";
      const json = () => JSON.stringify(r).replaceAll("|","\\u007c");
      if (prefix.length + json().length >= 2950) {
        for (const key of ["panel","store","canvas","visitor","save"] as const) {
          const value = JSON.stringify(r[key]);
          if (value.length>380) r[key] = clean(value).slice(0,340)+"…";
        }
      }
      process.stdout.write(prefix+json()+"\n");
    };
    try { await walk(width,step); }
    catch (error) {
      if (started) throw error;
      await step("Open "+screen,async () => { throw error; });
    }
    if (failures.length) throw Error(failures.join("\n"));
  },150_000);
}

// The title order explicitly leaves Save alone. Watch both pictures while
// the server still has the older draft, including the instant each letter lands.
hand("T156.1","Section title in Layers", async (width,step) => {
  const world = await title.newStage();
  try {
    const inlet = await title.inlet(world);
    const rows = () => JSON.stringify(world.db.prepare("SELECT * FROM leadgen_sections ORDER BY id").all());
    for (const [kind,order] of [["new","older first"],["stored","newer first"],["stored","older cut"]] as const)
      await step(`Type Along the lake in ${kind} section, ${order}`, async r => {
        const before = rows();
        const {page,title:box} = await title.openSection(world,width,kind,inlet);
        page.setDefaultTimeout(15000);
        const queue = await title.holdDrawings(page,world);
        try {
          const writes = stores(page).length;
          await title.watch(page);
          await box.click();
          await box.selectText();
          const letters = await title.typeOut(page,title.PAUSE);
          const has = (s:string) => title.until(() => queue.held.some(h => h.title === s),15000);
          check(await has(title.PAUSE),"No drawing requested for Along");
          letters.push(...await title.typeOut(page,title.TITLE.slice(title.PAUSE.length),title.PAUSE));
          check(await has(title.TITLE),"No final drawing requested");
          const waiting = await title.now(page);
          const start = (await title.seenAll(page)).length;
          queue.stop();
          const replies = [...queue.held];
          if (order === "newer first") replies.reverse();
          for (const h of replies) await h.go(order === "older cut" && h.title !== title.TITLE);
          const final = await poll(() => title.now(page),v => !!v.canvas,"Canvas did not settle",true);
          const same = (v:title.Seen,s=title.TITLE) => v.layers.join("|") === s && v.canvas?.join("|") === s;
          const wrong = letters.filter(v => !same(v,v.typed.trim())).map(v => v.typed);
          const late = (await title.seenAll(page)).slice(start).filter(v => v.canvas && !same(v));
          r.panel = {title:await box.inputValue(),layers:final.layers};
          r.canvas = {replies:queue.asked().map(a => a.state),waiting:waiting.canvas,final:final.canvas,wrongLetters:wrong,late:late.slice(0,2)};
          r.save = "Left Save alone";
          r.store = {unchanged:rows()===before,writes:stores(page).length-writes};
          if (order==="older cut") {
            r.canvas.cuts = await page.evaluate("window.t156cuts");
            check(r.canvas.cuts===replies.filter(h => h.state==="cut").length,"Cut drawing did not reach the reader");
          }
          check(same(waiting) && same(final) && !wrong.length && !late.length && r.panel.title===title.TITLE,
            "Title did not follow Layers exactly once throughout typing and replies");
          check(r.store.unchanged && !r.store.writes,"Typing changed stored sections");
        } finally {
          queue.stop();
          await Promise.all(queue.held.map(h => h.go()));
          await page.close();
        }
      });
  } finally { await world.close(); }
});

import { openStage, type Tab } from "./helpers/t39-stage";
import * as values from "./dyn-t225-page";

// Label changes from the original operator's table.
const renamed = [
  ["Region / state (code)", "Region code", "Ready-made", "CA"],
  ["Region / state", "Region", "Ready-made", "California"],
  ["Device (mobile or desktop)", "Device type", "Ready-made", "mobile"],
  ["Came from (referrer)", "Came from", "Ready-made", "https://example.com/"],
  ["Screen id", "Screen ID", "Ready-made", "results"],
  ["Seconds on this screen", "Screen seconds", "Ready-made", "12"],
  ["Seconds in the funnel", "Funnel seconds", "Ready-made", "60"],
  ["Label set by an answer", "Answer label", "Ready-made", "Example"],
  ["Position in ranked list", "List position", "Ranked list", "1"],
  ["Items shown in ranked list", "List items", "Ranked list", "5"],
  ["Plan length in days", "Plan length", "Checkout", "28"],
  ["Offer selection method", "Offer method", "Checkout", "fixed"],
  ["Coupon id (payment provider)", "Provider coupon ID", "Checkout", "Z4OV52SU"],
  ["First or returning purchase", "Purchase kind", "Checkout", "first"],
  ["Came back from payment without paying", "Left payment", "Checkout", "false"],
  ["Bought an add-on on this visit", "Add-on bought", "Checkout", "false"],
  ["Final predicted value after add-ons", "Final predicted value", "Checkout", "112"],
  ["Measurement ID of this site", "Measurement ID", "Visit", "G-AB12CD34EF"],
  ["All ad details (first and latest)", "All ad details", "Visit", "source, campaign and click ids"],
  ["Visitor id", "Visitor ID", "Visit", "visitor-123"],
  ["Discount code from the link", "Link discount code", "Visit", "WELCOME10"],
  ["Referral code from the link", "Link referral code", "Visit", "WALK2026"],
  ["Screen name for reports", "Report screen name", "Visit", "Example"],
  ["A/B version name for reports", "Report version name", "Visit", "Example"],
  ["Facebook click id", "Facebook click ID", "Ad tracking", "click-123"],
  ["Google click id", "Google click ID", "Ad tracking", "click-123"],
  ["TikTok click id", "TikTok click ID", "Ad tracking", "click-123"],
  ["AppLovin click id (aleid)", "AppLovin click ID", "Ad tracking", "click-123"],
  ["AppLovin click id (alart)", "AppLovin alternate ID", "Ad tracking", "click-123"],
  ["Facebook browser id", "Facebook browser ID", "Ad tracking", "fb.1.1700000000000.123"],
] as const;
const listReady = (p:Tab) => values.seen(p,w => w.rows.length>0,"values in the list",15000);
function picker(task:string, cases: [string,(p:Tab,r:Reading,world:Awaited<ReturnType<typeof openStage>>) => Promise<void>][]) {
  hand(task,"Insert a value",async (width,step) => {
    const world = await openStage({runtimeAssets:true});
    try {
      const setup = await values.walk(world);
      const initial = values.stored(world,setup.plan);
      for (const [press,action] of cases) await step(press,async r => {
        const p = await values.openPlan(world,setup,width);
        p.setDefaultTimeout(15000);
        try {
          r.save = "No Save in picker";
          await action(p,r,world);
        } finally {
          r.store = {unchanged:values.stored(world,setup.plan)===initial};
          r.canvas = (await poll(() => values.canvasText(p),s => !!s,"Canvas empty",true)).slice(0,180);
          await p.context().close();
        }
        check(r.store.unchanged,"Opening picker wrote to section");
      });
    } finally { await world.close(); }
  });
}
picker("T225.1",[
  ["Press insert value and scroll the list",async (p,r) => {
    await values.pressPlus(p);
    const w = await listReady(p);
    r.panel = {title:w.title.t,look:w.look,focus:w.focus,ring:w.ring,listScrolls:w.scrolls,rows:w.rows.length};
    const faults = [...values.windowLook(w),...values.boxLook(w,false),...values.focusLook(w,"box"),
      ...await values.onlyTheListScrolls(p,false)];
    check(!faults.length,faults.join(", "));
  }],
  ["Type click, arrow down, replace with zzz and clear",async (p,r) => {
    await values.pressPlus(p);
    await listReady(p);
    await p.keyboard.type("click");
    await values.seen(p,w => w.boxValue==="click" && w.rows.length>0 && w.rows.length<20,"click results",15000);
    await p.keyboard.press("ArrowDown");
    const first = await values.seen(p,w => w.focus.startsWith("row"),"focus on first value",15000);
    await values.type(p,"zzz");
    const empty = await values.seen(p,w => !!w.others.length && !w.rows.length,"empty result",15000);
    await values.type(p,"");
    const restored = await listReady(p);
    r.panel = {focus:first.focus,ring:first.ring,empty:empty.others[0],restored:restored.rows.length};
    check(restored.rows.some(x => x.name==="Motivation"),"Clearing search did not restore earlier answers");
    const faults = [...values.boxLook(first,true),...values.focusLook(first,"row 0"),...values.lineLook(empty,values.NONE)];
    check(!faults.length,faults.join(", "));
  }],
  ["Pick Motivation and reopen over the value",async (p,r) => {
    await values.pressPlus(p);
    await listReady(p);
    await values.pick(p,"Motivation");
    const w = await values.openOver(p,"Motivation");
    r.panel = {text:await values.boxText(p),preview:w.preview?.words,atEnd:w.preview?.atEnd};
    const faults = [...values.previewLook(w),...await values.onlyTheListScrolls(p,true)];
    check(!faults.length,faults.join(", "));
  }]
]);
picker("T225.2",[
  ["Open values and read every group",async (p,r) => {
    await values.pressPlus(p);
    const w = await listReady(p), names = w.rows.map(x => x.name);
    const missing:string[] = [], old:string[] = [], changed:string[] = [];
    for (const [before,name,group,sample] of renamed) {
      const row = w.rows.find(x => x.name===name);
      if (names.includes(before)) old.push(before);
      if (!row) { missing.push(name); continue; }
      const clipped = row.example.endsWith("…") && sample.startsWith(row.example.slice(0,-1)) && row.title.includes(sample);
      if (row.group.toLowerCase()!==group.toLowerCase() || row.example!==sample && !clipped) changed.push(name);
    }
    const months = w.rows.find(x => x.name==="Months left")?.whole;
    const ids = names.filter(s => s.startsWith("AppLovin"));
    const cookie = w.rows.find(x => x.name==="Facebook click cookie");
    r.panel = {groups:w.groups.map(g => g.t),rows:names.length,missing,old,changed,months,ids,cookie:cookie?.title,cut:cookie?.cut};
    const faults = values.rowsWhole(w);
    check(!missing.length && !old.length && !changed.length && months==="Months left · 3.33" &&
      names.indexOf("AppLovin click ID")<names.indexOf("AppLovin alternate ID"),"Value names, examples or order changed");
    check(!faults.length,faults.join(", "));
  }],
  ["Search earlier and device type",async (p,r) => searchValues(p,r,["earlier","Motivation"],["device type","Device type"])],
  ["Search facebook click then zzz",async (p,r) => searchValues(p,r,["facebook click","Facebook click ID","Facebook click cookie"],["zzz"])]
]);
async function searchValues(p:Tab,r:Reading,...queries:string[][]) {
  await values.pressPlus(p);
  await listReady(p);
  r.panel = {};
  for (const [query,...want] of queries) {
    await values.type(p,query!);
    const w = await values.seen(p,w => w.boxValue===query && (w.rows.length>0 || w.others.length>0),"search result",15000);
    const got = w.rows.map(x => x.name);
    r.panel[query!] = {rows:got.slice(0,5),groups:w.groups.map(g => g.t),message:w.others.map(x => x.t)};
    check(got.sort().join()===want.sort().join() && (want.length ? !w.others.length : !values.lineLook(w,values.NONE).length)
      && (query!=="earlier" || w.groups.length===1 && /^earlier answers$/i.test(w.groups[0]!.t)),"Unexpected results for "+query);
  }
}
picker("T225.3",(["held","refused","unreadable","lost"] as const).map(how => [
  how==="held" ? "Open values and wait three seconds" : `Open ${how} list, close and retry`,
  async (p,r,world) => {
    const before = await values.boxText(p), gate = await values.answers(world,p,how);
    try {
      await values.pressPlus(p);
      const held = how==="held";
      const w = await values.seen(p,w => gate.asked()>0 && w.others.some(o => held || o.t!==values.WAIT),"list status",15000);
      const faults = values.lineLook(w,held ? values.WAIT : values.FAILED,!held);
      r.panel = {line:w.others[0]};
      if ((await p.locator("body").innerText()).includes(values.SERVER_WORDS)) faults.push("Server details are visible");
      if (how==="lost" && !await gate.cut()) faults.push("Response was not cut");
      if (held) {
        await p.waitForTimeout(3000);
        faults.push(...values.lineLook(await values.read(p),values.WAIT));
      } else await values.close(p);
      await gate.free();
      if (!held) await values.pressPlus(p);
      const again = await listReady(p);
      await values.close(p);
      Object.assign(r.panel,{rows:again.rows.length,text:await values.boxText(p),messages:again.others.map(o => o.t)});
      check(!faults.length && again.rows.length>20 && !again.others.length && again.rows.some(x => x.name==="Motivation") &&
        r.panel.text===before, faults.join(", ") || "List or text did not recover");
    } finally { gate.shut(); }
  }
]));

import * as pay from "./helpers/dyn-t247-page";
import { control } from "./helpers/dyn-t247-readers";
import { closeBrowser } from "./helpers/dyn-t74-shop";

hand("T247.1","Checkout payment methods",async (width,step) => {
  const w = await pay.startPay(width);
  w.page.setDefaultTimeout(15000);
  const open = async (name:pay.Name) => {
    await pay.openSection(w,name);
    await pay.pickCheckout(w);
  };
  const read = async (r:Reading,key:string,want:string[],names?:string[]) => {
    const rows = await pay.rowsWhen(w,want,15000,names);
    (r.panel ??= {})[key] = pay.said(rows);
    const faults = pay.faults(rows,want);
    check(!faults.length,faults.join(", "));
    return rows;
  };
  const club = pay.SECTIONS.BUY.rows, long = pay.SECTIONS.LONGBUY.rows;
  try {
    await step("Pick each Checkout and open Payment methods",async r => {
      for (const name of ["BUY","LONGBUY","PROBUY","MAIN","SPARE","BARE","TWO"] as const) {
        await open(name);
        await read(r,name,pay.SECTIONS[name].rows);
        if (name==="BUY") {
          await control(pay.panel(w),"If payment fails","After");
          const rows = await read(r,"failure",pay.FAILS,["If payment fails"]);
          check(!rows[0]?.box,"Failure summary has an input");
        } else if (name==="TWO") {
          await pay.pickCheckout(w,2);
          await read(r,"second",long);
          await pay.pickCheckout(w,1);
          await read(r,"first again",club);
        }
      }
    });
    await step("Choose long offer while Club loads, then Club again",async r => {
      const stored = () => JSON.stringify(w.shop.stored(w.sections.BUY));
      const before = stored();
      r.save = "Leave offer selection unsaved";
      pay.hold(w,"CLUB");
      try {
        await open("BUY");
        await read(r,"waiting",pay.LOADING);
        if (!await w.page.locator("#l9-source:visible").isVisible()) await control(pay.panel(w),"Offer from","Content");
        await pay.offerFrom(w,"LONG");
        await read(r,"picked",long);
      } finally { pay.release(w,"CLUB"); }
      await w.page.waitForTimeout(1000);
      r.panel.late = pay.said(await pay.rows(w));
      await pay.offerFrom(w,"CLUB");
      await read(r,"back",club);
      r.store = {unchanged:before===stored()};
      check(r.panel.late.join()===long.join() && r.store.unchanged,"Late answer changed the picked offer");
    });
    for (const how of ["500","never"] as const) await step(
      `Double click Try again after ${how==="500"?"server refusal":"offer timeout"}`,async r => {
        pay.fail(w,"CLUB",how);
        try {
          await open("BUY");
          const [lost] = await read(r,"failure",pay.LOST);
          const clock = await pay.pageClock(w,"CLUB");
          const button = pay.panel(w).getByRole("button",{name:"Try again",exact:true});
          await button.scrollIntoViewIfNeeded();
          const before = await pay.mark(w,"CLUB");
          pay.later(w,"CLUB",1000);
          await button.dblclick();
          await read(r,"retry",club);
          const sent = await pay.kinds(w,"CLUB",before);
          Object.assign(r.panel,{requests:sent.own.length,ms:clock.took,colour:lost?.nameColour});
          check(lost?.nameColour===pay.AMBER && lost.button===pay.WHITE && sent.own.length===1 &&
            (how==="500" || !pay.clockWrong(clock.took)),"Wrong retry style, request count or timeout");
        } finally { pay.release(w,"CLUB"); }
      });
  } finally { await w.close(); await closeBrowser(); }
});

import * as money from "./helpers/dyn-t244-offer";
import * as product from "./helpers/dyn-t258-new-offer";

const grouped = [["1.299,00","1299.00"],["2,499.00","2499.00"],["29,99","29.99"]] as const;
const rejected = [["1,299",money.like],["12,50,00",money.like],["$29.99",money.like],
  ["1.000",money.twoDecimals],["29.999",money.twoDecimals],["-5",money.least],["90071992547410",money.most]] as const;
async function blurPrices(p:Page,box:Locator) {
  const shown:string[] = [];
  for (const [typed,expected] of grouped) {
    await money.typeIn(p,box,typed);
    await box.press("Tab");
    shown.push(await poll(() => box.inputValue(),v => v===expected,"Price did not normalize "+typed));
  }
  return shown;
}
async function twice(button:Locator,free:()=>void) {
  try {
    await button.scrollIntoViewIfNeeded();
    const b = (await button.boundingBox())!;
    await button.page().mouse.dblclick(b.x+b.width/2,b.y+b.height/2);
    await button.page().waitForTimeout(500);
  } finally { free(); }
}
async function reloadPlans(page:Page) {
  await page.reload();
  await money.showPlans(page);
  return {regular:await money.regular().box(page).inputValue(),first:await money.firstPrice().box(page).inputValue()};
}
hand("T258.1","New product offer",async (width,step) => {
  const w = await product.openWorld(width), p = w.page;
  p.setDefaultTimeout(15000);
  try {
    for (const [name,how] of [["Regular price","Save"],["First price","Save"],["Regular price","Enter"],["Regular price","twice"]] as const) {
      const press = how==="Save" ? `Reject malformed amounts in ${name}, tab through grouped prices and save 29,99`
        : how==="Enter" ? "Press Enter on 1,299 then 29,99" : "Double click Save offer for 19,99";
      await step(press,async r => {
        await product.fresh(w);
        const box = product.box(p,name), typed = how==="twice" ? "19,99" : "29,99";
        const send = how==="Enter" ? () => p.keyboard.press("Enter") : undefined;
        const faults:string[] = [];
        r.panel = {refused:[]};
        for (const [bad,line] of rejected.slice(0,how==="Save" ? rejected.length : how==="Enter" ? 1 : 0)) {
          await money.typeIn(p,box,bad);
          const t = await product.press(w,box,bad,line(name),send);
          r.panel.refused.push([bad,t.seen?.red[0],t.seen?.focus,t.seen?.under,t.seen?.save,t.requests]);
          faults.push(...product.stopFaults(t,line(name)));
          if (t.requests || !t.seen) await product.fresh(w);
        }
        if (how==="Save") r.panel.afterTab = await blurPrices(p,box);
        else await money.typeIn(p,box,typed);
        const t = await product.press(w,box,typed,"",how==="twice"
          ? async () => twice(product.save(p),await product.holdPost(p)) : send);
        r.save = {status:t.opened ? "New offer page opened" : "Offer did not open",requests:t.requests,created:t.made.length,opened:t.opened};
        const plan = t.stored?.products[0];
        r.store = {regular:plan?.regular_cents,first:plan?.first_cents ?? null};
        faults.push(...product.madeFaults(t,name,how==="twice" ? 1999 : 2999));
        if (t.opened) {
          const read = r.panel.reloaded = await reloadPlans(p);
          if ((name==="Regular price" ? read.regular : read.first)!==typed.replace(",","."))
            faults.push("Price changed after reload");
        }
        check(!faults.length,faults.join(", "));
      });
    }
  } finally { await w.close(); }
});

import * as lead from "./helpers/dyn-t265-lead";
import { cardBox } from "./helpers/dyn-t270";
import { openShop } from "./helpers/dyn-t29-shop";

// Same stand-in as T265, without its preliminary purchase or its printouts.
async function leadWorld(width:Width) {
  const API = "/api/admin/leadgen/offers";
  const shop = await openShop({ priceRepair: { width, withAppId: false, save: (_body, _match, run) => run() } });
  try {
    const { page } = await shop.offerEditor("stripe");
    const w: lead.World = { page, width, sent: [], refused: 0, others: [], asked: [], before: [], async close() { const unknown = [...shop.unknown]; await shop.close(); return unknown; } };
    page.on("dialog", dialog => { if (dialog.type() !== "beforeunload") w.asked.push(dialog.message()); void dialog.accept(); });
    page.on("request", request => {
      if (request.method() === "GET") return;
      const path = new URL(request.url()).pathname;
      if (request.method() === "POST" && path === API) w.sent.push(request.postData() ?? ""); else w.others.push(request.method() + " " + path);
    });
    page.on("response", answer => { if (answer.request().method() === "POST" && new URL(answer.url()).pathname === API && answer.status() >= 400) w.refused++; });
    // The browser's bubble: an invalid event nobody prevented; a silent checkValidity() shows none.
    await page.addInitScript({ content: `window.__t265 = []; { let quiet = 0;
      for (const C of [HTMLFormElement, HTMLInputElement, HTMLSelectElement]) { const own = C.prototype.checkValidity; C.prototype.checkValidity = function () { quiet++; try { return own.call(this); } finally { quiet--; } }; }
      document.addEventListener("invalid", e => { if (!quiet) setTimeout(() => { if (!e.defaultPrevented) window.__t265.push(e.target.name + ": " + e.target.validationMessage); }); }, true); }` });
    return w;
  } catch (error) { await shop.close(); throw error; }
}
hand("T265.1","Create a lead offer",async (width,step) => {
  const w = await leadWorld(width), p = w.page, at = lead.box(p);
  p.setDefaultTimeout(15000);
  const above = () => lead.BOX + ": enter a price above 0.";
  const invalid = [...rejected.slice(0,5),...["0","0,00","-5"].map(s => [s,above] as const),rejected[6]];
  try {
    for (const [mode,press] of [
      ["fixed","Try invalid bids, then grouped amounts and Create Offer for 29,99"],
      ["enter","Press Enter on 1,299 then 29,99"],
      ["twice","Double click Create Offer for 19,99"],
      ["partner","Reject -5, ask partner for price, create, then cancel a fresh invalid bid"]
    ] as const) await step(press,async r => {
      await lead.fresh(w);
      const faults:string[] = [];
      const enter = mode==="enter" ? () => p.keyboard.press("Enter") : undefined;
      r.panel = {refusals:[]};
      const stop = async (bad:string,line:string) => {
        await money.typeIn(p,at,bad);
        const t = await lead.press(w,at,bad,line,enter);
        r.panel.refusals.push([bad,t.seen?.red[0],t.seen?.focus,t.seen?.under,t.seen?.top,t.requests]);
        faults.push(...lead.stopFaults(t,line));
        if (t.requests || !t.seen) await lead.fresh(w);
      };
      const typed = mode==="twice" ? "19,99" : mode==="partner" ? "-5" : "29,99";
      if (mode==="partner") {
        await lead.choose(p,"sends");
        await stop("-5",above());
        await lead.choose(p,"asks");
      } else {
        if (mode==="fixed") {
          for (const [bad,line] of invalid) await stop(bad,line(lead.BOX));
          r.panel.afterTab = await blurPrices(p,at);
        } else {
          if (enter) await stop("1,299",money.like(lead.BOX));
          await money.typeIn(p,at,typed);
        }
      }
      const t = await lead.press(w,at,typed,"",mode==="twice"
        ? async () => twice(lead.create(p),await lead.holdPost(p)) : enter);
      r.save = {status:t.opened ? "New offer page opened" : "Offer did not open",requests:t.requests,created:t.made.length,opened:t.opened};
      r.store = {bid:t.stored};
      const want = mode==="partner" ? null : Number(typed.replace(",","."));
      faults.push(...lead.madeFaults(t,want));
      if (t.opened) {
        await p.reload();
        if (!await cardBox(p).isVisible()) await money.tab(p,"Card").click();
        r.panel.reloaded = await cardBox(p).inputValue();
        if (want===null ? r.panel.reloaded!=="" : Number(r.panel.reloaded)!==want) faults.push("Bid changed after reload");
      }
      if (mode==="partner") {
        await lead.fresh(w);
        const count = w.sent.length;
        await stop("-5",above());
        w.asked.length = 0;
        await lead.win(p).getByRole("button",{name:"Cancel",exact:true}).click();
        await lead.win(p).waitFor({state:"hidden"});
        r.panel.discard = w.asked.slice();
        r.save.afterCancel = w.sent.length-count;
        if (r.save.afterCancel || !w.asked.length) faults.push("Cancel did not discard cleanly");
      }
      check(!faults.length,faults.join(", "));
    });
  } finally { await w.close(); }
});

import * as lists from "./helpers/dyn-t264-more-offer";
import * as refusal from "./helpers/dyn-t273-refused-offer";

hand("T273.1","New offer corrections",async (width,step) => {
  const w = await product.openWorld(width), p = w.page;
  p.setDefaultTimeout(15000);
  const price = "Price for Plan A", coupon = "Coupon or price ID for Plan A", app = "App plan ID";
  const submit = async (at:Locator,value:string,message="") => {
    const open = p.locator("details[open] > summary:visible").filter({hasText:/^\s*More\b/});
    for (let n=await open.count();n>0;n--) await open.first().click();
    await open.first().waitFor({state:"hidden"});
    // The corrected Sale leaves /new. Finish that navigation before measuring the old price box.
    const how = value === "29,99" && !message && width === 390 ? async () => {
      await Promise.all([
        p.waitForURL(url => !url.pathname.endsWith("/new"), {waitUntil:"domcontentloaded"}),
        product.save(p).click()
      ]);
    } : undefined;
    return refusal.press(w,at,value,message,{leave:true,how});
  };
  try {
    for (const [kind,press] of [
      ["price","Save empty Sale price, correct to 29,99 and save"],
      ["coupon","Save two missing coupons, enter SALE1 then SALE2 and save each"],
      ["app","Save App account, add plan-a and save again"],
      ["remove","Save empty Plan B price, remove product and save"]
    ] as const) await step(press,async r => {
      await product.fresh(w);
      const faults:string[] = [];
      r.panel = {errors:[]};
      r.save = {attempts:[]};
      const refuse = async (at:Locator,message:string,both=false) => {
        const t = await submit(at,"",message);
        r.save.attempts.push({requests:t.requests,created:t.made.length});
        const s = t.seen;
        r.panel.errors.push({open:s?.open,focus:s?.focus,under:s?.under,atSave:s?.save,red:s?.red});
        if (!both) faults.push(...refusal.answeredFaults(t,message));
        else {
          const other = await lists.look(lists.any(p,coupon,1),message);
          const summary = await lists.look(at,refusal.TWO);
          if (t.requests!==1 || t.made.length || !s?.focus || !s.under || !other.own || !other.under ||
            s.open.length!==2 || !/^(beside|under)$/.test(summary.save)) faults.push("Both coupons must be marked with one summary");
        }
      };
      let saved:lists.Trial;
      if (kind==="price") {
        await lists.addList(p);
        await lists.coupon(p,"Plan A");
        const at = lists.any(p,price);
        await refuse(at,money.like(price));
        await refusal.fill(p,price,"29,99");
        saved = await submit(at,"29,99");
        faults.push(...lists.madeFaults(saved,lists.listStored));
      } else if (kind==="coupon") {
        await lists.addList(p);
        await refusal.addExtra(p);
        for (const i of [0,1]) await refusal.fill(p,price,"19.99",i);
        const missing = coupon+": fill this in.", extra = lists.any(p,coupon,1);
        await refuse(lists.any(p,coupon),missing,true);
        await refusal.fill(p,coupon,"SALE1");
        await refuse(extra,missing);
        await lists.show(lists.any(p,coupon));
        if (await p.getByText(missing,{exact:true}).filter({visible:true}).count()>2) faults.push("Sale still marked");
        await refusal.fill(p,coupon,"SALE2",1);
        saved = await submit(extra,"SALE2");
        faults.push(...lists.madeFaults(saved,o => [
          ["Sale",refusal.held(o,"Sale"),{cents:1999,coupon:"SALE1"}],
          ["Extra",refusal.held(o,"Extra"),{cents:1999,coupon:"SALE2"}]]));
      } else if (kind==="app") {
        await refusal.appAccount(p);
        const at = lists.any(p,app);
        await refuse(at,"With App account buyers, every plan needs its App plan ID.");
        await refusal.fill(p,app,"plan-a");
        saved = await submit(at,"plan-a");
        faults.push(...lists.madeFaults(saved,o => [["App plan ID",o.products[0]?.app_plan_id,"plan-a"]]));
      } else {
        await product.addProduct(p,1,"Plan B","");
        const at = product.box(p,"Regular price",1);
        await refuse(at,money.like("Regular price"));
        const more = lists.any(p,"Billing period",1);
        await lists.show(more);
        await more.locator("xpath=ancestor::details[1]").getByRole("button",{name:"Remove product",exact:true}).click();
        await at.waitFor({state:"detached"});
        saved = await submit(product.box(p,"Regular price"),"24.99");
        faults.push(...lists.madeFaults(saved,o => [["plans",o.products.map(x => [x.name,x.regular_cents]),[["Plan A",2499]]]]));
      }
      r.save.attempts.push({requests:saved.requests,created:saved.made.length,opened:saved.opened});
      const o = saved.stored;
      if (o) r.store = {plans:o.products.map(x => [x.name,x.regular_cents,x.app_plan_id]),
        lists:o.price_lists?.map(l => [l.name,refusal.held(o,l.name)])};
      if (saved.opened) {
        r.panel.reloaded = await reloadPlans(p);
        if (kind==="app") {
          const row = money.plans(p).first();
          if (!await row.locator("[name=app_plan_id]").isVisible()) await money.more(row).click();
          r.panel.appPlan = await row.locator("[name=app_plan_id]:visible").inputValue();
          if (r.panel.appPlan!=="plan-a") faults.push("App plan ID lost after reload");
        } else if (kind==="remove") {
          const names = await money.plans(p).locator("input[name=product_name]:visible").all();
          r.panel.plans = await Promise.all(names.map(e => e.inputValue()));
          if (r.panel.plans.join()!=="Plan A" || (await refusal.redLines(p)).length) faults.push("Removed plan or error still present");
        } else {
          await money.tab(p,"Prices").click();
          r.panel.lists = [];
          for (const l of o?.price_lists ?? []) {
            const row = p.locator("[data-l8-pricelist]:visible").nth(r.panel.lists.length);
            const amount = row.locator("[name=price]:visible");
            if (!await amount.isVisible()) await money.more(row).click();
            const pair = [await amount.inputValue(),await row.locator("[name=item_ref]:visible").inputValue()];
            r.panel.lists.push(pair);
            const held = refusal.held(o!,l.name);
            if (Math.round(Number(pair[0])*100)!==held.cents || pair[1]!==held.coupon) faults.push("Price list changed after reload");
          }
        }
      }
      check(!faults.length,faults.join(", "));
    });
  } finally { await w.close(); }
});

import * as payment from "./helpers/dyn-t283-payment";
import { typeKeys } from "./helpers/dyn-t275-number";

hand("T283.1","Product offer Payment tab",async (width,step) => {
  const testIds = "buyer_1, Buyer-2", delivery = "PayPro delivery";
  for (const [kind,press] of [
    ["open","Open Payment and read closed folds"],
    ["settings","Open Payment settings then Value forecast"],
    ["save","Set test IDs and Redirect to PayPro, save, restore edits and clear both"],
    ["bad","Type nonsense in Payment forecast address, close fold and save"]
  ] as const) await step(press,async r => {
    const w = await money.openWorld(width), p = w.page;
    p.setDefaultTimeout(15000);
    const settings = async () => {
      await payment.showPayment(p);
      await payment.fold(p,"Payment settings");
    };
    try {
      await payment.showPayment(p);
      if (kind==="open") {
        const t = r.panel = await payment.tabNow(p);
        check(t.order.join()===[...payment.COMMON,...payment.FOLDS].join() && t.folds.length===6 &&
          !t.ids && !t.hint.length && !t.open.length,"Payment tab order or initial visibility changed");
      } else if (kind==="settings") {
        await payment.fold(p,"Payment settings");
        const s = await payment.settingsNow(p), at = s.names.indexOf(delivery);
        await payment.fold(p,"Value forecast");
        const names = await payment.foldNames(p,"Value forecast");
        const forecast = ["Use forecast","Forecast address","Cache seconds","Longest wait (ms)"];
        r.panel = {...s,forecast:names};
        check(s.first?.[0]==="Fallback offer" && Math.abs(s.first[1]-9)<=1 &&
          (width===390 ? s.list : s.bar?.words)?.join()==="Provider default,Embedded checkout,Redirect to PayPro" &&
          (width===390 ? !s.bar : !s.list && s.bar?.rows===1) &&
          s.names.slice(at,at+4).join()===[delivery,"Test user IDs",payment.IDS_HINT,"PayPro page template"].join() &&
          Math.abs((s.under??0)-6)<=1 && s.quote[0]?.[0]===payment.QUOTE_HINT &&
          names.filter(n => forecast.includes(n)).join()===forecast.join(),"Payment labels, choices, hints or spacing changed");
      } else if (kind==="save") {
        const ids = payment.ids(p), template = payment.template(p);
        await payment.fold(p,"Payment settings");
        await typeKeys(p,ids,testIds);
        await payment.choose(p,delivery,"Redirect to PayPro");
        await typeKeys(p,template,"t283");
        r.panel = {template:await template.inputValue()};
        await typeKeys(p,template,"");
        r.save = []; r.store = [];
        const save = async (key:string) => {
          const n = w.sent.length;
          await money.saveButton(p).click();
          await poll(() => p.locator("body").innerText(),s => w.sent.length>n && /Saved\./.test(s),"Missing Saved confirmation");
          r.save.push({status:"Saved.",requests:w.sent.length-n});
          const o = await w.stored();
          const stored = {ids:payment.kept(o,"test_user_ids"),delivery:payment.kept(o,"paypro").flatMap(v => payment.kept(v,"delivery"))};
          r.store.push(stored);
          await w.reload();
          await settings();
          r.panel[key] = [await ids.inputValue(),await payment.picked(p,delivery)];
        };
        await save("first");
        r.panel.dots = [await payment.dots(p)];
        for (const [value,n] of [["other",1],[testIds,0]] as const) {
          await typeKeys(p,ids,value);
          r.panel.dots.push(await poll(() => payment.dots(p),v => v===n,"Unsaved indicator did not follow edit"));
        }
        await typeKeys(p,ids,"");
        await payment.choose(p,delivery,"Provider default");
        await save("cleared");
        check(r.panel.template==="t283" && r.panel.dots.join()==="0,1,0" && r.save.every((s:Row) => s.requests===1) &&
          JSON.stringify(r.store)===JSON.stringify([{ids:[["buyer_1","Buyer-2"]],delivery:["redirect"]},{ids:[],delivery:[]}]) &&
          JSON.stringify(r.panel.first)===JSON.stringify([testIds,["Redirect to PayPro"]]) &&
          JSON.stringify(r.panel.cleared)===JSON.stringify(["",["Provider default"]]),"Saved Payment values or dirty state differ");
      } else {
        const before = JSON.stringify(await w.stored());
        r.save = {requests:await payment.refuse(w,true)};
        await poll(() => payment.isOpen(p,"Payment settings"),Boolean,"Refused address stayed folded");
        const at = payment.forecastAddress(p), seen = await money.look(p,at,payment.REFUSED);
        r.panel = {focus:seen.focus,value:seen.value,under:seen.under,top:seen.atSave,red:await payment.redLines(p)};
        r.store = {unchanged:before===JSON.stringify(await w.stored())};
        check(!r.save.requests && r.store.unchanged && seen.focus && seen.value==="nonsense" && seen.under && seen.atSave &&
          seen.copies.length===2 && !await product.notWhole(at),"Invalid address did not reopen with both errors");
      }
    } finally { await w.close(); }
  });
});

import * as rules from "./helpers/dyn-t249";
import * as top from "./helpers/dyn-t290";
import { namesFor } from "./helpers/offer-rules-variant";
import { HINTS, hintFaults } from "./helpers/dyn-t305";
import { LINE } from "./helpers/dyn-t268";
import { seen as seenRules } from "./helpers/dyn-t285";

hand("T290.1","Offer rules above the list",async (width,step) => {
  for (const [state,press] of [
    ["offer-rules","Choose Fresh start and variant A"],
    ["offer-rules-not-loaded","Choose variant A with list unavailable"],
    ["offer-rules-none","Open with only Quote picked"],
    ["links","Edit Winter, cancel, open Split, go back and open In the funnel"]
  ] as const) await step(press,async r => {
    const w = await rules.world({full:true});
    try {
      const h = await top.open(w,width,state==="links" ? "offer-rules" : state), p = h.p;
      p.setDefaultTimeout(15000);
      if (state!=="links") {
        const t = await top.read(p,namesFor(state));
        const none = state==="offer-rules-none";
        const message = none ? HINTS.one : state==="offer-rules-not-loaded" ? LINE : "";
        r.panel = {positions:top.steps(t),links:t.links.map(l => l.href),
          message:message ? await p.getByText(message,{exact:true}).filter({visible:true}).innerText() : null};
        const faults = [...top.nameFaults(t),...(none ? await hintFaults(p,HINTS.one) : top.linkFaults(t,w.quote))];
        check(!faults.length,faults.join(", "));
        return;
      }
      const initial = JSON.stringify(w.rules()), writes = h.writes().length;
      const list = async () => (await seenRules(p)).map(s => [s.name,s.priority,s.type,s.label]);
      const before = await list();
      await h.edit("Winter");
      r.panel = {editing:await rules.nameBox(p).inputValue(),links:[]};
      await rules.inWindow(p,"Cancel").click();
      await rules.nameBox(p).waitFor({state:"hidden"});
      r.panel.list = await list();
      const picks = ["#lg-frr-quote","#lg-frr-funnel","#lg-frr-variant"];
      const selection = await Promise.all(picks.map(css => p.locator(css).inputValue()));
      for (const [i,words] of [top.SETTINGS,top.TOOLS].entries()) {
        const t = await top.read(p,top.NAMES);
        const path = new URL(t.links[i]!.href,p.url());
        const link = p.locator("[data-t290]").getByRole("link",{name:words,exact:true}).filter({visible:true});
        const [response] = await Promise.all([
          p.waitForResponse(res => res.request().isNavigationRequest() && new URL(res.url()).pathname===path.pathname),
          link.click()
        ]);
        await p.getByText(i ? "Winter" : "Fresh start",{exact:!!i}).filter({visible:true}).first().waitFor();
        const now = new URL(p.url());
        r.panel.links.push([words,response.status(),now.pathname+now.search]);
        check(response.status()===200 && now.pathname===path.pathname && (i ? now.search : now.pathname).includes(w.quote),
          "Wrong link destination for "+words);
        if (!i) {
          await p.goBack();
          // Back opens the auction with no variant selected.
          await p.locator("#lg-frr-quote:visible").waitFor();
          for (const [n,css] of picks.entries()) await p.locator(css).selectOption(selection[n]!);
          await rules.row(p,"Winter").waitFor();
        }
      }
      r.save = {cancelled:true,writes:h.writes().length-writes};
      r.store = {unchanged:initial===JSON.stringify(w.rules())};
      check(!r.save.writes && r.store.unchanged && JSON.stringify(before)===JSON.stringify(r.panel.list),"Cancel changed the list");
    } finally { await w.close(); }
  });
});

import * as rule from "./helpers/dyn-t289";
import * as conditions from "./helpers/dyn-t302";

type RuleWorld = Awaited<ReturnType<typeof conditions.world302>>;
const winter = {field:"utm_source",op:"eq",value:"winter"};
const unsupported = {groups:[{...winter,note:"kept"}]};
const longCode = JSON.stringify({groups:[
  ...Array.from({length:14},(_,i) => ({...winter,value:"winter "+i,note:"kept"})),
  {field:"utm_campaign",op:"eq",value:"w".repeat(600),note:"kept"}
]});

async function ruleWindow(width:Width, seed:"new"|"empty"|"one"|"stored"|"long",
  run:(w:RuleWorld,h:rules.Here) => Promise<void>) {
  const w = await conditions.world302();
  try {
    if (seed!=="new") {
      const groups = seed==="one" ? [winter] : seed==="empty" ? [] : unsupported.groups;
      const id = await w.make("Autumn","eligibility",5,"active",{conditions_json:{groups}});
      // Initial legacy document only. The CMS cannot enter these extra keys.
      if (seed==="long") w.s.db.prepare("UPDATE leadgen_funnel_rules SET conditions_json = ? WHERE public_id = ?").run(longCode,id);
    }
    const h = await rules.here(w as unknown as rules.World,width);
    h.p.setDefaultTimeout(15000);
    await h.load();
    if (seed==="new") {
      await rule.newRule(h.p);
      await rule.type(h.p,"Rule name","Autumn");
    } else await rule.edit(h,"Autumn");
    await run(w,h);
  } finally { await w.close(); }
}
const details = (v:conditions.Read) => ({
  shape:v.shape,rows:v.boxes.flatMap(b => b.rows.map(x => ({
    field:x.field.text,op:x.op?.text,custom:x.custom?.text,kind:x.kind?.text,values:x.values.map(j => j.text),
    switches:x.switches.map(s => [s.text,s.on]),marks:x.marks
  })))
});
async function saveRule(w:RuleWorld,h:rules.Here,r:Reading,name="Autumn") {
  const from = h.log.length;
  await rules.inWindow(h.p,"Save rule").click();
  const replies = await poll(async () => h.writes(from).map(e => e.status),v => v.some(Boolean),"No Save rule answer");
  r.save = {action:"Pressed Save rule",replies};
  const saved = w.rules().find(x => x.rule_name===name);
  r.store = {name:saved?.rule_name,match:saved?.match_mode,conditions:conditions.conditionsOf(w,name)};
  check(replies.length===1 && replies[0]!>=200 && replies[0]!<300,"Rule save refused");
  await h.p.locator(rules.WINDOW).waitFor({state:"hidden"});
  await h.load();
  await rule.edit(h,name);
  r.panel.name = await rules.nameBox(h.p).inputValue();
  const after = await conditions.read(h.p);
  r.panel.reloaded = details(after);
  return after;
}
hand("T302.1","Offer rule condition rows",async (width,step) => {
  for (const [kind,press] of [
    ["one","Add UTM Source is winter and save"],
    ["kinds","Enter range, date, time and custom text, switch on hills and save"],
    ["group","Add or and another condition, pick Match any, remove middle condition and save"]
  ] as const) await step(press,r => ruleWindow(width,"new",async (w,h) => {
    const p = h.p, faults:string[] = [];
    const expected:Row[] = [];
    r.panel = {};
    if (kind==="kinds") {
      const custom = "answer_from_the_second_landing";
      await conditions.put(p,{field:"amount",op:"range",values:["1250","24999"]});
      await conditions.put(p,{field:"date_et",op:"eq",values:["2027-01-15"]});
      await conditions.put(p,{field:"time_et",op:"gte",values:["09:30"]});
      await conditions.put(p,{field:"",custom,op:"eq",values:["yes please"]});
      await conditions.put(p,{field:"season",op:"in",on:["Walking in the green hills"]});
      expected.push({field:"amount",op:"range",from:1250,to:24999},{field:"date_et",op:"eq",value:20270115},
        {field:"time_et",op:"gte",value:930},{field:custom,op:"eq",value:"yes please"},{field:"season",op:"in",values:["hills"]});
    } else {
      await conditions.put(p,{field:"utm_source",op:"eq",values:["winter"]});
      expected.push(winter);
      if (kind==="group") {
        await conditions.put(p,{field:"utm_campaign",op:"eq",values:["spring"],or:true});
        await conditions.put(p,{field:"utm_medium",op:"eq",values:["cpc"]});
        const all = await conditions.read(p);
        r.panel.all = all.shape;
        faults.push(...conditions.conditionTold(all,width,0,false).map(x => x.says));
        await rule.pick(p,"Match","Match any");
        r.panel.any = (await conditions.read(p)).shape;
        if (all.shape!=="[UTM Source or UTM Campaign] and [UTM Medium]" ||
          r.panel.any!=="[UTM Source or UTM Campaign] or [UTM Medium]") faults.push("Condition groups or connectors changed");
        await conditions.removeAt(p,1);
        expected.push({field:"utm_medium",op:"eq",value:"cpc"});
      }
    }
    const v = await conditions.read(p);
    r.panel.before = details(v);
    faults.push(...conditions.conditionTold(v,width,undefined,kind==="one").map(x => x.says));
    const rows = v.boxes.flatMap(b => b.rows);
    r.panel.lines = rows.map(x => [Math.round(x.field.y),Math.round(x.remove?.y??0)]);
    if (kind==="one" && (v.shape!=="[UTM Source]" || rows[0]?.op?.text!=="is" || rows[0]?.values[0]?.text!=="winter"))
      faults.push("Missing UTM Source is winter");
    if (kind==="kinds" && (!rows[3]?.kind || rows[4]?.switches.length!==3)) faults.push("Missing custom kind or list switches");
    await saveRule(w,h,r);
    if (kind==="group" && (r.store.match!=="any" || r.panel.reloaded.shape!=="[UTM Source] or [UTM Medium]"))
      faults.push("Match any did not persist after Remove");
    if (r.store.conditions!==JSON.stringify({groups:expected}) || JSON.stringify(r.panel.before)!==JSON.stringify(r.panel.reloaded))
      faults.push("Conditions changed during save or reload");
    check(!faults.length,faults.join(", "));
  }));
});

function concise(v:conditions.Read) {
  return {shape:v.shape,emptyMessage:v.none ? conditions.NONE : null,emptyLines:v.none,
    summary:v.sentences,advanced:v.advanced,add:v.adds,match:v.bar ? "Match all, Match any" : null};
}
function single(v:conditions.Read,n:number) {
  return v.none===n && !v.sentences.length && !v.advanced && v.adds===1 && v.boxes.length===1-n;
}
hand("T302.2","Conditions without repeated text",async (width,step) => {
  await step("Edit Autumn with one condition",r => ruleWindow(width,"one",async (w,h) => {
    const v = await conditions.read(h.p);
    r.panel = {...concise(v),fields:details(v).rows,between:v.between};
    r.store = conditions.conditionsOf(w,"Autumn");
    check(single(v,0) && v.bar && !v.between.length && v.shape==="[UTM Source]","Unexpected text above condition");
  }));
  await step("Edit empty rule, add a condition, remove it and save",r => ruleWindow(width,"empty",async (w,h) => {
    const first = await conditions.read(h.p);
    await conditions.put(h.p,{field:"utm_source",op:"eq",values:["winter"]});
    const added = await conditions.read(h.p);
    await conditions.removeAt(h.p,0);
    const removed = await conditions.read(h.p);
    r.panel = {first:concise(first),added:concise(added),removed:concise(removed)};
    const back = await saveRule(w,h,r);
    r.panel.after = concise(back);
    check(single(first,1) && single(added,0) && single(removed,1) && single(back,1) &&
      r.store.conditions==='{"groups":[]}',"Expected one empty message only while empty");
  }));
});

function stays(v:conditions.Read) {
  return v.line===1 && !v.advanced && !v.adds && !v.none && !v.boxes.length && v.bar && !v.sentences.length && !v.out.length;
}
hand("T302.3","Stored conditions in a rule",async (width,step) => {
  await step("Edit rule with stored conditions",r => ruleWindow(width,"stored",async (w,h) => {
    const v = await conditions.read(h.p);
    r.panel = {...concise(v),message:v.line ? conditions.STAYS : null,warning:v.line,style:v.quiet,fold:v.fold};
    r.store = conditions.conditionsOf(w,"Autumn");
    check(stays(v) && !conditions.quietTold(v).length && v.fold==="closed" && !v.code?.seen,"Expected one warning and closed Stored conditions");
  }));
  await step("Open long Stored conditions and cancel",r => ruleWindow(width,"long",async (w,h) => {
    await h.p.locator(rules.WINDOW).getByText("Stored conditions",{exact:true}).click();
    const v = await conditions.read(h.p), code = v.code, text = code?.text.replace(/\s/g,"") ?? "";
    r.panel = {label:"Stored conditions open",fold:v.fold,length:text.length,editable:code?.editable,overflow:code?.wide,height:code?.h,scrolls:code?.scrolls};
    await rule.cancel(h.p);
    r.save = "Cancelled without saving changes";
    r.store = {unchanged:conditions.conditionsOf(w,"Autumn")===longCode};
    check(v.fold==="open" && code?.seen && !code.editable && code.wide<=1 && code.h<=260 && code.scrolls &&
      text.includes("w".repeat(600)) && text.includes("winter13") && text.split('"note"').length===16 &&
      !v.out.length && r.store.unchanged,"Stored document truncated, editable or changed");
  }));
  await step("Rename Autumn to Autumn late and save",r => ruleWindow(width,"stored",async (w,h) => {
    const was = conditions.conditionsOf(w,"Autumn");
    r.panel = {before:was};
    await rule.type(h.p,"Rule name","Autumn late");
    const back = await saveRule(w,h,r,"Autumn late");
    Object.assign(r.panel,{warning:back.line,fold:back.fold});
    check(stays(back) && r.panel.name==="Autumn late" && r.store.conditions===was,"Renaming changed the stored conditions or warning");
  }));
});
