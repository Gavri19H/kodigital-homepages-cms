import { it, afterAll } from "vitest";
import { waitForSectionSaved } from "./helpers/dyn-look-section-save";
import { stageAt, typeOver, press, visible, foldOf, choices, type Page, type Locator } from "./helpers/dyn-t181-page";
import { trial, more, panel, pre, question, switchBox, addValue, otherFields, selectChoice } from "./helpers/dyn-t213-page";
import * as pay from "./helpers/dyn-t238-shop";
import { closeBrowser } from "./helpers/dyn-t74-shop";
import { openShop } from "./helpers/dyn-t29-shop";
import { Trial } from "./helpers/dyn-t254";
import { Pages, STATE, lookAt, told } from "./helpers/dyn-t261-pages";
import * as rule from "./helpers/dyn-t249";
import * as dialog from "./helpers/dyn-t262";
import * as unread from "./helpers/dyn-t268";
import { EDITOR, openStage } from "./helpers/t39-stage";
import { cardBox } from "./helpers/dyn-t270";
import { clickInput, typeIn } from "./helpers/dyn-t277";
import { like, saveButton, showPayment } from "./helpers/dyn-t244-offer";
import * as lead from "./helpers/dyn-t303s";
import { byName, notWhole, settle, toTop } from "./helpers/dyn-t286-pieces";
import * as view from "./helpers/dyn-t290";
import * as tabs from "./helpers/dyn-t295";
import { newButton } from "./helpers/dyn-t257";
import { namesFor } from "./helpers/offer-rules-variant";
import * as saved from "./helpers/dyn-t322";

const N = JSON.stringify;
type Width = 390 | 1280;
type Reading = { save: any; panel: any; store: any; canvas: any; visitor: any; ERROR?: string };
type Check = (condition: unknown, reason: string) => void;
type Step = (screen: string, action: string, run: (r: Reading, check: Check) => Promise<void>) => Promise<void>;
const wait = 15_000;
const clean = (v: unknown) => String(v instanceof Error ? v.message : v).replaceAll("|","/").replace(/\s+/g," ").trim();
const pause = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
async function until(test: () => Promise<unknown>, why: string) {
  for (const end = Date.now() + wait; ; ) {
    if (await test()) return;
    if (Date.now() >= end) throw Error(why);
    await pause(125);
  }
}
async function stable<T>(read: () => Promise<T>, ready: (x:T) => boolean) {
  let prev: string | undefined, value!: T;
  await until(async () => {
    try { value = await read(); }
    catch (e) {
      if (!/detached|context was destroyed|navigation/i.test(clean(e))) throw e;
      prev = undefined;
      return false;
    }
    const now = JSON.stringify(value), done = ready(value) && now === prev;
    prev = now;
    return done;
  }, "Canvas did not settle");
  return value;
}
function hand(task: string, name: string, run: (width: Width, step: Step) => Promise<void>) {
  for (const width of [390,1280] as const) it([task,width,name].join(" "), async () => {
    const failures: string[] = [];
    const step: Step = async (screen, action, perform) => {
      const r: Reading = { save:null, panel:null, store:null, canvas:null, visitor:null };
      const errors: string[] = [];
      const check: Check = (ok, why) => { if (!ok) errors.push(clean(why)); };
      try { await perform(r, check); }
      catch (e) { check(false, "Operation failed here " + clean(e)); }
      if (errors.length) {
        r.ERROR = errors.join(", ").slice(0,480);
        failures.push(action + " " + r.ERROR);
      }
      const prefix = ["HAND",task,screen,width,action].map(clean).join("|") + "|";
      const json = () => JSON.stringify(r).replaceAll("|","\\u007c");
      // Shorten the largest reading first. Keep complete readings and the error when they fit.
      while (prefix.length + json().length >= 2950) {
        const keys = Object.keys(r) as (keyof Reading)[];
        const size = (key:keyof Reading) => JSON.stringify(r[key] ?? null).replaceAll("|","\\u007c").length;
        const largest = keys.sort((a,b) => size(b)-size(a))[0]!;
        const value = r[largest];
        const words = clean(typeof value === "string" ? value : JSON.stringify(value));
        r[largest] = words.slice(0,Math.floor(words.length/2))+"…";
      }
      process.stdout.write(prefix + json() + "\n");
    };
    try { await run(width, step); }
    catch (e) { await step(name, "Open the editor page", async () => { throw e; }); }
    if (failures.length) throw Error(failures.join("\n").slice(0,1800));
  }, 150_000);
}
const seen = (l: Locator) => l.first().waitFor({state:"visible",timeout:wait});
async function expand(head: Locator) {
  await seen(head);
  if (!await head.evaluate(el => el.closest("details")?.open)) await head.click();
}
async function choiceMore(p: Page) {
  p.setDefaultTimeout(wait);
  await selectChoice(p);
  await expand(more(p).locator(":scope > summary"));
  await seen(switchBox(p));
}
async function saveChoice(p: Page, r: Reading, check: Check) {
  const finished = waitForSectionSaved(p,wait).catch(() => null);
  const response = p.waitForResponse(x => x.request().method() === "PATCH" && /\/sections\/[^/?]+(\?|$)/.test(x.url()), {timeout:wait}).catch(() => null);
  await press(p,p.locator("#lg-section-save:visible"));
  r.save = { status:(await response)?.status() };
  await finished;
  r.save.confirmation = await visible(p,"[data-insp-save-status]").filter({hasText:/^\s*Saved\.\s*$/}).first().innerText({timeout:wait});
  check(r.save.status === 200,"Section save did not return 200");
  await p.reload();
  await choiceMore(p);
}
hand("T213.1","Choice variable settings",async (width,step) => {
  const s = await stageAt(width);
  try {
    for (const mode of ["LINKED","ALONE","HELD"] as const) {
      await step(mode === "LINKED" ? "Choice in a funnel" : "Choice outside a funnel",
        mode === "HELD" ? "Open More formats for Today and reload" : "Open More below Question label",
        async (r,check) => trial(s,width,mode,async p => {
          async function read() {
            await choiceMore(p);
            await seen(pre(p));
            const text = await more(p).innerText();
            const tail = await pre(p).evaluate((box:any) => {
              const tree = box.ownerDocument.createTreeWalker(box.closest("details"),4), words:string[] = [];
              while (tree.nextNode()) {
                const n = tree.currentNode, el = n.parentElement;
                if ((box.compareDocumentPosition(n) & 4) && !el.closest("select,style,script") && el.checkVisibility() && n.data.trim()) words.push(n.data.trim());
              }
              return words;
            });
            const gap = await foldOf(p,"After").evaluate(e => e.parentElement!.getBoundingClientRect().top)
              - await pre(p).evaluate(e => e.getBoundingClientRect().bottom);
            const buttons = await visible(panel(p),'[data-insp-control$="/question-label"] button').allInnerTexts().then(xs => xs.map(clean));
            const count = await more(p).getByText(/^\+\s*Variable$/).filter({visible:true}).count();
            check(!/\bquote\b|variable names/i.test(text) && buttons.includes("{+}") && buttons.includes("Format"),"Check quote hint and question buttons");
            if (mode === "HELD") {
              check(count === 1 && tail[0] === "+ Variable" && /today/i.test(tail[1] ?? "") && tail[2] === "Show it as" && tail.at(-1) === "More formats","Today settings missing or repeated");
              await expand(visible(more(p),"[data-l1-span] summary").first());
            } else check(!count && !tail.length && gap >= -1 && gap <= 16,"Check space and heading after Pre-picked answer");
            return {settings:text.split("\n").map(clean).filter(t => /Keep exceptions last|Other answers|Pre-picked answer/.test(t)),buttons, gap, count, afterPrePickedAnswer:tail, quoteHint:/\bquote\b|variable names/i.test(text)};
          }
          r.panel = {beforeReload:await read()};
          if (mode === "HELD") { await p.reload(); r.panel.afterReload = await read(); }
        }));
    }
    await step("Choice outside a funnel","Replace Today with Plain words and Save",async (r,check) =>
      trial(s,width,"HELD",async (p,at) => {
        await choiceMore(p);
        await typeOver(p,question(p),"Plain words");
        await p.keyboard.press("Tab");
        await saveChoice(p,r,check);
        r.panel = {question:await question(p).inputValue(), variableHeading:(await more(p).innerText()).includes("+ Variable")};
        r.store = s.stored(at.section)[0]!.props.label;
        check(!r.panel.variableHeading && r.panel.question === "Plain words" && r.store === "Plain words","Plain words should remove variable settings");
      }));
  } finally { await s.close(); }
});
hand("T213.2","Other answers",async (width,step) => {
  const s = await stageAt(width);
  try {
    await trial(s,width,"ALONE",async (p,at) => {
      for (const action of ["Enable Other answers, type Something else, add Purple one and Save","Switch Other answers off and Save","Switch Other answers back on and Save"]) {
        await step("Choice other answers",action,async (r,check) => {
          const on = !action.includes("off");
          await choiceMore(p);
          const read = async () => ({
            switches:await visible(more(p),'input[aria-label="Other answers"]').count(),
            enabled:await switchBox(p).isChecked(),
            rows:(await more(p).innerText()).split("\n").map(clean).filter(x => /other|add value/i.test(x)),
            values:await otherFields(p).evaluateAll(xs => xs.map(x => (x as {value:string}).value))
          });
          r.panel = {before:await read()};
          if (await switchBox(p).isChecked() !== on) await press(p,switchBox(p));
          if (action.startsWith("Enable")) {
            await typeOver(p,otherFields(p).first(),"Something else");
            await press(p,addValue(p));
            const purple = visible(more(p),"[data-other-field=label]").nth(1);
            await typeOver(p,purple,"Purple one");
            await p.keyboard.press("Tab");
          }
          await saveChoice(p,r,check);
          r.store = s.stored(at.section)[0]!.props.other ?? null;
          r.panel.reopened = await read();
          r.canvas = await stable(() => choices(p).allInnerTexts(),a => a.length >= 4);
          const v = r.panel.reopened;
          const row = async (name:string) => switchBox(p,name).evaluate((e:any) => {
            const outer = e.closest("[data-insp-control]").getBoundingClientRect(), box = e.getBoundingClientRect();
            const lines = [];
            for (let parent=e.parentElement;parent && parent.tagName !== "DETAILS";parent=parent.parentElement) {
              const b = parent.getBoundingClientRect(), css = e.ownerDocument.defaultView.getComputedStyle(parent);
              if (b.width && Math.abs(b.bottom-outer.bottom)<10 && parseFloat(css.borderBottomWidth)) lines.push([css.borderBottomWidth,css.borderBottomColor,Math.round(b.width-outer.width)]);
            }
            return {lines,size:[box.width,box.height],right:Math.round(outer.right-box.right)};
          });
          v.switchRow = await row("Other answers");
          check(N(v.switchRow) === N(await row("Keep exceptions last")) && N(v.switchRow.lines) === N([["1px","rgb(238, 241, 246)",0]]),"Check switch size and underline across the whole row");
          const labels = v.rows.filter((x:string) => /Other answers|Other list|Other.*label|\+ Add value/.test(x));
          check(N(labels) === N(on ? ["Other answers",'"Other" label',"Other list","+ Add value"] : ["Other answers"]),"Other answer settings missing, duplicated or out of order");
          check(v.enabled === on && v.switches === 1 && !/Other values|Enable.*Other/i.test(v.rows.join("\n")) && v.rows.includes("Other list") === on,"Check the single Other answers switch and list");
          check(r.store?.enabled === on && r.store?.label === "Something else" && r.store?.choices?.map((x:any) => x.label).join("/") === "Other option/Purple one","Saved label or answers changed");
          check(!on || N(v.values) === N(["Something else","Other option","Purple one"]),"Reopened labels are incomplete");
        });
      }
    });
  } finally { await s.close(); }
});

