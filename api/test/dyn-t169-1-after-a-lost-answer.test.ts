import { until } from "./helpers/page-ready";
import { afterEach, describe, expect, it } from "vitest";
import type { Locator, Page } from "playwright";
import { breakIt, judge, noteBreak, picture, twice, type Finding } from "./helpers/cms-design";
import { openShop, type OfferEditor, type Shop } from "./helpers/dyn-t29-shop";

const LOST = "Save not confirmed. Try again.";
const REFUSED = "Not saved. Try again.";
const SAVED = "Saved.";
const CONFLICT = "Changed in another window. Copy your change, reload, then save again.";
const LEAK = "server_word_".padEnd(200, "x");
const APP = "app_plan_a", INTRO = "price_t29extra";
const WAIT = 60_000;
type Screen = "offer-plans" | "offer-plan-more";
const screens = ["offer-plan-more", "offer-plans"] as const;
const rules = ["Layout", "One place", "Words", "Controls", "Look", "Minimal", "Phone and computer"];
const clean = (text: string) => text.replace(/\s+/g, " ").trim();
const field = (at: Page | Locator, label: string) => at.getByLabel(label, { exact: true }).filter({ visible: true });
const saveButton = (page: Page) => page.locator("button[data-insp-host-save]:visible");
const plans = (page: Page) => page.locator("[data-l8-product]:visible");
const offerName = (page: Page) => field(page, "Offer name");
const appId = (row: Locator) => row.locator("input[name=app_plan_id]:visible");
const introId = (row: Locator) => field(row, "Intro price id (Stripe)");
const words = async (page: Page) => clean(await page.locator("body").innerText());
const paint = async (page: Page) => { await page.evaluate("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))"); };

async function fold(row: Locator, open: boolean) {
  if (await appId(row).isVisible() !== open) {
    await row.locator("summary:visible").filter({ hasText: /^\s*More\s*$/ }).click();
  }
  await appId(row).waitFor({ state: open ? "visible" : "hidden" });
}

function check(actual: unknown, expected: unknown, why: string) {
  expect.soft(actual, why + " saw " + JSON.stringify(actual)).toEqual(expected);
}

