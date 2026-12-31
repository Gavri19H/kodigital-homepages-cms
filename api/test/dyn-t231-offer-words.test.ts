import { describe, expect, it } from "vitest";
import type { Locator, Page } from "playwright";
import { breakIt, judge, noteBreak, picture, twice, type Finding } from "./helpers/cms-design";
import { openShop, type Shop, type OfferEditor } from "./helpers/dyn-t29-shop";
import { byName, check, dot, gone, line, lineCount, notWhole, openTab, pressAndHear, settle, stands, toTop, withoutMessages } from "./helpers/dyn-t231-pieces";

const extra = "price_t29extra", planId = "price_t29plana", browse = "Browse IDs";
const kind = ["Sale until a date", "Extra, applied by a button", "Code"];
const hint = "Any promo code needs Link codes and Stripe.";
const wanted = ["Sale · Guidebook · Stripe price", extra, extra + " found"];
const root = "[data-builder]", head = ".builder-head", plan = "[data-l8-product]:visible";
const save = "button[data-insp-host-save]:visible";
const product = (p: Page) => p.locator(plan + " [name=product_name]:visible");
const prices = (p: Page) => p.locator("[data-l8-pricelist]:visible");
const fold = (at: Locator) => at.locator("details:visible").filter({ has: at.page().locator("summary:visible").filter({ hasText: /^\s*More\s*$/ }) });
const clean = (s: string) => s.replace(/\s+/g, " ").trim();
const N = JSON.stringify;
const visibleWords = (at: Locator) => at.allInnerTexts().then(all => all.map(clean));
function equal(got: unknown, want: unknown, label: string) {
  expect.soft(N(got), label + " — expected " + N(want) + ", saw " + N(got)).toBe(N(want));
}
type Width = 390 | 1280;
type Trial = { p: Page; shop: Shop; editor: OfferEditor; writes: number[];
  reply: { way: "right" | "lost" | "late"; release(): void } };
