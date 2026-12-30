import { until } from "./helpers/page-ready";
import { afterEach, describe, expect, it } from "vitest";
import type { Locator, Page } from "playwright";
import { breakIt, judge, noteBreak, picture, twice, type Finding } from "./helpers/cms-design";
import { openShop, type OfferEditor, type Shop } from "./helpers/dyn-t29-shop";

const WAIT = 39_000;
const LOST = "Save not confirmed. Try again.";
const SAVED = "Saved.";
const CONFLICT = "Changed in another window. Copy your change, reload, then save again.";
const APP = "https://app-account.example.com";
const ID = "price_t29plana";
const ids = { Month: "price_t168month", Week: "price_t168week" };
const SAVE = "button[data-insp-host-save]";
const ROW = "[data-l8-product]";
const clean = (s: string) => s.replace(/\s+/g, " ").trim();
const visible = (at: Locator) => at.filter({ visible: true });
const field = (at: Locator | Page, label: string) => visible(at.getByLabel(label, { exact: true }));
const button = (page: Page, name: string) => page.locator("button:visible").filter({ hasText: new RegExp("^\\s*" + name + "\\s*$") }).first();
const save = (page: Page) => visible(page.locator(SAVE));
const plans = (page: Page) => visible(page.locator(ROW));
const more = (row: Locator) => row.locator("summary:visible").filter({ hasText: /^\s*More\s*$/ });
const providerId = (row: Locator) => row.locator("input[name=provider_ref]:visible");
const appId = (row: Locator) => row.locator("input[name=app_plan_id]:visible");
const trial = (row: Locator) => row.locator("[name=trial_days]:visible");
const productName = (row: Locator) => row.locator("[name=product_name]:visible");
const offerName = (page: Page) => field(page, "Offer name");
const text = async (page: Page) => clean(await page.locator("body").innerText());
const frames = "new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))";
const paint = async (page: Page) => { await page.evaluate(frames); };

function check(actual: unknown, expected: unknown, why: string) {
  expect.soft(actual, why + " saw " + JSON.stringify(actual)).toEqual(expected);
}
async function fold(row: Locator, open: boolean) {
  if (await appId(row).isVisible() !== open) await more(row).click();
  await appId(row).waitFor({ state: open ? "visible" : "hidden" });
}

type Plan = {
  key: string; name: string; kind: string; addon: boolean; regular_cents: number; provider_ref: string;
  app_plan_id?: string; first_cents?: number; trial_days?: number; addon_route?: string;
  interval: { unit: string; count: number }; renews_into?: string;
};
type Offer = {
  name: string; mode: string; status: string; provider: string; products: Plan[];
  payment_settings: { plan_source: string; identity: string; app_api_base: string };
};
type Write = { body: string; match: string | null; status: number; stored: Offer };
type Transform = (reply: Response) => Promise<Response | null>;

function product(offer: Offer, name: string) {
  const plan = offer.products.find(p => p.name === name);
  if (!plan?.key) throw new Error("Missing " + name + " or its key in " + JSON.stringify(offer.products));
  return plan;
}

// Read the real GET, independently of both the editor and the possibly damaged PUT response.
function storedValues(offer: Offer, why: string, full: boolean, route = "", name = "Shop") {
  const payment = offer.payment_settings;
  check([offer.name, offer.provider, offer.mode, offer.status, payment?.plan_source, payment?.identity, payment?.app_api_base],
    [name, "stripe", "live", "active", "offer", "email", APP], why + " offer");
  const month = offer.products.find(p => p.name === "Month");
  if (full) {
    check(new Set(offer.products.map(p => p.key)).size, 3, why + " distinct keys " + JSON.stringify(offer.products));
    check(!!month?.key, true, why + " Month has a key");
  }
  const rows = offer.products.map(p => [p.name, p.kind, p.addon, p.regular_cents, p.first_cents ?? null,
    p.trial_days ?? 0, p.provider_ref, p.app_plan_id ?? "", p.addon_route ?? "", p.interval?.count, p.interval?.unit, p.renews_into ?? ""]);
  const expected = [["Plan A", "subscription", false, 2499, full ? 999 : null, full ? 7 : 0,
    ID, "app_plan_a", route, 4, "week", ""]];
  if (full) expected.push(
    ["Month", "subscription", false, 1999, null, 0, ids.Month, "", "", 4, "week", ""],
    ["Week", "subscription", false, 999, null, 0, ids.Week, "", "", 1, "week", month?.key ?? "missing Month"]);
  check(rows, expected, why + " stored plans");
}

type RouteName = "None" | "Special add-on" | "Feature unlock";
const routeBar = (row: Locator) => row.locator("button:visible").filter({ hasText: /^\s*Special add-on\s*$/ }).locator("..");
const routeButton = (row: Locator, name: RouteName) => routeBar(row).locator("button:visible").filter({ hasText: new RegExp("^\\s*" + name + "\\s*$") });
async function readRoute(row: Locator, want: RouteName, why: string, locked?: boolean) {
  await fold(row, true);
  await paint(row.page());
  const bar = routeBar(row);
  const names = (await bar.locator("button:visible").allInnerTexts()).map(clean);
  check(names.sort(), ["Feature unlock", "None", "Special add-on"], why + " Add-on route");
  const painted = await bar.locator("button:visible").evaluateAll(buttons => buttons.map(button => ({
    name: button.innerText.trim(), ink: button.ownerDocument.defaultView!.getComputedStyle(button).backgroundColor,
  })));
  check(painted.filter(b => b.ink === "rgb(27, 58, 92)").map(b => b.name), [want],
    why + " selected route " + JSON.stringify(painted));
  const none = routeButton(row, "None");
  if (locked !== undefined && await none.count() === 1) check(await none.isDisabled(), locked, why + " None disabled");
}