// In Plans the offer has one set of settings, each product has its own.
// Only the first product's common settings must fit. Count painted labels even on display:contents.
async function formRules(page: Page, screen: Screen): Promise<Finding[]> {
  const input = offerName(page);
  const heading = await input.count() === 1 ? await input.inputValue() || "Product offer" : null;
  const read = await page.evaluate(`(async () => {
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
      const heading = ${JSON.stringify(heading)};
      const title = row.find(e=>text(e)===heading || e.title===heading);
      if (!title) missing.push('name '+heading);
      else if (title.scrollWidth>title.clientWidth+1 && title.clientWidth &&
        (getComputedStyle(title).textOverflow!=='ellipsis' || title.title!==heading))
        problem('Phone and computer','cut heading without ellipsis and full title: '+JSON.stringify({heading,title:title.title}));
      if (!names.some(n => /\\bactive\\b/i.test(n))) missing.push('active status');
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
    if (common === 'offer-plan-more') {
      const summary = roots[0] && all(roots[0], 'details[open] > summary').find(e => text(e) === 'More');
      const first = summary && all(summary.parentElement, '.form-label').find(e => !summary.contains(e));
      if (!first) problem('Look', 'Missing open More or its first visible label on the first product');
      else {
        const gap = rect(first).top - rect(summary).bottom;
        if (Math.abs(gap - 9) > 0.6)
          problem('Look', 'Gap below More to '+text(first)+' is '+gap+'px, expected 9px ± 0.6px');
      }
    }
    const needed = common === 'offer-plan-more'
      ? ['Billing period','Period unit','(Provider |Stripe )?(price|product) (or product )?ID','App plan ID']
      : ['Offer name','Provider','Mode','Product name','Kind','Add-on','Regular price','First price','More'];
    const readLabels = () => {
      const range = document.createRange(), walker = document.createTreeWalker(page, NodeFilter.SHOW_TEXT);
      const labels = [];
      for (let n; n=walker.nextNode();) {
        const t = n.data.trim();
        const parent = n.parentElement;
        if (!t || parent.closest('select,option,script,style,textarea')) continue;
        const owner = parent.closest('[data-l8-product]');
        if (owner && owner !== roots[0]) continue;
        let p = parent;
        while (p && getComputedStyle(p).display==='contents') p=p.parentElement;
        if (!p || !drawn(p)) continue;
        range.selectNodeContents(n);
        const bounds = range.getBoundingClientRect();
        if (!bounds.width) continue;
        const control = parent.closest('label')?.control ||
          parent.closest('.form-group,[data-insp-control]')?.querySelector('input,select,[role=group]');
        labels.push({t, bounds, control:control && drawn(control) ? rect(control) : null, owner});
      }
      return labels;
    };
    // No amount to summarise while the operator has cleared the regular price.
    const price = controls.find(e=>e.name==='regular' && roots[0]?.contains(e));
    const expectSummary = common==='offer-plans' && price?.value !== '';
    const priceLines = labels => labels.filter(l=>l.owner===roots[0] && /^USD\\s/i.test(l.t));

    // Only Minimal excludes message lines and the space they take in the layout.
    const paint = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    const messages = [...document.querySelectorAll('[data-insp-host-status], [role=alert], .form-error')]
      .map(el => [el, el.getAttribute('style')]);
    try {
      for (const [el] of messages) el.style.setProperty('display', 'none', 'important');
      await paint();
      const labels = readLabels();
      const fits = r => r.top>=-1 && r.bottom<=innerHeight+1;
      for (const name of needed) {
        const match = new RegExp('^'+name+'(?:\\\\s|$)','i');
        const offer = ['Offer name','Provider','Mode'].includes(name);
        const found = labels.filter(l => match.test(l.t) && (offer ? !l.owner : l.owner === roots[0]));
        if (!found.some(l=>fits(l.bounds) && (!l.control || fits(l.control))))
          problem('Minimal',name+' missing or outside '+innerHeight+': '+JSON.stringify(found.map(({t,bounds,control})=>({t,bounds,control}))));
      }
      if (expectSummary) {
        const summary = priceLines(labels);
        if (!summary.some(l=>fits(l.bounds))) problem('Minimal','price line missing or outside '+innerHeight+': '+JSON.stringify(summary));
      }
    } finally {
      for (const [el, style] of messages) {
        if (style === null) el.removeAttribute('style');
        else el.setAttribute('style', style);
      }
      await paint();
    }
    if (expectSummary) {
      const range = document.createRange();
      const summary = priceLines(readLabels());
      for (const l of summary) {
        const line = all(l.owner,'*').find(e=>text(e)===l.t);
        if (!line) continue;
        range.selectNodeContents(line);
        const rects = [...range.getClientRects()].filter(r=>r.width>0);
        if (Math.max(...rects.map(r=>r.top)) >= Math.min(...rects.map(r=>r.bottom)))
          problem('Phone and computer','price line wraps: '+JSON.stringify({text:l.t,rects}));
      }
    }
    return {groups,problems};
  })()`) as { groups: string[][]; problems: Finding[] };
  return [...read.problems, ...read.groups.flatMap(group => twice(group))];
}

