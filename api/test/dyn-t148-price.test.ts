import { until } from "./helpers/page-ready";
import { afterEach, describe, expect, it } from "vitest";
import type { Locator, Page } from "playwright";
import { breakIt, judge, noteBreak, picture, twice, type Finding } from "./helpers/cms-design";
import { openShop, sold, type OfferEditor, type Shop } from "./helpers/dyn-t29-shop";

const NEEDS = "With App account pricing, every plan needs its App plan ID.";
const CONFLICT = "Changed in another window. Copy your change, reload, then save again.";
const REFUSED = "Not saved. Try again.";
const LOST = "Save not confirmed. Try again.";
const APP = "https://app-account.example.com", SECOND = "https://second.example.com";
const A = "app_plan_a", B = "app_plan_b", ID = "price_t29plana", OTHER = "price_t29extra";
const LEAK = "server_word_".padEnd(200, "x");
const ROW = "[data-l8-product]";
const WAIT = 45_000;
type Screen = "offer-plans" | "offer-plan-more" | "offer-payment" | "offer-extra-refused";
const rules = ["Layout", "One place", "Words", "Controls", "Look", "Minimal", "Phone and computer"];
const clean = (text: string) => text.replace(/\s+/g, " ").trim();
const visible = (at: Locator) => at.filter({ visible: true });
const field = (at: Locator | Page, label: string | RegExp) => visible(at.getByLabel(label, { exact: true }));
const tab = (page: Page, name: string) => page.locator("button:visible").filter({ hasText: new RegExp("^\\s*" + name + "\\s*$") }).first();
const saveButton = (page: Page) => page.locator("button[data-insp-host-save]:visible");
const plans = (page: Page) => page.locator(ROW + ":visible");
const more = (row: Locator) => row.locator("summary:visible").filter({ hasText: /^\s*More\s*$/ });
const appId = (row: Locator) => row.locator("input[name=app_plan_id]:visible");
const providerId = (row: Locator) => row.locator("input[name=provider_ref]:visible");
const address = (page: Page) => visible(page.locator("input[name=app_api_base]").or(page.getByLabel(/app (api|address|url)/i)));
const words = async (page: Page) => clean(await page.locator("body").innerText());
const paint = async (page: Page) => { await page.evaluate("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))"); };
async function fold(row: Locator, open: boolean) {
  if ((await appId(row).count() > 0) !== open) await more(row).click();
  await appId(row).waitFor({ state: open ? "visible" : "hidden" });
}
function check(actual: unknown, expected: unknown, why: string) {
  expect.soft(actual, why + " saw " + JSON.stringify(actual)).toEqual(expected);
}

// Measure the top line and only the common settings. Other products can extend below the window.
// read innerText of the painted caption, excluding list options and the echo of the current choice.
const offerFields = new WeakMap<Page, Map<string,string[]>>();
async function formRules(page: Page, screen: Screen, remember = false): Promise<Finding[]> {
  const offerName = field(page,"Offer name");
  const emptyName = await offerName.count() === 1 && await offerName.inputValue() === "";
  const read = await page.evaluate(`(() => {
    const drawn = e => e.checkVisibility({checkOpacity:true, checkVisibilityCSS:true}) && e.getBoundingClientRect().height > 1;
    const all = (root, query) => [...root.querySelectorAll(query)].filter(drawn);
    const text = e => (e.innerText || '').replace(/\\s+/g,' ').trim();
    const rect = e => e.getBoundingClientRect();
    const save = all(document,'button[data-insp-host-save]')[0];
    const roots = all(document, '[data-l8-product]');
    const page = document.querySelector('[data-builder]') || document.body;
    const problems = [];
    const problem = (rule, says) => problems.push({ rule, says });
    if (!save) problem('Layout','no visible Save');
    else {
      const head = save.closest('.builder-head') || page;
      const line = rect(save);
      const beside = e => Math.min(line.bottom,rect(e).bottom)-Math.max(line.top,rect(e).top)>1;
      const row = all(head,'a,button,h1,h2,b,strong,small,span,div,[role=status]').filter(e =>
        beside(e) && rect(e).height <= Math.max(52,line.height+16) && !e.contains(save));
      const names = row.map(e => [text(e),e.title,e.getAttribute('aria-label')].filter(Boolean).join(' '));
      const missing = [];
      if (!row.some(e => (e.getAttribute('aria-label') || text(e) || e.title) === 'Back to Product offers')) missing.push('Back to Product offers');
      if (${emptyName}) {
        if (!row.some(e => text(e)==='Product offer')) missing.push('heading "Product offer"');
      } else if (!names.some(n => /Shop|Spring|May|Long|…/i.test(n))) missing.push('name');
      if (!names.some(n => /\\b(active|draft|archived)\\b/i.test(n))) missing.push('status');
      if (!/save|saving/i.test(text(save)+' '+save.getAttribute('aria-label'))) missing.push('Save');
      if (line.bottom + scrollY > 190 || (head !== page && drawn(head) && line.top - rect(head).top > line.height))
        missing.push('first offer line ending within 190px (bottom '+(line.bottom+scrollY)+')');
      if (missing.length) problem('Layout',missing.join(', ')+' missing on Save line '+JSON.stringify({names,line}));
    }
    const groups = [[], ...roots.map(()=>[])];
    const controls = all(page,'input:not([type=hidden]),textarea,select,[role=group],[role=radiogroup],[role=switch]');
    for (const e of controls) {
      const owner = e.closest('[data-l8-product]');
      const group = groups[roots.indexOf(owner)+1];
      const label = e.labels?.[0];
      const caption = label && [...label.childNodes].filter(n=>n.nodeType===3).map(n=>n.data).join(' ').trim();
      const key = e.name || e.getAttribute('aria-label') || caption;
      if (key && !e.matches('input[type=radio]')) group.push(key);
    }
    const common = ${JSON.stringify(screen)};
    const needed = common === 'offer-payment' ? ['Plan source','Buyer identity','App (API|address|URL)'] :
      common === 'offer-plan-more' ? ['Billing period','Period unit','(Provider |Stripe )?(price|product) (or product )?ID','App plan ID'] :
      common === 'offer-extra-refused' ? ['App plan ID',${JSON.stringify(NEEDS)}] :
      ['Offer name','Provider','Mode','Product name','Kind','Add-on','Regular price','First price'];
    const range = document.createRange(), walker = document.createTreeWalker(page,NodeFilter.SHOW_TEXT);
    const labels = [];
    for (let n; n=walker.nextNode();) {
      const t = n.data.trim();
      if (!t || n.parentElement.closest('select,option,script,style,textarea')) continue;
      let p = n.parentElement;
      while (p && getComputedStyle(p).display==='contents') p=p.parentElement;
      if (!p || !drawn(p)) continue;
      range.selectNodeContents(n);
      const bounds=range.getBoundingClientRect();
      if (!bounds.width) continue;
      const control = t.includes(${JSON.stringify(NEEDS)}) ? p.closest('[role=alert],.form-error')
        : p.closest('label')?.control || p.closest('.form-group,[data-insp-control]')?.querySelector('input,select,[role=group]');
      labels.push({t, bounds:control && drawn(control) ? rect(control) : bounds, owner:p.closest('[data-l8-product]')});
    }
    // The name identifies the refused plan even when it has scrolled above its More fields.
    const extra = roots.at(-1);
    if (common==='offer-extra-refused' && !controls.some(e=>e.name==='product_name' && e.value==='Extra B' && extra?.contains(e)))
      problem('Minimal','Expected Extra B in the last plan, saw '+JSON.stringify(controls.filter(e=>e.name==='product_name').map(e=>e.value)));
    // Allow only the height of a painted Save message above the setting.
    const messages = all(page,'[data-insp-host-status], [role=alert], .form-error')
      .filter(e=>text(e) && !e.closest('label') && !e.querySelector('[role=alert],.form-error'))
      .map(rect).filter(r=>!save || r.top>=rect(save).bottom-1);
    const limit = r => innerHeight + messages.reduce((h,m)=>m.bottom<=r.top+1 ? h+m.height : h,0);
    for (const name of needed) {
      const match = new RegExp('^'+name+'(?:\\\\s|$)','i');
      const found = common==='offer-extra-refused' && name==='App plan ID'
        ? controls.filter(e=>e.name==='app_plan_id' && extra?.contains(e)).map(e=>({bounds:rect(e)}))
        : labels.filter(l => (name===${JSON.stringify(NEEDS)} ? l.t.includes(name) : match.test(l.t)) &&
          (common==='offer-extra-refused' ? l.owner===extra : !l.owner || l.owner===roots[0]));
      if (!found.some(({bounds:r})=>r.top>=-1 && r.bottom<=limit(r)+1))
        problem('Minimal',name+' missing or outside '+innerHeight+': '+JSON.stringify(found.map(l=>({bounds:l.bounds,limit:limit(l.bounds)}))));
    }
    for (const l of labels) if (l.t.includes(${JSON.stringify(NEEDS)})) {
      const node=all(page,'*').find(e=>text(e)===l.t && ![...e.children].some(c=>text(c)===l.t));
      if (node) {
        const s=getComputedStyle(node);
        if(s.color!=='rgb(192, 57, 43)' || s.fontWeight!=='600' || Math.abs(parseFloat(s.fontSize)-11.5)>.5)
          problem('Look','App plan refusal '+s.color+' '+s.fontSize+'/'+s.fontWeight);
      }
    }
    return {groups,problems};
  })()`) as { groups: string[][]; problems: Finding[] };
  const visibleTabs = new Map(offerFields.get(page));
  // Compare offer settings across the two tabs. Each product owns its own prices and IDs.
  // The controls planted for a break must never become part of the next measurement.
  visibleTabs.set(screen === "offer-payment" ? "Payment" : "Plans",read.groups[0] ?? []);
  if (remember) offerFields.set(page,visibleTabs);
  return [...read.problems, ...twice([...visibleTabs.values()].flat()),
    ...read.groups.slice(1).flatMap(group => twice(group))];
}

