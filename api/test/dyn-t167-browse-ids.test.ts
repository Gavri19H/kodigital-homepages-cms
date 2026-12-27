import { afterEach, describe, expect, it } from "vitest";
import type { Locator, Page } from "playwright";
import { breakIt, judge, noteBreak, picture, twice, type Finding, type Region } from "./helpers/cms-design";
import { openShop, type Shop, type ShopOptions } from "./helpers/dyn-t29-shop";

const PLAN = "price_t29plana", EXTRA = "price_t29extra";
const PLANS = "offer-plans", MORE = "offer-plan-more";
const ROW = "[data-l8-product]", SAVE = "button[data-insp-host-save]";
const rules = ["Layout", "One place", "Words", "Controls", "Look", "Minimal", "Phone and computer"];
type View = "closed" | "open" | "lists";
type Answer = NonNullable<ShopOptions["priceRepair"]>["save"];
const plans = (page: Page) => page.locator(ROW + ":visible");
const plan = (page: Page) => plans(page).first();
const more = (row: Locator) => row.locator("summary:visible").filter({ hasText: /^\s*More\s*$/ });
const input = (at: Page | Locator, name: string) => at.getByLabel(name, { exact: true }).filter({ visible: true });
const priceId = (row: Locator) => row.locator("input[name=provider_ref]:visible");
const save = (page: Page) => page.locator(SAVE + ":visible");
const text = async (page: Page) => (await page.locator("body").innerText()).replace(/\s+/g, " ").trim();
const paint = async (page: Page) => { await page.evaluate("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))"); };
function check(got: unknown, want: unknown, why: string) {
  expect.soft(got, why + " saw " + JSON.stringify(got)).toEqual(want);
}
async function fold(row: Locator, open: boolean) {
  const handle = more(row);
  if (await handle.evaluate(el => el.matches("details[open] > summary")) !== open) await handle.click();
  await row.locator("input[name=app_plan_id]:visible").waitFor({ state: open ? "visible" : "hidden" });
}