async function design(page: Page, screen: Screen, state = "") {
  const width = page.viewportSize()!.width;
  const file = screen + (state ? "-" + state : "");
  const name = (rule: string) => `Design ${rule} ${file} ${width}`;
  const where = file + " " + width + " ";
  await page.evaluate("document.fonts.ready.then(() => window.scrollTo({top:0,behavior:'instant'}))");
  await saveButton(page).scrollIntoViewIfNeeded({ timeout: 6000 });
  await until(page, `(async () => {
    const save = [...document.querySelectorAll('button[data-insp-host-save]')].find(e => e.checkVisibility());
    if (!save) return false;
    const before = save.getBoundingClientRect();
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    const after = save.getBoundingClientRect();
    return after.top >= 0 && after.bottom <= innerHeight && after.top === before.top &&
      after.left === before.left && window.scrollY === 0;
  })()`, 6000);
  await paint(page);
  const root = await page.locator("[data-builder]:visible").count() ? "[data-builder]" : "body";
  // Offer tabs have their own names. Only the one-row test applies here.
  const tabs = (await page.locator(root + " [role=tab]:visible").allTextContents()).map(s => s.trim());
  const region = { root, tables: true, panelSpacing: true, tabs };
  const findings = [...await judge(page, region), ...await formRules(page, screen)];
  if (state === "many") {
    for (const [label, control] of [["Save", saveButton(page)], ["Offer name", offerName(page)]] as const) {
      const box = await control.boundingBox();
      if (!box || box.y < 0 || box.y + box.height > page.viewportSize()!.height)
        findings.push({ rule: "Minimal", says: label + " outside the picture: " + JSON.stringify(box) });
    }
  }
  await picture(page, file).catch(error => findings.push({ rule: "Look", says: String(error) }));
  for (const rule of rules) check(findings.filter(f => f.rule === rule), [], name(rule));
  if (screen === "offer-plan-more") {
    const fault = "set first More summary margin-bottom to 2px";
    const summary = await plans(page).first().locator("details[open] > summary:visible")
      .filter({ hasText: /^\s*More\s*$/ }).first().elementHandle();
    if (!summary) throw new Error(name("Look") + " missing open More on the first product");
    const original = await summary.getAttribute("style");
    try {
      await summary.evaluate(el => {
        el.style.setProperty("transition", "none", "important");
        el.style.setProperty("margin-bottom", "2px", "important");
      });
      await paint(page);
      const red = (await formRules(page, screen)).find(f => f.rule === "Look" &&
        f.says.startsWith("Gap below More to ") && !findings.some(old => old.says === f.says));
      if (red) noteBreak("Look", where + fault, red.says);
      check(!!red, true, name("Look") + " missed " + fault);
    } finally {
      await summary.evaluate((el, style) => {
        if (style === null) el.removeAttribute("style");
        else el.setAttribute("style", style);
      }, original);
      await summary.dispose();
      await paint(page);
    }
  }
  for (const [rule, fault, html, style] of [
    ["Words","four word label","<label>Choose this price again</label>",""],
    ["Controls","native slider","<input type=range>",""],
    ["Look","magenta text","Bad ink","color:#ff00ff!important"],
    ["Phone and computer","box beyond right edge","Outside","left:calc(100vw + 10px)!important"],
  ] as const) {
    const put = `(() => {const el=document.querySelector('${region.root}').appendChild(document.createElement('div'));
      el.id='t169-plant'; el.innerHTML='${html}'; el.style.cssText='position:fixed!important;top:7px!important;transition:none!important;display:block!important;z-index:99999!important;${style}';
      return new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))})()`;
    check(await breakIt(page, region, rule, where + fault, put, "document.getElementById('t169-plant').remove()"), true, name(rule) + " missed " + fault);
  }
  for (const [rule, fault, change] of [
    ["Layout","hide Save","document.querySelector('button[data-insp-host-save]').style.setProperty('display','none','important')"],
    ["One place","two boxes for one price",`root.insertAdjacentHTML('beforeend','<input name="RepeatedPrice"><input name="RepeatedPrice">')`],
    ["Minimal","move common settings below window","root.style.setProperty('position','relative','important');root.style.setProperty('top','200vh','important')"],
  ] as const) {
    await page.evaluate(`(() => {const root=document.querySelector('${region.root}'), save=document.querySelector('button[data-insp-host-save]');
      window.undoT169=[root,save].map(el=>[el,el.style.cssText]);
      root.style.setProperty('transition','none','important'); ${change};})()`);
    try {
      await paint(page);
      const red = (await formRules(page, screen)).find(f => f.rule === rule && !findings.some(old => old.says === f.says));
      if (red) noteBreak(rule, where + fault, red.says);
      check(!!red, true, name(rule) + " missed " + fault);
    } finally {
      await page.evaluate("for (const [el,css] of window.undoT169) el.style.cssText=css; document.querySelectorAll('[name=RepeatedPrice]').forEach(el=>el.remove());delete window.undoT169");
      await paint(page);
    }
  }
}