async function add(page: Page, name: keyof typeof ids) {
  await page.locator("button:visible").filter({ hasText: /^\s*\+?\s*Add product\s*$/i }).click();
  const row = plans(page).last();
  await productName(row).fill(name);
  const price = name === "Month" ? "19.99" : "9.99";
  await field(row, "Regular price").fill(price);
  await fold(row, true);
  await providerId(row).fill(ids[name]);
  const period = field(row, "Billing period");
  if (name === "Week") {
    await period.fill("1");
    await period.blur();
    await field(row, "Renews into").selectOption({ label: "Month" });
  }
  check([await field(row, "Regular price").inputValue(), await period.inputValue(),
    await row.locator("[name=addon]:visible").isChecked()], [price, name === "Month" ? "4" : "1", false], name);
  await fold(row, false);
}

async function draft(page: Page) {
  const a = plans(page).first();
  await field(a, "First price").fill("9.99");
  await fold(a, true);
  await trial(a).fill("7");
  await routeButton(a, "Special add-on").click();
  await fold(a, false);
  await add(page, "Month");
  await add(page, "Week");
}

// Record displayed values, including defaults and the operator's own names. A new plan's temporary
// key becomes a stored key, so compare the visible option, never the option's value or the hidden select.
async function boxes(at: Locator) {
  const drawn = visible(at.locator("input,textarea,select,button[aria-pressed=true],[role=radio][aria-checked=true]"));
  return drawn.evaluateAll(controls => controls.map(element => {
    const e = element as unknown as {
      tagName: string; name: string; type: string; checked: boolean; selectedOptions: { text: string }[];
      value: string; innerText: string;
    };
    const value = e.tagName === "SELECT" ? e.selectedOptions[0]?.text :
      e.type === "checkbox" || e.type === "radio" ? e.checked :
      e.tagName === "INPUT" || e.tagName === "TEXTAREA" ? e.value : e.innerText.trim();
    return [e.name || e.tagName, value];
  }));
}
async function readDraft(page: Page, why: string, saved: boolean) {
  const rows = plans(page);
  const values = [];
  check(await offerName(page).inputValue(), "Shop", why + " offer name");
  check(await rows.count(), 3, why + " plans");
  for (const [i, name, price, period, id, renewal] of [
    [0, "Plan A", "24.99", "4", ID, "None"],
    [1, "Month", "19.99", "4", ids.Month, "None"],
    [2, "Week", "9.99", "1", ids.Week, "Month"],
  ] as const) {
    const row = rows.nth(i);
    await fold(row, true);
    if (i === 0) {
      await readRoute(row, "Special add-on", why, saved ? true : undefined);
      check(await trial(row).inputValue(), "7", why + " Trial days");
    }
    const renews = field(row, "Renews into");
    check([await productName(row).inputValue(), await row.locator("[name=addon]:visible").isChecked(),
      await field(row, "Regular price").inputValue(), await field(row, "First price").inputValue(),
      await field(row, "Billing period").inputValue(), await providerId(row).inputValue(), await appId(row).inputValue(),
      await renews.locator("option:checked").allTextContents()],
    [name, false, price, i ? "" : "9.99", period, id, i ? "" : "app_plan_a", [renewal]], why + " " + name);
    values.push(await boxes(row));
    await fold(row, false);
  }
  const closed = await boxes(page.locator("body"));
  await button(page, "Payment").click();
  const address = visible(page.locator("input[name=app_api_base]").or(page.getByLabel(/app (api|address|url)/i)));
  check(await address.inputValue(), APP, why + " App address");
  for (const [name, choice] of [["Plan source", "This offer"], ["Buyer identity", "Email address"]] as const) {
    const list = visible(page.getByRole("combobox", { name, exact: true }));
    const group = page.getByRole("group", { name, exact: true });
    const picked = await list.count() ? await list.locator("option:checked").allTextContents()
      : await group.locator("[aria-pressed=true]:visible,[aria-checked=true]:visible,.active:visible,.selected:visible").allInnerTexts();
    check(picked.map(clean), [choice], why + " " + name);
  }
  const payment = await boxes(page.locator("body"));
  await button(page, "Plans").click();
  await rows.first().waitFor();
  return { closed, values, payment };
}

async function dot(page: Page, dirty: boolean, why: string) {
  const marks = await page.evaluate(`[...document.querySelectorAll('[title="Unsaved changes"]')]
    .filter(e=>e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && e.getBoundingClientRect().width>0)
    .map(e=>[getComputedStyle(e).backgroundColor,e.getBoundingClientRect().width,e.getBoundingClientRect().height])`) as [string,number,number][];
  check(marks.length, dirty ? 1 : 0, why + " unsaved marks " + JSON.stringify(marks));
  if (dirty) check(marks.some(([ink,w,h]) => {
    const [r=0,g=0,b=0] = (ink.match(/\d+/g) ?? []).map(Number);
    return r > g && g > b && w <= 8 && h > 0 && h <= 8;
  }), true, why + " orange dot " + JSON.stringify(marks));
}