async function design(page: Page, screen: Screen, state = "") {
  const width = page.viewportSize()!.width;
  const file = screen + (state ? "-" + state : "");
  const name = (rule: string) => `Design ${rule} ${file} ${width}`;
  if (state === "many" || state === "shop" || state === "long-name") {
    await page.evaluate("document.fonts.ready.then(() => window.scrollTo({top:0,behavior:'instant'}))");
    await saveButton(page).scrollIntoViewIfNeeded();
    await until(page, `(async () => {
      const top = () => document.querySelector('button[data-insp-host-save]').getBoundingClientRect().top;
      const before = top();
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      return before >= 0 && top() === before && window.scrollY === 0;
    })()`, 6000);
  }
  await paint(page);
  const root = await page.locator("[data-builder]:visible").count() ? "[data-builder]" : "body";
  // Offer tabs have their own names. Only the one-row test applies here.
  const tabs = (await page.locator(root + " [role=tab]:visible").allTextContents()).map(s => s.trim());
  const region = { root, tables: true, panelSpacing: true, tabs };
  const findings = [...await judge(page, region), ...await formRules(page, screen, true)];
  await picture(page, file).catch(error => findings.push({ rule: "Look", says: String(error) }));
  for (const rule of rules) check(findings.filter(f => f.rule === rule), [], name(rule));
  // The same measurements judge the additional states. Exercise each break on the four named screens.
  if (state) return;
  const where = file + " " + width + " ";
  for (const [rule, fault, html, style] of [
    ["Words","four word label","<label>Choose this price again</label>",""],
    ["Controls","native slider","<input type=range>",""],
    ["Look","magenta text","Bad ink","color:#ff00ff!important"],
    ["Phone and computer","box beyond right edge","Outside","left:calc(100vw + 10px)!important"],
  ] as const) {
    const put = `(() => {const el=document.querySelector('${region.root}').appendChild(document.createElement('div'));
      el.id='t148-plant'; el.innerHTML='${html}'; el.style.cssText='position:fixed!important;top:7px!important;transition:none!important;display:block!important;z-index:99999!important;${style}';
      return new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))})()`;
    check(await breakIt(page, region, rule, where + fault, put, "document.getElementById('t148-plant').remove()"), true, name(rule) + " missed " + fault);
  }
  for (const [rule, fault, change] of [
    ["Layout","hide Save","document.querySelector('button[data-insp-host-save]').style.setProperty('display','none','important')"],
    ["One place","two boxes for one price",`root.insertAdjacentHTML('beforeend','<input name="RepeatedPrice"><input name="RepeatedPrice">')`],
    ["Minimal","move common settings below window","root.style.setProperty('position','relative','important');root.style.setProperty('top','200vh','important')"],
  ] as const) {
    await page.evaluate(`(() => {const root=document.querySelector('${region.root}'), save=document.querySelector('button[data-insp-host-save]');
      window.undoT148=[root,save].map(el=>[el,el.style.cssText]);
      root.style.setProperty('transition','none','important'); ${change};})()`);
    try {
      await paint(page);
      const red = (await formRules(page, screen)).find(f => f.rule === rule && !findings.some(old => old.says === f.says));
      if (red) noteBreak(rule, where + fault, red.says);
      check(!!red, true, name(rule) + " missed " + fault);
    } finally {
      await page.evaluate("for (const [el,css] of window.undoT148) el.style.cssText=css; document.querySelectorAll('[name=RepeatedPrice]').forEach(el=>el.remove());delete window.undoT148");
      await paint(page);
    }
  }
}