afterAll(closeBrowser);
function checkout(w:pay.World,name:pay.Name,width:Width,before?:(p:Page) => Promise<unknown>) {
  return pay.open(w,name,width,async p => {
    p.setDefaultTimeout(wait);
    await before?.(p);
  });
}

async function checkoutSave(p: Page, r: Reading, check: Check) {
  const finished = waitForSectionSaved(p,wait).catch(() => null);
  const reply = p.waitForResponse(x => x.request().method() === "PATCH" && /\/sections\/lgs_/.test(x.url()),{timeout:wait}).catch(() => null);
  await p.locator("#lg-section-save:visible").click();
  r.save = {status:(await reply)?.status()};
  await finished;
  const said = p.getByText("Saved.",{exact:true}).filter({visible:true}).first();
  r.save.confirmation = await said.innerText({timeout:wait});
  check(r.save.status === 200,"Checkout save was refused");
  await pay.reload(p);
}
hand("T238.1","Checkout contents", (width,step) => pay.withWorld(async w => {
  for (const fold of ["More","After"]) await step("Checkout content","Open Checkout and expand " + fold,async (r,check) => {
    const p = await checkout(w,"BUY",width);
    const last = (await pay.folds(p)).filter(x => !x.depth).slice(-3);
    check(last.map(x => x.name).join("/") === "More/After/Advanced" && last.every(x => !x.open),"Last three folds should start closed in order");
    await pay.only(p,[fold]);
    const expected = fold === "More" ? ["Warnings","Order summary","Payment methods","Guarantee and legal","Buttons and labels","Bank errors","Loading problems","Account problems","Price errors","Busy messages","PayPro"] :
      ["After payment","If payment fails","Load on opening","Name in reports"];
    if (fold === "More") await seen(pay.panel(p).getByText("No email question before it",{exact:true}));
    const names = await pay.namesIn(p,fold);
    r.panel = {last, names};
    if (fold === "After") {
      const failure = pay.panel(p).locator("[data-part-rows] li:visible").filter({hasText:"If payment fails"});
      r.panel.failure = await failure.locator("span:visible").allInnerTexts();
      const top = async (name:string) => (await pay.panel(p).getByText(name,{exact:true}).filter({visible:true}).first().boundingBox())!.y;
      const y = await top("If payment fails");
      check(y > await top("After payment") && y < await top("Load on opening") && r.panel.failure.includes("Stays, shows why"),"Failure outcome out of place");
      if (!names.includes("If payment fails")) names.splice(1,0,r.panel.failure[0]);
    } else {
      r.panel.firstLines = {};
      for (const inner of (await pay.folds(p)).filter(x => x.depth === 1)) {
        await pay.only(p,[inner.name]);
        const line = await pay.firstLine(p,inner.name);
        r.panel.firstLines[inner.name] = line;
        check(line !== inner.name && !/\d/.test(inner.name),"Repeated or numbered " + inner.name);
      }
    }
    check(names.join("/") === expected.join("/"),"Check order of settings in " + fold);
  });
}));
hand("T238.2","Checkout warnings",(width,step) => pay.withWorld(async w => {
  const email = "No email question before it";
  const buy = [email,"2 ids not checked"], long = ["No payment keys: " + pay.LONG_NAME,email,"3 ids not checked"];
  async function rows(p:Page, want:string[], check:Check) {
    await until(async () => (await pay.warnings(p)).rows.length >= want.length,"Missing checkout warning rows");
    const list = (await pay.warnings(p)).rows;
    check(list.map(x => x.words).sort().join("/") === [...want].sort().join("/"),"Unexpected checkout warning text");
    for (const x of list) {
      const retry = x.words === "Warnings not loaded";
      check((retry ? x.link === "Try again" : /^Fix ?›$/.test(x.link)) && x.sameLine && x.lines === (width === 390 && x.words === long[0] ? 2 : 1),"Check visible warning and link alignment");
      check(x.bang === "14x14 round rgb(138, 90, 0) on rgb(251, 241, 220)" && x.text === "11.5px 400 rgb(138, 90, 0)" && x.linkLook === "11.5px 600 rgb(42, 93, 147)" && x.inside >= 0 && x.inside <= 6 && ["first","rgb(238, 241, 246)"].includes(x.lineAbove),"Check warning colours, size and right edge");
      if (!x.whole) check(x.dots && x.title === x.words,"Cut warning lacks its full title");
      if (x.words.includes("ids not checked")) check(["price_four","price_guide","price_calendar"].slice(0,Number(x.words[0])).every(id => x.title.includes(id)),"Missing IDs in warning title");
    }
    check(new Set(list.map(x => x.inside)).size <= 1,"Warning links end at different positions");
    return list;
  }
  await step("Checkout without an active offer","Open More for missing, spare and clear offers",async (r,check) => {
    r.panel = {};
    for (const name of ["BARE","SPARE","BUY"] as const) {
      let done = false;
      const p = await checkout(w,name,width,name === "BUY" ? at => pay.checks(at,async route => {
        await route.fulfill({json:{findings:[]}}); done = true;
      }) : undefined);
      await pay.only(p,["More"]);
      if (name === "BUY") {
        await until(async () => done,"Check did not finish");
        const v = await stable(() => pay.warnings(p),x => !x.rows.length);
        r.panel.clear = {warningsHeading:v.named,rows:v.rows};
        check(!v.named,"Warnings heading remains without findings");
      } else r.panel[name] = await rows(p,[name === "BARE" ? "No offer yet. Pick one." : "No active offer in Spare"],check);
      await p.context().close();
    }
  });
  await step("Checkout payment warnings","Press Try again twice after warnings fail",async (r,check) => {
    let recover = false, requests:string[] = [];
    const p = await checkout(w,"BUY",width,async at => {
      requests = await pay.checks(at,async route => {
        if (!recover) return route.fulfill({status:500,json:{}});
        await pause(800);
        return route.fallback();
      });
    });
    await pay.only(p,["More"]);
    r.panel = {lost:await rows(p,["Warnings not loaded"],check)};
    const start = requests.length;
    recover = true;
    await pay.panel(p).getByText("Try again",{exact:true}).dblclick({timeout:wait});
    r.panel.recovered = await rows(p,buy,check);
    r.panel.requests = requests.length - start;
    check(r.panel.requests === 1,"Duplicate warning retry requests");
  });
  await step("Checkout payment warnings","Pick the long offer in Offer from and Save",async (r,check) => {
    const p = await checkout(w,"BUY",width);
    await pay.only(p,["More"]);
    const before = await rows(p,buy,check);
    r.panel = {before:before.map(x => x.words)};
    const source = p.locator("#l9-source:visible");
    const label = await source.locator("option").evaluateAll((es,name) => es.map(o => o.textContent!).find(t => t.includes(name)),pay.LONG_NAME);
    if (!label) throw Error("Long offer not listed");
    await source.selectOption({label});
    await checkoutSave(p,r,check);
    r.store = w.checkout("BUY").props.source;
    await pay.only(p,["More"]);
    r.panel.after = await rows(p,long,check);
    check(r.store?.offer === w.long,"Wrong offer after saving");
  });
}));
hand("T238.3","Checkout short choices",async (width,step) => {
  await step("Checkout style and animation","Choose Narrow card, Above the form and Count, type Money back, turn Load on opening off and Save",async (r,check) => pay.withWorld(async w => {
    const p = await checkout(w,"BUY",width);
    r.panel = {};
    for (const edit of [true,false]) {
      const fields = r.panel[edit ? "choices" : "reopened"] = {} as Record<string,unknown>;
      for (const [tab,fold,name,labels,take] of [
        ["Style","Size","Width","Fits the screen/Narrow card","Narrow card"],
        ["Style","More","Messages show","Below Pay/Above the form","Above the form"],
        ["Animation","More","While paying","Button spinner/Dim the form",""],
        ["Animation","More","Total change","Jump/Count","Count"]
      ] as const) {
        await pay.tab(p,tab);
        await pay.only(p,[fold]);
        const row = await pay.setting(p,name), options = await pay.choices(row);
        fields[name] = options;
        check(options.map(x => x.words).join("/") === labels && options.every(x => !x.cut && x.top === options[0]?.top),"Check compact choices for " + name);
        if (edit && take) await pay.choose(row,take);
        if (!edit && take) check(options.some(x => x.on && x.words === take),"Lost selection of " + take);
      }
      await pay.tab(p,"Content");
      await pay.reach(p,"Guarantee and legal");
      const box = visible(await pay.setting(p,"Guarantee line"),"textarea,input:not([type=hidden]),[contenteditable=true]").first();
      if (edit) { await box.fill("Money back"); await box.press("Tab"); }
      fields.guarantee = await box.evaluate((e:any) => e.value ?? e.innerText);
      await pay.only(p,["After"]);
      const sw = (await pay.setting(p,"Load on opening")).locator("[role=switch],input[type=checkbox]").first();
      const on = () => sw.evaluate((e:any) => e.matches("input") ? e.checked : e.getAttribute("aria-checked") === "true");
      if (edit && await on()) await sw.click();
      fields.load = await on();
      check(!fields.load && fields.guarantee === "Money back","Guarantee or load setting changed");
      if (edit) {
        await checkoutSave(p,r,check);
        r.store = w.checkout("BUY").props;
        check(["narrow_desktop","box_above_form","count_new_price","Money back"].every(x => JSON.stringify(r.store).includes(x)),"Checkout choices not saved");
        const body = p.frameLocator("#lg-studio-canvas-frame").locator("body");
        r.canvas = await stable(() => body.evaluate(e => e.innerText.trim().slice(0,350)),x => x.includes("Pick a plan"));
      }
    }
  }));
  await step("Live checkout reports","Open After beside the locked Name in reports",async (r,check) => pay.withWorld(async w => {
    w.shop.live(w.quote);
    const p = await checkout(w,"BUY",width);
    await pay.only(p,["After"]);
    r.panel = await (await pay.setting(p,"Name in reports")).evaluate(e => {
      const find = (css:string) => Array.from<any>(e.querySelectorAll(css)).filter(x => x.getBoundingClientRect().width);
      const button = find("button,a,[role=button]").find(x => /Unlock…/.test(x.textContent!));
      const lock = find("*").find(x => !x.contains(button!) && (x.matches("svg,[class*=lock]:not(button,a)") || !x.children.length && /🔒/.test(x.textContent!)));
      if (!button || !lock) return {row:e.textContent,gap:null};
      const range = e.ownerDocument.createRange();
      range.selectNodeContents(button);
      const left = button.contains(lock) ? Math.max(...Array.from(range.getClientRects(),(b:any) => b.left)) : button.getBoundingClientRect().left;
      return {row:e.textContent,gap:left-lock.getBoundingClientRect().right};
    });
    check(r.panel.gap >= 4 && r.panel.gap <= 8,"Lock and Unlock spacing changed");
  }));
});