async function outcome(page: Page, message: string, dirty: boolean, why: string) {
  const said = await text(page);
  check(said.includes(SAVED), message === SAVED, why + " Saved. in " + said);
  check(said.includes(LOST), message === LOST, why + " unconfirmed in " + said);
  if (message) check(said.includes(message), true, why + " " + message + " in " + said);
  check(/server_word_|failed to fetch|unexpected token|syntaxerror|networkerror/i.test(said), false, why + " raw answer " + said);
  await dot(page, dirty, why);
  if (dirty && message !== CONFLICT) check(await save(page).isEnabled(), true, why + " Save enabled");
}

type Damage = [string, (offer: Offer) => void];
function omit<T extends object>(target: T, key: keyof T) {
  if (target[key] == null) throw new Error("Cannot remove " + String(key) + " from " + JSON.stringify(target));
  delete target[key];
}
const damages: Damage[] = [
  ["payment settings", o => omit(o, "payment_settings")],
  ["Plan source", o => omit(o.payment_settings, "plan_source")],
  ["Buyer identity", o => omit(o.payment_settings, "identity")],
  ["App address", o => omit(o.payment_settings, "app_api_base")],
  ["Price ID", o => omit(product(o, "Plan A"), "provider_ref")],
  ["Regular price", o => omit(product(o, "Plan A"), "regular_cents")],
  ["First price", o => omit(product(o, "Plan A"), "first_cents")],
  ["Trial days", o => omit(product(o, "Plan A"), "trial_days")],
  ["App plan ID", o => omit(product(o, "Plan A"), "app_plan_id")],
  ["Add-on route", o => omit(product(o, "Plan A"), "addon_route")],
  ["Billing period", o => omit(product(o, "Plan A").interval, "count")],
  ["Renews into", o => omit(product(o, "Week"), "renews_into")],
  ["Regular price 19.99", o => { product(o, "Plan A").regular_cents = 1999; }],
  ["First price 8.99", o => { product(o, "Plan A").first_cents = 899; }],
  ["Week into Plan A", o => { product(o, "Week").renews_into = product(o, "Plan A").key; }],
  ["Plan source App account", o => { o.payment_settings.plan_source = "app_account"; }],
];

function latch() {
  let release!: () => void;
  const wait = new Promise<void>(done => { release = done; });
  return { wait, release };
}

// The offer is its own form. There is no funnel tab strip, part inspector or visitor canvas.
type Screen = "offer-plans" | "offer-plan-more";
const rules = ["Layout", "One place", "Words", "Controls", "Look", "Minimal", "Phone and computer"];