type SaveLine = {
  width: number; height: number; bottom: number; lineBottom: number; barBottom: number;
  text: string; single: boolean; cut: boolean;
};
async function saveLine(page: Page): Promise<SaveLine> {
  await paint(page);
  return page.evaluate(`(() => {
    const save = [...document.querySelectorAll('button[data-insp-host-save]')]
      .find(e=>e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}));
    if (!save) throw new Error('Phone and computer: Save is missing');
    const box = save.getBoundingClientRect();
    const head = save.closest('.builder-head')?.getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents(save);
    const words = [...range.getClientRects()].filter(r=>r.width>0);
    const single = words.length>0 && Math.max(...words.map(r=>r.top)) < Math.min(...words.map(r=>r.bottom));
    const cut = box.left < -1 || box.right > innerWidth+1 || box.top < -1 || box.bottom > innerHeight+1 ||
      save.scrollWidth > save.clientWidth+1 || save.scrollHeight > save.clientHeight+1 ||
      words.some(r=>r.left < box.left-1 || r.right > box.right+1 || r.top < box.top-1 || r.bottom > box.bottom+1);
    return {width:box.width, height:box.height, bottom:box.bottom, lineBottom:range.getBoundingClientRect().bottom,
      barBottom:head?.height ? head.bottom : box.bottom,
      text:save.innerText.trim(), single, cut};
  })()`) as Promise<SaveLine>;
}
function saveLineProblem(shop: SaveLine, current: SaveLine) {
  const changed = (["width","height","bottom","lineBottom","barBottom"] as const).filter(k=>Math.abs(current[k]-shop[k])>1);
  if (current.text!=="Save" || !current.single || current.cut || changed.length)
    return "Save must fit one line within 1px of Shop. Saw " + JSON.stringify({shop,current,changed});
}

type Product = {
  id?: string; key: string; name: string; kind: string; addon: boolean; regular_cents: number;
  provider_ref: string; app_plan_id?: string; first_cents?: number; addon_route?: string;
  trial_days?: number; renews_into?: string;
  interval: { unit: string; count: number };
};
type Offer = {
  name: string; provider: string; status: string; mode: string; products: Product[];
  payment_settings: { plan_source: string; app_api_base: string; identity: string };
  price_lists: unknown[]; codes: unknown; settings: unknown; label_settings: unknown;
};
type Change = { name?: string; cents?: number; id?: string; app?: string; source?: string; base?: string; extra?: string };
type Write = { body: string; match: string | null; status?: number; stored?: Offer };
type Answer = (run: () => Promise<Response>) => Promise<Response | null>;
function latch() {
  let release!: () => void;
  const wait = new Promise<void>(done => { release = done; });
  return { wait, release };
}
function settings(o: Offer) {
  const { name, provider, status, mode, products, payment_settings, price_lists, codes, settings, label_settings } = o;
  return { name, provider, status, mode, products, payment_settings, price_lists, codes, settings, label_settings };
}
function replaySettings(o: Offer) {
  const value = settings(o);
  return { ...value, products: value.products.map(product => {
    if (product.name !== "Extra B") return product;
    const { id, key, ...fields } = product;
    return fields;
  }) };
}
function expected(initial: Offer, change: Change) {
  const value = settings(structuredClone(initial));
  const plan = value.products[0]!;
  if (change.name) value.name = change.name;
  if (change.cents) plan.regular_cents = change.cents;
  if (change.id) plan.provider_ref = change.id;
  if (change.app) plan.app_plan_id = change.app;
  if (change.source) value.payment_settings.plan_source = change.source;
  if (change.base) value.payment_settings.app_api_base = change.base;
  return value;
}
function verifyStored(initial: Offer, change: Change, actual: Offer, why: string) {
  const value = settings(structuredClone(actual));
  if (change.extra !== undefined) {
    const extra = value.products.find(p => p.name === "Extra B");
    check(value.products.map(p => p.name).sort(), ["Extra B","Plan A"], why + " products");
    check(extra && [extra.name, extra.kind, extra.addon, extra.regular_cents, extra.first_cents ?? null, extra.provider_ref,
      extra.app_plan_id ?? "", extra.addon_route ?? "", extra.interval],
    ["Extra B","subscription",true,999,null,OTHER,change.extra,"",{unit:"week",count:4}], why + " Extra B");
    value.products = value.products.filter(p => p.name !== "Extra B");
  }
  check(value, expected(initial, change), why + " stored settings");
}

async function buy(shop: Shop, cents: number, why: string) {
  check(shop.unknown, [], why + " before resetting");
  shop.fresh();
  const visitor = await shop.visitor("stripe");
  try {
    await visitor.email();
    await visitor.atCheckout();
    await visitor.card("good");
    const pay = await visitor.payText();
    const amount = (cents / 100).toFixed(2);
    check(pay.replaceAll(",", "").replace(/\s+/g," "), "Pay $" + amount, why + " ready Pay");
    await visitor.pay(pay);
    await visitor.thankYou();
    const subscriptions = shop.told.filter(t => t.company === "card" && t.method === "POST" && t.path === "/v1/subscriptions");
    check(subscriptions.length, 1, why + " subscriptions " + JSON.stringify(subscriptions));
    check(sold(shop.told).sort(), ["/v1/subscriptions items[0][price]=" + (cents === 999 ? OTHER : ID)], why + " server to Stripe");
    check(shop.charges(), [{ cents, currency: "usd", outcome: "paid" }], why + " charges");
    check(shop.unknown, [], why + " unrecognised requests including browser to Stripe");
  } finally { await visitor.close(); }
}

