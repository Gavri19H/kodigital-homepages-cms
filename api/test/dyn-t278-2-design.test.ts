import { afterEach, describe, expect, it } from "vitest";
import type { Locator, Page } from "playwright";
import {
  A, ANSWER, DECIMALS, NEEDS, STOP, WAIT, add, addRate, address, appId, check, choice, decimals, display, doubled, field, fold, form,
  groups, judge, look, noteBreak, openShop, paint, picture, plans, saveButton, showPayment, showPlans, toTop, until, visible, words,
  type Finding, type OfferEditor, type Shop,
} from "./helpers/dyn-t242-offer";

// T278, CMS DESIGN: the five screens of a refused Save on a saved product offer, each brought about by a real refusal.
const CHECK = "Check this value and try again.";
const screens = ["offer-extra-refused", "offer-plan-more", "offer-plans", "offer-payment-rates", "offer-payment"] as const;
type Name = typeof screens[number] | "state-a12-refused";
type Refused = { box: Locator; label: string; sentence: string; left: number; other: string[][] };
const RULES = ["Layout", "One place", "Minimal", "Words", "Controls", "Look", "Clear", "Phone and computer"] as const;
type Rule = typeof RULES[number];
const PLANT = "t242-plant";

/** Shared by the readings below; runs inside the page. */
const LIB = `
  const drawn = e => e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && e.getBoundingClientRect().height>1;
  const text = e => (e.innerText||'').replace(/\\s+/g,' ').trim();
  const rect = e => e.getBoundingClientRect();
  const painted = e => { const r=document.createRange(); r.selectNodeContents(e); return r.getBoundingClientRect(); };
  const named = e => e.id==='${PLANT}' ? '${PLANT}' : e.tagName.toLowerCase()+(e.className && typeof e.className==='string' ? '.'+e.className.split(' ')[0] : '');
  // The nearest painted text with exactly this name above the box.
  const labelOf = (box,name) => {
    const b=rect(box), found=[], walker=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT), range=document.createRange();
    for (let n; n=walker.nextNode();) {
      if (n.data.replace(/\\s+/g,' ').trim()!==name || !n.parentElement || n.parentElement.closest('select,option,script,style')) continue;
      range.selectNodeContents(n);
      const r=range.getBoundingClientRect();
      if (r.width>1 && r.bottom<=b.top+3 && b.top-r.bottom<=30 && r.left<b.right && r.right>b.left) found.push({e:n.parentElement,r});
    }
    return found.sort((a,c)=>c.r.bottom-a.r.bottom)[0];
  };
  const copiesOf = said => [...document.querySelectorAll('body *')].filter(e=>!e.matches('script,style,option') && drawn(e) && text(e)===said && ![...e.children].some(c=>text(c)===said));
  const lineOf = (box,said) => copiesOf(said).map(e=>({e,r:painted(e)})).filter(l=>l.r.top>=rect(box).bottom-1).sort((a,c)=>a.r.top-c.r.top)[0];
  // Whole: inside the window and nothing over its corners and its middle.
  const cut = (what,at) => {
    if (!at) return what+' does not stand there';
    const {e,r} = at, place = what+' '+Math.round(r.top)+'-'+Math.round(r.bottom);
    if (r.top<0 || r.bottom>innerHeight || r.left<0 || r.right>innerWidth) return place+' is outside the window of '+innerHeight;
    for (const x of [r.left+3,(r.left+r.right)/2,r.right-3]) for (const y of [r.top+2,r.bottom-2]) {
      const over=document.elementFromPoint(x,y);
      if (!over || !(over===e || e.contains(over) || over.contains(e))) return place+' is covered by '+(over ? named(over) : 'nothing');
    }
    return '';
  };
  // The lower edge of the CMS's own bar.
  let top=document.elementFromPoint(innerWidth*.6,3);
  while (top?.parentElement && rect(top.parentElement).height<120) top=top.parentElement;
  const bar = top && rect(top).height<120 ? Math.max(0,rect(top).bottom) : 0;
`;
const inside = <T>(page: Page, body: string) => page.evaluate(`(() => { ${LIB} ${body} })()`) as Promise<T>;
async function mark(box: Locator) {
  await box.evaluate((el, name) => {
    const all = (el as unknown as { ownerDocument: { querySelectorAll(q: string): Iterable<{ removeAttribute(n: string): void }> } }).ownerDocument.querySelectorAll(`[${name}]`);
    for (const old of all) old.removeAttribute(name);
    (el as unknown as { setAttribute(n: string, v: string): void }).setAttribute(name, "");
  }, "data-t242");
}