hand("T254.1","Leaving product offers",async (width,step) => {
  for (const action of [
    "Type 19.99, lose Save reply, stay on reload and arrow, Save again and reload",
    "Type 19.99, Save, type 17.99 during Save and stay on Back",
    "Type 19.99 and accept leaving by the arrow",
    "Change Mode and Save through the automatic reload"
  ]) await step("Product offer plans",action,async (r,check) => {
    const t = new Trial(width);
    try {
      await t.open();
      const p = t.page;
      p.setDefaultTimeout(wait);
      if (action.startsWith("Change")) {
        const label = (await t.stored()).mode === "live" ? "Test" : "Live";
        const mode = p.getByRole("combobox",{name:"Mode",exact:true});
        const option = p.getByRole("group",{name:"Mode",exact:true}).getByText(label,{exact:true});
        if (await mode.isVisible()) await mode.selectOption({label});
        else await option.click();
        const load = p.waitForEvent("framenavigated",{predicate:f => f === p.mainFrame(),timeout:wait}).catch(() => null);
        await t.press();
        check(await load,"Mode save did not reload");
        await t.ready();
        r.store = await t.stored();
        r.save = t.writes;
        r.panel = {offer:await t.name().inputValue(), mode:await mode.isVisible() ? await mode.locator("option:checked").innerText() :
          await option.evaluate(e => e.closest('[aria-pressed=true],[aria-checked=true],.active,.selected')?.textContent), dialogs:t.asked};
        check(!t.asked.length && r.panel.mode?.trim() === label && r.store.mode === label.toLowerCase(),"Check saved Mode and automatic reload");
        return;
      }
      const lost = action.includes("lose"), go = action.includes("accept");
      const before = await t.into(lost ? "d" : go ? "b" : "g");
      r.panel = {before};
      r.store = await t.stored();
      if (!go) r.save = {line:before.line,writes:t.writes};
      if (go) {
        const left = await t.leave("arrow","go");
        r.panel.exit = left;
        r.panel.list = (await t.lists()).slice(0,260);
        r.store = await t.stored();
        check(left.gone && left.asked.join() === "beforeunload" && t.onList() && r.store.price === 2499,"Expected one prompt and original price on leaving");
        return;
      }
      for (const way of lost ? ["reload","arrow"] as const : ["back"] as const) {
        const left = await t.leave(way,"stay");
        r.panel[way] = left;
        check(!left.gone && left.asked.join() === "beforeunload","Expected exactly one leave prompt");
        if (left.gone) return;
        const after = await t.stand();
        r.panel[way].after = after;
        check(JSON.stringify(after) === JSON.stringify(before) && after.price === (lost ? "19.99" : "17.99"),"Stay changed the price, dot or message");
      }
      if (!lost) return;
      await t.press();
      await t.says(/Saved\./,"Save after staying");
      r.save.retry = (await t.stand()).line;
      r.store = await t.stored();
      const last = await t.leave("reload","stay");
      r.panel.savedReload = last;
      check(last.gone && !last.asked.length && r.store.price === 1999,"Confirmed Save should allow reload without asking");
      if (last.gone) {
        await t.ready();
        r.panel.reopened = await t.stand();
        check(r.panel.reopened.price === "19.99","Saved price missing after reload");
      }
    } finally { await t.close(); }
  });
});