async function showPayment(page: Page) {
  if (!await address(page).count()) await tab(page,"Payment").click();
  await address(page).waitFor();
}
async function showPlans(page: Page) {
  if (!await plans(page).count()) await tab(page,"Plans").click();
  await plans(page).first().waitFor();
}
async function choice(at: Page | Locator, name: string, value: string, why: string) {
  const group = at.getByRole("group",{name,exact:true});
  const chosen = group.locator("[aria-pressed=true]:visible,[aria-checked=true]:visible,.active:visible,.selected:visible");
  const list = visible(at.getByRole("combobox",{name,exact:true}));
  const found = await list.count()
    ? await list.evaluateAll(els => els.map(e => (e as unknown as {selectedOptions:{text:string}[]}).selectedOptions[0]?.text ?? ""))
    : await chosen.allInnerTexts();
  check(found.map(clean), [value], why + " " + name);
}
const recurring = (cents: number) => {
  const amount = (cents / 100).toFixed(2);
  return `USD ${amount} today · ${amount} / 4 weeks`;
};
async function priceLine(row: Locator, expected: string, why: string) {
  const lines = visible(row.getByText(/^\s*(?:USD\s+[\d,.]+\s+(?:today|once)|Trial\s+\d+\s+days)\b/));
  const seen = await lines.evaluateAll(elements => elements.map(element => {
    const el = element as unknown as { innerText: string; ownerDocument: {
      createRange(): { selectNodeContents(node: unknown): void; getClientRects(): ArrayLike<{top:number;bottom:number;width:number}> };
    }};
    const range = el.ownerDocument.createRange();
    range.selectNodeContents(el);
    const boxes = Array.from(range.getClientRects()).filter(r=>r.width>0);
    return { text: el.innerText, single: boxes.length>0 && Math.max(...boxes.map(r=>r.top)) < Math.min(...boxes.map(r=>r.bottom)) };
  }));
  check(seen.map(line=>[clean(line.text).replace(/(\d),(?=\d{3}\b)/g,"$1"),line.single]),[[expected,true]],why + " price line in " + clean(await row.innerText()));
}
async function readPlan(row: Locator, cents: number, id: string, app: string, addon: boolean, why: string, saved = true) {
  const dollars = (cents / 100).toFixed(2);
  const summary = clean(await row.innerText());
  const amounts = summary.replaceAll(",","").match(/\b\d+\.\d{2}\b/g) ?? [];
  if (saved) {
    check([...new Set(amounts)], [dollars], why + " price line " + summary);
    await priceLine(row,recurring(cents),why);
  }
  check(await field(row,"Regular price").inputValue(), dollars, why + " regular");
  check(await field(row,"First price").inputValue(), "", why + " first");
  await choice(row,"Kind","Subscription",why);
  check(await row.locator("[name=addon]:visible").isChecked(), addon, why + " Add-on");
  const closed = !await appId(row).count();
  if (closed) await fold(row,true);
  check(await providerId(row).inputValue(), id, why + " provider ID");
  check(await appId(row).inputValue(), app, why + " app ID");
  check(await field(row,"Billing period").inputValue(), "4", why + " period");
  await choice(row,"Period unit","Weeks",why);
  await choice(row,"Renews into","None",why);
  if (addon) await choice(row,"Add-on route","None",why);
  if (closed) await fold(row,false);
}
async function readPlans(page: Page, change: Change, why: string, saved = true) {
  await showPlans(page);
  check(await field(page,"Offer name").inputValue(), change.name ?? "Shop", why + " offer name");
  const names = await plans(page).locator("[name=product_name]:visible").evaluateAll(els => els.map(e => (e as unknown as {value:string}).value));
  check([...names].sort(), change.extra === undefined ? ["Plan A"] : ["Extra B","Plan A"], why + " products");
  if (names.includes("Plan A")) await readPlan(plans(page).nth(names.indexOf("Plan A")),change.cents ?? 2499,change.id ?? ID,change.app ?? "",false,why);
  if (change.extra !== undefined && names.includes("Extra B")) await readPlan(plans(page).nth(names.indexOf("Extra B")),999,OTHER,change.extra,true,why + " Extra B",saved);
}
async function readPayment(page: Page, change: Change, why: string) {
  await showPayment(page);
  check(await address(page).inputValue(),change.base ?? APP,why + " address");
  await choice(page,"Plan source",change.source === "app_account" ? "App account" : "This offer",why);
  await choice(page,"Buyer identity","Email address",why);
}
async function unsaved(page: Page, expected: boolean, why: string) {
  const dots = await page.evaluate(`[...document.querySelectorAll('[title="Unsaved changes"]')]
    .filter(e=>e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && e.getBoundingClientRect().width>0)
    .map(e=>[getComputedStyle(e).backgroundColor,e.getBoundingClientRect().width,e.getBoundingClientRect().height])`) as [string,number,number][];
  check(dots.length, expected ? 1 : 0, why + " unsaved marks " + JSON.stringify(dots));
  if (expected) check(dots.some(([ink,width,height])=>{
    const [r=0,g=0,b=0] = (ink.match(/\d+/g) ?? []).map(Number);
    return r>g && g>b && width<=8 && height>0 && height<=8;
  }), true, why + " unsaved dot " + JSON.stringify(dots));
}
async function changed(page: Page, why: string, pending = false) {
  await Promise.all([
    page.locator('[title="Unsaved changes"]').filter({ visible: true }).first().waitFor({ timeout: 3000 }),
    pending ? undefined : page.locator("button[data-insp-host-save]:enabled").waitFor({ timeout: 3000 }),
  ]);
  const status = await page.locator("[data-insp-host-status]:visible").allInnerTexts();
  check(status.some(text => text.includes("Saved.")), false, why + " offer status " + JSON.stringify(status));
  check((await words(page)).includes("Saved."), false, why + " stale Saved.");
  await unsaved(page,true,why);
}
async function fieldRefusal(page: Page, label: "Regular price" | "App plan ID") {
  const app = label === "App plan ID";
  const seen = await page.evaluate(`(() => {
    const visible = e => e.checkVisibility({checkVisibilityCSS:true,checkOpacity:true}) && e.getBoundingClientRect().height > 0;
    const row = [...document.querySelectorAll('[data-l8-product]')].filter(visible).at(${app ? -1 : 0});
    const input = row?.querySelector('input[name="${app ? "app_plan_id" : "regular"}"]');
    if (!input || !visible(input)) return {missing: row?.innerText};
    const box = input.getBoundingClientRect();
    const notes = [...row.querySelectorAll('[role=alert],.form-error')].filter(visible).map(note => {
      const r = note.getBoundingClientRect();
      return {text:note.innerText.trim(), inLabel:!!note.closest('label'), gap:r.top-box.bottom,
        across:Math.min(box.right,r.right)-Math.max(box.left,r.left)};
    });
    return {label:input.labels?.[0]?.innerText,notes};
  })()`) as {label?:string; notes?:{text:string;inLabel:boolean;gap:number;across:number}[]};
  check(clean(seen.label ?? ""),label,"unchanged label " + JSON.stringify(seen));
  check(seen.notes?.some(n=>!n.inLabel && n.gap>=-1 && n.gap<=16 && n.across>0 && (app ? clean(n.text)===NEEDS : !!n.text)),
    true,label + " refusal under box " + JSON.stringify(seen));
}
async function press(page: Page) {
  await saveButton(page).click();
  const all = tab(page,"Save for all");
  if (await all.isVisible()) await all.click();
}
async function settled(page: Page, timeout = 3500, editedDuringSuccess = false) {
  // Old and new refusal copy both end the wait. The assertion below checks the exact new words.
  try {
    await page.waitForFunction(`(() => {
      const t=document.body.innerText;
      return !/Saving/.test(t) && (/\\bSaved\\.|not saved|not confirmed|could not save|can.t be saved|changed in another|needs its|try again|server_word_/i.test(t)
        || [...document.querySelectorAll('[role=alert]')].some(e=>e.checkVisibility() && e.innerText.trim())
        || (${editedDuringSuccess} && document.querySelector('button[data-insp-host-save]:enabled')));
    })()`, undefined, { timeout });
  } catch (error) {
    throw new Error("Save did not settle. Page said " + await words(page), { cause: error });
  }
  await paint(page);
  const text = await words(page);
  check(/server_word_|failed to fetch|unexpected token|syntaxerror|networkerror/i.test(text),false,"raw answer " + text);
  return text;
}
async function add(editor: OfferEditor, name = "Extra B", addon = true) {
  const page = editor.page;
  await showPlans(page);
  await page.locator("button:visible").filter({hasText:/^\s*\+?\s*Add product\s*$/i}).click();
  const row = plans(page).last();
  await row.locator("[name=product_name]:visible").fill(name);
  await field(row,"Regular price").fill("9.99");
  if (addon) await row.locator("label:visible").filter({hasText:/^\s*Add-on\s*$/}).click();
  await fold(row,true);
  await providerId(row).fill(OTHER);
  await readPlan(row,999,OTHER,"",addon,name,false);
  await fold(row,false);
}