/** What of label, box and line isn't whole in sight now; with its product's name where all of it fits under the bar. */
async function sight(page: Page, { box, label, sentence }: Refused, product: "no" | "if it fits" | "always"): Promise<string[]> {
  await mark(box);
  return inside(page, `
    const box=document.querySelector('[data-t242]'), line=lineOf(box,${JSON.stringify(sentence)}), own=labelOf(box,${JSON.stringify(label)});
    const said=[cut(${JSON.stringify(`label ${label}`)},own),cut('box',{e:box,r:rect(box)}),cut('line',line)];
    const name=${product !== "no"} && box.closest('[data-l8-product]')?.querySelector('[name=product_name]');
    if (name) {
      const top=labelOf(name,'Product name');
      if (${product === "always"} || !top || !line || line.r.bottom-top.r.top<=innerHeight-bar) said.push(cut('label Product name',top),cut('box Product name',{e:name,r:rect(name)}));
    }
    return said.filter(Boolean);`);
}

/** The line at Save: a row of its own between bar and tabs, its first letter at the left edge of the box Offer name. */
async function atSave(page: Page, { sentence, left }: Refused): Promise<Finding[]> {
  return inside(page, `
    const save=[...document.querySelectorAll('button[data-insp-host-save]')].find(drawn), tabs=[...document.querySelectorAll('[data-insp-tab-btn]')].filter(drawn);
    if (!save || !tabs.length) return [{rule:'Look',says:'no Save or no tabs'}];
    const s=rect(save), t=Math.min(...tabs.map(e=>rect(e).top));
    const all=copiesOf(${JSON.stringify(sentence)}).map(e=>({e,r:painted(e)})), line=all.find(l=>l.r.top>=s.bottom-1 && l.r.bottom<=t+1);
    if (!line) return [{rule:'Look',says:'the line at Save has no row between bar ('+Math.round(s.bottom)+') and tabs ('+Math.round(t)+'), copies at '+all.map(l=>Math.round(l.r.top)+'-'+Math.round(l.r.bottom)).join(', ')}];
    const out=[], off=Math.round((line.r.left-${left})*10)/10;
    if (Math.abs(off)>1) out.push({rule:'Look',says:'the line at Save starts '+off+' px from the left edge of the box Offer name'});
    const beside=[...document.querySelectorAll('[data-builder] *')].filter(e=>drawn(e) && !e.contains(line.e) && !line.e.contains(e) &&
      (e.matches('input,select,button,a') || [...e.childNodes].some(n=>n.nodeType===3 && n.data.trim())) && Math.min(rect(e).bottom,line.r.bottom)-Math.max(rect(e).top,line.r.top)>1);
    if (beside.length) out.push({rule:'Look',says:'beside the line at Save: '+beside.map(e=>text(e)||named(e)).join(', ')});
    return out;`);
}

/** From the first setting's name to the end of the last, message lines and their gaps taken away. */
async function span(page: Page, settings: readonly (readonly [string, string])[], fromTop: boolean): Promise<Finding[]> {
  return inside(page, `
    const messages=[...document.querySelectorAll('[data-builder] :is([role=alert],.form-error,[data-insp-host-status])')].filter(e=>drawn(e) && /\\.$/.test(text(e)) && !e.querySelector('input,select,button'));
    const old=messages.map(e=>e.getAttribute('style'));
    for (const e of messages) e.style.setProperty('display','none','important');
    const tops=[], ends=[], missing=[];
    for (const [name,css] of ${JSON.stringify(settings)}) {
      const e=[...document.querySelectorAll(css)].find(drawn), l=e && labelOf(e,name);
      if (!e) { missing.push(name); continue; }
      tops.push(l ? l.r.top : rect(e).top); ends.push(rect(e).bottom);
    }
    messages.forEach((e,i)=>old[i]===null ? e.removeAttribute('style') : e.setAttribute('style',old[i]));
    const start=Math.min(...tops), end=Math.max(...ends), out=[];
    if (missing.length) out.push({rule:'Minimal',says:'not there: '+missing.join(', ')});
    const needs=${fromTop} ? end : end-start, room=${fromTop} ? innerHeight : innerHeight-bar;
    if (needs>room+1) out.push({rule:'Minimal',says:'the common settings need '+Math.round(needs)+' px, there are '+Math.round(room)});
    return out;`);
}
const MORE = [["Billing period", "[name=count]"], ["Period unit", "[role=group][aria-label='Period unit']"], ["Price ID", "[name=provider_ref]"], ["App plan ID", "[name=app_plan_id]"]] as const;
const PAYMENT = [["Plan source", "[role=group][aria-label='Plan source']"], ["Buyer identity", "[role=group][aria-label='Buyer identity']"],
  ["App address", "[aria-label='App address']"], ["Apple Pay", "[name=apple_pay]"], ["Google Pay", "[name=google_pay]"], ["PayPal", "[name=paypal]"]] as const;