hand("T261.1","Shared offer editor layout",async (width,step) => {
  const s = new Pages(width);
  try {
    await s.open();
    const p = s.page;
    p.setDefaultTimeout(wait);
    async function measure(r:Reading,check:Check,state:keyof typeof STATE) {
      await s.rest();
      const misses = told(await lookAt(s,STATE[state]));
      const view = await p.evaluate(() => {
        const doc = (globalThis as any).document;
        return {
        tabs:Array.from<any>(doc.querySelectorAll("[data-t261-named]")).filter(e => e.offsetWidth).map(e => e.innerText.trim()),
        overflow:doc.documentElement.scrollWidth - doc.documentElement.clientWidth,
        boxes:Array.from<any>(doc.querySelectorAll("[data-t261=box]")).filter(e => e.offsetWidth).slice(0,2).map(e => [e.offsetHeight,(globalThis as any).getComputedStyle(e).borderRadius]),
        save:doc.querySelector("[data-t261-save]")?.innerText
        };
      });
      (r.panel ??= {})[state] = {...view,findings:misses.slice(0,3)};
      check(!misses.length && view.overflow <= 1,state + " layout " + misses.slice(0,2).join(", "));
    }
    await step("New product offer","Type Spring, add a product and open More",async (r,check) => {
      await s.go("NEW");
      await measure(r,check,"NEW");
      r.panel.opening = r.panel.NEW;
      await s.pressable("More",p.locator("[data-l8-product]").first()).click();
      await measure(r,check,"NEW");
    });
    await step("Product split tabs","Open Try a visitor and Used by",async (r,check) => {
      await s.go("SPLIT");
      await measure(r,check,"SPLIT");
      await s.pressable("Try a visitor").click();
      await measure(r,check,"SPLIT TRY");
      await s.pressable("Used by").click();
      await measure(r,check,"SPLIT USED");
    });
    await step("Product split rules","Add a condition and open Advanced",async (r,check) => {
      await s.go("SPLIT RULES");
      await s.advanced();
      await measure(r,check,"SPLIT RULES");
    });
  } finally { await s.close(); }
});


hand("T268.1","Unread offer rules",async (width,step) => {
  for (const action of [
    "Pick a variant during list failure and reload",
    "Disable Winter then Enable while refresh fails",
    "Delete No renters, confirm and reload",
    "Rename Winter, Save, cancel after lost reply and press Edit twice"
  ]) await step("Auction offer rules",action,async (r,check) => {
    const w = await rule.world();
    try {
      r.panel = {};
      let l!:unread.Lists;
      const first = action.startsWith("Pick");
      const o = first ? null : await dialog.open(w,width);
      const h = o?.h ?? await rule.here(w,width,async p => {
        await rule.answers(w.s,p,() => false);
        l = await unread.lists(w,p,"unread");
      });
      const p = h.p;
      p.setDefaultTimeout(wait);
      if (o) {
        await dialog.unwatch(p);
        l = await unread.lists(w,p,"unread");
      }
      const before = first ? await unread.pick(h) : (await unread.facts(p,[])).others;
      async function capture(name:string, bad:boolean, names:string[]) {
        await until(async () => {
          const f = await unread.facts(p,before);
          return bad ? f.count : !f.count && f.rows === names.length;
        },"Rule list did not reach " + name);
        const f = await unread.facts(p,before);
        r.panel[name] = {line:f.count ? unread.LINE : null, count:f.count,red:f.red,under:f.under,above:f.above,
          rows:f.texts,add:f.add,table:f.tables,pickQuote:f.pick};
        if (bad && !names.length) for (const fault of unread.firstFaults(f)) check(false,fault);
        else {
          check(f.rows === names.length && names.every(n => f.texts.some(x => x.includes(n))),"Incorrect rules on screen");
          check(bad ? f.count === 1 && f.above && f.red : !f.count,"Unread list notice misplaced");
        }
        r.store = dialog.stored(w);
        if (o) r.save = dialog.asked(h);
      }
      const both = ["Winter","No renters"];
      if (o && action.startsWith("Rename")) {
        await h.edit("Winter");
        await rule.nameBox(p).fill("Winter two");
        await dialog.lostSave(o,false);
        await dialog.cancel(o);
        await capture("cancelled",true,both);
        l.way = "well";
        await rule.inRow(p,"Winter","Edit").click();
        await seen(rule.row(p,"Winter two"));
        await capture("firstEdit",false,["Winter two","No renters"]);
        check(!await rule.nameBox(p).isVisible(),"First Edit should only refresh");
        await rule.inRow(p,"Winter two","Edit").click();
        r.panel.secondEdit = await rule.nameBox(p).inputValue();
        check(r.panel.secondEdit === "Winter two" && r.store.includes("Winter two"),"Edited stale rule after retry");
        return;
      }
      if (action.startsWith("Disable")) {
        for (const [verb,state] of [["Disable","disabled"],["Enable","active"]] as const) {
          const from = l.given.length;
          await rule.inRow(p,"Winter",verb).click();
          await until(async () => l.given.length > from && w.one(w.winter)?.status === state,"No refresh after " + verb);
          await seen(rule.inRow(p,"Winter",verb === "Disable" ? "Enable" : "Disable"));
          await capture(verb,true,both);
          r.panel[verb].stored = w.one(w.winter)?.status;
        }
        check(h.writes().filter(x => x.method === "PATCH").length === 2,"Expected two rule updates");
      } else if (!first) {
        await rule.inRow(p,"No renters","Delete").click();
        await p.getByRole("dialog",{name:"Delete “No renters”?"}).getByRole("button",{name:"Delete",exact:true}).click();
      }
      await capture("failed",true,first ? [] : both);
      l.way = "well";
      await unread.pick(h);
      const kept = action.startsWith("Delete") ? ["Winter"] : both;
      await capture("reloaded",false,kept);
      check(dialog.kept(w).map(x => x.rule_name).join("/") === kept.join("/"),"Stored rules disagree after reload");
    } finally { await w.close(); }
  });
});

const localOffer = {offer_name:"Local offer",activity:"quote_funnel",vertical:"auto",conversion_tracking_method:"s2s_postback",offer_type:"cpl",
  cap_enabled:false,calls_provider_api:false,bid_source:"static",static_bid_value:12.5,static_bid_currency:"USD",placements:["main"]};