const mine = (method: string, path: string) => method === "PUT" && /^\/api\/admin\/leadgen\/dyn\/l8\/offers\/[^/]+$/.test(path);
async function trial(width: Width, test: (t: Trial) => Promise<void>) {
  const writes: number[] = [];
  const reply: Trial["reply"] = { way: "right", release() {} };
  // T148's shop owns the HTTP response. Its null result cuts a 200 after one byte.
  const shop = await openShop({ priceRepair: { width, withAppId: false, async save(_body, _match, run) {
    const answer = await run();
    writes.push(answer.status);
    if (reply.way === "late") await new Promise<void>(done => { reply.release = done; });
    return reply.way === "lost" ? null : answer;
  } } });
  try {
    const editor = await shop.offerEditor("stripe"), p = editor.page;
    await settle(p);
    equal(await product(p).evaluateAll((es: any[]) => es.map(e => e.value)), ["Plan A"], "Shop opens with Plan A alone");
    await test({ p, shop, editor, writes, reply });
    equal(shop.unknown, [], "only the three stand-ins");
  } finally { reply.release(); await shop.close(); }
}
async function tab(p: Page, name: string) {
  const tabs = "[role=tab]:visible";
  if (await p.locator(tabs).count()) await openTab(p, tabs, name);
  else { await (await byName(p, name, "button:visible")).click(); await settle(p); }
}
async function more(at: Locator) {
  if (!await fold(at).evaluate((el: any) => el.open)) await (await byName(at, "More", "summary:visible")).click();
  await fold(at).locator("input:visible").first().waitFor();
  await settle(at.page());
}
async function add(p: Page) {
  await tab(p, "Prices");
  await (await byName(p, "+ Add price list")).click();
  await prices(p).waitFor();
  await settle(p);
}
async function lastButton(at: Locator, where: string) {
  const b = await byName(at, browse);
  const seen = await b.evaluate((e: any) => {
    const d = e.closest("details");
    const menu = e.closest("[data-l8-id-menu]") ?? e;
    return { inside: !!d?.open, direct: d === menu.parentElement, last: d?.lastElementChild === menu };
  });
  equal(seen, { inside: true, direct: true, last: true }, where + " ends in Browse IDs");
  equal(await at.getByRole("button", { name: browse, exact: true }).and(b).count(), 1,
    where + " spoken Browse IDs " + await b.ariaSnapshot());
}
const nameBox = (p: Page) => prices(p).locator("input[name=list_name]:visible").first();
const priceBox = (p: Page) => fold(prices(p)).locator("input[name=price]:visible");
const coupon = (p: Page) => fold(prices(p)).locator("input[name=item_ref]:visible, select[data-l8-id-picker=item_ref]:visible");
async function boxes(p: Page, title: string, where: string) {
  const area = fold(prices(p));
  await toTop(priceBox(p));
  const read = await area.evaluate((d: any, title) => {
    const text = (e: any) => (e.innerText || "").replace(/\s+/g," ").trim();
    const drawn = (s: string): any[] => [...d.querySelectorAll(s)].filter(e => e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}));
    const titleBox = drawn("*").find(e => text(e) === title);
    const fields = drawn("[data-l8-price-for] input,[data-l8-price-for] select").map(e => {
      const l = e.labels?.[0];
      const names = l ? [...l.childNodes].filter((n:any) => n.nodeType === 3 || n.nodeType === 1 && !n.matches("input,select,button") && !n.contains(e))
        .map((n:any) => n.nodeType === 3 ? n.data : n.innerText).join(" ").replace(/\s+/g," ").trim() : "";
      return [names, !!titleBox && titleBox.getBoundingClientRect().bottom <= e.getBoundingClientRect().top + 1];
    });
    return { title: titleBox && text(titleBox), fields };
  }, title);
  equal(read, { title, fields: [["Price",true],["Coupon or ID",true]] }, where + " plan over its named boxes");
}
async function pick(p: Page, inspect = false) {
  const original = await coupon(p).elementHandle();
  await (await byName(prices(p), browse)).click();
  const list = p.locator("select:visible").filter({has: p.locator("option[value='" + extra + "']")});
  await list.waitFor(); await settle(p);
  if (inspect) {
    equal(await list.evaluate((e:any) => e === e.ownerDocument.activeElement),true,"Browse IDs moves focus");
    await design(p,"offer-prices-more","picker");
    await toTop(list);
    await list.scrollIntoViewIfNeeded();
    await settle(p);
    equal(await notWhole(list),"","the ID list is in view");
    equal(await list.evaluate((s: any, old: any) => ({
      open: !!s.closest("details[open]"), focus: s === s.ownerDocument.activeElement,
      replaces: !old.checkVisibility() && old.parentElement === s.parentElement &&
        s.labels?.[0]?.querySelector(".form-label")?.innerText.trim() === "Coupon or ID",
    }), original), { open: true, focus: true, replaces: true }, "focused list replaces Coupon or ID");
  }
  await list.selectOption({value: extra});
  await p.waitForFunction(`(() => [...document.querySelectorAll("select")].some(e => e.checkVisibility() && e.value === "${extra}"))()`);
  await settle(p);
  equal(await coupon(p).inputValue(), extra, "pick in Coupon or ID");
}
async function prepare(p: Page) {
  await add(p);
  await nameBox(p).fill("Sale");
  await more(prices(p));
  await priceBox(p).fill("19.99");
  await pick(p);
  await tab(p,"Plans");
  await product(p).fill("Guidebook"); await product(p).blur();
  await settle(p);
  await tab(p,"Prices"); await more(prices(p));
}
async function stored(t: Trial) {
  const { p, shop, writes } = t;
  equal(await pressAndHear(p, p.locator(save), mine, line(p, "Saved.")), "", "Save confirmed");
  equal(writes, [200], "one saved offer");
  const offer = JSON.parse(await shop.storedOffer("stripe"));
  const lists = offer.price_lists;
  equal(offer.products.map((v: any) => [v.name,v.provider_ref]), [["Guidebook",planId]], "rename keeps plan ID");
  equal(lists.length, 1, "one price list");
  equal([lists[0]?.name,lists[0]?.items.map((i:any) => [i.product,i.price_cents,i.provider_ref])],
    ["Sale",[[offer.products[0].key,1999,extra]]],"stored Sale at 19.99 with the picked ID");
}
const saleRow = (p: Page) => p.locator("tr:visible").filter({ has: p.locator("td:visible").filter({ hasText: /^\s*price_t29extra\s*$/ }) });
async function runCheck(p: Page) {
  await tab(p, "Keys and test");
  await (await byName(p, "Check IDs")).click();
  await saleRow(p).waitFor(); await settle(p);
}
async function words(p: Page) {
  const content = p.locator(root);
  const text = clean(await content.innerText());
  for (const h of ["Price lists", "Codes"]) {
    equal(await line(content,h).count(), 1, "one heading " + h + " in " + text);
    equal(await p.getByRole("heading",{name:h,exact:true}).filter({visible:true}).count(),1,"heading " + h);
  }
  const bar = prices(p).getByRole("group", { name: "List kind", exact: true }).filter({ visible: true });
  const choices = bar.locator("button:visible");
  equal(await visibleWords(choices), kind, "List kind bar in " + text);
  equal(await visibleWords(bar.locator("[aria-pressed=true]:visible,[aria-checked=true]:visible,.active:visible,.selected:visible")), [kind[0]], "only Sale chosen");
  await toTop(nameBox(p));
  equal(await choices.evaluateAll((es:any[]) => new Set(es.map(e => Math.round(e.getBoundingClientRect().top))).size), 1, "List kind on one line");
  for (const label of ["Link codes","Any promo code"]) {
    const switches = p.locator("label:visible").filter({has:p.locator("input[type=checkbox]:visible")});
    equal((await visibleWords(switches)).filter(s => s === label), [label], label + " among " + N(await visibleWords(switches)));
  }
  equal(await line(content,"Same traffic split").count(),1,"Same traffic split in " + text);
  const section = p.locator("section:visible").filter({has:p.locator("[name=from_link]:visible")}).last();
  equal(await visibleWords(section.locator("label:visible")),["Link codes","Any promo code"],"switches under Codes");
  equal(await visibleWords(section.locator(".form-help:visible")), [hint],"single hint under Codes");
}

