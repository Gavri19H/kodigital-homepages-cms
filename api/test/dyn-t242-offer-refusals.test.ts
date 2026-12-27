// T242.1 and T242.2: on the saved product offer a refused Save is seen where it belongs, and its lines go when the value is back.
import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, it, expect } from "vitest";
import type { Locator, Page } from "playwright";
import { A, ANSWER, APP, B, DECIMALS, EMPTY, NEEDS, STOP, WAIT, add, address, addRate, appId, check, choice, clean, decimals, display, field, fold,
  noteBreak, openShop, paint, plans, saveButton, showPayment, showPlans, toTop, unsaved, until, visible, words,
  type OfferEditor, type Shop } from "./helpers/dyn-t242-offer";

const CHECK = "Check this value and try again.";
type Rect = { left: number; top: number; right: number; bottom: number };
type Part = Rect & { bad: string };
type Line = Part & { text: string; place: string; alone: string; offerLeft: number | null };
type Seen = { bar: number; height: number; boxes: Record<string, { box: Part; label: Part | null } | null>; lines: Line[]; dot: number; on: boolean; page: string };
/** A box one looks for; `label` is a pattern for the words of its label. */
type Box = { name: string; label: string; find: () => Promise<Locator> | Locator };
type Want = { under?: [string, string][]; save?: string | null; dot?: boolean; on?: boolean };