// Count only painted fields. A label can be display:contents, and a closed
// details can still give its children non-empty bounding rectangles.
type Slot = {
  name: string; label: string; picker: boolean; inside: boolean;
  left: number; top: number; width: number; height: number; value: string; focused: boolean;
};
type Readout = { findings: Finding[]; groups: string[][]; slots: Slot[]; focus: string };
const inspect = String.raw`(view, opening) => {
  const findings = [], issue = (rule, says) => findings.push({rule, says});
  const box = e => e.getBoundingClientRect();
  const seen = e => e.checkVisibility({checkOpacity:true, checkVisibilityCSS:true}) &&
    box(e).height > 1 && box(e).width > 1;
  const all = (root, sel) => [...root.querySelectorAll(sel)].filter(seen);
  const clean = s => (s || '').replace(/\s+/g,' ').trim();
  const words = e => clean(e.innerText);
  const root = document.querySelector('[data-builder]') || document.body;
  const rows = all(root,'[data-l8-product]'), row = rows[0];
  const summary = row && all(row,'summary').find(e=>words(e)==='More');
  const fold = summary?.closest('details');
  const save = all(root,'button[data-insp-host-save]');
  if (save.length!==1) issue('Layout','visible Save buttons: '+save.length);
  else {
    const button = save[0], line = box(button), head = button.closest('.builder-head') || root;
    const along = all(head,'a,button,h1,h2,b,strong,small,span,div,[role=status]').filter(e=>
      !e.contains(button) && box(e).height<=Math.max(52,line.height+16) &&
      Math.min(line.bottom,box(e).bottom)-Math.max(line.top,box(e).top)>1);
    const names = along.map(e=>[words(e),e.title,e.getAttribute('aria-label')].filter(Boolean).join(' '));
    const name = all(root,'input').find(e=>e.labels?.[0] && words(e.labels[0])==='Offer name')?.value;
    const missing = [];
    if (!names.some(t=>/\bBack\b|^‹|Product offers/i.test(t))) missing.push('Back');
    if (!along.some(e=>words(e) && (name ? words(e).includes(name) || e.title===name ||
      name.startsWith(words(e).replace(/…$/,'')) : /Product offer|Shop|Spring|Long|May/i.test(words(e))))) missing.push('name');
    if (!along.some(e=>/\b(active|draft|archived)\b/i.test(words(e)))) missing.push('status');
    if (!/sav(e|ing)/i.test(words(button)+' '+button.getAttribute('aria-label'))) missing.push('Save');
    if (line.bottom+scrollY>190 || (head!==root && seen(head) && line.top-box(head).top>line.height))
      missing.push('top row');
    if (missing.length) issue('Layout','missing '+missing.join(', ')+' on '+JSON.stringify({line,names}));
  }

  const fields = all(root,'input:not([type=hidden],[type=radio]),textarea,select,[role=group],[role=radiogroup],[role=switch]');
  const groups = [[], ...rows.map(()=>[])];
  const caption = e => {
    const label = e.labels?.[0] || e.closest('label');
    const own = label && clean([...label.childNodes].filter(n=>n.nodeType===3).map(n=>n.data).join(' '));
    return own || clean(e.getAttribute('aria-label')) || clean(label?.querySelector('.form-label,.lbl,span')?.innerText);
  };
  for (const e of fields) {
    const key = e.name || caption(e) || e.dataset.l8IdPicker;
    if (key) groups[1+rows.indexOf(e.closest('[data-l8-product]'))].push(key);
    if (e.matches('select') && !clean(e.selectedOptions[0]?.text)) issue('Controls','blank list: '+key);
  }
  if (!summary || !fold || fold.open!==(view!=='closed'))
    issue('Minimal','Plan A More should be '+view+', saw '+JSON.stringify({open:fold?.open,plans:rows.length}));

  const labels = [], range = document.createRange(), walk = document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
  for (let n; n=walk.nextNode();) {
    const name = clean(n.data), owner = n.parentElement;
    if (!name || owner.closest('select,option,script,style,textarea,button')) continue;
    let p=owner;
    while (p && getComputedStyle(p).display==='contents') p=p.parentElement;
    if (!p || !seen(p)) continue;
    range.selectNodeContents(n);
    const bounds=range.getBoundingClientRect();
    if (bounds.width>0) labels.push({name,owner,bounds});
  }
  const basic = ['Offer name','Provider','Mode','Product name','Kind','Add-on','Regular price','First price'];
  const needed = view==='closed' ? basic : [...basic,'Billing period','Period unit','Price ID','App plan ID'];
  const moreBox = summary && box(summary);
  for (const name of needed) {
    const at = labels.filter(l=>l.name.toLowerCase()===name.toLowerCase() &&
      l.owner.closest('[data-l8-product]')===(basic.indexOf(name)>=0 && basic.indexOf(name)<3 ? null : row));
    const bounds = at.map(l=>{
      const holder = l.owner.closest('label,.form-group,[data-insp-control]');
      const direct = {'Regular price':'input[name=regular]','App plan ID':'[name=app_plan_id]',
        'Price ID':'[name=provider_ref],select[data-l8-id-picker="provider_ref"]','Product name':'input[name=product_name]'};
      const control = (direct[name] && all(row,direct[name])[0]) ||
        (holder && (all(holder,'input,select,[role=group],[role=switch]')[0] || holder.control));
      return {label:l.bounds,control:control && seen(control) ? box(control) : undefined};
    });
    if (!at.length) issue('Minimal','missing '+name+' among '+JSON.stringify(labels.map(l=>l.name)));
    else if (opening && !bounds.some(b=>[b.label,b.control].every(r=>!r || (r.top>=-1 && r.bottom<=innerHeight+1))))
      issue('Minimal',name+' outside '+innerHeight+': '+JSON.stringify(bounds));
    if (fold && !basic.includes(name) && !at.some(l=>fold.contains(l.owner))) issue('Minimal',name+' outside More');
  }
  if (opening && view==='closed' && moreBox) {
    const prices = labels.filter(l=>l.owner.closest('[data-l8-product]')===row && /24\.99/.test(l.name));
    if (!prices.some(p=>(p.bounds.bottom<=moreBox.top+1 || (p.bounds.left<moreBox.left && p.bounds.top<moreBox.bottom)) &&
        p.bounds.top>=0 && p.bounds.bottom<=innerHeight+1) ||
        moreBox.bottom>innerHeight+1) issue('Minimal','short price line and More: '+JSON.stringify({prices:prices.map(p=>p.bounds),moreBox}));
  }
  const commands = all(root,'button,a,[role=button],[data-l8-action]').filter(e=>
    ['Browse IDs','Type ID instead','Refresh the lists'].includes(words(e)) ||
    ['open-id-lists','type-id'].includes(e.dataset.l8Action));
  const want = view==='closed' ? [] : view==='open' ? ['Browse IDs'] : ['Type ID instead','Refresh the lists'];
  const shown = commands.map(e=>({name:words(e),inside:!!fold?.contains(e),at:box(e)}));
  if (JSON.stringify(shown.map(c=>c.name).sort())!==JSON.stringify([...want].sort()) || shown.some(c=>!c.inside))
    issue('Minimal','expected '+JSON.stringify(want)+' inside Plan A More, saw '+JSON.stringify(shown));
  if (fold?.open && commands.length) {
    const top = Math.min(...commands.map(e=>box(e).top));
    const later = all(fold,'input,textarea,select,button,a,summary,[role=switch],[role=button]').filter(e=>
      !commands.includes(e) && (box(e).bottom>top+1 ||
        commands.some(c=>fold.contains(c) && (c.compareDocumentPosition(e)&Node.DOCUMENT_POSITION_FOLLOWING))))
      .map(e=>[e.name || words(e),box(e)]);
    for (const l of labels) if (fold.contains(l.owner) && l.bounds.top>=top+1) later.push([l.name,l.bounds]);
    if (later.length) issue('Minimal','ID actions must be last: '+JSON.stringify({shown,later}));
    if (shown.length===2 && Math.abs(shown[0].at.top-shown[1].at.top)>1)
      issue('Phone and computer','ID actions on two lines: '+JSON.stringify(shown));
  }

  const slots = [];
  for (const e of fields) {
    const picker = e.matches('select[data-l8-id-picker]');
    if (!picker && !(row?.contains(e) && e.matches('input,select') &&
        (/provider_ref|intro.*ref|app_plan_id/.test(e.name) || /\bID$/i.test(caption(e))))) continue;
    const r=box(e);
    slots.push({name:e.name || e.dataset.l8IdPicker, label:caption(e), picker,
      inside:!!fold?.open && fold.contains(e), left:r.left-(moreBox?.left||0), top:r.top-(moreBox?.top||0),
      width:r.width, height:r.height, value:e.value, focused:document.activeElement===e});
  }
  const lists=slots.filter(s=>s.picker);
  if (view==='lists' ? !lists.length || lists.some(s=>!s.inside) : lists.length)
    issue('Controls','ID lists in '+view+': '+JSON.stringify(slots));
  const active = document.activeElement;
  return {findings,groups,slots,focus:active?.tagName+' '+(active?.name || active?.outerHTML.slice(0,160))};
}`;