const rules = ["Layout","One place","Words","Controls","Look","Minimal","Phone and computer"];
type Screen = "offer-prices" | "offer-prices-more" | "offer-plan-more" | "offer-id-check";
async function own(p: Page, screen: Screen, state: string): Promise<Finding[]> {
  const problems: Finding[] = [];
  const report = (rule: string, says: string) => problems.push({rule,says});
  const top = p.locator(head + ":visible");
  const layout = await top.evaluate((e: any) => {
    const seen = [...e.querySelectorAll("*")].filter(el => el.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && el.getBoundingClientRect().height);
    const entries = seen.map(el => {
      const r = el.getBoundingClientRect();
      return { name: (el.innerText || "").trim(), alt: el.getAttribute("aria-label") || el.title, top:r.top, bottom:r.bottom };
    });
    const row = entries.filter(v => v.name === "Save" || v.name === "Saving…" || v.alt === "Save");
    const beside = entries.filter(v => row.some(b => Math.min(v.bottom,b.bottom) > Math.max(v.top,b.top) + 1));
    return { row, back: beside.some(v => v.alt === "Back to Product offers" || /Product offers/.test(v.name)),
      shop: beside.some(v => v.name === "Shop"), status: beside.some(v => /^active$/i.test(v.name)), entries };
  });
  if (!layout.back || !layout.shop || !layout.status || !layout.row.length || layout.row[0]!.top < 0)
    report("Layout","Back, Shop, active and Save together at top, saw " + N(layout));
  if (screen === "offer-id-check") {
    const cells = saleRow(p).locator("td:visible");
    const row = await visibleWords(cells);
    if (N(row) !== N(wanted)) report("Words","Sale row " + N(row));
    if (row.length) {
      await saleRow(p).scrollIntoViewIfNeeded(); await settle(p);
      // T342 shortens the first two cells and opens their full values below the row.
      const shortened: string[] = [];
      for (const [index, cell] of (await cells.all()).entries()) {
        const cut = await notWhole(cell);
        const singleLine = index < 2 && await cell.evaluate((e:any) => {
          const style = (globalThis as any).getComputedStyle(e);
          return style.display === "table-cell" && style.whiteSpace === "nowrap" &&
            style.textOverflow === "ellipsis" && style.overflowX === "hidden" &&
            e.getBoundingClientRect().width >= (e.cellIndex === 0 ? 122 : 64);
        });
        if (cut && singleLine && N(JSON.parse(cut).by) === N(["its own words are cut"])) {
          shortened.push(wanted[index]!);
        } else if (cut) report("Phone and computer","Sale cell " + await cell.innerText() + " " + cut);
      }
      const toggle = saleRow(p).locator("details > summary:visible");
      if (shortened.length && await toggle.count() !== 1) report("Phone and computer","Sale row cannot open");
      if (await toggle.count() === 1) {
        await toggle.click();
        const lines = saleRow(p).locator("details[open] > div > p:visible");
        const revealed = await visibleWords(lines);
        for (const value of shortened) if (!revealed.includes(value)) report("Phone and computer","Sale missing " + value);
        for (const part of await lines.all()) {
          await part.scrollIntoViewIfNeeded();
          const cut = await notWhole(part);
          if (cut) report("Phone and computer","Sale detail " + cut);
        }
        await toggle.click();
      }
      await toTop(saleRow(p));
    }
  }
  const keys = await p.locator((screen === "offer-id-check" ? head : root) + " :is(input,select,textarea,[role=group]):visible")
    .evaluateAll((es:any[]) => es.filter(e => e.checkVisibility({ checkOpacity:true, checkVisibilityCSS:true })).map(e => {
      const scope = e.closest("[data-l8-pricelist],[data-l8-product]");
      const key = e.choiceOwner?.name || e.getAttribute("data-l8-id-picker") || e.name || e.getAttribute("aria-label");
      return key && (scope ? [...scope.parentElement.children].indexOf(scope) + "/" : "") + key;
    }).filter(Boolean) as string[]);
  problems.push(...twice(keys));
  const isPlan = screen === "offer-plan-more";
  const common = isPlan ? ["Billing period","Period unit","Price ID","App plan ID"]
    : screen === "offer-id-check" || state === "empty" ? [] : ["List name","List kind","Badge text","More"];
  const card = isPlan ? p.locator(plan) : prices(p).first();
  for (const label of common) {
    const tag = card.locator(".form-label:visible,summary:visible").filter({hasText: new RegExp("^\\s*" + label + "\\s*$","i")});
    const group = card.getByRole("group",{ name:label,exact:true }).filter({visible:true});
    const item = await group.count() ? group.first() : label === "More" ? tag : tag.locator("..").locator("input:visible,select:visible").first();
    if (await tag.count() !== 1) report("Words",label + " visible names " + N(await visibleWords(tag)));
    if (!await item.count()) report("Minimal",label + " missing among " + clean(await card.innerText()));
    else {
      const cut = await notWhole(item);
      // The editable value scrolls with its caret. Check the whole input box
      // and its label, without judging the operator's own text.
      const typing = state === "many" && label === "List name" && cut &&
        N(JSON.parse(cut).by) === N(["its own words are cut"]);
      if (cut && !typing) report("Minimal",label + " after scrolling to top " + cut);
    }
  }
  const main = p.locator(save);
  if (await main.count()) {
    const cut = await notWhole(main);
    if (cut) report("Minimal","Save " + cut);
    if (await lineCount(main) > 1) report("Phone and computer","Save on two lines");
  }
  return problems;
}
async function design(p: Page, screen: Screen, state = "") {
  const width = p.viewportSize()!.width;
  const file = screen + (state ? "-" + state : ""), where = file + " " + width;
  const id = screen === "offer-id-check";
  const area = id ? head : root;
  const region = { root: area, panelSpacing: !id, tables: !id, tabs: await visibleWords(p.locator(area + " [role=tab]:visible")) };
  const anchor = id ? saleRow(p) : screen === "offer-plan-more" ? product(p) : state === "empty" ? await byName(p,"+ Add price list") : nameBox(p);
  await toTop(anchor);
  if (id) await anchor.scrollIntoViewIfNeeded();
  await settle(p); await picture(p,file); await toTop(anchor);
  await withoutMessages(p, async () => {
    await toTop(anchor);
    const all = [...await judge(p,region), ...await own(p,screen,state)];
    for (const rule of new Set([...rules,...all.map(f => f.rule)]))
      equal(all.filter(f => f.rule === rule), [], "Design " + rule + " " + where);
    if (state) return;
    for (const [rule,what,html,css] of [
      ["Words","four word label","<label>Choose this price again</label>",""],
      ["Controls","native slider","<input type=range>",""],
      ["Look","magenta text","Wrong ink","color:#ff00ff!important"],
      ["Phone and computer","outside window","Cut","left:calc(100vw + 10px)!important"],
    ]) {
      const put = `(async()=>{const el=document.querySelector("${area}").appendChild(document.createElement("div"));
        el.id="t231";el.innerHTML='${html}';el.style.cssText="position:fixed!important;top:8px!important;transition:none!important;display:block!important;z-index:99999!important;${css}";
        await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))})()`;
      equal(await breakIt(p,region,rule!,where + " " + what,put,"document.getElementById('t231').remove()"),true, "Design " + rule + " " + where + " missed " + what);
    }
    for (const [rule,what,change] of [
      ["Layout","hide Save","save.style.setProperty('display','none','important')"],
      ["One place","repeat one setting","save.parentElement.insertAdjacentHTML('beforeend','<input name=t231><input name=t231>')"],
      ["Minimal","put Save below window","save.style.setProperty('position','relative','important');save.style.setProperty('top','110vh','important')"],
    ] as const) {
      await p.evaluate(`(()=>{const save=document.querySelector('button[data-insp-host-save]');window.savedStyle=save.style.cssText;
        save.style.setProperty('transition','none','important');${change}})()`);
      await settle(p);
      const saw = (await own(p,screen,state)).find(f => f.rule === rule && !all.some(a => a.rule === rule && a.says === f.says));
      await p.evaluate(`document.querySelector('button[data-insp-host-save]').style.cssText=window.savedStyle;document.querySelectorAll('[name=t231]').forEach(e=>e.remove())`);
      await toTop(anchor);
      if (saw) noteBreak(rule,where + " " + what,saw.says);
      else equal(false,true,"Design " + rule + " " + where + " missed " + what);
    }
    if (id) {
      const cell = await saleRow(p).locator("td:visible").first().elementHandle();
      check(cell !== null,"Sale cell for the design breaks",await visibleWords(saleRow(p)));
      for (const [rule,what] of [["Words","lose the plan name"],["Phone and computer","clip the plan name"]] as const) {
        const before = await cell.evaluate((e:any,words) => {
          const old = { text:e.textContent, css:e.style.cssText };
          // As long as the right words: the page takes the row's fold away as soon as nothing in the row is cut.
          if (words) e.textContent = "Sale · Stripe price · Stripe price";
          else e.style.cssText += ";transition:none!important;display:block!important;width:20px!important;white-space:nowrap!important;overflow:hidden!important";
          return old;
        },rule === "Words");
        await settle(p);
        const saw = (await own(p,screen,state)).find(f => f.rule === rule && f.says.startsWith("Sale"));
        await cell.evaluate((e:any,old) => { e.textContent = old.text; e.style.cssText = old.css; },before);
        await toTop(anchor);
        if (saw) noteBreak(rule,where + " " + what,saw.says);
        else equal(false,true,"Design " + rule + " " + where + " missed " + what);
      }
    }
  });
}