// Judge the opened product independently of the other rows. Each plan owns its own price and IDs.
async function offerRules(page: Page, screen: Screen, index: number): Promise<Finding[]> {
  const result = await page.evaluate(`(async () => {
    const rect = e => e.getBoundingClientRect();
    const drawn = e => e.checkVisibility({checkOpacity:true, checkVisibilityCSS:true}) && rect(e).height>1;
    const all = (root, query) => [...root.querySelectorAll(query)].filter(drawn);
    const text = e => (e.innerText || '').replace(/\\s+/g,' ').trim();
    const root = document.querySelector('[data-builder]') || document.body;
    const rows = all(root,'[data-l8-product]');
    const row = rows[${index}], more = ${screen === "offer-plan-more"};
    const problems = [], say = (rule,says) => problems.push({rule,says});
    const save = all(document,'button[data-insp-host-save]')[0];
    if (!save) say('Layout','missing Save');
    else {
      const head = save.closest('.builder-head') || root;
      const r = rect(save);
      const line = all(head,'a,button,h1,h2,b,strong,small,span,div,[role=status]').filter(e =>
        !e.contains(save) && rect(e).height<=Math.max(52,r.height+16) &&
        Math.min(r.bottom,rect(e).bottom)-Math.max(r.top,rect(e).top)>1);
      const names = line.map(e=>[text(e),e.title,e.getAttribute('aria-label')].filter(Boolean).join(' '));
      const missing = [];
      if (!line.some(e=> (e.getAttribute('aria-label') || text(e) || e.title)==='Back to Product offers')) missing.push('Back');
      if (!names.some(n=>/Shop|Spring|May|Long|…|Product offer/i.test(n) && !/Back to Product offers/i.test(n))) missing.push('name');
      if (!names.some(n=>/\\b(active|draft|archived)\\b/i.test(n))) missing.push('status');
      if (!/save|saving/i.test(text(save)+' '+save.getAttribute('aria-label'))) missing.push('Save');
      if (r.bottom+scrollY>190 && r.bottom>190 || head!==root && drawn(head) && r.top-rect(head).top>r.height)
        missing.push('first line');
      if (missing.length) say('Layout',missing.join(', ')+' missing on top '+JSON.stringify({names,r}));
      const range = document.createRange();
      range.selectNodeContents(save);
      const words = [...range.getClientRects()].filter(b=>b.width>0);
      if (save.scrollWidth>save.clientWidth+1 || save.scrollHeight>save.clientHeight+1 ||
          words.some(b=>b.left<r.left-1 || b.right>r.right+1 || b.top<r.top-1 || b.bottom>r.bottom+1) ||
          Math.max(...words.map(b=>b.top))>=Math.min(...words.map(b=>b.bottom)))
        say('Phone and computer','Save cut or wrapped '+JSON.stringify({r,words}));
    }

    const groups = [[],...rows.map(()=>[])];
    for (const e of all(root,'input:not([type=hidden],[type=radio]),textarea,select,[role=group],[role=radiogroup],[role=switch]')) {
      const owner = rows.indexOf(e.closest('[data-l8-product]'))+1;
      const label = e.labels?.[0];
      const caption = label && [...label.childNodes].filter(n=>n.nodeType===3).map(n=>n.data).join(' ').trim();
      const key = e.name || e.getAttribute('aria-label') || caption;
      if (key) groups[owner].push(key);
    }
    if (!row) say('Minimal','missing product '+${index}+' of '+rows.length);
    else {
      function readLabels() {
        const labels = [], walker = document.createTreeWalker(root,NodeFilter.SHOW_TEXT), range = document.createRange();
        for(let n; n=walker.nextNode();) {
          const t=n.data.trim();
          if (!t || n.parentElement.closest('select,option,script,style,textarea,button')) continue;
          let p=n.parentElement;
          const owner=p.closest('[data-l8-product]');
          if (owner && owner!==row) continue;
          const control=p.closest('label')?.control || p.closest('.form-group,[data-insp-control]')?.querySelector('input,select,[role=group]');
          while(p && getComputedStyle(p).display==='contents') p=p.parentElement;
          if (!p || !drawn(p)) continue;
          range.selectNodeContents(n);
          const b=range.getBoundingClientRect();
          if (b.width) labels.push({t,b,field:control && drawn(control) ? rect(control) : b});
        }
        return labels;
      }
      // Only Minimal excludes message lines. Remove their layout gaps too, then restore
      // the original inline styles before checking the rest of the form or taking a picture.
      const messages=all(document,'[data-insp-host-status],[role=alert],.form-error')
        .map(e=>[e,e.getAttribute('style')]);
      try {
        for (const [e] of messages) e.style.setProperty('display','none','important');
        await ${frames};
        const labels=readLabels();
        const fits=r=>r.top>=-1 && r.bottom<=innerHeight+1;
        const common=more ? ['Billing period','Period unit','(Provider |Stripe )?(price|product) (or product )?ID','App plan ID'] :
          ['Offer name','Provider','Mode','Product name','Kind','Add-on','Regular price','First price','More'];
        for(const name of common) {
          const found=labels.filter(l=>new RegExp('^'+name+'(?:\\\\s|$)','i').test(l.t));
          if (!found.some(l=>fits(l.b) && fits(l.field)))
            say('Minimal',name+' missing or outside '+innerHeight+' '+JSON.stringify(found));
        }
        if (!more) {
          const line=labels.filter(l=>/\\b(?:USD|Trial\\s+\\d+\\s+days|\\d+\\.\\d{2})\\b/i.test(l.t));
          if (!line.some(l=>fits(l.b))) say('Minimal','short price line missing or outside window '+JSON.stringify(line));
        }
      } finally {
        for (const [e,style] of messages) {
          if (style===null) e.removeAttribute('style');
          else e.setAttribute('style',style);
        }
        if (messages.length) await ${frames};
      }
      if (more) {
        const labels=readLabels();
        const buttons=all(row,'button');
        const route=buttons.find(e=>text(e)==='Special add-on')?.parentElement;
        const choices=route ? all(route,'button') : [];
        const names=choices.map(text).sort();
        if (names.join('|')!=='Feature unlock|None|Special add-on')
          say('Controls','Add-on route must be a bar of three. Saw '+JSON.stringify(names));
        else {
          const navy=choices.filter(e=>getComputedStyle(e).backgroundColor==='rgb(27, 58, 92)');
          if(navy.length!==1 || getComputedStyle(navy[0]).color!=='rgb(255, 255, 255)')
            say('Look','Add-on route colours '+JSON.stringify(choices.map(e=>[text(e),getComputedStyle(e).backgroundColor,getComputedStyle(e).color])));
        }
        const renewal=all(row,'select').filter(e=>/renew/i.test(e.name+' '+e.getAttribute('aria-label')+' '+(e.labels?.[0]?.innerText || '')));
        if(renewal.length!==1 || !renewal[0].selectedOptions[0]?.text.trim())
          say('Controls','Renews into needs one nonblank list. Saw '+JSON.stringify(renewal.map(e=>e.value)));
        for(const name of ['Renews into','Add-on route']) if(!labels.some(l=>l.t.startsWith(name)))
          say('Words',name+' has no painted label '+JSON.stringify(labels.map(l=>l.t)));
      }
    }
    return {groups,problems};
  })()`) as { groups: string[][]; problems: Finding[] };
  return [...result.problems, ...result.groups.flatMap(group => twice(group))];
}