async function form(page: Page, view: View, opening: boolean) {
  const read = await page.evaluate(`(${inspect})("${view}",${opening})`) as Readout;
  read.groups.forEach((group, index) => {
    for (const finding of twice(group)) read.findings.push({ ...finding, says: (index ? "Plan " + index : "Offer") + " " + finding.says });
  });
  return read;
}

// Each mutation is reversible even when the element's text or visibility changes.
async function breaks(page: Page, region: Region, view: View, before: Finding[], where: string) {
  const common = [
    ["Words","a five-word label","label","This label has five words",""],
    ["Controls","a range slider","input","","el.type='range'"],
    ["Look","purple outside the palette","div","Colour","el.style.setProperty('color','#9700ba','important')"],
    ["Phone and computer","cut a row off at ten pixels","div","Outside",
      "el.style.setProperty('overflow','hidden','important');el.style.setProperty('width','10px','important');el.style.setProperty('white-space','nowrap','important');el.style.setProperty('text-overflow','clip','important')"],
  ] as const;
  for (const [rule, fault, tag, word, change] of common) {
    const put = `(async () => {
      const el=document.createElement('${tag}');
      el.id='break-t167'; el.textContent='${word}';
      el.style.setProperty('transition','none','important');
      el.style.setProperty('display','block','important');
      el.style.setProperty('width','100px','important');
      el.style.setProperty('height','24px','important');
      ${change};
      document.querySelector('${region.root}').append(el);
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    })()`;
    const hit = await breakIt(page, region, rule, where+" "+fault, put, "document.getElementById('break-t167').remove()");
    check(hit, true, "Design "+rule+" "+where+" missed "+fault);
  }

  const own = [
    ["Layout","move Save below the top row", "move(document.querySelector('button[data-insp-host-save]'),'110px')"],
    ["One place","a second Product name box with the same storage name",
      "const copy=row.querySelector('input[name=product_name]').cloneNode();copy.removeAttribute('id');row.append(copy);window.undo167=()=>copy.remove()"],
    ["Minimal", view==="closed" ? "put Browse IDs outside closed More" : "put a field below the ID actions",
      view==="closed"
        ? "const b=document.createElement('button');b.textContent='Browse IDs';row.append(b);window.undo167=()=>b.remove()"
        : "const field=document.createElement('input');field.name='afterActions';fold.append(field);move(field,'150px');window.undo167=()=>field.remove()"],
  ] as const;
  const fit = ["Minimal","move a common setting under the window",
    "move(row.querySelector('input[name=regular]'),'120vh')"] as const;
  for (const [rule, fault, change] of view==="lists" ? own : [...own,fit]) {
    await page.evaluate(`(() => {
      const row=[...document.querySelectorAll('[data-l8-product]')].find(e=>e.checkVisibility());
      const fold=[...row.querySelectorAll('summary')].find(e=>e.innerText.trim()==='More').closest('details');
      const move=(e,top)=>{
        const css=e.style.cssText;
        window.undo167=()=>{e.style.cssText=css};
        for (const [k,v] of Object.entries({transition:'none',position:'relative',top})) e.style.setProperty(k,v,'important');
      };
      ${change};
    })()`);
    try {
      await paint(page);
      const after = (await form(page,view,view!=="lists")).findings;
      const red = after.find(f=>f.rule===rule && !before.some(b=>b.rule===rule && b.says===f.says));
      if (red) noteBreak(rule, where+" "+fault, red.says);
      else check(after.map(f=>f.says), ["new finding"], "Design "+rule+" "+where+" missed "+fault);
    } finally {
      await page.evaluate("window.undo167(); delete window.undo167");
      await paint(page);
    }
  }
}