const cases = [
  ["success",200,""], ["unknown code",422,REFUSED], ["no field",400,REFUSED], ["empty",400,REFUSED],
  ["not JSON",422,REFUSED], ["broken JSON",422,REFUSED], ["conflict code",422,CONFLICT],
  ["server failure",503,LOST], ["unreadable success",200,LOST], ["empty success",200,LOST], ["lost before storage",0,LOST], ["lost after storage",0,LOST],
] as const;
const bad = (code: string) => JSON.stringify({error:LEAK,message:LEAK,issues:[{path:"name",code,message:LEAK}]});
function fake(kind: string, status: number) {
  const body = kind === "unknown code" ? bad("future") : kind === "conflict code" ? bad("conflict") :
    kind === "no field" ? JSON.stringify({error:LEAK}) : kind === "empty success" ? "{}" : kind === "empty" ? "" : kind === "broken JSON" ? '{"error":"' + LEAK : LEAK;
  return new Response(body,{status, headers:{"content-type":"application/json"}});
}

for (const width of [390,1280] as const) describe(`${width}px`, () => {
  let shop: Shop | undefined, editor: OfferEditor, page: Page, initial: Offer;
  const writes: Write[] = [], releases: (() => void)[] = [];
  let next: Answer | undefined;
  const stored = async (): Promise<Offer> => JSON.parse(await shop!.storedOffer("stripe"));
  async function open(withAppId = false) {
    writes.length = 0;
    next = undefined;
    shop = await openShop({ priceRepair: { width, withAppId, async save(body, match, handle) {
      const write: Write = { body, match };
      writes.push(write);
      const once = next;
      next = undefined;
      const run = async () => {
        const response = await handle();
        write.status = response.status;
        write.stored = await stored();
        return response;
      };
      return once ? once(run) : run();
    } } });
    initial = await stored();
    check([initial.name, initial.provider, initial.mode, initial.status, initial.products.length, initial.products[0]?.regular_cents,
      initial.products[0]?.provider_ref, initial.products[0]?.app_plan_id ?? "", initial.payment_settings.plan_source,
      initial.payment_settings.identity, initial.payment_settings.app_api_base],
      ["Shop","stripe","live","active",1,2499,ID,withAppId ? A : "","offer","email",APP],"starting offer");
    editor = await shop.offerEditor("stripe");
    page = editor.page;
  }
  afterEach(async () => {
    for (const release of releases.splice(0)) release();
    if (shop) {
      check(shop.unknown, [], "unexpected requests");
      await shop.close();
      shop = undefined;
    }
  }, WAIT);
  async function save(change: Change, why: string, payment = false) {
    const before = writes.length;
    await press(page);
    const text = await settled(page);
    check(text.includes("Saved."), true, why + " " + text);
    check(writes.slice(before).map(w=>w.status),[200],why + " one write " + JSON.stringify(writes.slice(before)));
    verifyStored(initial,change,await stored(),why);
    if (payment) await readPayment(page,change,why);
    await readPlans(page,change,why);
  }
  async function reload(change: Change) {
    await editor.reload();
    await readPlans(page,change,"reload");
    await readPayment(page,change,"reload");
    verifyStored(initial,change,await stored(),"reload");
  }
  const price = () => field(plans(page).first(),"Regular price");
  const rename = (name: string) => field(page,"Offer name").fill(name);
  async function priceSaved(withApp = false) {
    await price().fill("29.99");
    await save({cents:2999, ...(withApp && {app:A})},"first price");
  }

  for (const run of ["price","price and ID","Extra B"]) it("T148.1 row 1 " + run + " then Spring, buy twice", async () => {
    await open();
    const change: Change = run === "price" ? {cents:2999} : run === "Extra B" ? {extra:""} : {cents:999,id:OTHER};
    if (run === "Extra B") await add(editor);
    else {
      await price().fill(run === "price" ? "29.99" : "9.99");
      if (change.id) {
        const row = plans(page).first();
        await fold(row,true);
        await providerId(row).fill(OTHER);
      }
    }
    const charged = change.id ? 999 : 2499;
    await save(change,run);
    await buy(shop!,charged,"first");
    await rename("Spring");
    await changed(page,"Spring");
    change.name = "Spring";
    await save(change,"second");
    await buy(shop!,charged,"second");
    await reload(change);
  }, WAIT);

  it("T148.1 row 1 price lines for a first price, trial, renewal and one-time add-on", async () => {
    await open();
    // Keep Plan A as the only checkout choice. The other plans exercise the four other summaries.
    const row = plans(page).last();
    await add(editor,"Intro",false);
    await field(row,"Regular price").fill("24.99");
    await field(row,"First price").fill("9.99");
    await add(editor,"Trial",false);
    await field(row,"Regular price").fill("24.99");
    await fold(row,true);
    await row.locator("[name=trial_days]:visible").fill("7");
    await fold(row,false);
    await add(editor,"Starter",false);
    await fold(row,true);
    await field(row,"Billing period").fill("1");
    await field(row,"Billing period").blur();
    await field(row,"Renews into").selectOption({label:"Plan A"});
    await fold(row,false);
    await add(editor);
    await field(row,"Regular price").fill("24.00");
    const kind = visible(row.getByRole("combobox",{name:"Kind",exact:true}));
    if (await kind.count()) await kind.selectOption("one_time");
    else await row.getByRole("group",{name:"Kind",exact:true}).getByText(/^One.time$/i).click();
    await press(page);
    const result = await settled(page);
    check(result.includes("Saved."),true,"price lines " + result);
    check(writes.map(w=>w.status),[200],"one write for price lines " + JSON.stringify(writes));
    const saved = await stored();
    const [plan,intro,trial,starter,once] = saved.products;
    check(plan,initial.products[0],"checkout plan unchanged");
    check([intro?.regular_cents,intro?.first_cents,trial?.regular_cents,trial?.trial_days,starter?.regular_cents,
      starter?.renews_into,once?.kind,once?.regular_cents],[2499,999,2499,7,999,plan?.key,"one_time",2400],"stored prices");
    const lines = [recurring(2499),"USD 9.99 today · 24.99 / 4 weeks","Trial 7 days, USD 24.99 / 4 weeks",
      "USD 9.99 today · then 24.99 / 4 weeks","USD 24.00 once"];
    const read = async () => {
      check(await plans(page).count(),lines.length,"plans with price lines");
      for (const [index,line] of lines.entries()) await priceLine(plans(page).nth(index),line,line);
    };
    await read();
    await buy(shop!,2499,"price lines");
    await editor.reload();
    await read();
  }, WAIT);

  for (const run of ["Plan source","App API base URL"]) it("T148.1 row 2 price then " + run + ", buy twice", async () => {
    await open(true);
    await priceSaved(true);
    await buy(shop!,2499,"first");
    const change: Change = {app:A,cents:2999};
    if (run === "Plan source") {
      await editor.planSource("App account");
      change.source = "app_account";
    } else {
      await showPayment(page);
      await address(page).fill(SECOND);
      change.base = SECOND;
    }
    await changed(page,run);
    await save(change,run,true);
    await buy(shop!,2499,"second");
    await reload(change);
  }, WAIT);

  for (const [kind,status,message] of cases) it("T148.1 row 3 Spring pending, type May, " + kind, async () => {
    await open();
    await priceSaved();
    await rename("Spring");
    const start = writes.length, arrived = latch(), viewed = latch(), late = latch(), finished = latch();
    releases.push(viewed.release,late.release);
    const commits = kind === "success" || kind === "lost after storage" || kind === "unreadable success" || kind === "empty success";
    next = async run => {
      const response = commits ? await run() : null;
      arrived.release();
      try {
        await Promise.all([new Promise(done=>setTimeout(done,5000)),viewed.wait]);
        if (!status) { await late.wait; return response; }
        return kind === "success" ? response : fake(kind,status);
      } finally { finished.release(); }
    };
    await press(page);
    await expect.poll(() => writes.length, {timeout:4000,message:"Spring was never submitted"}).toBeGreaterThan(start);
    await arrived.wait;
    const button = await saveButton(page).boundingBox();
    if (button) await page.mouse.click(button.x + button.width/2,button.y + button.height/2);
    else throw new Error("Save disappeared while pending " + await words(page));
    await rename("May");
    await changed(page,"May during Save",true);
    if (kind === "success") await design(page,"offer-plans","pending");
    const spring = {name:"Spring",cents:2999};
    const after = commits ? spring : {cents:2999};
    verifyStored(initial,after,await stored(),"while held");
    check(writes.length-start,1,"pending presses " + JSON.stringify(writes.slice(start)));
    const first = writes[start]!;
    const body = JSON.parse(first.body);
    check([body.name,body.products?.[0]?.regular_cents],["Spring",2999],"Spring submission " + first.body);
    // Saving Spring can finish silently because May is still dirty. Observe delivery before
    // accepting an enabled Save in that case, even if the button stayed enabled throughout.
    const delivered = kind === "success" ? page.waitForEvent("requestfinished", {
      predicate: request => request.method() === "PUT" && new URL(request.url()).pathname.includes("/dyn/l8/offers/"),
      timeout: 10_000,
    }) : undefined;
    viewed.release();
    if (status) await Promise.all([finished.wait,delivered]);
    const reply = await settled(page,status ? 3000 : 18_000,kind === "success");
    if (message) check(reply.includes(message),true,kind + " " + reply);
    await changed(page,kind);
    check(writes.length-start,1,"one Spring " + JSON.stringify(writes.slice(start)));
    verifyStored(initial,after,await stored(),kind);
    check(await field(page,"Offer name").inputValue(),"May",kind);
    check(await price().inputValue(),"29.99",kind);
    await priceLine(plans(page).first(),recurring(2999),kind);
    if (kind === "lost after storage" || kind === "unknown code" || kind === "conflict code")
      await design(page,"offer-plans",kind === "unknown code" ? "server-refused" : kind === "conflict code" ? "conflict" : "lost");

    await press(page);
    const retried = await settled(page);
    check(retried.includes("Saved."),true,"May retry " + retried);
    const subsequent = writes.slice(start+1);
    if (message === LOST) {
      check([subsequent[0]?.body,subsequent[0]?.match],[first.body,first.match],"identical retry");
      if (subsequent[0]?.stored) verifyStored(initial,spring,subsequent[0].stored,"replay");
    }
    check(subsequent.map(w=>w.status),message === LOST ? [200,200] : [200],"retry " + JSON.stringify(subsequent));
    const may = {name:"May",cents:2999};
    verifyStored(initial,may,await stored(),"May retry");
    await priceLine(plans(page).first(),recurring(2999),"May retry");
    late.release();
    await finished.wait;
    await paint(page);
    await readPlans(page,may,"late response");
    await reload(may);
  }, WAIT);

  it("T148.2 row 1 App plan ID and source together", async () => {
    await open();
    await editor.type("Plan A","App plan ID",A);
    await editor.planSource("App account");
    const change = {app:A,source:"app_account"};
    await save(change,"both in one",true);
    await reload(change);
  }, WAIT);

  it("T148.2 row 2 refusal at Extra B with More shut, then save it once", async () => {
    await open();
    await editor.type("Plan A","App plan ID",A);
    await save({app:A},"Plan A ID");
    await editor.reload();
    await editor.planSource("App account");
    const change = {app:A,source:"app_account"};
    await save(change,"Plan source",true);
    await editor.reload();
    const before = await shop!.storedOffer("stripe");
    await add(editor);
    const extra = plans(page).last();
    check(await appId(extra).count(),0,"initially closed");
    await press(page);
    const text = await settled(page);
    check(text.includes("Saved."),false,"refusal " + text);
    check(clean(await extra.innerText()).includes(NEEDS),true,"Extra B " + await extra.innerText() + " page " + text);
    check(await shop!.storedOffer("stripe"),before,"refused offer unchanged");
    await design(page,"offer-extra-refused");
    await changed(page,"refusal");
    await fold(extra,true);
    await fieldRefusal(page,"App plan ID");
    await readPlans(page,{...change,extra:""},"refused draft",false);
    await appId(extra).fill(B);
    const corrected = {...change,extra:B};
    await save(corrected,"corrected");
    check((await words(page)).includes(NEEDS),false,"obsolete refusal");
    await reload(corrected);
  }, WAIT);

  // One session, two tabs. The competing edit goes through its own loaded editor.
  for (const same of [true,false]) it("T148.1 row 3 second tab, " + (same ? "same setting keeps Spring" : "different setting keeps 9.99"), async () => {
    await open();
    await priceSaved();
    await rename("May");
    const otherEdit = same ? {cents:2999,name:"Spring"} : {cents:999};
    const other = await page.context().newPage();
    other.setDefaultTimeout(6000);
    try {
      await other.goto(page.url());
      await plans(other).first().waitFor();
      if (same) await field(other,"Offer name").fill("Spring");
      else await field(plans(other).first(),"Regular price").fill("9.99");
      await press(other);
      const said = await settled(other);
      check(said.includes("Saved."),true,"other tab " + said);
      await readPlans(other,otherEdit,"other tab");
    } finally { await other.close(); }
    verifyStored(initial,otherEdit,await stored(),"other tab");
    // T278 rejects stale offers even when the windows edited different settings.
    const before = writes.length;
    await press(page);
    const result = await settled(page);
    check(writes.slice(before).map(w => w.status),[412],"older draft refused");
    check(result.includes("Saved."),false,"older draft " + result);
    check(result.includes(CONFLICT),true,"revision conflict " + result);
    await unsaved(page,true,"older draft retained");
    const older = {name:"May",cents:2999};
    verifyStored(initial,otherEdit,await stored(),"newer offer survives stale Save");
    check(await field(page,"Offer name").inputValue(),"May","draft name");
    check(await price().inputValue(),"29.99","draft price");
    await design(page,"offer-plans",same ? "other-name" : "other-price");
    await readPlans(page,older,"older draft");
    await reload(otherEdit);
  },WAIT);

  it("T148.1 row 3 lost Spring, undo, correcting Save refused, then ordinary Save", async () => {
    await open();
    await priceSaved();
    await rename("Spring");
    next = async run => { await run(); return null; };
    await press(page);
    const lost = await settled(page);
    check(lost.includes(LOST),true,"answer lost " + lost);
    const spring = {cents:2999,name:"Spring"};
    verifyStored(initial,spring,await stored(),"lost answer");
    await priceLine(plans(page).first(),recurring(2999),"lost answer");
    await rename("Shop");
    await changed(page,"name taken back");
    const start = writes.length;
    next = async run => {
      const reply = await run();
      next = async () => fake("unknown code",422);
      return reply;
    };
    await press(page);
    const result = await settled(page);
    check(result.includes(REFUSED),true,"correction " + result);
    check(writes.slice(start).map(w=>w.status),[200,undefined],"replay and correction " + JSON.stringify(writes.slice(start)));
    check(writes[start]?.body,writes[start-1]?.body,"same Spring");
    verifyStored(initial,spring,await stored(),"correction refused");
    await priceLine(plans(page).first(),recurring(2999),"correction refused");
    await changed(page,"correction refused");
    check(await field(page,"Offer name").inputValue(),"Shop","draft taken back");
    await rename("May");
    await save({name:"May",cents:2999},"ordinary");
    await reload({name:"May",cents:2999});
  },WAIT);

  it("T148.1 row 3 retry a refused replay and save only the present draft", async () => {
    await open();
    await add(editor);
    next = async () => null;
    await press(page);
    const lost = await settled(page);
    check(lost.includes(LOST),true,"lost before storage " + lost);
    verifyStored(initial,{},await stored(),"lost before storage");
    await rename("Spring");
    next = async () => fake("no field",400);
    await press(page);
    const result = await settled(page);
    check(result.includes(REFUSED),true,"replay refused " + result);
    check(writes[1]?.body,writes[0]?.body,"replay of Extra B");
    verifyStored(initial,{},await stored(),"nothing stored");
    await changed(page,"after sure refusal");
    await rename("May");
    await save({extra:"",name:"May"},"present draft");
    await reload({extra:"",name:"May"});
  },WAIT);

  it("T148.1 row 3 save Extra B, lose reply and retry without duplicating it", async () => {
    await open();
    await add(editor);
    next = async run => { await run(); return null; };
    await press(page);
    const lost = await settled(page);
    check(lost.includes(LOST),true,"lost after storage " + lost);
    const first = await stored();
    verifyStored(initial,{extra:""},first,"stored once");
    await changed(page,"lost Extra B");
    await press(page);
    const retried = await settled(page);
    check(retried.includes("Saved."),true,"Extra B retry " + retried);
    check(writes.map(w=>w.body),[writes[0]?.body,writes[0]?.body],"same request");
    const again = await stored();
    verifyStored(initial,{extra:""},again,"retry stored once");
    check(replaySettings(again),replaySettings(first),"same products except generated Extra B ID and key");
    await readPlans(page,{extra:""},"retry");
    await reload({extra:""});
  },WAIT);

  it("T148.1 row 3 stored plan survives failed reads and an extra response field", async () => {
    await open();
    await price().fill("29.99");
    await page.route("**/api/admin/leadgen/dyn/l8/offers/**", route => route.request().method() === "GET"
      ? route.fulfill({status:503,body:LEAK}) : route.fallback());
    next = async run => {
      const reply = await run();
      const doc = await reply.json() as Offer;
      const headers = new Headers(reply.headers);
      headers.delete("content-length");
      return Response.json({...doc,server_added:LEAK},{status:reply.status,headers});
    };
    await save({cents:2999},"reply with an added field");
    await rename("Spring");
    await save({name:"Spring",cents:2999},"after failed reads");
    await page.unroute("**/api/admin/leadgen/dyn/l8/offers/**");
    await reload({name:"Spring",cents:2999});
  },WAIT);

  it("T148.1 row 1 Design Phone and computer offer-plans long name " + width, async () => {
    await open();
    await price().fill("29.99");
    await expect.poll(() => saveButton(page).isEnabled()).toBe(true);
    check(await field(page,"Offer name").inputValue(),"Shop","short name");
    await design(page,"offer-plans","shop");
    const short = await saveLine(page);
    const rule = "Phone and computer", where = "offer-plans long name " + width;
    check(saveLineProblem(short,short),undefined,"Design " + rule + " Shop " + width);
    const long = "Long" + "W".repeat(76);
    await rename(long);
    check(await field(page,"Offer name").inputValue(),long,"80 letters");
    await design(page,"offer-plans","long-name");
    check(await saveButton(page).isEnabled(),true,"Save with 80 letters");
    check(writes.length,0,"draft only");
    const actual = saveLineProblem(short,await saveLine(page));
    check(actual,undefined,"Design " + rule + " " + where);

    const save = await saveButton(page).elementHandle();
    if (!save) throw new Error(where + " missing Save");
    const css = await save.getAttribute("style");
    try {
      await save.evaluate(el => {
        el.style.setProperty("transition","none","important");
        el.style.setProperty("position","relative","important");
        el.style.setProperty("top","24px","important");
        el.style.setProperty("max-width","16px","important");
        el.style.setProperty("overflow","hidden","important");
      });
      const red = saveLineProblem(short,await saveLine(page));
      if (red && red!==actual) noteBreak(rule,where + " lower and squeeze Save",red);
      check(!!red && red!==actual,true,where + " missed displaced Save");
    } finally {
      await save.evaluate((el,old) => old===null ? el.removeAttribute("style") : el.setAttribute("style",old),css);
      await paint(page);
    }
  },WAIT);

  it("T148.1 Browse IDs shows and focuses the first plan list in More", async () => {
    await open();
    const row = plans(page).first();
    const browse = row.getByRole("button", { name: "Browse IDs", exact: true });
    check(await row.locator("details.builder-more:not([open])").count(), 1, "More starts closed");
    check(await browse.count(), 0, "Browse IDs stays with its fields inside More");
    await fold(row,true);
    await browse.click();
    const first = row.locator("select[data-l8-id-picker]").first();
    await first.waitFor();
    await paint(page);
    check(await first.locator(`option[value="${OTHER}"]`).count(), 1, "another provider price is available");
    check(await first.evaluate((el: any) => {
      const doc = el.ownerDocument, r = el.getBoundingClientRect();
      const x = r.left + r.width / 2;
      return { focused: doc.activeElement === el, inMore: !!el.closest("details[open]"),
        inView: [r.top + 2, r.bottom - 2].every(y => doc.elementFromPoint(x,y) === el) };
    }), { focused: true, inMore: true, inView: true }, "first list after Browse IDs without another action");
  },WAIT);

  // An active saved offer always has a plan. Exercise empty inputs, then the local list
  // of provider IDs, and several products with the full 80-character name.
  it("T148.1 row 1 Design empty, lists and many plans " + width, async () => {
    await open();
    const row = plans(page).first();
    await fold(row,true);
    await row.locator('[data-l8-action="open-id-lists"]:visible').click();
    await row.locator("select[data-l8-id-picker]:visible").first().waitFor();
    await design(page,"offer-plan-more","lists");
    const typeId = row.locator('[data-l8-action="type-id"]:visible');
    const button = await typeId.elementHandle();
    const where = "offer-plan-more lists " + width;
    if (!button) throw new Error(where + " missing return button");
    const caption = await button.innerText();
    const problem = (seen: string) => clean(seen)==="Type ID instead" ? undefined
      : "Expected Type ID instead, saw " + JSON.stringify(seen);
    const actual = problem(caption);
    check(actual,undefined,"Design Words " + where);
    const planted = "Type the ID instead";
    const setText = (text: string) => button.evaluate((el,value) => { el.textContent=value; },text);
    try {
      await setText(planted);
      await paint(page);
      const red = problem(await button.innerText());
      if (red && red!==actual) noteBreak("Words",where + " four-word return button",red);
      check(!!red && red!==actual,true,where + " missed " + planted);
    } finally {
      await setText(caption);
    }
    await typeId.click();
    await providerId(row).fill("");
    await design(page,"offer-plan-more","empty");
    await providerId(row).fill(ID);
    await showPayment(page);
    await address(page).fill("");
    await design(page,"offer-payment","empty");
    await address(page).fill(APP);
    await showPlans(page);
    await fold(row,false);
    await rename("");
    await design(page,"offer-plans","empty");
    await rename("Long " + "A".repeat(75));
    for (const letter of ["B","C","D","E","F"]) await add(editor,"Long " + letter.repeat(75));
    await design(page,"offer-plans","many");
    await fold(row,true);
    await design(page,"offer-plan-more","many");
    await showPayment(page);
    await design(page,"offer-payment","many");
  },WAIT);

  // Each tab shares the offer Save. Keep the tab and the fold in place across each response.
  for (const screen of ["offer-plan-more","offer-payment"] as const)
    it("T148.1 row 3 Design " + screen + " pending, lost, refused and conflict " + width, async () => {
      await open();
      const payment = screen === "offer-payment";
      if (payment) await showPayment(page);
      else await fold(plans(page).first(),true);
      const input = payment ? address(page) : appId(plans(page).first());
      const value = payment ? SECOND : A;
      const original = payment ? APP : "";
      await input.fill(value);
      const gate = latch();
      releases.push(gate.release);
      next = async run => {
        await run();
        await gate.wait;
        return null;
      };
      await press(page);
      await expect.poll(()=>writes[0]?.status,{timeout:4000,message:"handler before loss"}).toBe(200);
      const committed = payment ? {base:SECOND} : {app:A};
      verifyStored(initial,committed,await stored(),"sent");
      await input.fill(original);
      await design(page,screen,"pending");
      gate.release();
      const lost = await settled(page);
      check(lost.includes(LOST),true,"lost " + lost);
      await changed(page,"lost in " + screen);
      await design(page,screen,"lost");
      next = async run => {
        const replay = await run();
        next = async () => fake("unknown code",422);
        return replay;
      };
      await press(page);
      const refused = await settled(page);
      check(refused.includes(REFUSED),true,"refused " + refused);
      verifyStored(initial,committed,await stored(),"refused");
      await design(page,screen,"server-refused");
      next = async () => fake("conflict code",422);
      await press(page);
      const conflict = await settled(page);
      check(conflict.includes(CONFLICT),true,"conflict " + conflict);
      verifyStored(initial,committed,await stored(),"conflict");
      await design(page,screen,"conflict");
    },WAIT);

  it("T148.1 row 1 Design offer-plans, offer-plan-more and offer-payment " + width, async () => {
    await open();
    await design(page,"offer-plans");
    await fold(plans(page).first(),true);
    await design(page,"offer-plan-more");
    await showPayment(page);
    await design(page,"offer-payment");
    await showPlans(page);
    await rename("Spring");
    await fold(plans(page).first(),false);
    await design(page,"offer-plans","typed");
    await fold(plans(page).first(),true);
    await appId(plans(page).first()).fill(A);
    await design(page,"offer-plan-more","typed");
    await showPayment(page);
    await address(page).fill(SECOND);
    await design(page,"offer-payment","typed");
    await press(page);
    const text = await settled(page);
    check(text.includes("Saved."),true,"saved " + text);
    verifyStored(initial,{name:"Spring",app:A,base:SECOND},await stored(),"saved");
    await design(page,"offer-payment","saved");
    await showPlans(page);
    await fold(plans(page).first(),false);
    await priceLine(plans(page).first(),recurring(2499),"saved from Payment");
    await design(page,"offer-plans","saved");
    await fold(plans(page).first(),true);
    await design(page,"offer-plan-more","saved");
    await price().fill("");
    await changed(page,"empty price");
    const count = writes.length;
    await press(page);
    const refused = await settled(page);
    check(refused.includes("Saved."),false,"empty price " + refused);
    await fieldRefusal(page,"Regular price");
    verifyStored(initial,{name:"Spring",app:A,base:SECOND},await stored(),"empty price");
    const state = count === writes.length ? "page-refused" : "empty-price-refused";
    await design(page,"offer-plan-more",state);
    await fold(plans(page).first(),false);
    await design(page,"offer-plans",state);
    await price().fill("24.99");
    await showPayment(page);
    await address(page).fill("invalid");
    const before = writes.length;
    await press(page);
    const invalid = await settled(page);
    check(invalid.includes("Saved."),false,"invalid address " + invalid);
    verifyStored(initial,{name:"Spring",app:A,base:SECOND},await stored(),"invalid address");
    await design(page,"offer-payment",before === writes.length ? "page-refused" : "address-refused");
  },WAIT);
});