async function design(page: Page, screen: Screen, state = "", index = 0) {
  const width = page.viewportSize()!.width;
  const file = screen + (state ? "-" + state : "");
  const name = (rule: string) => `Design ${rule} ${file} ${width}`;
  const row = plans(page).nth(index);
  await page.evaluate("document.fonts.ready");
  if (index) {
    // Week is the third product. Bring the start of the product to the top, not its last setting.
    await row.evaluate(e => e.scrollIntoView({ block: "start", behavior: "instant" }));
  } else {
    await save(page).scrollIntoViewIfNeeded();
    await until(page, `(async () => {
      const button=document.querySelector('${SAVE}');
      const {top,left}=button.getBoundingClientRect();
      for (let i=0; i<2; i++) {
        await new Promise(done=>requestAnimationFrame(done));
        const r=button.getBoundingClientRect();
        if (!button.isConnected || r.top!==top || r.left!==left || r.top<0 || r.bottom>innerHeight) return false;
      }
      return true;
    })()`, 4000);
  }
  await paint(page);
  const root = await page.locator("[data-builder]:visible").count() ? "[data-builder]" : "body";
  const tabs = (await page.locator(root + " [role=tab]:visible").allTextContents()).map(s => s.trim());
  const region = { root, tabs, tables: true, panelSpacing: true };
  const findings = [...await judge(page, region), ...await offerRules(page, screen, index)];
  await picture(page, file).catch(error => findings.push({ rule: "Look", says: String(error) }));
  for (const rule of new Set([...rules, ...findings.map(f => f.rule)])) {
    check(findings.filter(f => f.rule === rule), [], name(rule));
  }
  if (state && state !== "week") return;
  const where = file + " " + width + " ";
  for (const [rule, fault, html, style] of [
    ["Words", "four-word label", "<label>Choose another price here</label>", ""],
    ["Controls", "slider", "<input type=range>", ""],
    ["Look", "magenta ink", "Bad ink", "color:#ff00ff!important"],
    ["Phone and computer", "box beyond right edge", "Outside", "left:calc(100vw + 20px)!important"],
  ] as const) {
    const put = `(() => {
      const el=document.querySelector('${root}').appendChild(document.createElement('div'));
      el.id='t168-plant'; el.innerHTML='${html}';
      el.style.cssText='display:block!important;position:fixed!important;top:8px!important;left:8px!important;transition:none!important;z-index:99999!important;${style}';
      return ${frames};
    })()`;
    check(await breakIt(page, region, rule, where + fault, put, "document.getElementById('t168-plant').remove()"),
      true, name(rule) + " missed " + fault);
  }
  const breaks = [
    ["Layout", "hide Save", "save.style.setProperty('display','none','important')"],
    ["One place", "copy Product name", `const input=row.querySelector('input[name=product_name]'); plant.append(input.cloneNode());`],
    ["Minimal", "move common settings below window", `row.style.setProperty('position','relative','important');row.style.setProperty('top','200vh','important')`],
    ...(screen === "offer-plan-more" ? [
      ["Controls", "take one route out of the bar", "special.style.setProperty('display','none','important')"],
      ["Look", "paint the whole route bar navy", "for(const e of buttons) e.style.setProperty('background-color','#1b3a5c','important')"],
    ] as const : []),
  ] as const;
  for (const [rule, fault, put] of breaks) {
    try {
      await page.evaluate(`(() => {
        const save=document.querySelector('${SAVE}'), row=[...document.querySelectorAll('${ROW}')].filter(e=>e.checkVisibility())[${index}];
        const plant=row.appendChild(document.createElement('div'));
        const buttons=[...row.querySelectorAll('button')].filter(e=>e.checkVisibility());
        const special=buttons.find(e=>e.innerText.trim()==='Special add-on');
        const old=[save,row,...buttons].map(e=>[e,e.style.cssText]);
        window.undoT168=()=>{ plant.remove(); for (const [e,css] of old) e.style.cssText=css; };
        for (const [e] of old) e.style.setProperty('transition','none','important');
        ${put};
        return ${frames};
      })()`);
      const red = (await offerRules(page, screen, index)).find(f => f.rule === rule && !findings.some(old => old.says === f.says));
      if (red) noteBreak(rule, where + fault, red.says);
      check(!!red, true, name(rule) + " missed " + fault);
    } finally {
      await page.evaluate("window.undoT168(); delete window.undoT168");
      await paint(page);
    }
  }
}