async function design(page: Page, view: View, state = "") {
  const screen = view==="closed" ? PLANS : MORE;
  const file = screen + (state ? "-"+state : "");
  const where = file + " " + page.viewportSize()!.width;
  const opening = !state || state==="many";
  await page.evaluate("document.fonts.ready");
  await paint(page);
  const region: Region = {
    root: await page.locator("[data-builder]:visible").count() ? "[data-builder]" : "body",
    tables:true, panelSpacing:true,
    // The offer's tabs are only subject to the one-row rule.
    tabs: (await page.locator("[role=tab]:visible").allTextContents()).map(t=>t.trim()),
  };
  const read = await form(page,view,opening);
  const findings = [...read.findings, ...await judge(page,region)];
  await picture(page,file).catch(error=>findings.push({rule:"Look",says:String(error)}));
  for (const rule of rules) check(findings.filter(f=>f.rule===rule),[], "Design "+rule+" "+where);
  // Additional states use these same checks. Plant after the picture, on both
  // named screens and again with the replacement controls in place.
  if (!state || state==="lists") await breaks(page,region,view,read.findings,where);
  return read;
}

// Compare the two presentations relative to the heading, so scrolling to
// reach Browse IDs (or Chromium scrolling the focused list) changes nothing.
function replacements(before: Readout, after: Readout) {
  const lists = after.slots.filter(s=>s.picker);
  const remaining = after.slots.filter(s=>!s.picker);
  // App plan ID belongs to the app account. It can stay a text field.
  const boxes = before.slots.filter(s=>s.name!=="app_plan_id" || !remaining.some(t=>t.name===s.name));
  const seen = JSON.stringify({before:before.slots,after:after.slots,focus:after.focus});
  check(boxes.some(b=>b.name==="provider_ref" && b.value===PLAN),true,"starting Price ID "+seen);
  check(boxes.every(b=>!b.picker && b.inside),true,"original ID boxes inside More "+seen);
  check(lists.length,boxes.length,"one list per ID box "+seen);
  check(lists[0]?.focused,true,"first list has focus without another press "+seen);
  for (const [i,b] of boxes.entries()) {
    const list = lists[i];
    check(remaining.some(t=>t.name===b.name),false,"text box still shown for "+b.name+" "+seen);
    // A list must occupy the original box's slot. The arrow can change its
    // intrinsic size, so use the old centre rather than identical dimensions.
    const x=b.left+b.width/2, y=b.top+b.height/2;
    check(!!list && list.inside && x>=list.left && x<list.left+list.width && y>=list.top && y<list.top+list.height,
      true,"list in place of "+b.name+" "+seen);
  }
  return boxes.findIndex(b=>b.name==="provider_ref");
}