for (const width of [390,1280] as const) describe(width + "px", () => {
  function row(n: number, name: string, body: (t: Trial) => Promise<void>) {
    it("T231.1 row " + n + " " + name, () => trial(width,body), 60_000);
  }
  row(1,"Browse IDs in both folds, replacement and focus", async ({p}) => {
    await more(p.locator(plan)); await lastButton(p.locator(plan),"Plan A More");
    await add(p);
    equal(await fold(prices(p)).evaluate((e:any) => e.open),false,"More starts closed");
    equal(await line(p,browse).count(),0,"no Browse IDs while closed");
    await more(prices(p)); await lastButton(prices(p),"price list More");
    await boxes(p,"Plan A","before browsing"); await pick(p,true);
  });
  row(2,"headings, List kind and switches", async ({p}) => { await add(p); await words(p); });
  row(2,"List kind keeps sale dates until a code list is saved", async ({p,editor,shop,writes}) => {
    const starts = "2027-01-05T09:00", ends = "2027-01-20T18:00";
    const box = (label: string) => prices(p).getByLabel(label,{exact:true}).filter({visible:true});
    const dates = async () => {
      const values = (label: string) => box(label).evaluateAll((es: any[]) => es.map(e => e.value));
      const seen = { Starts: await values("Starts"), Ends: await values("Ends") };
      const want = { Starts: [starts], Ends: [ends] };
      return N(seen) === N(want) ? "" : "Sale dates expected " + N(want) + ", saw " + N(seen);
    };
    const choose = async (name: string) => {
      const bar = prices(p).getByRole("group",{name:"List kind",exact:true}).filter({visible:true});
      await (await byName(bar,name,"button:visible")).click();
      await settle(p);
      const selected = bar.locator("[aria-pressed=true]:visible,[aria-checked=true]:visible,.active:visible,.selected:visible");
      equal(await visibleWords(selected),[name],"only " + name + " chosen");
    };
    const saveList = async (type: "sale" | "code") => {
      const heard = await pressAndHear(p,p.locator(save),mine,line(p,"Saved."));
      check(!heard,"confirmed " + type,{heard,writes});
      equal(writes,type === "sale" ? [200] : [200,200],"one write per Save");
      const offer = JSON.parse(await shop.storedOffer("stripe"));
      const lists = offer.price_lists;
      check(lists.length === 1,"one stored list",lists);
      const list = lists[0];
      equal([list.kind,list.name,list.items.map((i:any) => [i.product,i.price_cents])],
        [type,"Sale",[[offer.products[0].key,1999]]],"stored " + type + " for Plan A");
      return list;
    };

    await add(p);
    await nameBox(p).fill("Sale");
    await more(prices(p));
    await box("Starts").fill(starts);
    await box("Ends").fill(ends);
    await priceBox(p).fill("19.99");
    // Stripe sale items require a coupon or price ID to pass offer validation.
    await coupon(p).fill(extra);
    await coupon(p).blur();
    equal(await dot(p,true),"","unsaved sale");
    equal(await dates(),"","typed dates");
    await choose(kind[2]!);
    for (const label of ["Starts","Ends"]) {
      equal(await box(label).count(),0,label + " box hidden for Code");
      equal(await line(prices(p),label).count(),0,label + " label hidden for Code");
    }
    equal([await nameBox(p).inputValue(),await priceBox(p).inputValue()],["Sale","19.99"],"Code keeps name and price");
    await choose(kind[1]!);
    await choose(kind[0]!);
    const afterSwitch = await dates();
    equal(afterSwitch,"","sale after Code and Extra");
    await design(p,"offer-prices-more","dates");

    // Keep the failure and picture, but start the planted fault with two good dates.
    if (afterSwitch) {
      await box("Starts").fill(starts);
      await box("Ends").fill(ends);
      await settle(p);
      const restored = await dates();
      check(!restored,"dates before emptying Ends",restored);
    }
    await box("Ends").fill("");
    await settle(p);
    const red = await dates();
    check(red.includes('"Ends":[""]'),"date comparison catches empty Ends",red);
    noteBreak("T231.1 row 2","offer-prices-more-dates " + width + " empty Ends",red);
    await box("Ends").fill(ends);
    await box("Ends").blur();
    await settle(p);
    equal(await dates(),"","restored Ends");
    const instants = await p.evaluate(values => values.map(value => new Date(value).toISOString()),[starts,ends]);
    const sale = await saveList("sale");
    equal([sale.starts_at,sale.ends_at].map(Date.parse),instants.map(Date.parse),"stored instants for browser local times");

    await editor.reload(); await settle(p); await tab(p,"Prices"); await more(prices(p));
    equal(await dates(),"","reloaded sale");
    await choose(kind[2]!);
    await choose(kind[0]!);
    equal(await dates(),"","reloaded sale after Code");
    await choose(kind[2]!);
    equal(await dot(p,true),"","unsaved code list");
    const code = await saveList("code");
    equal(["starts_at","ends_at"].filter(key => key in code),[],"code list omits both dates");
  });
  row(3,"Guidebook, Save, Stripe check and reload", async t => {
    const {p,editor} = t;
    await prepare(p); await boxes(p,"Guidebook","after rename");
    equal([await priceBox(p).inputValue(), await coupon(p).inputValue()],["19.99",extra],"rename keeps both values");
    await stored(t); await runCheck(p);
    equal(await visibleWords(saleRow(p).locator("td:visible")),wanted,"ID check");
    await editor.reload(); await settle(p); await tab(p,"Prices"); await more(prices(p));
    await lastButton(prices(p),"reloaded price list More"); await boxes(p,"Guidebook","after reload");
    equal([await priceBox(p).inputValue(),await coupon(p).inputValue()],["19.99",extra],"stored values reappear");
  });
  for (const screen of ["offer-prices","offer-prices-more","offer-plan-more","offer-id-check"] as const)
    row(screen === "offer-id-check" ? 3 : screen === "offer-prices" ? 2 : 1, "Design " + rules.join(", ") + " " + screen + " " + width, async t => {
      const {p} = t;
      if (screen === "offer-plan-more") {
        await toTop(product(p)); await picture(p,"offer-plans"); await more(p.locator(plan));
      } else if (screen === "offer-id-check") {
        await prepare(p); await stored(t); await runCheck(p);
      } else {
        await add(p);
        if (screen === "offer-prices-more") await more(prices(p));
      }
      await design(p,screen);
    });
  row(2,"Design empty Prices " + width, async ({p}) => {
    await tab(p,"Prices"); await design(p,"offer-prices","empty");
  });
  row(2,"Design many lists and an 80-character name " + width, async ({p}) => {
    await add(p);
    await nameBox(p).fill("Summer ".repeat(11) + "end");
    for (let i=2; i<=7; i++) {
      await (await byName(p,"+ Add price list")).click();
      const next = prices(p).nth(i-1).locator("[name=list_name]:visible");
      await next.waitFor(); await next.fill("Sale " + i);
    }
    await nameBox(p).evaluate((e:any) => { e.focus(); e.setSelectionRange(0,0); e.scrollLeft = 0; });
    equal(await nameBox(p).inputValue(),"Summer ".repeat(11) + "end","full typed name");
    equal(await dot(p,true),"","many price lists");
    await design(p,"offer-prices","many");
  });
  row(3,"Design typed and saved " + width, async t => {
    const {p} = t;
    await prepare(p);
    equal(await dot(p,true),"","typed");
    await design(p,"offer-prices-more","typed");
    await stored(t);
    await design(p,"offer-prices","saved");
    await nameBox(p).fill("New sale"); equal(await gone(line(p,"Saved.")),"","next change clears Saved.");
  });
  // Refusals belong to T242. This offer PUT has no If-Match. A second window
  // cannot provoke the version conflict. The ID check is a read of saved IDs.
  row(3,"Design typed during Save " + width, async ({p,writes,reply,shop}) => {
    await prepare(p); reply.way = "late";
    await p.locator(save).click();
    try {
      check(await stands(line(p,"Saving...")) === "", "pending Save",await p.locator("body").innerText());
      await expect.poll(() => N(writes)).toBe("[200]");
      await nameBox(p).fill("Autumn");
      await nameBox(p).blur();
      await settle(p);
      equal(await dot(p,true),"","unsaved while saving");
      await design(p,"offer-prices-more","saving");
    } finally { reply.release(); }
    equal(await stands(line(p,"Unsaved changes.")),"","new edit pending after Save");
    equal([JSON.parse(await shop.storedOffer("stripe")).price_lists[0].name,await nameBox(p).inputValue()],["Sale","Autumn"],"separate stored and typed names");
  });
  row(3,"Design lost answer " + width, async ({p,writes,reply,shop}) => {
    await prepare(p); reply.way = "lost";
    // A deliberately truncated HTTP body never finishes successfully. Listen
    // for the PUT headers and the editor's settled result of reading the body.
    const [response] = await Promise.all([
      p.waitForResponse(r => mine(r.request().method(),new URL(r.url()).pathname)),
      p.locator(save).click(),
    ]);
    equal(response.status(),200,"headers arrived");
    equal(await stands(line(p,"Save not confirmed. Try again."),18_000),"","lost answer");
    equal(writes,[200],"one stored write before cut");
    equal(JSON.parse(await shop.storedOffer("stripe")).price_lists[0].items[0].provider_ref,extra,"ID already stored");
    equal(await dot(p,true),"","unconfirmed Save");
    await design(p,"offer-prices-more","lost");
  });
});