const leadStage = () => openStage({runtimeAssets:true,seedOffers:false,usVisitor:true,ordinaryBrowser:true});
hand("T277.1","Fixed value per click",async (width,step) => {
  const s = await leadStage();
  try {
    for (const [typed,key,amount,action] of [
      ["1.299,00","Tab",1299,"Type 1.299,00, press Tab and Save"],
      ["2,499.00","Enter",2499,"Type 2,499.00, press Enter and Save"],
      ["1,299","",29.99,"Type 1,299 in both amounts, Save, correct Fixed value then bid and Save"],
      ["","",null,"Change bid to 19.99, Save, clear the old fixed value and Save"]
    ] as const) await step("Lead offer Facebook click event",action,async (r,check) => {
      const id = String((await s.send("POST","/offers",{...localOffer,offer_name:"Local " + (amount ?? "old")})).public_id);
      await s.send("PATCH","/offers/"+id,{clickout_meta_conversion:true,clickout_meta_dataset_id:"1234567890",clickout_meta_event_name:"Lead",clickout_meta_value:typed ? 7.5 : 1.299});
      const p = await s.open(width,width === 390 ? 844 : 900);
      try {
        p.setDefaultTimeout(wait);
        await p.goto(EDITOR+"/admin/leadgen/offers/"+id+"/edit");
        const fixed = clickInput(p), heading = p.locator("summary:visible").filter({hasText:/Facebook click event/}).first();
        const tab = (name:string) => saved.tab(p,new RegExp("^\\s*"+name+"\\s*$"));
        const stored = () => s.db.prepare("SELECT static_bid_value AS price, clickout_meta_value AS fixed FROM leadgen_offers WHERE public_id = ?").get(id) as {price:number;fixed:number|null};
        async function show() {
          await seen(lead.saveAt(p));
          if (!await heading.isVisible()) await tab("Partner");
          await expand(heading);
          await seen(fixed);
          const expected = stored().fixed;
          await until(async () => expected == null ? await fixed.inputValue() === "" : Number(await fixed.inputValue()) === expected,"Fixed value did not fill");
        }
        await show();
        r.panel = {fold:clean(await heading.innerText()),startingValue:await fixed.inputValue()};
        r.save = [];
        const writes = () => p.sent.filter(x => x.path === lead.offerPath(id) && x.method === "PATCH");
        async function save() {
          const count = writes().length;
          await lead.saveAt(p).click();
          await until(async () => writes()[count]?.status,"Offer Save did not answer");
          const status = writes()[count]!.status;
          r.save.push({status});
          const head = await lead.until(p,x => x.head.includes("Save") && !x.head.includes("DOT"),wait);
          r.save.at(-1).head = head.head;
          check(!head.head.includes("DOT") && !head.red.length,"Lead offer Save left a warning or pending change");
          r.store = stored();
          await p.reload();
          await show();
          check(status === 200 && writes().length === count+1,"Expected one successful offer update");
        }
        if (!typed) {
          await fixed.click();
          await tab("Card");
          await typeIn(p,cardBox(p),"19.99");
          await save();
          r.panel.beforeClear = await fixed.inputValue();
          check(Number(r.panel.beforeClear) === 1.299 && r.store.fixed === 1.299,"Untouched old value was rounded");
          await fixed.fill("");
        } else {
          await typeIn(p,fixed,typed);
          if (key) {
            await p.keyboard.press(key);
            await until(async () => await fixed.inputValue() === amount!.toFixed(2),"Expected two decimals after " + key);
            r.panel.normalized = await fixed.inputValue();
            check(!writes().length,"Unexpected write before Save");
          } else {
            await heading.click();
            await fixed.waitFor({state:"hidden"});
            await tab("Card");
            await typeIn(p,cardBox(p),"1,299");
            await lead.saveAt(p).click();
            await seen(fixed);
            const message = like("Fixed value");
            await until(async () => (await p.locator("body").innerText()).includes(message),"Missing fixed value error");
            r.panel.refusal = {line:message,focused:await fixed.evaluate(e => e === e.ownerDocument.activeElement),value:await fixed.inputValue()};
            r.save.push({refused:writes().length === 0});
            check(!writes().length && r.panel.refusal.focused && stored().fixed === 7.5,"Ambiguous value should be refused at the box");
            await typeIn(p,fixed,"29,99");
            await lead.saveAt(p).click();
            await seen(cardBox(p));
            const bidMessage = like("Fixed price (bid)");
            await until(async () => (await p.locator("body").innerText()).includes(bidMessage),"Missing bid refusal");
            r.panel.bidRefusal = {line:bidMessage,focused:await cardBox(p).evaluate(e => e === e.ownerDocument.activeElement)};
            r.save.push({refused:writes().length === 0});
            check(!writes().length && r.panel.bidRefusal.focused && !(await p.locator("body").innerText()).includes(message),"Refusal should move from Fixed value to the bid");
            await typeIn(p,cardBox(p),"12.50");
          }
        }
        await save();
        r.panel.afterReload = await fixed.inputValue();
        check(r.store.price === (typed ? 12.5 : 19.99) && r.store.fixed === amount &&
          (amount === null ? r.panel.afterReload === "" : Number(r.panel.afterReload) === amount),"Wrong saved bid or value per click");
      } finally { await p.context().close(); }
    });
  } finally { await s.close(); }
});

// The same four entry points and tab measurements as the T286 page test.
const TABS = ["Offers", "Sections", "Funnels", "Auction", "Product offers"];
const PAGES = ["offers-list", "offer-new", "lead-offer", "offer-payment"] as const;
type Name = typeof PAGES[number];
const LIST = "/admin/leadgen/dyn/l8/offers";
const LEAD = { offer_name: "Local offer", activity: "quote_funnel", vertical: "auto", conversion_tracking_method: "s2s_postback", offer_type: "cpl", cap_enabled: false, calls_provider_api: false, bid_source: "static", placements: ["main"] };

async function ready(page: Page, name: Name) {
  await page.getByRole("link", { name: "Product offers", exact: true }).filter({ visible: true }).first().waitFor();
  await page.waitForLoadState("load");
  if (name === "offer-payment") { await saveButton(page).waitFor(); await showPayment(page); }
  await settle(page);
}
/** A shop of its own, standing on one of the four pages. */
async function on(name: Name, width: 390 | 1280, run: (page: Page, url: string) => Promise<void>) {
  const w = await openShop({priceRepair:{width,withAppId:false,save:(_body,_match,run) => run()}});
  try {
    const {page} = await w.offerEditor("stripe");
    page.on("dialog",d => void d.accept());
    page.setDefaultTimeout(wait);
    const origin = new URL(page.url()).origin;
    let url = page.url();
    if (name === "offers-list") url = origin + LIST;
    if (name === "offer-new") {
      await page.goto(origin + LIST);
      await page.getByText(/^\s*\+\s*New product offer\s*$/).filter({ visible: true }).first().click();
      await page.waitForURL(u => u.pathname !== LIST); url = page.url();
    }
    if (name === "lead-offer") {
      const made = await page.evaluate(async body => { const r = await fetch("/api/admin/leadgen/offers", { method: "POST", headers: { "content-type": "application/json" }, body });
        return { status: r.status, text: await r.text() }; }, N(LEAD));
      const id = /"public_id"\s*:\s*"([^"]+)"/.exec(made.text)?.[1];
      if (made.status !== 201 || !id) throw new Error("set-up: the lead offer was not made: " + N(made));
      url = `${origin}/admin/leadgen/offers/${id}/edit`;
    }
    await page.goto(url); await ready(page, name);
    await run(page, url);
  } finally { await w.close(); }
}

/** Where the side menu, the row of tabs, the page's head and everything above the row stand. Marks the row data-t286-row. */
const FRAME = `(() => { const TABS = ${N(TABS)};
  const drawn = e => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && e.getBoundingClientRect().width > 1 && e.getBoundingClientRect().height > 1;
  const own = e => [...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join(' ').replace(/\\s+/g, ' ').trim();
  const words = e => (e.textContent || '').replace(/\\s+/g, ' ').trim();
  const links = [...document.querySelectorAll('a')], dash = links.find(a => words(a).endsWith('Dashboard'));
  let side = dash; while (side && !(/Settings/.test(words(side)) && /Dashboard/.test(words(side)))) side = side.parentElement;
  // the whole side menu, its own brand line too: up to where it is no wider than the list of its links
  while (side?.parentElement && side.parentElement !== document.body && side.parentElement.getBoundingClientRect().width <= side.getBoundingClientRect().width + 40) side = side.parentElement;
  const tabs = links.filter(a => !side?.contains(a) && drawn(a) && TABS.includes(words(a)));
  if (tabs.length < 5) return { why: 'row of tabs not found: ' + JSON.stringify(tabs.map(words)) };
  let group = tabs[0].parentElement; while (!tabs.every(t => group.contains(t))) group = group.parentElement;
  let row = group; while (row.parentElement && row.parentElement.getBoundingClientRect().height <= 48 && !side?.contains(row.parentElement)) row = row.parentElement;
  document.querySelectorAll('[data-t286-row]').forEach(e => e.removeAttribute('data-t286-row')); row.setAttribute('data-t286-row', ''); side?.setAttribute('data-t286-side', '');
  let n = row, head = null; while (n && !head) { for (let s = n.nextElementSibling; s && !head; s = s.nextElementSibling) if (drawn(s) && !/^(SCRIPT|STYLE)$/.test(s.tagName)) head = s; n = n.parentElement; }
  const r = e => e.getBoundingClientRect(), top = r(row).top;
  if (head) { const first = [head, ...head.querySelectorAll('*')].find(e => !e.closest('svg') && drawn(e) && (own(e) || e.matches('button,input,select')));
    if (first) { head = first; while (head.parentElement && !head.parentElement.contains(row) && r(head.parentElement).height <= 130) head = head.parentElement; } }
  const above = [...document.querySelectorAll('body *')].filter(e => !side?.contains(e) && !row.contains(e) && !/^(SCRIPT|STYLE|OPTION)$/.test(e.tagName) && !e.closest('svg') && drawn(e) && (own(e) || e.matches('button,input,select')) && r(e).bottom <= top + 1 && r(e).right > 0)
    .map(e => (own(e) || e.getAttribute('aria-label') || e.tagName) + ' <' + e.tagName.toLowerCase() + '.' + e.className + '> @' + Math.round(r(e).left) + ',' + Math.round(r(e).top));
  const boxes = tabs.map(t => ({ name: words(t), left: r(t).left, right: r(t).right, top: r(t).top, bottom: r(t).bottom }));
  return { why: '', top, wideRow: r(row).width, left: r(row).left, height: r(row).height, head: head ? r(head).top : null, headIs: head ? head.tagName + '.' + head.className + ' ' + words(head).slice(0, 50) : '',
    above, tabs: boxes, sideRight: side ? r(side).right : null, sideLeft: side ? r(side).left : null,
    wide: document.documentElement.scrollWidth > innerWidth || [...document.querySelectorAll('main, [data-builder]')].some(e => e.scrollWidth > e.clientWidth + 1) ? document.documentElement.scrollWidth : 0 };
})()`;
interface Box { name: string; left: number; right: number; top: number; bottom: number }
interface Frame { why: string; top: number; left: number; wideRow: number; height: number; head: number | null; headIs: string; above: string[]; tabs: Box[]; sideRight: number | null; sideLeft: number | null; wide: number }
async function frame(page: Page): Promise<Frame> {
  await toTop(page.getByRole("link", { name: "Product offers", exact: true }).filter({ visible: true }).first());
  return page.evaluate(FRAME) as Promise<Frame>;
}
const near = (seen: number | null, want: number) => seen !== null && Math.abs(seen - want) <= 2;
const toggle = (page: Page) => page.getByRole("button", { name: "Toggle navigation", exact: true }).filter({ visible: true });
const menu = (page: Page) => page.evaluate(`[...document.querySelectorAll('a')].filter(a => /(Dashboard|Settings)$/.test(a.textContent.trim())).filter(a => { const r = a.getBoundingClientRect();
  if (!a.checkVisibility({ checkVisibilityCSS: true }) || r.left < 0 || r.right > innerWidth || r.top < 0 || r.bottom > innerHeight) return false;
  return a.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); }).map(a => a.textContent.trim().split(/\\s+/).pop()).join()`) as Promise<string>;