async function dirty(page: Page, expected: boolean) {
  const visibleDots = `[...document.querySelectorAll('[title="Unsaved changes"]')]
    .filter(e=>e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && e.getBoundingClientRect().width>0)`;
  if (expected) await page.waitForFunction(`(() => ${visibleDots}.length>0)()`,undefined,{timeout:6000});
  const dots = await page.evaluate(`${visibleDots}.map(e=>[getComputedStyle(e).backgroundColor,e.getBoundingClientRect().width,e.getBoundingClientRect().height])`) as [string,number,number][];
  check(dots.length,expected?1:0,"unsaved dots "+JSON.stringify(dots));
  if (!expected) return;
  check(dots.some(([colour,w,h])=>{
    const [r=0,g=0,b=0]=(colour.match(/\d+/g)??[]).map(Number);
    return r>g && g>b && w<=8 && h>0 && h<=8;
  }),true,"orange dot "+JSON.stringify(dots));
  check((await text(page)).includes("Saved."),false,"stale Saved.");
}

async function press(page: Page) {
  await save(page).click();
  const confirm = page.locator("button:visible").filter({hasText:/^\s*Save for all\s*$/});
  if (await confirm.isVisible()) await confirm.click();
}

async function settled(page: Page, message?: string) {
  await page.waitForFunction(`(() => {
    const t=document.body.innerText;
    return !/Saving/.test(t) && (/Saved\\.|not saved|not confirmed|changed in another|try again|server_word_/i.test(t)
      || [...document.querySelectorAll('[role=alert],.form-error')].some(e=>e.checkVisibility() && e.innerText.trim()));
  })()`);
  await paint(page);
  const said=await text(page);
  if (message) check(said.includes(message),true,"expected "+message+" in "+said);
  check(/server_word_|failed to fetch|unexpected token|syntaxerror|networkerror/i.test(said),false,"raw answer "+said);
  return said;
}

async function pair(page: Page, state: string) {
  await fold(plan(page),false);
  await design(page,"closed",state);
  await fold(plan(page),true);
  await design(page,"open",state);
}