/** One planted fault: what is put in, and the words its message must hold. */
type Fault = { rule: Rule; what: string; put: string; undo?: string; says: RegExp };
const plant = (style: string, inner = "") => `(() => { const e=document.createElement('div'); e.id='${PLANT}'; e.style.cssText=${JSON.stringify(style)}; e.innerHTML=${JSON.stringify(inner)}; return e; })()`;
const inBuilder = (style: string, inner: string) => `document.querySelector('[data-builder]').append(${plant(style, inner)})`;
const REMOVE = `document.querySelectorAll('#${PLANT}').forEach(e=>e.remove())`;
const seenFirst = (css: string) => `[...document.querySelectorAll(${JSON.stringify(css)})].find(e=>e.checkVisibility() && e.getBoundingClientRect().height>1)`;
const TALL: Record<typeof screens[number], string> = {
  "offer-extra-refused": "[data-l8-product]:has([data-t242]) [name=product_name]", "offer-plan-more": "[name=provider_ref]", "offer-plans": "[name=product_name]",
  "offer-payment-rates": "[data-t242]", "offer-payment": "[role=group][aria-label='Buyer identity']",
};
/** The line at Save, wherever it stands: the first copy on the page. */
const faults = (screen: typeof screens[number], sentence: string): Fault[] => [
  { rule: "Layout", what: "Back taken away", says: /Back.* missing/,
    put: `document.querySelectorAll('[data-builder] :is(a,button)').forEach(e=>{ if (/Back to Product offers/.test([e.innerText,e.title,e.getAttribute('aria-label')].join(' '))) { e.dataset.t242Back=''; e.style.setProperty('display','none','important'); } })`,
    undo: "document.querySelectorAll('[data-t242-back]').forEach(e=>{ e.style.removeProperty('display'); delete e.dataset.t242Back; })" },
  { rule: "One place", what: "a setting a second time", says: /stands there 2 times/,
    put: `(() => { const e=${seenFirst("[aria-label='Offer name'],[aria-label='App address']")}, c=e.cloneNode(); c.id='${PLANT}'; e.after(c); })()` },
  { rule: "Words", what: "a name of six words", says: /label of 6 words/, put: inBuilder("display:block!important", "<label style='display:block'>One name with far too many</label>") },
  { rule: "Controls", what: "the browser's file box", says: /not an approved control: file/, put: inBuilder("display:block!important", "<input type='file' style='display:block!important'>") },
  { rule: "Look", what: "words in a colour of their own", says: /#ff00ff/, put: inBuilder("display:block!important;color:#ff00ff!important", "<span style='color:#ff00ff!important'>Pink words</span>") },
  { rule: "Look", what: "the line at Save moved 7 px", says: /line at Save starts/,
    put: `(() => { ${LIB} const e=copiesOf(${JSON.stringify(sentence)}).sort((a,b)=>rect(a).top-rect(b).top)[0]; e.dataset.t242Line=''; e.style.setProperty('position','relative','important'); e.style.setProperty('left','7px','important'); })()`,
    undo: "document.querySelectorAll('[data-t242-line]').forEach(e=>{ e.style.removeProperty('position'); e.style.removeProperty('left'); delete e.dataset.t242Line; })" },
  { rule: "Minimal", what: "a hole of 900 px between the settings", says: /./,
    put: `(${seenFirst(TALL[screen])}).after(${plant("display:block!important;flex:none!important;width:100%!important;height:900px!important")})` },
  { rule: "Phone and computer", what: "a row wider than the window", says: /./, put: inBuilder("display:block!important;width:2000px!important;white-space:nowrap!important", "A row far wider than the window") },
  { rule: "Clear", what: "the refusal's line covered", says: new RegExp(PLANT),
    put: `(() => { ${LIB} const b=document.querySelector('[data-t242]'), r=lineOf(b,${JSON.stringify(sentence)}).r, e=${plant("position:fixed!important;z-index:2147483647!important;background:#fff!important")};
      e.style.left=r.left-2+'px'; e.style.top=r.top-2+'px'; e.style.width=r.width+4+'px'; e.style.height=r.height+4+'px'; document.body.append(e); })()` },
];

for (const width of [390, 1280] as const) describe(`${width}px`, () => {
  let shop: Shop | undefined, editor: OfferEditor, page: Page;
  afterEach(async () => {
    const unknown = [...shop?.unknown ?? []];
    await shop?.close();
    shop = undefined;
    check(unknown, [], "unexpected requests");
  }, WAIT);

  async function saved(why: string) {
    await saveButton(page).click();
    const text = await until(page, () => words(page), t => /(^|\s)Saved\./.test(t) && !/Saving/.test(t), ANSWER);
    check(/(^|\s)Saved\./.test(text), true, `${why} is saved; the page says ${text.slice(0, 400)}`);
    await editor.reload();
  }
  async function pick(at: Page | Locator, name: string, value: string) {
    const list = visible(at.getByRole("combobox", { name, exact: true }));
    if (await list.count()) await list.selectOption({ label: value });
    else await at.getByRole("group", { name, exact: true }).getByText(value, { exact: true }).click();
    await choice(at, name, value, "chosen");
  }
  const planA = () => plans(page).first();
  async function showDecimals() {
    await showPayment(page);
    if (!await decimals(page).count()) await display(page).click();
    await decimals(page).waitFor();
  }

  /** Opens the offer, enters the wrong value, closes its folds, leaves its tab and presses Save: refused. */
  async function refuse(name: Name): Promise<Refused> {
    shop = await openShop({ priceRepair: { width, withAppId: false, save: (_body, _match, handle) => handle() } });
    editor = await shop.offerEditor("stripe");
    page = editor.page;
    await saveButton(page).waitFor();
    const left = (await field(page, "Offer name").boundingBox())!.x;
    let box: Locator, label: string, sentence = CHECK, other: string[][] = [];
    // The settings of the other tab, for "no setting appears twice".
    const payment = async () => { await showPayment(page); other = await groups(page); await showPlans(page); };
    if (name === "offer-extra-refused" || name === "offer-plan-more") {
      await editor.type("Plan A", "App plan ID", A);
      await editor.planSource("App account");
      await saved("App account pricing");
      await payment();
      if (name === "offer-extra-refused") await add(editor);
      else {
        await fold(planA(), true);
        await appId(planA()).fill("");
      }
      [box, label, sentence] = [appId(name === "offer-extra-refused" ? plans(page).last() : planA()), "App plan ID", NEEDS];
    } else if (name === "offer-plans") {
      await payment();
      await fold(planA(), false);
      await pick(planA(), "Kind", "One-time");
      [box, label] = [planA().getByRole("group", { name: "Kind", exact: true }), "Kind"];
    } else if (name === "offer-payment-rates") {
      await showPayment(page);
      const visitors = page.locator('label:visible:has(input[name="show_prices"][value="visitor"])');
      if (!await addRate(page).count() && !await visitors.count()) await display(page).click();
      await addRate(page).or(visitors).first().waitFor();
      if (!await addRate(page).count()) await visitors.click();
      await addRate(page).click();
      for (const [at, value] of [["Country", "GB"], ["Currency", "GBP"], ["Rate", "0.8"], ["Decimals", "2"]] as const) await field(page, at).fill(value);
      await saved("the rate");
      await showDecimals();
      await decimals(page).fill("5");
      await display(page).click();
      await decimals(page).waitFor({ state: "hidden" });
      await showPlans(page);
      [box, label, sentence] = [decimals(page), "Decimals", DECIMALS];
    } else if (name === "offer-payment") {
      await showPayment(page);
      await address(page).fill("ftp://app.example.com");
      await showPlans(page);
      [box, label] = [address(page), "App address"];
    } else {
      await fold(planA(), true);
      const names = planA().locator("[name=label_name]:visible");
      for (let n = 1; n <= 12; n++) {
        await planA().locator("button:visible").filter({ hasText: /^\s*Add product label\s*$/ }).click();
        await expect.poll(() => names.count(), { timeout: STOP }).toBe(n);
        await names.last().fill("a" + n);
        await planA().locator("[name=label_value]:visible").last().fill("value " + n);
      }
      await saved("twelve product labels");
      await fold(planA(), true);
      const stored = await names.evaluateAll(all => all.map(one => (one as unknown as { value: string }).value));
      check([...stored].sort(), Array.from({ length: 12 }, (_, n) => "a" + (n + 1)).sort(), "stored labels");
      [box, label] = [names.nth(stored.indexOf("a12")), "Label name"];
      await box.fill("");
      await fold(planA(), false);
      await showPayment(page);
    }
    if (name.startsWith("offer-payment")) other = await groups(page);
    await saveButton(page).click();
    const seen = await until(page, () => look(page, box, sentence), s => s.under && s.atSave, ANSWER);
    check([seen.under, seen.atSave], [true, true], `${name}: "${sentence}" under the box and at Save, saw ${JSON.stringify(seen)}`);
    // The page may still be scrolling to the refused box: wait until it has stood still for ten frames.
    let last = NaN, still = 0;
    await until(page, async () => {
      const now = (await box.boundingBox())?.y ?? NaN;
      still = now === last ? still + 1 : 0;
      last = now;
      return still;
    }, n => n >= 10, STOP);
    return { box, label, sentence, left, other };
  }

  const asRule = (rule: Rule, says: string[]): Finding[] => says.map(one => ({ rule, says: one }));

  /** As Save leaves the page, nothing scrolled. */
  async function asLeft(screen: typeof screens[number], it: Refused): Promise<Finding[]> {
    const extra = screen === "offer-extra-refused";
    return [...asRule("Clear", await sight(page, it, extra ? "no" : "if it fits")),
      ...extra ? asRule("Minimal", await sight(page, it, "always")) : []];
  }
  /** Everything else, from the top of the page. */
  async function fromTop(screen: typeof screens[number], it: Refused): Promise<Finding[]> {
    await toTop(page);
    const kind = screen.startsWith("offer-payment") ? "offer-payment-rates" : "offer-plans";
    const seen = (await form(page, kind, it.sentence)).filter(f => f.rule !== "Minimal" || screen === "offer-plans");
    seen.push(...await atSave(page, it), ...doubled(await groups(page), it.other));
    if (screen === "offer-plan-more") seen.push(...await span(page, MORE, false));
    if (screen === "offer-payment") seen.push(...await span(page, PAYMENT, true));
    seen.push(...await judge(page, { root: "[data-builder]", tables: true, panelSpacing: true }));
    if (screen === "offer-payment-rates") {
      await it.box.evaluate(el => (el as unknown as { scrollIntoView(o: object): void }).scrollIntoView({ block: "center", behavior: "instant" }));
      await paint(page);
      seen.push(...asRule("Minimal", await sight(page, it, "no")));
    }
    return seen.filter(f => !/\bLeadGen\b/.test(f.says));
  }
  /** Puts the fault in, up to three times, and hears the same reading name it. */
  async function notices(fault: Fault, read: () => Promise<Finding[]>, where: string) {
    const before = (await read()).map(f => f.says);
    let after: Finding[] = [], red: Finding | undefined;
    for (let go = 0; go < 3 && !red; go++) {
      await page.evaluate(`{ ${fault.put} }`);
      after = (await read()).filter(f => f.rule === fault.rule);
      await page.evaluate(`{ ${fault.undo ?? REMOVE} }`);
      red = after.find(f => !before.includes(f.says) && fault.says.test(f.says));
    }
    expect.soft(!!red, `${where}: ${fault.rule} notices "${fault.what}"; it says ${JSON.stringify(after)}`).toBe(true);
    if (red) noteBreak(fault.rule, `${where}: ${fault.what}`, red.says);
  }

  for (const screen of screens) it(`CMS DESIGN ${screen} at ${width}`, async () => {
    const it = await refuse(screen), where = `${screen} ${width}`, found = await asLeft(screen, it);
    if (screen === "offer-payment" || screen === "offer-plans") await toTop(page);
    await picture(page, screen).catch(error => found.push({ rule: "Look", says: String(error) }));
    const all = faults(screen, it.sentence), early = (f: Fault) => f.rule === "Clear" || f.rule === "Minimal" && screen === "offer-extra-refused";
    if (screen === "offer-payment" || screen === "offer-plans") await it.box.scrollIntoViewIfNeeded();
    for (const fault of all.filter(early)) await notices(fault, () => asLeft(screen, it), where);
    found.push(...await fromTop(screen, it));
    for (const rule of new Set<string>([...RULES, ...found.map(f => f.rule)]))
      expect.soft(found.filter(f => f.rule === rule).map(f => f.says), `${where}: ${rule}`).toEqual([]);
    for (const fault of all.filter(f => !early(f))) await notices(fault, () => fromTop(screen, it), where);
  }, WAIT * 2);

  it(`CMS DESIGN state-a12-refused at ${width}`, async () => {
    const it = await refuse("state-a12-refused"), where = `state-a12-refused ${width}`;
    const found = await sight(page, it, "if it fits");
    await picture(page, "state-a12-refused").catch(error => found.push(String(error)));
    expect.soft(found, `${where}: label, box and line whole in sight`).toEqual([]);
    const cover = faults("offer-plan-more", it.sentence).find(f => f.rule === "Clear")!;
    await notices(cover, async () => asRule("Clear", await sight(page, it, "no")), where);
  }, WAIT * 2);
});