const opener = (page: Page, name: string) => byName(page, name, "button, summary, [role=button]");
/** The words drawn now; a list that opens brings new ones. */
const drawnWords = (page: Page) => page.evaluate(`(() => { const out = [], w = document.createTreeWalker(document.body, 4);
  for (let n; (n = w.nextNode());) { const e = n.parentElement; if (!n.data.trim() || /^(SCRIPT|STYLE|OPTION)$/.test(e.tagName) || !e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
    const r = e.getBoundingClientRect(); if (r.width > 1 && r.height > 1 && r.right > 0 && r.left < innerWidth) out.push(n.data.trim()); } return out; })()`) as Promise<string[]>;
const added = (now: string[], old: string[]) => { const left = [...old]; return now.filter(t => { const i = left.indexOf(t); if (i < 0) return true; left.splice(i, 1); return false; }); };

hand("T286.1","LeadGen navigation",async (width,step) => {
  const names = ["Product offers list","New product offer","Lead offer editor","Product payment settings"];
  for (const [index,page] of PAGES.entries()) await step(names[index]!,
    (page === "offers-list" ? width===1280 ? "Press All modes twice and All statuses, " : "Open All modes twice and All statuses, " : "Open " + names[index] + ", ") +
    (width === 390 ? "toggle navigation by mouse and keyboard" : "read the side menu"),
    (r,check) => on(page,width,async (p,url) => {
      const f = await frame(p);
      r.panel = f;
      if (f.why) throw Error(f.why);
      const gap = f.head == null ? null : f.head-f.top-f.height;
      check(!f.wide && !f.above.length && near(f.top,width === 390 ? 16 : 24) && near(gap,1),"Expected tabs first and page head immediately below");
      const button = toggle(p);
      r.panel.buttons = await button.count();
      if (page === "offers-list") {
        r.panel.filters = {};
        for (const text of ["All modes","All statuses"]) {
          if(width===1280){
            const bar=p.locator(".builder-filter-bar:visible").filter({has:p.getByRole("link",{name:text,exact:true})});
            const link=bar.getByRole("link",{name:text,exact:true});
            const options=bar.locator("a:visible");
            const before=await options.allInnerTexts();
            check(before.length>1&&before.includes(text),"Missing desktop choices for "+text);
            const selected=[];
            for(let i=0;i<(text==="All modes"?2:1);i++){
              await toTop(link);
              check(!await notWhole(link),"Filter link covered "+text);
              await Promise.all([p.waitForEvent("load"),link.click()]);
              await settle(p);
              const current=await bar.locator('a[aria-current="true"]:visible').allInnerTexts();
              selected.push(current);
              check(N(current)===N([text])&&N(await options.allInnerTexts())===N(before),"Wrong selected filter or choices for "+text);
            }
            r.panel.filters[text]={options:before,selected};
            continue;
          }
          const at = await opener(p,text);
          await toTop(at);
          const closed = await drawnWords(p);
          await at.click();
          const extra = async () => added(await drawnWords(p),closed);
          await until(async () => (await extra()).length,"Filter did not open");
          const whole = await notWhole(at);
          r.panel.filters[text] = {options:await extra(),covered:whole};
          check(!whole,"List covered " + text);
          await at.click();
          await until(async () => !(await extra()).length,"Filter did not close");
        }
      }
      if (width === 1280) {
        r.panel.sideMenu = await menu(p);
        check(!r.panel.buttons && f.sideLeft !== null && Math.abs(f.sideLeft) < 2 && f.sideRight! <= f.left && r.panel.sideMenu === "Dashboard,Settings","Desktop side menu missing");
        return;
      }
      const b = r.panel.button = (await button.boundingBox())!;
      check(r.panel.buttons === 1 && near(b.width,28) && near(b.height,28) && f.tabs.every(t => t.left >= b.x+b.width-0.5 && Math.abs((t.top+t.bottom)/2-b.y-b.height/2) <= 4 && t.right <= width),"Phone menu and tabs should share one row");
      const state = async (open:boolean) => {
        await until(async () => await menu(p) === (open ? "Dashboard,Settings" : ""),"Side menu did not change");
        return await menu(p);
      };
      await button.click();
      r.panel.click = await state(true);
      const side = await p.locator(".admin-sidebar").first().boundingBox();
      await p.mouse.click((side!.x+side!.width+width)/2,500);
      r.panel.outside = await state(false);
      await p.goto(url);
      await ready(p,page);
      for (let i=0; i<80 && !await button.evaluate(e => e === e.ownerDocument.activeElement); i++) await p.keyboard.press("Tab");
      if (!await button.evaluate(e => e === e.ownerDocument.activeElement)) throw Error("Tab missed navigation button");
      await p.keyboard.press("Enter");
      r.panel.keyboard = await state(true);
    }));
});


async function offerRules(width:Width,state:view.State, visit:(h:rule.Here) => Promise<void>) {
  const w = await rule.world({full:true});
  try {
    const h = await view.open(w,width,state);
    h.p.setDefaultTimeout(wait);
    await visit(h);
  } finally { await w.close(); }
}
hand("T295.1","One place for offer rules",async (width,step) => {
  for (const state of ["offer-rules-none","offer-rules-not-loaded","offer-rules"] as const) {
    const action = state === "offer-rules-none" ? "Pick only the quote" : state === "offer-rules-not-loaded" ?
      "Pick a variant with an unread list" : "Edit Winter, cancel, start a Redirect to offer, cancel, switch to Auction and back";
    await step("Auction offer rules",action,(r,check) => offerRules(width,state,async h => {
      const {p,w} = h;
      const read = async () => {
        const measure = await tabs.above(p);
        for (const miss of tabs.aboveFaults(measure)) check(false,miss);
        return {...measure,pickers:await tabs.picks(p),list:await visible(p,"[data-frr-row]").allInnerTexts()};
      };
      r.panel = {start:await read()};
      if (state !== "offer-rules") return;
      const before = dialog.stored(w);
      async function window(redirect:boolean) {
        await seen(rule.nameBox(p));
        if (redirect) {
          const type = visible(p,"#lg-frr-modal select").filter({has:p.locator("option",{hasText:/^Redirect to offer$/})});
          await type.selectOption({label:"Redirect to offer"});
          await seen(p.locator("#lg-frr-offer"));
        }
        const names = redirect ? [...tabs.BASIC,...tabs.REDIRECT] : tabs.BASIC;
        const missing = await tabs.windowLacks(p,names);
        r.panel[redirect ? "newRule" : "edit"] = clean(await p.locator("#lg-frr-modal").innerText()).slice(0,500);
        for (const miss of missing) check(false,miss);
        await rule.inWindow(p,"Cancel").click();
        await rule.nameBox(p).waitFor({state:"hidden"});
      }
      await rule.inRow(p,"Winter","Edit").click();
      await window(false);
      await newButton(p).first().click();
      await window(true);
      await view.top(p);
      const own = async (name:string) => (await tabs.markHead(p)).locator("button,a,[role=tab]").filter({hasText:new RegExp("^\\s*"+name+"\\s*$"),visible:true}).click();
      await own("Auction");
      await p.locator("#lg-frr-quote").waitFor({state:"hidden"});
      const eight = ["Offers","Who goes where","Try a visitor","Settings","Card look","Used by","Reports","List"];
      const roles = p.getByRole("tab").filter({visible:true});
      await seen(roles.filter({hasText:"Reports"}));
      r.panel.auction = (await roles.allInnerTexts()).map(t => t.trim()).filter(t => !["Auction","Offer rules"].includes(t));
      check(N(eight) === N(r.panel.auction),"Check eight Auction tabs");
      await own("Offer rules");
      await seen(p.locator("#lg-frr-quote"));
      await seen(rule.row(p,"Winter"));
      await view.top(p);
      r.panel.returned = await read();
      r.store = {rules:dialog.stored(w),writes:h.writes().length};
      check(N(r.panel.returned.pickers) === N(["Fresh start","Fresh start","A"]) && !r.store.writes && before === r.store.rules,"Picks or rules changed after Cancel");
    }));
  }
});