for (const width of [390,1280] as const) describe(`${width}px`, () => {
  let shop: Shop | undefined;
  let release: (()=>void) | undefined;
  const writes: string[] = [];
  async function open(answer: Answer = (_body,_match,run)=>run()) {
    writes.length=0;
    shop=await openShop({ priceRepair:{width,withAppId:false,save(body,match,run){
      writes.push(body);
      return answer(body,match,run);
    }}});
    const editor=await shop.offerEditor("stripe");
    const page=editor.page;
    check(await input(page,"Offer name").inputValue(),"Shop","opened saved offer directly");
    check(await plans(page).count(),1,"one product");
    check(await plan(page).locator("[name=product_name]:visible").inputValue(),"Plan A","saved plan");
    return editor;
  }
  afterEach(async ()=>{
    release?.();
    release=undefined;
    if (shop) {
      check(shop.unknown,[],"unexpected requests");
      await shop.close();
      shop=undefined;
    }
  },30_000);

  it("T167.1 row 1 Browse IDs replaces the boxes in open More and focuses the first list", async ()=>{
    const {page}=await open();
    const row=plan(page);
    await dirty(page,false);
    await design(page,"closed");
    await fold(row,true);
    const before=await design(page,"open");

    // The before version may put this action outside the fold. Still press
    // the visible action and record where the lists actually appeared.
    const browse=page.locator("button:visible").filter({hasText:/^\s*Browse IDs\s*$/});
    await browse.click();
    const lists=page.locator("select[data-l8-id-picker]:visible");
    // Do not scroll or change focus to find the results. Include the visible
    // page and choices in a failure even when the entire fold disappeared.
    await expect.poll(async ()=>{
      const options=await lists.locator("option").evaluateAll(els=>els.map(el=>[el.getAttribute("value"),el.textContent]));
      return JSON.stringify({options,page:await text(page)});
    },{timeout:6000,message:"Browse IDs must show the price lists without another press"}).toContain(EXTRA);
    await paint(page);
    const after=await form(page,"lists",false);
    const at=replacements(before,after);
    await dirty(page,false);
    await design(page,"lists","lists");
    expect(at,"missing original Price ID "+JSON.stringify(before.slots)).toBeGreaterThanOrEqual(0);
    const picker=lists.nth(at);
    const options=await picker.locator("option").evaluateAll(els=>els.map(el=>({
      value:el.getAttribute("value")??"",label:el.textContent??""
    })));
    const index=options.findIndex(o=>o.value.includes(EXTRA) || o.label.includes(EXTRA));
    expect(index,"Price ID choices "+JSON.stringify(options)).toBeGreaterThanOrEqual(0);
    await picker.selectOption({index});
    await paint(page);
    await dirty(page,true);
    if (await lists.count()) {
      const picked=await picker.evaluate(el=>{
        const selected=(el as unknown as {selectedOptions:{value:string;text:string}[]}).selectedOptions[0];
        return [selected?.value,selected?.text];
      });
      check(picked.some(v=>v?.includes(EXTRA)),true,"Price ID pick "+JSON.stringify(picked));
      await design(page,"lists","picked");
      await row.locator('[data-l8-action="type-id"]:visible').click();
    }
    check(await priceId(row).inputValue(),EXTRA,"selected Price ID back in the box");
    await dirty(page,true);
    check(writes,[],"picking only changes the draft");
  },45_000);

  it("T167.1 row 1 Design empty, many plans and long names "+width,async ()=>{
    const {page}=await open();
    await input(page,"Offer name").fill("");
    await design(page,"closed","empty");
    await fold(plan(page),true);
    await priceId(plan(page)).fill("");
    await design(page,"open","empty");
    await priceId(plan(page)).fill(PLAN);
    await fold(plan(page),false);
    await input(page,"Offer name").fill("Long "+"A".repeat(75));
    for (const letter of "BCDEF") {
      await page.locator("button:visible").filter({hasText:/^\s*\+?\s*Add product\s*$/i}).click();
      const row=plans(page).last();
      await row.locator("[name=product_name]:visible").fill("Long "+letter.repeat(75));
      await input(row,"Regular price").fill("9.99");
      await fold(row,true);
      await priceId(row).fill(EXTRA);
      await fold(row,false);
    }
    check(await plans(page).count(),6,"many plans");
    await page.evaluate("window.scrollTo({top:0,behavior:'instant'})");
    await save(page).scrollIntoViewIfNeeded();
    await pair(page,"many");
  },45_000);

  it("T167.1 row 1 Design typed, saved, edited again and refused "+width,async ()=>{
    const editor=await open(), page=editor.page;
    const row=plan(page);
    await input(page,"Offer name").fill("Spring");
    await dirty(page,true);
    await design(page,"closed","typed");
    await fold(row,true);
    await row.locator("input[name=app_plan_id]:visible").fill("app_plan_a");
    await design(page,"open","typed");
    await press(page);
    await settled(page,"Saved.");
    await dirty(page,false);
    const stored=JSON.parse(await shop!.storedOffer("stripe"));
    check([stored.name,stored.products[0].app_plan_id],["Spring","app_plan_a"],"saved fields");
    await pair(page,"saved");
    await input(row,"Regular price").fill("");
    await dirty(page,true);
    const before=writes.length;
    await press(page);
    const said=await settled(page);
    check(said.includes("Saved."),false,"empty Regular price "+said);
    await dirty(page,true);
    await pair(page,writes.length===before ? "page-refused" : "empty-price-refused");
    await editor.reload();
    await fold(row,true);
    check(await row.locator("input[name=app_plan_id]:visible").inputValue(),"app_plan_a","saved ID after reload");
    check(await input(row,"Regular price").inputValue(),"24.99","refused price after reload");
  },45_000);

  it("T167.1 row 1 Design typed during Save, stored answer lost and draft taken back "+width,async ()=>{
    const held=new Promise<void>(done=>{release=done});
    let status: number | undefined;
    const {page}=await open(async (_body,_match,run)=>{
      const response=await run();
      status=response.status;
      await held;
      return null; // Shop sends the 200 header and just the first byte.
    });
    await input(page,"Offer name").fill("Spring");
    await press(page);
    await expect.poll(()=>status,{timeout:6000,message:"handler before loss"}).toBe(200);
    check(JSON.parse(await shop!.storedOffer("stripe")).name,"Spring","stored before the lost reply");
    await input(page,"Offer name").fill("Shop");
    await pair(page,"pending");
    release!();
    await settled(page,"Save not confirmed. Try again.");
    await dirty(page,true);
    check(await input(page,"Offer name").inputValue(),"Shop","draft after lost reply");
    check(writes.length,1,"one Save before retry "+JSON.stringify(writes));
    await pair(page,"lost");
  },45_000);

  // Let a second window really save first. Inject the documented conflict
  // response for the stale write, since this tests the editor's reaction.
  for (const code of ["future","conflict"]) it("T167.1 row 1 Design "+code+" refusal "+width,async ()=>{
    const message="server_word_".padEnd(200,"x");
    let refuse=code!=="conflict";
    const {page}=await open(async (_body,_match,run)=>refuse
      ? Response.json({error:message,message,issues:[{path:"name",code,message}]},{status:422}) : run());
    await input(page,"Offer name").fill("May");
    if (!refuse) {
      const other=await shop!.offerEditor("stripe");
      try {
        await input(other.page,"Offer name").fill("Spring");
        await press(other.page);
        await settled(other.page,"Saved.");
      } finally { await other.close(); }
      refuse=true;
    }
    const before=writes.length;
    await press(page);
    await settled(page,code==="conflict" ? "Changed in another window. Copy your change, reload, then save again." : "Not saved. Try again.");
    check(writes.length-before,1,"one refused Save "+JSON.stringify(writes));
    check(JSON.parse(await shop!.storedOffer("stripe")).name,code==="conflict" ? "Spring" : "Shop","stored name after refusal");
    await dirty(page,true);
    check(await input(page,"Offer name").inputValue(),"May","refused draft");
    await pair(page,code==="conflict" ? "conflict" : "server-refused");
  },45_000);
});