/** Reads the page as it stands, without scrolling. `offerLeft`: left edge of the box Offer name, from the tab Plans. */
async function read(page: Page, boxes: Box[], offerLeft: number | null): Promise<Seen> {
  await page.evaluate("document.querySelectorAll('[data-t242]').forEach(e=>e.removeAttribute('data-t242'))");
  for (const one of boxes) {
    const at = await one.find();
    if (await at.count()) await at.first().evaluate((el, name) => el.setAttribute("data-t242", name), one.name);
  }
  return page.evaluate(`(() => {
    const known = ${JSON.stringify([NEEDS, CHECK, EMPTY, DECIMALS])}, wanted = ${JSON.stringify(boxes.map(b => [b.name, b.label]))};
    const drawn = e => e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && e.getBoundingClientRect().height>1;
    const text = e => (e.innerText||'').replace(/\\s+/g,' ').trim();
    const plain = r => ({left:r.left,top:r.top,right:r.right,bottom:r.bottom});
    const rect = e => plain(e.getBoundingClientRect());
    const ink = e => { const range=document.createRange(); range.selectNodeContents(e); return plain(range.getBoundingClientRect()); };
    const n = x => Math.round(x*10)/10;
    const all = [...document.querySelectorAll('body *')];
    const studio = all.filter(e=>e.matches('[data-studio-topbar]') && drawn(e));
    const tops = studio.length ? studio : all.filter(e => /^(fixed|sticky)$/.test(getComputedStyle(e).position) && drawn(e) &&
      rect(e).top<=1 && rect(e).bottom<=140 && rect(e).right-rect(e).left>=innerWidth/2);
    const bar = Math.max(0,...tops.map(e=>rect(e).bottom));
    // Whole: between bar and lower edge, and nothing else lies over it.
    const whole = (e,r) => {
      if (r.top<bar-.5) return 'top '+n(r.top)+' above the lower edge of the bar '+n(bar);
      if (r.bottom>innerHeight+.5) return 'bottom '+n(r.bottom)+' below the window '+innerHeight;
      if (r.left<-.5 || r.right>innerWidth+.5) return 'from '+n(r.left)+' to '+n(r.right)+' in a window '+innerWidth+' wide';
      const x=(r.left+r.right)/2, y=(r.top+r.bottom)/2;
      for (const [a,b] of [[x,y],[r.left+3,y],[r.right-3,y],[x,r.top+2],[x,r.bottom-2]]) {
        const hit=document.elementFromPoint(a,b);
        if (!hit || !(hit===e || e.contains(hit) || hit.contains(e))) return 'covered at '+n(a)+','+n(b)+' by '+(hit ? hit.tagName+'.'+hit.className : 'nothing');
      }
      return '';
    };
    const skip = 'script,style,option,select,textarea,button,summary,a';
    const own = e => [...e.childNodes].some(c=>c.nodeType===3 && c.data.trim());
    const exact = e => known.includes(text(e)) && ![...e.children].some(c=>known.includes(text(c)));
    const lines = all.filter(e => !e.closest(skip) && drawn(e) && (exact(e) || own(e) && !known.includes(text(e.parentElement)) &&
      (getComputedStyle(e).color==='rgb(192, 57, 43)' || e.closest('[role=alert],.form-error')) && !/^(Saved\\.|Saving.*|Unsaved changes)$/.test(text(e))));
    const tagged = name => all.find(e=>e.getAttribute('data-t242')===name && drawn(e));
    const places = new Map(wanted.map(([name])=>[name,tagged(name)])), boxes = {};
    for (const [name,label] of wanted) {
      const e=places.get(name);
      if (!e) { boxes[name]=null; continue; }
      const like=new RegExp('^\\\\s*(?:'+label+')\\\\s*\\\\*?\\\\s*$','i');
      let found=null;
      for (let up=e.labels?.[0] || e.parentElement; up && up!==document.body && !found; up=up.parentElement) {
        const walk=document.createTreeWalker(up,NodeFilter.SHOW_TEXT);
        for (let t; !found && (t=walk.nextNode());) {
          const p=t.parentElement;
          if (!like.test(t.data) || p.closest('option,button,[role=alert],.form-error') || !drawn(p)) continue;
          const range=document.createRange(); range.selectNodeContents(t); const r=plain(range.getBoundingClientRect());
          if (r.right>r.left) found={...r,bad:whole(p,r)};
        }
      }
      const r=rect(e); boxes[name]={box:{...r,bad:whole(e,r)},label:found};
    }
    const save=all.find(e=>e.matches('button[data-insp-host-save]') && drawn(e)), s=save && rect(save);
    const tabs=all.filter(e=>e.matches('button,[role=tab],a') && /^(Plans|Payment)$/.test(text(e)) && drawn(e)).map(rect);
    const tabTop=tabs.length ? Math.min(...tabs.map(r=>r.top)) : Infinity;
    const offer=all.find(e=>e.matches('input') && drawn(e) && (e.getAttribute('aria-label')==='Offer name' ||
      [...(e.labels||[])].some(l=>/^\\s*Offer name\\b/.test(text(l)))));
    const edge=offer ? rect(offer).left : ${JSON.stringify(offerLeft)};
    const root=save?.closest('[data-builder]') || document.body;
    const out = lines.map(e => {
      const r=ink(e); let place='elsewhere', alone='';
      if (s && r.bottom<=tabTop+1 && r.bottom>s.top) place='Save';
      else {
        let best=-Infinity;
        for (const [name,box] of places) {
          if (!box) continue;
          const b=rect(box), area=box.closest('[data-l8-product],tr,details') || document.body;
          const low=Math.max(b.bottom,...[...area.querySelectorAll('input,select,button')].filter(o=>drawn(o) &&
            Math.abs((rect(o).top+rect(o).bottom)/2-(b.top+b.bottom)/2)<(b.bottom-b.top)/2).map(o=>rect(o).bottom));
          const over=Math.min(r.right,b.right)-Math.max(r.left,b.left);
          if (r.top>=b.bottom-1 && r.top-low<=16 && r.left<b.right && (innerWidth>=900 || over>0) && over>best) { best=over; place=name; }
        }
      }
      const bad=whole(e,r);
      if (place==='Save') {
        const walk=document.createTreeWalker(e,NodeFilter.SHOW_TEXT); let t=walk.nextNode(); while (t && !t.data.trim()) t=walk.nextNode();
        const range=document.createRange(), i=t.data.search(/\\S/); range.setStart(t,i); range.setEnd(t,i+1); r.left=range.getBoundingClientRect().left;
        alone=[...root.querySelectorAll('*')].filter(o=>drawn(o) && !o.contains(e) && !e.contains(o) && (own(o) || o.matches('input,button,select')) &&
          Math.min(rect(o).bottom,r.bottom)-Math.max(rect(o).top,r.top)>1).slice(0,4).map(o=>o.tagName+' "'+text(o).slice(0,30)+'"').join(', ');
        if (r.top<s.bottom-1) alone=(alone ? alone+'; ' : '')+'top '+n(r.top)+' above the lower edge of Save '+n(s.bottom);
      }
      return {...r,text:text(e),place,bad,alone,offerLeft:edge};
    });
    lines.forEach((e,i)=>{ if (!e.hasAttribute('data-t242')) e.setAttribute('data-t242',out[i].place==='Save' ? 'line at Save' : 'line under '+out[i].place); });
    return {bar,height:innerHeight,boxes,lines:out,on:!!save && !save.disabled && save.getAttribute('aria-disabled')!=='true',
      dot:all.filter(e=>e.title==='Unsaved changes' && e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && e.getBoundingClientRect().width>0).length,
      page:tops.length ? '' : 'no bar of the CMS found'};
  })()`) as Promise<Seen>;
}