for (const width of [390, 1280] as const) describe(`${width}px`, () => {
  let shop: Shop | undefined, editor: OfferEditor, page: Page;
  let next: Transform | undefined;
  const writes: Write[] = [], errors: string[] = [], releases: (() => void)[] = [];
  const stored = async (): Promise<Offer> => JSON.parse(await shop!.storedOffer("stripe"));
  async function open(refusal?: "future" | "conflict") {
    writes.length = 0;
    errors.length = 0;
    next = undefined;
    shop = await openShop({ priceRepair: { width, withAppId: true, async save(body, match, run) {
      const change = next;
      next = undefined;
      // A 422 must not commit anything. All other trials, including retries, use the real handler.
      const leak = "server_word_".padEnd(200, "x");
      const reply = refusal ? Response.json({
        error: leak, message: leak, issues: [{ path: "name", code: refusal, message: leak }],
      }, { status: 422 }) : await run();
      writes.push({ body, match, status: reply.status, stored: await stored() });
      if (!change) return reply;
      try {
        return await change(reply);
      } catch (error) {
        errors.push(String(error));
        return reply;
      }
    } } });
    storedValues(await stored(), "initial", false);
    editor = await shop.offerEditor("stripe");
    page = editor.page;
  }
  afterEach(async () => {
    for (const release of releases.splice(0)) release();
    if (shop) {
      check(shop.unknown, [], "unexpected requests");
      check(errors, [], "reply transformations");
      await shop.close();
      shop = undefined;
    }
  }, WAIT);

  async function press(p: Page) {
    await save(p).click();
    const all = button(p, "Save for all");
    if (await all.isVisible()) await all.click();
  }

  // A truncated reply may never finish in Playwright. Read the editor's result instead.
  // Keeping a different route while saving can leave an enabled Save without a message.
  async function settled(p: Page, why: string, edited = false, timeout = 5000) {
    try {
      await p.waitForFunction(`(() => {
        const words = document.body.innerText;
        return !/Saving/i.test(words) && (
          /\\bSaved\\.|not saved|not confirmed|could not save|can.t be saved|changed in another|try again|server_word_/i.test(words)
          || [...document.querySelectorAll('[role=alert],.form-error')].some(e=>
            e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && e.innerText.trim())
          || (${edited} && document.querySelector('${SAVE}:enabled'))
        );
      })()`, undefined, { timeout });
    } catch (cause) {
      throw new Error(why + " Save did not settle. Page said " + await text(p), { cause });
    }
    await paint(p);
  }

  async function submit(why: string, during?: (write: Write) => Promise<void>, p = page, edited = false) {
    const start = writes.length;
    await press(p);
    if (during) {
      await expect.poll(() => writes.length, { message: why + " real handler, page said " + await text(p), timeout: 5000 }).toBeGreaterThan(start);
      await during(writes[start]!);
    }
    await settled(p, why, edited, why === "lost" ? 18_000 : 5000);
    const sent = writes.slice(start);
    expect(sent.length, why + " one request, saw " + JSON.stringify(sent) + " " + await text(p)).toBe(1);
    expect(errors, why + " " + JSON.stringify(errors)).toEqual([]);
    return sent[0]!;
  }

  function hold(lose = false) {
    const gate = latch();
    releases.push(gate.release);
    next = async reply => { await gate.wait; return lose ? null : reply; };
    return gate.release;
  }

  it("T168.1 row 1 incomplete and changed successes replay the original Save through a complete answer", async () => {
    await open();
    await draft(page);
    const before = await readDraft(page, "draft", false);
    check(writes.length, 0, "nothing saved before row 1");
    await dot(page, true, "draft");
    let original: Write | undefined;
    for (const [why, damage] of [...damages, ["unchanged", undefined] as const]) {
      if (damage) next = async reply => {
        if (reply.status !== 200) throw new Error(why + " expected 200, got " + reply.status + " " + await reply.clone().text());
        const offer = await reply.clone().json() as Offer;
        const old = JSON.stringify(offer);
        damage(offer);
        if (old === JSON.stringify(offer)) throw new Error(why + " did not change " + old);
        const headers = new Headers(reply.headers);
        headers.delete("content-length");
        return Response.json(offer, { headers, status: reply.status });
      };
      const sent = await submit(why);
      original ??= sent;
      check([sent.status, sent.body, sent.match], [200, original.body, original.match], why + " same body and precondition");
      storedValues(sent.stored, why, true, "special");
      await outcome(page, damage ? LOST : SAVED, !!damage, why);
      check(await readDraft(page, why, !damage), before, why + " every box");
      await dot(page, !!damage, why + " after reading boxes");
      if (damage && !(await save(page).isEnabled())) throw new Error(why + " cannot replay. Saw " + await text(page));
    }
    check(writes.length, damages.length + 1, "only the requested Saves");
    await editor.reload();
    check(await readDraft(page, "reload", true), before, "every box after reload");
    storedValues(await stored(), "reload", true, "special");
    await dot(page, false, "reload");
  }, WAIT);

  for (const pick of ["None", "Feature unlock"] as const)
    it("T168.2 row 1 Special add-on then " + pick + " while saving, then Spring", async () => {
      await open();
      const a = plans(page).first();
      await readRoute(a, "None", "opening", false);
      await routeButton(a, "Special add-on").click();
      await dot(page, true, "Special add-on");
      check(writes.length, 0, "no early write");
      const changed = pick === "Feature unlock";
      const release = hold();
      const first = await submit("Special add-on", async write => {
        try {
          storedValues(write.stored, "while held", false, "special");
          await routeButton(a, pick).click();
          await readRoute(a, pick, "before answer");
        } finally { release(); }
      }, page, changed);
      check(first.status, 200, "Special add-on response");
      const chosen = changed ? pick : "Special add-on";
      await outcome(page, changed ? "" : SAVED, changed, "after answer");
      await readRoute(a, chosen, "after answer", changed ? undefined : true);
      storedValues(await stored(), "after answer", false, "special");
      await offerName(page).fill("Spring");
      await outcome(page, "", true, "typed Spring");
      const second = await submit("Spring");
      check(second.status, 200, "Spring response");
      const sent = (JSON.parse(second.body) as Offer).products[0]?.addon_route;
      if (changed) check(!!sent && sent !== "special", true, "Feature unlock sent " + second.body);
      const route = changed ? sent : "special";
      await outcome(page, SAVED, false, "Spring");
      await readRoute(a, chosen, "Spring", true);
      storedValues(second.stored, "Spring", false, route, "Spring");
      check(writes.length, 2, "two Saves");
      await editor.reload();
      await readRoute(a, chosen, "reload", true);
      check(await offerName(page).inputValue(), "Spring", "stored offer name");
      await dot(page, false, "reload");
      storedValues(await stored(), "reload", false, route, "Spring");
    }, WAIT);

  async function both(state: string) {
    const a = plans(page).first();
    await fold(a, false);
    await design(page, "offer-plans", state);
    await fold(a, true);
    await design(page, "offer-plan-more", state);
  }

  it("T168.1 row 1 Design offer-plans and offer-plan-more opening " + width, async () => {
    await open();
    const a = plans(page).first();
    check(await appId(a).isVisible(), false, "More closed on opening");
    await both("");
    check(writes.length, 0, "opening only");
  }, WAIT);

  it("T168.1 row 1 Design offer-plans and offer-plan-more lists and empty " + width, async () => {
    await open();
    const a = plans(page).first();
    await fold(a, true);
    // ID lists are the open list panel on Plans, reached through More. Other lists are native selects.
    await a.locator('[data-l8-action="open-id-lists"]:visible').click();
    await a.locator("select[data-l8-id-picker]:visible").first().waitFor();
    await design(page, "offer-plan-more", "lists");
    await a.locator('[data-l8-action="type-id"]:visible').click();
    // The active shop starts with Plan A. Exercise empty editable values on each screen.
    await providerId(a).fill("");
    await design(page, "offer-plan-more", "empty");
    await providerId(a).fill(ID);
    await fold(a, false);
    await offerName(page).fill("");
    await design(page, "offer-plans", "empty");
    check(writes.length, 0, "draft only");
  }, WAIT);

  it("T168.1 row 1 Design offer-plans and offer-plan-more many " + width, async () => {
    await open();
    const long = "Long" + "W".repeat(76);
    await offerName(page).fill(long);
    for (const letter of ["B", "C", "D", "E", "F"]) {
      await add(page, "Month");
      const row = plans(page).last();
      await productName(row).fill("Long" + letter.repeat(76));
      await fold(row, true);
      await providerId(row).fill("price_t168" + letter);
      await fold(row, false);
    }
    check(await offerName(page).inputValue(), long, "80 letters");
    check(await plans(page).count(), 6, "many products");
    await both("many");
    check(writes.length, 0, "draft only");
  }, WAIT);

  it("T168.1 row 1 Design offer-plan-more Week and Plan A with typed settings " + width, async () => {
    await open();
    await draft(page);
    await dot(page, true, "typed");
    await both("typed");
    const week = plans(page).nth(2);
    await fold(plans(page).first(), false);
    await fold(week, true);
    check(await field(week, "Renews into").locator("option:checked").allTextContents(), ["Month"], "Week into Month");
    await design(page, "offer-plan-more", "week", 2);
    await fold(week, false);
    check(writes.length, 0, "draft only");
  }, WAIT);

  it("T168.1 row 1 Design offer-plans and offer-plan-more incomplete answer " + width, async () => {
    await open();
    await draft(page);
    next = async reply => {
      const offer = await reply.clone().json() as Offer;
      omit(product(offer, "Week"), "renews_into");
      const headers = new Headers(reply.headers);
      headers.delete("content-length");
      return Response.json(offer, { status: reply.status, headers });
    };
    const sent = await submit("missing renewal");
    storedValues(sent.stored, "missing renewal", true, "special");
    await outcome(page, LOST, true, "missing renewal");
    await both("missing-renewal");
  }, WAIT);

  async function loseAfterEdit(picturePending: boolean) {
    await open();
    const a = plans(page).first();
    await fold(a, true);
    await routeButton(a, "Special add-on").click();
    const release = hold(true);
    const first = await submit("lost", async write => {
      try {
        storedValues(write.stored, "held", false, "special");
        await offerName(page).fill("Spring");
        await dot(page, true, "pending edits");
        if (picturePending) await both("pending");
      } finally { release(); }
    });
    await outcome(page, LOST, true, "lost");
    check(await offerName(page).inputValue(), "Spring", "typed while pending");
    return first;
  }

  it("T168.2 row 1 Design offer-plans and offer-plan-more pending " + width, async () => {
    await loseAfterEdit(true);
  }, WAIT);

  it("T168.2 row 1 Design offer-plans and offer-plan-more lost and saved " + width, async () => {
    const first = await loseAfterEdit(false);
    await both("lost");
    await offerName(page).fill("Shop");
    await dot(page, true, "unconfirmed after taking name back");
    const replay = await submit("own replay");
    check([replay.body, replay.match, replay.status], [first.body, first.match, 200], "replayed Special add-on");
    await outcome(page, SAVED, false, "own replay");
    storedValues(replay.stored, "replay", false, "special");
    await both("saved");
    await offerName(page).fill("May");
    await outcome(page, "", true, "next edit");
  }, WAIT);

  it("T168.1 row 1 Design offer-plans and offer-plan-more empty Regular price " + width, async () => {
    await open();
    const before = await stored();
    const a = plans(page).first();
    await fold(a, true);
    const price = field(a, "Regular price");
    await price.fill("");
    await press(page);
    await settled(page, "empty price");
    const said = await text(page);
    check(said.includes(SAVED), false, "empty price " + said);
    check(await price.inputValue(), "", "empty price kept");
    const box = await price.boundingBox();
    const notes = await a.locator('[role=alert]:visible,.form-error:visible').evaluateAll(lines => lines.map(line => {
      const r = line.getBoundingClientRect();
      return { words: line.innerText.trim(), color: line.ownerDocument.defaultView!.getComputedStyle(line).color,
        top: r.top, left: r.left, right: r.right };
    }));
    check(!!box && notes.some(n => {
      const gap = n.top - (box.y + box.height);
      return n.words && n.color === "rgb(192, 57, 43)" && gap >= -1 && gap <= 16 &&
        Math.min(n.right, box.x + box.width) - Math.max(n.left, box.x) > 0;
    }), true, "red refusal under Regular price " + JSON.stringify({ box, notes }));
    await dot(page, true, "refused");
    check(await stored(), before, "empty price left the offer unchanged");
    await both("page-refused");
  }, WAIT);

  for (const code of ["future", "conflict"] as const)
    it("T168.2 row 1 Design offer-plans and offer-plan-more 422 " + code + " " + width, async () => {
      await open(code);
      const before = await stored();
      await offerName(page).fill("May");
      const refused = await submit(code);
      check(refused.status, 422, code + " refusal status");
      await outcome(page, code === "future" ? "Not saved. Try again." : CONFLICT, true, code);
      check(await offerName(page).inputValue(), "May", code + " local edit kept");
      check(await stored(), before, code + " left the offer unchanged");
      await both(code === "future" ? "server-refused" : "conflict-code");
    }, WAIT);

  // T278 requires the operator to copy the draft and reload after a stale Save.
  async function retryMay(route: "" | "special") {
    await offerName(page).fill("May");
    const stale = await submit("older window");
    check([stale.status, JSON.parse(stale.body).name], [412, "May"], "older window");
    await outcome(page, CONFLICT, true, "older window");
    const draft = await offerName(page).inputValue();
    check(draft, "May", "retained name");
    const newer = route ? "Shop" : "Spring";
    storedValues(await stored(), "refused May", false, route, newer);
    await editor.reload();
    check(await offerName(page).inputValue(), newer, "fresh revision");
    if (route) await readRoute(plans(page).first(), "Special add-on", "fresh revision", true);
    await offerName(page).fill(draft);
  }

  for (const same of [true, false]) it("T168.2 row 1 Design offer-plans and offer-plan-more second window, " +
    (same ? "Spring then May " : "Special add-on then May ") + width, async () => {
    await open();
    const a = plans(page).first();
    const route = same ? "" : "special";
    const other = await page.context().newPage();
    other.setDefaultTimeout(6000);
    try {
      await other.goto(page.url());
      await plans(other).first().waitFor();
      if (same) await offerName(other).fill("Spring");
      else {
        const otherPlan = plans(other).first();
        await fold(otherPlan, true);
        await routeButton(otherPlan, "Special add-on").click();
      }
      const first = await submit("other window", undefined, other);
      check(first.status, 200, "second window");
      await outcome(other, SAVED, false, "second window");
      storedValues(await stored(), "second window", false, route, same ? "Spring" : "Shop");
    } finally { await other.close(); }

    if (!same) await readRoute(a, "None", "before May", false);
    await retryMay(route);
    const last = await submit("May");
    check(last.status, 200, "fresh revision");
    await outcome(page, SAVED, false, "May");
    check((await text(page)).includes(CONFLICT), false, "May saved without conflict");
    check(await offerName(page).inputValue(), "May", "older window name");
    storedValues(await stored(), "older window", false, route, "May");
    if (!same) {
      check(await save(page).isDisabled(), true, "May saved, Save disabled");
      await readRoute(a, "Special add-on", "May", true);
    }
    await both(same ? "other-name" : "other-route");
    if (!same) {
      await editor.reload();
      check(await offerName(page).inputValue(), "May", "May after reload");
      await readRoute(a, "Special add-on", "May after reload", true);
      await dot(page, false, "May after reload");
      check(await save(page).isDisabled(), true, "Save disabled after reload");
      storedValues(await stored(), "reload", false, "special", "May");
    }
  }, WAIT);

  for (const variant of ["untouched", "June"] as const)
    it(`T168.2 row 1 second window, answer lost, ${variant} ${width}`, async () => {
      await open();
      const a = plans(page).first();
      await readRoute(a, "None", "opening", false);
      const other = await page.context().newPage();
      other.setDefaultTimeout(6000);
      try {
        await other.goto(page.url());
        const otherPlan = plans(other).first();
        await fold(otherPlan, true);
        await routeButton(otherPlan, "Special add-on").click();
        const sent = await submit("other window", undefined, other);
        check(sent.status, 200, "second window");
        await outcome(other, SAVED, false, "second window");
        storedValues(await stored(), "second window", false, "special");
      } finally { await other.close(); }

      await readRoute(a, "None", "before May", false);
      await retryMay("special");
      writes.length = 0;
      next = async () => null; // The real handler runs before the shop truncates the reply.
      const lost = await submit("lost");
      check([lost.status, JSON.parse(lost.body).name], [200, "May"], "lost May request");
      await outcome(page, LOST, true, "lost May");
      check(await offerName(page).inputValue(), "May", "name after lost answer");
      storedValues(await stored(), "lost May", false, "special", "May");

      const name = variant === "June" ? "June" : "May";
      const count = variant === "June" ? 3 : 2;
      if (variant === "June") await offerName(page).fill("June");
      await press(page);
      // The lost-answer message can still be visible when the retry starts.
      await expect.poll(() => text(page), { timeout: 5000, message: variant + " retry" }).toContain(SAVED);
      await settled(page, variant);
      check(writes.length, count, "settled requests " + JSON.stringify(writes));
      const replay = writes[1];
      check([replay?.body, replay?.match != null, replay?.status], [lost.body, true, 200], "exact May replay");
      if (variant === "June") {
        const june = writes[2];
        check([june && JSON.parse(june.body).name, june?.status], ["June", 200], "June request " + JSON.stringify(june));
      }

      for (const stage of ["after retry", "after reload"]) {
        if (stage === "after reload") await editor.reload();
        await outcome(page, stage === "after retry" ? SAVED : "", false, stage);
        check(await offerName(page).inputValue(), name, stage + " offer name");
        check(await save(page).isDisabled(), true, stage + " Save disabled");
        await readRoute(a, "Special add-on", stage, true);
        check(writes.length, count, stage + " requests after reading route " + JSON.stringify(writes));
        storedValues(await stored(), stage, false, "special", name);
      }
    }, WAIT);
});