type Draft = { name: string; app: string; intro: string };
const shopDraft: Draft = { name: "Shop", app: "", intro: "" };
const edited = (screen: Screen): Draft => screen === "offer-plan-more"
  ? { ...shopDraft, app: APP, intro: INTRO } : { ...shopDraft, name: "Spring" };

async function typeDraft(page: Page, screen: Screen, draft: Draft) {
  if (screen === "offer-plans") {
    await offerName(page).fill(draft.name);
  } else {
    const plan = plans(page).first();
    await fold(plan, true);
    await appId(plan).fill(draft.app);
    await introId(plan).fill(draft.intro);
  }
}

async function checkDraft(page: Page, screen: Screen, draft: Draft, why: string) {
  check(await offerName(page).inputValue(), draft.name, why + " offer name");
  const plan = plans(page).first();
  check(await plan.locator("[name=product_name]:visible").inputValue(), "Plan A", why + " first plan");
  if (screen === "offer-plan-more") {
    await fold(plan, true);
    check([await appId(plan).inputValue(), await introId(plan).inputValue()], [draft.app, draft.intro], why + " IDs");
  }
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

async function press(page: Page) {
  await saveButton(page).click();
  const all = page.locator("button:visible").filter({ hasText: /^\s*Save for all\s*$/ });
  if (await all.isVisible()) await all.click();
}

// Wait for the screen to finish, including an unexpected answer so the failure shows what it said.
async function settled(page: Page, expected: string, why: string) {
  await page.waitForFunction(`(() => {
    const t = document.body.innerText;
    return !/Saving/.test(t) && (/\\bSaved\\.|not saved|not confirmed|could not save|can.t be saved|changed in another|try again|server_word_/i.test(t)
      || [...document.querySelectorAll('[role=alert],.form-error')].some(e=>e.checkVisibility() && e.innerText.trim()));
  })()`);
  await paint(page);
  const text = await words(page);
  const messages = [LOST, REFUSED, SAVED, CONFLICT].filter(message => text.includes(message));
  check(messages, [expected], why + " expected " + expected + " in " + text);
  check(await page.getByText(expected, { exact: true }).filter({ visible: true }).count(), 1, why + " message in " + text);
  check(/server_word_|\bfuture\b|failed to fetch|unexpected token|syntaxerror|networkerror/i.test(text), false, why + " raw answer in " + text);
  await unsaved(page, expected !== SAVED, why);
}

type Write = { body: string; match: string | null; status?: number };
type Reply = (run: () => Promise<Response>) => Promise<Response | null>;
const refuse = (code: string) => Response.json({
  error: LEAK, message: LEAK, issues: [{ path: "name", code, message: LEAK }],
}, { status: 422 });

for (const width of [390, 1280] as const) describe(`${width}px`, () => {
  let shop: Shop | undefined, editor: OfferEditor, page: Page;
  let writes: Write[], next: Reply | undefined;

  async function stored(draft: Draft, why: string) {
    const offer = JSON.parse(await shop!.storedOffer("stripe"));
    check(offer.products.map((p: {name: string}) => p.name), ["Plan A"], why + " stored products");
    const plan = offer.products[0];
    check({ name: offer.name, app: plan?.app_plan_id ?? "", intro: plan?.intro_provider_ref ?? "" },
      draft, why + " stored offer " + JSON.stringify(plan));
  }

  async function open() {
    writes = [];
    next = undefined;
    shop = await openShop({ priceRepair: { width, withAppId: false, async save(body, match, handle) {
      const write: Write = { body, match };
      writes.push(write);
      const once = next;
      next = undefined;
      const run = async () => {
        const reply = await handle();
        write.status = reply.status;
        return reply;
      };
      const result = once ? await once(run) : await run();
      if (result) write.status = result.status;
      return result; // null sends HTTP 200 and just one byte of a two-byte response.
    } } });
    await stored(shopDraft, "initial");
    editor = await shop.offerEditor("stripe");
    page = editor.page;
  }

  afterEach(async () => {
    if (!shop) return;
    check(shop.unknown, [], "unexpected requests");
    await shop.close();
    shop = undefined;
  }, WAIT);

  for (const screen of screens) {
    const row = screen === "offer-plan-more" ? "T169.1 row 1" : "T169.1 row 2";
    const change = edited(screen);
    it(row + " take back " + (screen === "offer-plan-more" ? "both IDs" : "Spring") + " after loss, refuse the replay, save once", async () => {
      await open();
      await checkDraft(page, screen, shopDraft, "opening");
      await typeDraft(page, screen, change);
      await unsaved(page, true, "typed");
      next = async run => { await run(); return null; };
      await press(page);
      await settled(page, LOST, "LOST");
      check(writes.map(w => w.status), [200], "LOST ran once " + JSON.stringify(writes));
      await stored(change, "LOST");
      await checkDraft(page, screen, change, "LOST");
      await design(page, screen, "lost");

      await typeDraft(page, screen, shopDraft);
      await unsaved(page, true, "taken back before replay");
      check((await words(page)).includes(SAVED), false, "taken back before replay");
      await design(page, screen, "taken-back");
      // Refuse the replay itself. The real handler must never see it.
      next = async () => refuse("future");
      await press(page);
      await settled(page, REFUSED, "REFUSED");
      check(writes.map(w => w.status), [200, 422], "REFUSED requests " + JSON.stringify(writes));
      check([writes[1]?.body, writes[1]?.match], [writes[0]?.body, writes[0]?.match], "REFUSED identical replay");
      check(writes.some(w => w.match === "*"), false, "wildcard If-Match " + JSON.stringify(writes));
      await stored(change, "REFUSED");
      await checkDraft(page, screen, shopDraft, "REFUSED");
      const enabled = await saveButton(page).isEnabled();
      check(enabled, true, "REFUSED Save available " + await words(page));
      await design(page, screen, "server-refused");

      const before = writes.length;
      if (enabled) {
        await press(page);
        await settled(page, SAVED, "NORMAL");
      }
      // T327.1: after the lost write the old tag fails. Retry just once on moved.
      const normal = writes.slice(before);
      check(normal.map(w => w.status), [412, 200], "NORMAL stale tag, then one store");
      check(normal[0]?.match, writes[0]?.match, "NORMAL starts with the original tag");
      check(normal[1]?.body, normal[0]?.body, "NORMAL retry preserves the complete draft");
      check(!!normal[1]?.match && normal[1].match !== "*" && normal[1].match !== normal[0]?.match,
        true, "NORMAL retry uses a fresh version");
      await stored(shopDraft, "NORMAL");
      await checkDraft(page, screen, shopDraft, "NORMAL");
      if (enabled) await design(page, screen, "corrected");
      await editor.reload();
      await checkDraft(page, screen, shopDraft, "reload");
      await stored(shopDraft, "reload");
      await unsaved(page, false, "reload");
    }, WAIT);

    it(row + " Design " + screen + " typed, saved and conflicting " + width, async () => {
      await open();
      await typeDraft(page, screen, change);
      await unsaved(page, true, "typed");
      await design(page, screen, "typed");
      await press(page);
      await settled(page, SAVED, "ordinary Save");
      await stored(change, "ordinary Save");
      await checkDraft(page, screen, change, "ordinary Save");
      await design(page, screen, "saved");
      await typeDraft(page, screen, shopDraft);
      check((await words(page)).includes(SAVED), false, "Saved. after another edit");
      // Exercise the conflict message without opening a second editor.
      next = async () => refuse("conflict");
      await press(page);
      await settled(page, CONFLICT, "conflict");
      await design(page, screen, "conflict");
    }, WAIT);

    it(row + " Design " + screen + " typed while saving " + width, async () => {
      await open();
      await typeDraft(page, screen, change);
      let release!: () => void;
      const gate = new Promise<void>(done => { release = done; });
      next = async run => { await run(); await gate; return null; };
      try {
        await press(page);
        await expect.poll(() => writes[0]?.status, { timeout: 6000, message: "real handler before loss" }).toBe(200);
        await stored(change, "held answer");
        await typeDraft(page, screen, shopDraft);
        await checkDraft(page, screen, shopDraft, "edited during Save");
        await design(page, screen, "pending");
      } finally {
        release();
      }
      await settled(page, LOST, "edited during Save");
      await checkDraft(page, screen, shopDraft, "edited before loss");
      await design(page, screen, "edited-before-loss");
    }, WAIT);
  }

  it("T169.1 row 1 Design offer-plans and offer-plan-more on opening, empty and lists " + width, async () => {
    await open();
    const first = plans(page).first();
    await design(page, "offer-plans");
    await fold(first, true);
    await design(page, "offer-plan-more");
    // Plans uses native choices. The provider list is inside More.
    await first.locator('[data-l8-action="open-id-lists"]:visible').click();
    await first.locator("select[data-l8-id-picker]:visible").first().waitFor();
    await design(page, "offer-plan-more", "lists");
    await first.locator('[data-l8-action="type-id"]:visible').click();
    // An existing active Shop always has Plan A. Empty the editable fields in place.
    await first.locator("input[name=provider_ref]:visible").fill("");
    await design(page, "offer-plan-more", "empty");
    await fold(first, false);
    await offerName(page).fill("");
    await design(page, "offer-plans", "empty");
  }, WAIT);

  it("T169.1 row 2 Design offer-plans and offer-plan-more many and longest name " + width, async () => {
    await open();
    await offerName(page).fill("Long " + "A".repeat(75));
    check((await offerName(page).inputValue()).length, 80, "long offer name");
    for (const letter of "BCDEF") {
      await page.locator("button:visible").filter({ hasText: /^\s*\+?\s*Add product\s*$/i }).click();
      const row = plans(page).last();
      await row.locator("[name=product_name]:visible").fill("Long " + letter.repeat(75));
      await field(row, "Regular price").fill("9.99");
      await fold(row, true);
      await row.locator("input[name=provider_ref]:visible").fill(INTRO);
      await fold(row, false);
    }
    check(await plans(page).count(), 6, "many products");
    await design(page, "offer-plans", "many");
    await fold(plans(page).first(), true);
    await design(page, "offer-plan-more", "many");
  }, WAIT);

  it("T169.1 row 1 Design offer-plan-more and offer-plans empty price refusal " + width, async () => {
    await open();
    const first = plans(page).first();
    await fold(first, true);
    await field(first, "Regular price").fill("");
    await press(page);
    await first.locator("[role=alert]:visible,.form-error:visible").filter({ hasText: /\w/ }).first().waitFor();
    // Plans can delegate this validation to the handler. Local duplicate-label
    // validation belongs to another tab, outside the two screens of this repair.
    const state = writes.length ? "empty-price-refused" : "page-refused";
    if (writes.length) check(writes.length === 1 && Math.trunc((writes[0]?.status ?? 0) / 100) === 4,
      true, "empty price refusal " + JSON.stringify(writes));
    await stored(shopDraft, "empty price refusal");
    await design(page, "offer-plan-more", state);
    await fold(first, false);
    await design(page, "offer-plans", state);
  }, WAIT);
});