/** What is wrong with the lines, the dot and Save; read with everything scrolled to its top when a line at Save is asked for. */
function wrong(seen: Seen, want: Want): string[] {
  const out: string[] = [], left = [...seen.lines];
  const take = (place: string, text: string) => {
    const at = left.findIndex(l => l.place === place && l.text === text);
    return at < 0 ? undefined : left.splice(at, 1)[0];
  };
  const stands = JSON.stringify(seen.lines.map(l => [l.place, l.text, Math.round(l.top)]));
  for (const [place, text] of want.under ?? [])
    if (!take(place, text)) out.push(`no line "${text}" under ${place}; lines standing: ${stands}`);
  if (want.save) {
    const line = take("Save", want.save);
    if (!line) out.push(`no line "${want.save}" between Save and the tabs; lines standing: ${stands}`);
    else {
      const off = line.offerLeft === null ? NaN : line.left - line.offerLeft;
      if (!(Math.abs(off) <= 1)) out.push(`the line at Save starts ${off.toFixed(1)} px from the left edge of the box Offer name`);
      if (line.alone) out.push(`the line at Save has no row of its own: ${line.alone}`);
    }
  }
  for (const line of left) out.push(`a line still stands (${line.place}): "${line.text}"`);
  if (want.dot !== undefined && (seen.dot > 0) !== want.dot) out.push(`${seen.dot} dots for unsaved changes instead of ${want.dot ? "one" : "none"}`);
  if (want.on !== undefined && seen.on !== want.on) out.push(`Save is ${seen.on ? "on" : "off"}`);
  return out;
}
/** What is not whole in sight: label, box and the line under it. */
function hidden(seen: Seen, name: string, sentence: string | null): string[] {
  const at = seen.boxes[name];
  if (!at) return [`${name} is not on the page`];
  const out: string[] = seen.page ? [seen.page] : [];
  if (at.box.bad) out.push(`the box ${name}: ${at.box.bad}`);
  if (!at.label) out.push(`${name} shows no label`);
  else if (at.label.bad) out.push(`the label of ${name}: ${at.label.bad}`);
  if (sentence !== null) {
    const line = seen.lines.find(l => l.place === name && l.text === sentence);
    if (!line) out.push(`no line "${sentence}" under ${name}; lines standing: ${JSON.stringify(seen.lines.map(l => [l.place, l.text]))}`);
    else if (line.bad) out.push(`the line under ${name}: ${line.bad}`);
  }
  return out;
}

const HIDE = "display:none!important", SHIFT = "position:relative!important;left:3px!important", AWAY = "position:relative!important;top:-3000px!important";