// Read the full outline including the part outside the link, as in T295.

interface Ink { colours: string[]; size: string; weight: string; underlined: boolean; focused: boolean; outline: string; cut: string[] }
const ink = (it: Locator) => it.evaluate((a: any) => {
  const w = globalThis as any, css = (e: any) => w.getComputedStyle(e), all = [a, ...a.querySelectorAll("*")];
  const letters = all.filter((e: any) => [...e.childNodes].some((n: any) => n.nodeType === 3 && n.data.trim()));
  const s = css(a), r = a.getBoundingClientRect(), reach = parseFloat(s.outlineWidth) + parseFloat(s.outlineOffset), cut: string[] = [];
  const ring = { left: r.left - reach, top: r.top - reach, right: r.right + reach, bottom: r.bottom + reach };
  const sides = (v: any, by: string) => { for (const [side, over] of [["left", v.left - ring.left], ["top", v.top - ring.top], ["right", ring.right - v.right], ["bottom", ring.bottom - v.bottom]] as [string, number][]) if (over > 0.5) cut.push(`${side} by ${by} (${Math.round(over * 10) / 10})`); };
  sides({ left: 0, top: 0, right: w.innerWidth, bottom: w.innerHeight }, "the window");
  for (let e = a.parentElement; e && e !== w.document.body && e !== w.document.documentElement; e = e.parentElement) { const c = css(e); if (c.overflowX === "visible" && c.overflowY === "visible" && !/paint|strict|content/.test(c.contain)) continue;
    const b = e.getBoundingClientRect(), v = { left: b.left + e.clientLeft, top: b.top + e.clientTop, right: b.left + e.clientLeft + e.clientWidth, bottom: b.top + e.clientTop + e.clientHeight };
    sides(v, e.tagName.toLowerCase() + "." + String(e.className).slice(0, 30)); }
  return { colours: [...new Set(letters.map((e: any) => css(e).color))], size: [...new Set(letters.map((e: any) => css(e).fontSize))].join(), weight: [...new Set(letters.map((e: any) => css(e).fontWeight))].join(),
    underlined: letters.every((e: any) => { for (let x = e; x && x !== a.parentElement; x = x.parentElement) if (css(x).textDecorationLine.includes("underline")) return true; return false; }),
    focused: w.document.activeElement === a, outline: [s.outlineStyle, s.outlineWidth, s.outlineColor, s.outlineOffset].join(" "), cut };
}) as Promise<Ink>;

hand("T295.2","Funnel rule link colours",async (width,step) => {
  for (const state of ["offer-rules","offer-rules-none","offer-rules-not-loaded"] as const) {
    const action = state === "offer-rules-none" ? "Pick Fresh start and A, hover and Tab to both links" :
      state === "offer-rules" ? "Hover and Tab to both funnel links" : "Hover and Tab to both links after a failed load";
    await step("Auction funnel links",action,(r,check) => offerRules(width,state,async ({p}) => {
      if (state === "offer-rules-none") {
        await p.locator("#lg-frr-funnel").selectOption({label:"Fresh start"});
        await p.locator("#lg-frr-variant").selectOption({label:"A"});
      }
      await view.read(p,view.NAMES);
      r.panel = {};
      for (const words of [tabs.SETTINGS,tabs.TOOLS]) {
        const link = tabs.linkOf(p,words);
        await seen(link);
        await view.top(p);
        const rest = await ink(link);
        await link.hover();
        await settle(p);
        const hovered = await ink(link);
        await view.top(p);
        let focused = false;
        for (let i=0;i<90 && !focused;i++) {
          await p.keyboard.press("Tab");
          focused = await link.evaluate(e => e === e.ownerDocument.activeElement);
        }
        await settle(p);
        const ring = await ink(link);
        r.panel[words] = {rest,hovered,ring};
        check(focused,"Tab did not reach " + words);
        for (const miss of [...tabs.inkFaults(words,"untouched",rest),...tabs.inkFaults(words,"pointed at",hovered),...tabs.inkFaults(words,"reached by Tab",ring)]) check(false,miss);
      }
    }));
  }
  await step("Funnel rules page","Open Funnel rules from Funnel tools and press New rule",(r,check) => offerRules(width,"offer-rules",async ({p}) => {
    await view.read(p,namesFor("offer-rules"));
    await tabs.linkOf(p,tabs.TOOLS).click();
    await p.waitForURL(u => u.pathname.includes("scr-funnel-offer-rules") && !u.pathname.includes("/auction/"));
    await seen(p.getByText("Winter",{exact:true}).filter({visible:true}));
    await view.top(p);
    r.panel = {};
    const colour = async (name:string,want:string) => {
      const all = visible(p,"a,button").filter({hasText:new RegExp("^\\s*"+name.replace("+","\\+")+"\\s*$")});
      await seen(all);
      const got = await all.evaluateAll(es => es.map(e => (globalThis as any).getComputedStyle(Array.from<any>(e.querySelectorAll("*")).find(x => Array.from<any>(x.childNodes).some(n => n.nodeType === 3 && n.textContent?.trim())) ?? e).color));
      r.panel[name] = got;
      check(got.length && got.every(x => x === want),"Unexpected colour for " + name);
      return all.first();
    };
    const blue = "rgb(42, 93, 147)";
    for (const name of ["← Back to the editor",tabs.SETTINGS,tabs.TOOLS,"Edit"]) await colour(name,blue);
    await (await colour("+ New rule",blue)).click();
    await p.mouse.move(2,2);
    await seen(p.getByText("Save rule",{exact:true}).filter({visible:true}));
    await settle(p);
    await colour("Cancel","rgb(27, 58, 92)");
    await colour("+ Add condition","rgb(27, 58, 92)");
    await colour("Save rule","rgb(255, 255, 255)");
  }));
});

async function addOfferPart(p:Page,part:saved.Part) {
  if (part.name === "region rule") {
    await visible(p,"#lg-region-add").click();
    const row = visible(p,"[data-region-rule]").last();
    await row.locator('[data-rule-field="dimension"]').selectOption("country");
    const behaviour = row.locator('[data-rule-field="action"]');
    await behaviour.selectOption({index:1});
    await row.locator('[data-region-input="country"]:visible').selectOption("US");
    await row.locator("[data-region-add]").click();
    await seen(visible(row,"[data-region-chips]").first());
  } else if (part.name === "header") {
    await visible(p,"#lg-header-add").click();
    await visible(p,'[data-header-field="header_name"]').last().fill("X-Pond");
    await visible(p,'[data-header-field="value_text"]').last().fill("pond");
    await p.keyboard.press("Tab");
  } else await part.add(p);
}
hand("T322.1","Partial Save and Archive",async (width,step) => {
  const s = await leadStage();
  try {
    await step("Paused lead offer","Press Active, confirm Archive, stay, rename to Pond loans and Save",async (r,check) => {
      const set = await saved.start(s,width,"paused");
      const {p,id,sw,asked} = set;
      p.setDefaultTimeout(wait);
      await lead.choice(p,"Active").click();
      r.panel = {unsaved:(await lead.until(p,x => x.head.includes("DOT"),wait)).head};
      const from = p.sent.length;
      sw.hold = true;
      await lead.opener(p).click();
      await visible(p,"button,a,[role=menuitem],[role=button]").filter({hasText:/^\s*Archive\s*$/}).last().click({noWaitAfter:true});
      const confirm = visible(p,"[role=dialog] button,dialog button").filter({hasText:/^\s*(Yes|OK|Archive)\b/i}).last();
      await until(async () => asked.length || await confirm.isVisible(),"Archive did not ask for confirmation");
      if (await confirm.isVisible()) {
        asked.push(await confirm.innerText());
        await confirm.click({noWaitAfter:true});
      }
      const archived = await lead.until(p,x => x.head.includes("Archived") && !x.head.includes("DOT"),wait);
      r.save = {confirmation:asked,archive:p.sent.slice(from).filter(x => x.method === "PATCH").map(x => x.status)};
      if (await visible(p,"button,a").filter({hasText:/^\s*Duplicate/}).count()) await p.keyboard.press("Escape");
      await saved.tab(p,/^\s*Partner\s*$/);
      r.panel.archive = {head:archived.head,status:await saved.status(p)};
      r.store = {archived:await lead.stored(s,id)};
      check(archived.head.includes("Archived") && !archived.head.includes("DOT") && r.panel.archive.status === "Archived" && r.store.archived.status === "archived","Archive left an active draft");
      await lead.nameBox(p).fill(lead.NEW);
      r.save.rename = await saved.save(set);
      sw.hold = false;
      await saved.again(p);
      r.panel.reloaded = {head:(await lead.read(p)).head,status:await saved.status(p)};
      r.store.reloaded = await lead.stored(s,id);
      check(!r.save.rename.bad.length && r.store.reloaded.name === lead.NEW && r.store.reloaded.status === "archived" && r.panel.reloaded.status === "Archived" &&
        [lead.NEW,"Archived"].every(x => r.panel.reloaded.head.includes(x)) && !r.panel.reloaded.head.includes("DOT"),"Rename changed the archived status or was not kept");
    });
  } finally { await s.close(); }
});

// Each corrected offer case can also be selected by task, width and name.
hand("T261.1","Winter rule editor and Auction",async (width,step) => {
  const s = new Pages(width);
  try {
    await s.open();
    const p = s.page;
    p.setDefaultTimeout(wait);
    async function measure(r:Reading,check:Check,state:keyof typeof STATE) {
      await s.rest();
      const issues = await lookAt(s, STATE[state]);
    if (state === "EDIT CONDITION") {
      // T289 uses segments for timing and status. T302 puts a narrow
      // remove action in each condition. Check those against their own sizes.
      const buttons = s.page.locator("#lg-frr-modal");
      const rows = await buttons.locator(".lg-frr-segitem:visible, [data-lg-rb-remove]:visible").evaluateAll((nodes: any[]) =>
        nodes.map(e => {
          const style = e.ownerDocument.defaultView.getComputedStyle(e);
          return [e.innerText.trim(), style.fontSize, style.fontWeight, style.borderRadius, style.padding];
        }));
      const remove = Array.from({ length: 1 }, () => ["×","11.5px","600","7px","0px 4px"]);
      const segment = (name: string) => [name,"10.5px","600","6px","5px 10px"];
      const names = ["Before the auction","After the offer","Match all","Match any","Active","Disabled"];
      const expected = [...names.slice(0,4).map(segment), ...remove, ...names.slice(4).map(segment)];
      check(JSON.stringify(rows) === JSON.stringify(expected), "Rule button styles differ " + JSON.stringify(rows));
      for (const [name] of rows) {
        for (const measure of name === "×" ? ["inside"] : ["size","corners","inside"]) {
          const index = issues.findIndex(m => m.kind === "button" && m.who === name && m.measure === measure);
          if (index >= 0) issues.splice(index, 1);
        }
      }
    }
      const misses = told(issues);
      const view = await p.evaluate(() => {
        const doc = (globalThis as any).document;
        return {
        tabs:Array.from<any>(doc.querySelectorAll("[data-t261-named]")).filter(e => e.offsetWidth).map(e => e.innerText.trim()),
        overflow:doc.documentElement.scrollWidth - doc.documentElement.clientWidth,
        boxes:Array.from<any>(doc.querySelectorAll("[data-t261=box]")).filter(e => e.offsetWidth).slice(0,2).map(e => [e.offsetHeight,(globalThis as any).getComputedStyle(e).borderRadius]),
        save:doc.querySelector("[data-t261-save]")?.innerText
        };
      });
      (r.panel ??= {})[state] = {...view,findings:misses.slice(0,3)};
      check(!misses.length && view.overflow <= 1,state + " layout " + misses.slice(0,2).join(", "));
    }
    await step("Offer rule editor","Edit Winter, select direct redirect, add condition, open Allowed URL and More, cancel and pick Auction",async (r,check) => {
      await s.go("EDIT");
      await measure(r,check,"EDIT");
      await p.locator("#lg-frr-type").selectOption("redirect_direct_offer");
      await s.condition();
      for (const [fold,box] of [["Allowed URL","#lg-frr-redirect-url"],["More","#lg-frr-status-name"]] as const) {
        await expand(s.pressable(fold,p.locator("#lg-frr-modal")));
        await seen(p.locator(box));
      }
      await measure(r,check,"EDIT CONDITION");
      await s.pressable("Cancel",p.locator("[role=dialog]")).click();
      await p.locator("[role=dialog]:visible").waitFor({state:"hidden"});
      await measure(r,check,"RULES");
      await s.ownTab("Auction").click();
      await s.pressable("+ New rule").waitFor({state:"hidden"});
      await measure(r,check,"AUCTION");
    });
  } finally { await s.close(); }
});

for (const group of [["region rule"],["placement label","header"],["Logo","price"]]) {
  hand("T322.1","Partial Save with "+group.join(" and "),async (width,step) => {
    const s = await leadStage();
    try {
      await step("Lead offer and What it sends","Change "+group.join(" and ")+", change zip label, Save, revert both sides and Save again",async (r,check) => {
        const set = await saved.start(s,width);
        const {p,id,sw} = set;
        try {
          p.setDefaultTimeout(wait);
          r.save = [];
          if (group.includes("price")) {
            await saved.tab(p,/^\s*Card\s*$/);
            if (!await cardBox(p).isVisible()) {
              await saved.tab(p,/^\s*Partner\s*$/);
              await lead.choice(p,"Fixed, sends lead").click();
              r.save.push(await saved.save(set));
              await saved.again(p);
            }
          }
          const parts = saved.PARTS.filter(x => group.includes(x.name));
          const orig = new Map<saved.Part,string[]>(), base = new Map<saved.Part,string>();
          const store = async () => {
            const result: Record<string,unknown> = {...await lead.stored(s,id)};
            for (const part of parts) result[part.name] = await saved.field(s,id,part.field);
            return result;
          };
          // Capture every tab before changing a field shared by two tabs.
          for (const part of parts) {
            orig.set(part,await saved.shown(p,part));
            base.set(part,await saved.field(s,id,part.field));
          }
          for (const part of parts) {
            await part.go(p);
            await addOfferPart(p,part);
          }
          await lead.typeLabel(p,lead.LABEL);
          const pending=await saved.waits(p);
          check(!pending.length,"Both edits must enable Save "+pending.join(", "));
          sw.schema = true;
          const first = await saved.save(set);
          r.save.push(first);
          await lead.waitFor(()=>sw.schemaSeen>0);
          const sentence = "Offer saved. What it sends: Not saved. Try again.";
          const refused = await lead.until(p,x => x.said.includes(sentence),wait);
          const refusal = await p.getByRole("alert").filter({hasText:sentence}).allInnerTexts();
          r.panel = {refusal,head:refused.head,schemaWrites:sw.schemaSeen,messages:refused.said};
          r.store = {partial:await store()};
          check(!first.bad.length && sw.schemaSeen === 1 && refusal.length === 1 && refusal[0].trim() === sentence && r.store.partial.label === saved.FIRST,"Expected "+sentence+" Saw "+JSON.stringify(refusal));
          for (const part of parts) check(r.store.partial[part.name] !== base.get(part) && part.holds.test(r.store.partial[part.name]),"Offer did not retain " + part.name);
          sw.schema = false;
          for (const part of parts) {
            await part.go(p);
            await part.drop(p,orig.get(part)!);
          }
          await lead.typeLabel(p,saved.FIRST);
          const reverted=await saved.waits(p);
          check(!reverted.length,"Reverted edits must enable Save "+reverted.join(", "));
          const changed = await lead.until(p,x => x.head.includes("DOT"),wait);
          r.panel.reverted = {head:changed.head,saveEnabled:await lead.saveAt(p).isEnabled()};
          check(changed.head.includes("DOT") && r.panel.reverted.saveEnabled,"Reverting the saved part still needs Save");
          const second = await saved.save(set);
          r.save.push(second);
          check(!second.bad.length,"Second Save did not write the offer");
          await saved.again(p);
          r.store.reloaded = await store();
          r.panel.reloaded = (await lead.read(p)).head;
          check(!r.panel.reloaded.includes("DOT") && r.store.reloaded.label === saved.FIRST,"Label or pending change remained after reload");
          for (const part of parts) {
            const now = await saved.shown(p,part);
            r.panel[part.name] = {matchesStart:N(now) === N(orig.get(part)),values:now.slice(-5)};
            check(r.panel[part.name].matchesStart && r.store.reloaded[part.name] === base.get(part),"Reopened offer still has changed " + part.name);
          }
        } finally { await p.context().close(); }
      });
    } finally { await s.close(); }
  });
}