for (const width of [390, 1280] as const) describe(`${width}px`, () => {
  let shop: Shop | undefined, page: Page, editor: OfferEditor, offerLeft: number | null = null;
  let next: ((run: () => Promise<Response>) => Promise<Response>) | undefined, bodies: string[] = [], sent: string[] = [];
  const stored = () => shop!.storedOffer("stripe");
  const planA = () => plans(page).first(), extra = () => plans(page).nth(1);
  const offerName = () => field(page, "Offer name");
  const boxA: Box = { name: "Plan A's App plan ID", label: "App plan ID", find: () => appId(planA()) };
  const boxB: Box = { name: "Extra B's App plan ID", label: "App plan ID", find: () => appId(extra()) };
  const nameA: Box = { name: "Plan A's Product name", label: "Product name", find: () => planA().locator("[name=product_name]:visible") };
  const nameB: Box = { name: "Extra B's Product name", label: "Product name", find: () => extra().locator("[name=product_name]:visible") };
  const period: Box = { name: "Plan A's Billing period", label: "Billing period", find: () => field(planA(), "Billing period") };

  async function open(withAppId: boolean) {
    bodies = []; sent = []; next = undefined;
    shop = await openShop({ priceRepair: { width, withAppId, async save(body, _match, run) {
      bodies.push(body);
      const once = next;
      next = undefined;
      return once ? once(run) : run();
    } } });
    editor = await shop.offerEditor("stripe");
    page = editor.page;
    page.on("request", request => {
      if (request.method() !== "GET" && /\/dyn\/l8\/offers(\/|$)/.test(new URL(request.url()).pathname)) sent.push(request.method());
    });
    await saveButton(page).waitFor();
    await showPlans(page);
    offerLeft = (await offerName().boundingBox())?.x ?? null;
    check(offerLeft !== null, true, "the box Offer name is found");
  }
  afterEach(async () => {
    if (!shop) return;
    const unknown = [...shop.unknown];
    await shop.close();
    shop = undefined;
    check(unknown, [], "unexpected requests");
  }, WAIT);

  /** Set-up only: a Save that must be taken. */
  async function taken(why: string) {
    await saveButton(page).click();
    const end = await until(page, async () => ({ text: await words(page), on: await saveButton(page).isEnabled() }),
      s => /(^|\s)Saved\./.test(s.text) && !/Saving/.test(s.text) && !s.on, ANSWER);
    if (!/(^|\s)Saved\./.test(end.text)) throw new Error(`SET-UP ${why}: not saved, the page said ${end.text.slice(0, 500)}`);
  }
  /** APP: Plan A has app_plan_a, Plan source App account; saved, then loaded again. */
  async function appFirst() {
    await open(true);
    await editor.planSource("App account");
    await taken("Plan source App account");
    await editor.reload();
    await showPayment(page);
    await choice(page, "Plan source", "App account", "APP as saved");
    await showPlans(page);
    await fold(planA(), true);
    check(await appId(planA()).inputValue(), A, "APP as saved: Plan A's App plan ID");
    await unsaved(page, false, "APP as saved");
  }
  /** Looks at each painted frame until nothing is wrong ten frames running; returns what is wrong at the end. */
  async function settled(look: () => Promise<string[]>, limit = STOP): Promise<string[]> {
    let good = 0, last: string[] = [];
    await until(page, async () => { last = await look(); good = last.length ? 0 : good + 1; return good; }, n => n >= 10, limit);
    return last;
  }
  const state = (boxes: Box[], want: Want) => async () => wrong(await read(page, boxes, offerLeft), want);
  const sight = (boxes: Box[], at: string, said: string, also: string[] = []) => async () => {
    const seen = await read(page, boxes, offerLeft);
    return [...hidden(seen, at, said), ...also.flatMap(name => hidden(seen, name, null))];
  };
  /** The lines under the boxes alone; the line at Save is judged once scrolled to the top. */
  const under = (boxes: Box[], want: Want) => async () =>
    wrong(await read(page, boxes, offerLeft), { under: want.under, dot: want.dot }).filter(p => !/^a line still stands \(Save\)/.test(p));
  const say = (problems: string[], why: string) => { check(problems, [], `${why}:`); return problems; };
  /** One press; the number of requests it sent is judged once its line stands or the time is up. */
  async function press(why: string, requests: number, look: () => Promise<string[]>): Promise<string[]> {
    const before = sent.length;
    await saveButton(page).click();
    if (requests) await until(page, async () => sent.length > before && !/Saving/.test(await words(page)), Boolean, ANSWER);
    const problems = await settled(look);
    check(sent.length - before, requests, why + ": requests sent");
    return say(problems, why);
  }
  async function atTop(why: string, boxes: Box[], want: Want) {
    await toTop(page);
    return say(await settled(state(boxes, want)), why);
  }
  /** A planted fault: inline and important, up to three times, and the same reading must name it. */
  async function plant(row: string, what: string, mark: string, css: string, look: () => Promise<string[]>, red: RegExp) {
    const before = await look();
    let now: string[] = [], set = 0;
    for (let turn = 0; turn < 3; turn++) {
      set = await page.evaluate(`(() => { const es=[...document.querySelectorAll('[data-t242]')].filter(e=>e.getAttribute('data-t242')===${JSON.stringify(mark)});
        window.t242old=es.map(e=>[e,e.getAttribute('style')]); es.forEach(e=>{e.style.cssText+=${JSON.stringify(";" + css)};}); return es.length; })()`) as number;
      now = await look();
      await page.evaluate("(window.t242old||[]).forEach(([e,s])=>s===null ? e.removeAttribute('style') : e.setAttribute('style',s))");
      const says = now.find(p => red.test(p) && !before.includes(p));
      if (says) { noteBreak(`${row} ${width}`, what, says); await look(); return; }
      await look();
      await paint(page);
    }
    check([set, now], "a red reading", `${row}: planted "${what}" was not noticed;`);
  }
  /** A planted refusal that did not go. */
  async function plantLine(row: string, at: string, text: string, look: () => Promise<string[]>) {
    const still = (all: string[]) => all.filter(p => /^a line still stands/.test(p));
    const before = still(await look()).length;
    let now: string[] = [];
    for (let turn = 0; turn < 3; turn++) {
      await page.evaluate(`(() => { const b=[...document.querySelectorAll('[data-t242]')].find(e=>e.getAttribute('data-t242')===${JSON.stringify(at)})?.getBoundingClientRect();
        const e=document.createElement('div'); e.id='t242-planted'; e.className='form-error'; e.textContent=${JSON.stringify(text)};
        e.style.cssText='position:fixed!important;display:block!important;z-index:99999;color:#C0392B!important;left:'+(b?b.left:40)+'px!important;top:'+(b?b.bottom+2:300)+'px!important';
        document.body.append(e); })()`);
      now = await look();
      await page.evaluate("document.getElementById('t242-planted')?.remove()");
      if (still(now).length > before) { noteBreak(`${row} ${width}`, "a refusal that stays", still(now).at(-1)!); return; }
      await paint(page);
    }
    check(now, "a red reading", `${row}: a planted line was not noticed;`);
  }
  const CLEAN: Want = { save: null, dot: false, on: false };

  it("T242.1 row 1: Extra B without App plan ID, the refusal in sight and at Save (S0:OFFER-REFUSAL-PLACE, S0:OFFER-SAVE-LINE-LEFT)", async () => {
    await appFirst();
    await fold(planA(), false);
    await add(editor);
    check(await appId(extra()).count(), 0, "Extra B's More is closed");
    const before = await stored(), boxes = [nameB, boxB];
    const look = sight(boxes, boxB.name, NEEDS, [nameB.name]);
    await press("after Save, not scrolled", 1, look);
    await plant("T242.1 row 1", "the refused box pushed out of sight", boxB.name, AWAY, look, /^the box Extra B's App plan ID/);
    const want: Want = { under: [[boxB.name, NEEDS]], save: NEEDS };
    await atTop("scrolled to the top", boxes, want);
    await plant("T242.1 row 1", "the line at Save 3 px to the right", "line at Save", SHIFT, state(boxes, want), /^the line at Save starts/);
    check(await stored(), before, "nothing is stored");
  }, 180_000);

  it("T242.2 row 1 back after: app_plan_a typed back once refused (S0:OFFER-REFUSAL-STAYS)", async () => {
    await appFirst();
    const before = await stored(), boxes = [nameA, boxA];
    await appId(planA()).fill("");
    const look = sight(boxes, boxA.name, NEEDS, [nameA.name]);
    await press("after Save, not scrolled", 1, look);
    await plant("T242.2 row 1 back after", "Plan A's Product name out of sight", nameA.name, AWAY, look, /^the box Plan A's Product name/);
    await atTop("refused", boxes, { under: [[boxA.name, NEEDS]], save: NEEDS });
    await appId(planA()).fill(A);
    say(await settled(state(boxes, CLEAN)), "app_plan_a back");
    await plantLine("T242.2 row 1 back after", boxA.name, NEEDS, state(boxes, CLEAN));
    check(await stored(), before, "nothing is stored");
  }, 180_000);

  /** Presses Save, types `value` back while the answer is held, lets it arrive and waits one second. */
  async function backBefore(value: string) {
    let release = () => {};
    const gate = new Promise<void>(go => { release = go; });
    next = async run => { const answer = await run(); await gate; return answer; };
    const count = bodies.length;
    try {
      await saveButton(page).click();
      check(await until(page, async () => bodies.length > count, Boolean, ANSWER), true, "the Save is under way");
      await appId(planA()).fill(value);
      check(await appId(planA()).inputValue(), value, "typed back while the Save is under way");
      const heard = page.waitForResponse(r => r.request().method() !== "GET" && /\/dyn\/l8\/offers\//.test(r.url()), { timeout: ANSWER });
      release();
      check((await heard).status() >= 400, true, "the server refuses");
    } finally { release(); }
    await page.waitForTimeout(1000);
  }

  it("T242.2 row 1 back before: app_plan_a typed back before the refusal arrives (S0:OFFER-REFUSAL-STAYS)", async () => {
    await appFirst();
    const before = await stored(), boxes = [boxA];
    await appId(planA()).fill("");
    await backBefore(A);
    say(await settled(state(boxes, CLEAN)), "one second after the refusal");
    await plantLine("T242.2 row 1 back before", boxA.name, NEEDS, state(boxes, CLEAN));
    check(await stored(), before, "nothing is stored");
  }, 180_000);

  for (const when of ["after", "before"] as const) it(`T242.2 row 1 Spring ${when}: app_plan_b saved without reload, typed back ${when} the refusal, Offer name unsaved (S0:OFFER-REFUSAL-STAYS)`, async () => {
    await appFirst();
    await appId(planA()).fill(B);
    await taken("app_plan_b");
    const before = await stored(), boxes = [boxA];
    check(before.includes(B), true, "app_plan_b is stored");
    await offerName().fill("Spring");
    await fold(planA(), true);
    await appId(planA()).fill("");
    if (when === "after") {
      const refused: Want = { under: [[boxA.name, NEEDS]], save: NEEDS, dot: true };
      await press("refused", 1, under(boxes, refused));
      await atTop("refused", boxes, refused);
      await appId(planA()).fill(B);
    } else await backBefore(B);
    const want: Want = { save: null, dot: true, on: true };
    say(await settled(state(boxes, want)), "app_plan_b back, Spring unsaved");
    await unsaved(page, true, "app_plan_b back, Spring unsaved");
    await plantLine(`T242.2 row 1 Spring ${when}`, boxA.name, NEEDS, state(boxes, want));
    check(await stored(), before, "nothing is stored");
  }, 180_000);

  it("T242.2 row 2: two refused boxes, each line goes with its own value (S0:OFFER-REFUSAL-STAYS)", async () => {
    await appFirst();
    await add(editor);
    await fold(planA(), true);
    await appId(planA()).fill("");
    const before = await stored(), boxes = [boxA, boxB, period];
    const both: Want = { under: [[boxA.name, NEEDS], [boxB.name, NEEDS]], save: NEEDS };
    await press("both refused", 1, under(boxes, both));
    await atTop("both refused", boxes, both);
    await appId(planA()).fill(A);
    const one: Want = { under: [[boxB.name, NEEDS]], save: NEEDS };
    await atTop("app_plan_a back", boxes, one);
    await plantLine("T242.2 row 2", boxA.name, NEEDS, state(boxes, one));
    await fold(planA(), true);
    check(await field(planA(), "Billing period").inputValue(), "4", "Billing period as saved");
    await field(planA(), "Billing period").fill("3");
    const three: Want = { under: [[period.name, CHECK], [boxB.name, NEEDS]], save: CHECK };
    await press("Billing period 3", 1, under(boxes, three));
    await atTop("Billing period 3", boxes, three);
    await plant("T242.2 row 2", "no line under Extra B's box", "line under " + boxB.name, HIDE, state(boxes, three), /^no line "With App/);
    await fold(planA(), true);
    await field(planA(), "Billing period").fill("4");
    await atTop("Billing period 4 back", boxes, one);
    await extra().getByRole("button", { name: /^\s*Remove product\s*$/ }).filter({ visible: true }).first().click();
    say(await settled(async () => [...await plans(page).count() === 1 ? [] : ["Extra B is still there"], ...await state([boxA, period], CLEAN)()]), "Extra B removed");
    check(await stored(), before, "nothing is stored");
  }, 240_000);

  it("T242.2 row 3: Plan source App account refused, This offer back (S0:OFFER-REFUSAL-STAYS)", async () => {
    await open(false);
    const before = await stored(), boxes = [boxA];
    const refused: Want = { under: [[boxA.name, NEEDS]], save: NEEDS };
    await editor.planSource("App account");
    await press("refused, Plans opens by itself", 1, sight(boxes, boxA.name, NEEDS));
    await page.waitForTimeout(1000);
    await atTop("one second later", boxes, refused);
    check(await appId(planA()).count() ? await appId(planA()).inputValue() : "(not shown)", "", "Plan A's App plan ID is empty");
    await plant("T242.2 row 3", "no line under the empty box", "line under " + boxA.name, HIDE, state(boxes, refused), /^no line "With App/);
    await editor.planSource("This offer");
    await showPlans(page);
    await fold(planA(), true);
    say(await settled(state(boxes, CLEAN)), "This offer back");
    await plantLine("T242.2 row 3", boxA.name, NEEDS, state(boxes, CLEAN));
    check(await stored(), before, "nothing is stored");
  }, 180_000);

  // ---- row 4
  /** The bar a person sees; a browser's own list only where no bar stands (the list behind a bar is see-through). */
  async function group(at: Locator | Page, name: string): Promise<Locator> {
    const bar = visible(at.getByRole("group", { name, exact: true }).or(at.getByRole("radiogroup", { name, exact: true }))).first();
    return await bar.count() ? bar : visible(at.getByLabel(name, { exact: true })).first();
  }
  async function pick(at: Locator | Page, name: string, value: string) {
    const box = await group(at, name);
    if (await box.evaluate(e => e.tagName) === "SELECT") await box.selectOption({ label: value });
    else await box.getByText(value, { exact: true }).click();
  }
  /** Label name of a12: the box that says a12, or the one emptied. */
  async function a12(): Promise<Locator> {
    const all = visible(planA().getByLabel(/^\s*Label name\b/i));
    const values = await all.evaluateAll(els => els.map(e => (e as unknown as { value: string }).value));
    const at = values.includes("a12") ? values.indexOf("a12") : values.indexOf("");
    return all.nth(at < 0 ? 999 : at);
  }
  async function showLabels() {
    await showPlans(page);
    await fold(planA(), true);
    for (let turn = 0; turn < 6 && !await (await a12()).count(); turn++) {
      const closed = planA().locator("details:not([open]) > summary:visible"), named = closed.filter({ hasText: /label/i });
      const button = planA().locator("button:visible").filter({ hasText: /^\s*(Browse|a12)\b/ });
      const go = await named.count() ? named.first() : await button.count() ? button.last() : closed.first();
      if (!await go.count()) break;
      await go.click();
      await paint(page);
    }
    if (!await (await a12()).count()) throw new Error("Label name a12 not found in Plan A: " + clean(await planA().innerText()).slice(0, 700));
  }
  async function closeFolds() {
    const opened = planA().locator("details[open] > summary:visible");
    for (let turn = 0; turn < 6 && await opened.count(); turn++) { await opened.last().click(); await paint(page); }
    if (await appId(planA()).count()) await fold(planA(), false);
  }
  async function showDecimals() {
    await showPayment(page);
    if (!await decimals(page).count()) await display(page).click();
    await decimals(page).waitFor();
  }
  /** One shop with a stored rate and twelve labels: the rate typed in the page, the labels put into the same Save. */
  async function seeded() {
    await open(false);
    await showPayment(page);
    const visitors = page.locator('label:visible:has(input[name="show_prices"][value="visitor"])');
    if (!await addRate(page).count() && !await visitors.count()) await display(page).click();
    await addRate(page).or(visitors).first().waitFor();
    if (!await addRate(page).count()) await visitors.click();
    await addRate(page).click();
    await field(page, "Country").fill("GB");
    await field(page, "Currency").fill("GBP");
    await field(page, "Rate").fill("0.8");
    await decimals(page).fill("2");
    const labels = Array.from({ length: 12 }, (_, i) => ({ name: "a" + (i + 1), text: "Gold" }));
    const own = JSON.parse(await stored()).products as Record<string, unknown>[];
    const ours = /\/dyn\/l8\/offers\//;
    await page.route(ours, async route => {
      if (route.request().method() === "GET") return route.fallback();
      const body = JSON.parse(route.request().postData() ?? "{}");
      const list = (body.products ?? own) as Record<string, unknown>[];
      await route.fallback({ postData: JSON.stringify({ ...body, products: list.map((p, i) => i ? p : { ...p, labels }) }) });
    });
    await taken("the rate and twelve labels");
    await page.unroute(ours);
    await editor.reload();
    const offer = JSON.parse(await stored());
    check(offer.products[0].labels.map((l: { name: string }) => l.name), labels.map(l => l.name), "twelve labels stored");
    check(JSON.stringify(offer).includes('"GBP"'), true, "the rate is stored");
    await unsaved(page, false, "the shop of row 4");
  }

  it("T242.2 row 4: one loop over every place on both tabs (S0:OFFER-REFUSAL-STAYS)", async () => {
    await seeded();
    const before = await stored();
    await showPlans(page);
    await offerName().fill("Spring");
    const price = () => field(planA(), "Regular price"), app = () => address(page).first();
    const places: { box: Box; said: string; requests: number; plan: boolean; show: () => Promise<void>; bad: () => Promise<void>; back: () => Promise<void> }[] = [
      { box: { name: "Kind", label: "Kind", find: () => group(planA(), "Kind") }, said: CHECK, requests: 1, plan: true, show: () => showPlans(page),
        bad: () => pick(planA(), "Kind", "One-time"), back: () => pick(planA(), "Kind", "Subscription") },
      { box: { name: "Regular price", label: "Regular price", find: price }, said: EMPTY, requests: 0, plan: true, show: () => showPlans(page),
        bad: () => price().fill(""), back: () => price().fill("24.99") },
      { box: { name: "Label name a12", label: "Label name", find: a12 }, said: CHECK, requests: 1, plan: true, show: showLabels,
        bad: async () => (await a12()).fill(""), back: async () => (await a12()).fill("a12") },
      { box: { name: "Decimals", label: "Decimals", find: () => decimals(page) }, said: DECIMALS, requests: 0, plan: false, show: showDecimals,
        bad: () => decimals(page).fill("5"), back: () => decimals(page).fill("2") },
      { box: { name: "App address", label: "App (?:API|address|URL)[^]*", find: app }, said: CHECK, requests: 1, plan: false, show: () => showPayment(page),
        bad: () => app().fill("ftp://app.example.com"), back: () => app().fill(APP) },
    ];
    const dir = process.env.DESIGN_PICS;
    const tell = (name: string, problems: string[]) => {
      if (!dir) return;
      mkdirSync(dir, { recursive: true });
      appendFileSync(join(dir, "LOOP-offer.md"), `| ${width} | ${name} | ${problems.length ? "RED: " + clean(problems.join(" // ")).slice(0, 500) : "good"} |\n`);
    };
    for (const place of places) {
      const name = place.box.name, why = `row 4, ${name}`, problems: string[] = [], boxes = [place.box, nameA];
      const gone: Want = { save: null, dot: true };
      try {
        await place.show();
        await place.bad();
        if (place.plan) { await closeFolds(); await showPayment(page); }
        else { if (await decimals(page).count()) await display(page).click(); await showPlans(page); }
        const look = async () => {
          const seen = await read(page, boxes, offerLeft), out = hidden(seen, name, place.said);
          const top = seen.boxes[nameA.name], line = seen.lines.find(l => l.place === name && l.text === place.said);
          // Product name too, where it fits under the bar together with label, box and line.
          if (place.plan && top && line && line.bottom - Math.min(top.box.top, top.label?.top ?? Infinity) <= seen.height - seen.bar && top.box.bad)
            out.push(`the box ${nameA.name}: ${top.box.bad}`);
          return out;
        };
        problems.push(...await press(`${why}: after Save, not scrolled`, place.requests, look));
        const want: Want = { under: [[name, place.said]], save: place.said, dot: true };
        problems.push(...await atTop(`${why}: refused`, boxes, want));
        await plant(`T242.2 row 4 ${name}`, "no line under the box", "line under " + name, HIDE, state(boxes, want), /^no line .* under /);
        if (!await (await place.box.find()).count()) await place.show();
        await place.back();
        problems.push(...say(await settled(state(boxes, gone)), `${why}: old value back`));
        await plantLine(`T242.2 row 4 ${name}`, name, place.said, state(boxes, gone));
      } catch (error) {
        const said = String(error).slice(0, 600);
        problems.push("STOPPED: " + said);
        expect.soft(said, `${why} could not be walked`).toBe("");
      }
      tell(name, problems);
    }
    await showPlans(page);
    await offerName().fill("Shop");
    const last = say(await settled(state([nameA], CLEAN)), "row 4: Offer name Shop again");
    await plantLine("T242.2 row 4 Shop", nameA.name, CHECK, state([nameA], CLEAN));
    tell("Offer name Shop", last);
    check(await stored(), before, "nothing is stored");
  }, 420_000);
});
