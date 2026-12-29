import { revealSetting } from "./helpers/dyn-look-style-fields";
// T74.2: leaving through the top opens one exit offer; its claim lowers the price and the lower price stays. From the page
// tasks/T74-tester.md alone, in the real page with a real mouse, at 390 and 1280. Every branch is a visit of its own.
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { closeBrowser, EARLY, emailQuestion, EXIT, FOUR_PLAN, go, nickname, picture, plansOnly, startShop, text, title, wait, WIDTHS, type Obj, type Shop, type Visit } from "./helpers/dyn-t74-shop";

declare const globalThis: any; // eslint-disable-line @typescript-eslint/no-explicit-any

for (const [i,width] of WIDTHS.entries()) describe("piece "+(7+i), () => {
  let shop: Shop, quote: Awaited<ReturnType<Shop["quote"]>>, visit: Visit | undefined;
  beforeAll(async () => {
    shop = await startShop();
    quote = await shop.quote("Leave");
    const club = await shop.offer("Club", [FOUR_PLAN], [EARLY, EXIT]);
    const email = await shop.screen("Email", [text("e_words", "Your address."), emailQuestion, nickname, go("e_go")]);
    const pay = await shop.screen("Pay", [text("p_words", "Pick a plan."), go("p_go")]);
    const popup = await shop.screen("Exit pop-up", [title("x_title"), go("x_claim", "Claim", { do: "price_list", list: shop.listKey(club, "Exit"), close_popup: true }), go("x_no", "No thanks", { do: "popup_close" })],
      { headline_text: "Wait, {{v:s1}}", display_mode: "popup", dyn: { vars_section: { spans: { s1: { var: "answer:nick" } } } } });
    await shop.lay(quote, email, [pay, await shop.screen("Thanks", [text("t_words", "Thank you."), go("t_go")])]);
    await shop.timers(quote, [{ id: "t1", label: "Sale", start: pay.ref, seconds: 600 }]);
    await shop.send("PATCH", "/sections/" + pay.id, { content_json: { components: [text("p_words", "Pick a plan."), { type: "Checkout", question_id: "p_checkout",
      props: { mode: "buy", source: { offer: club.id }, show: plansOnly, plans_look: "theme", price_shown: "total", timed_list: { list: shop.listKey(club, "Early"), timer: "t1" } } }, go("p_go")] } });
    await shop.popupRules(quote, [{ id: "leaving", popup: popup.ref, trigger: { kind: "leave_pointer" }, where: [pay.ref], once: true, shape: "sheet" }]);
    // Edit this pop-up › Exit offer › Decline as Text link, by hand.
    const op = await shop.editor(width);
    await op.open(popup.ref, quote.ref);
    await op.layer(/Exit offer/);
    const offer = op.page.locator('[data-insp-entry="part-exit-offer"]:visible');
    await offer.locator('[data-insp-tab-btn="Style"]').click();
    // T115 folds secondary Style settings, including Decline as.
    await revealSetting(await exitControl(op.page, "style/decline-as"));
    await op.choose("Decline", "Text link");
    await picture(op.page, "2-exit-offer-editor");
    expect(await op.save(), "SET-UP: the pop-up is saved").toBe(200);
    await op.page.context().close();
    shop.live(quote);
  }, 180_000);
  afterEach(async () => { await visit?.close(); visit = undefined; });
  afterAll(async () => { await shop?.close(); await closeBrowser(); }, 60_000);

  const claim = () => visit!.named("Claim");
  /** The prices a person sees, without the crossed ones. */
  const prices = () => visit!.page.evaluate(() => {
    const price = (e: Obj) => /^\$\d+\.\d\d$/.test(String(e.innerText ?? "").trim()), all = [...globalThis.document.body.querySelectorAll("*")] as Obj[];
    const crossed = (e: Obj) => { for (let at: Obj | null = e; at; at = at.parentElement) if (globalThis.getComputedStyle(at).textDecorationLine.includes("line-through")) return true; return false; };
    return all.filter(e => price(e) && ![...e.children].some(price) && e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && !crossed(e)).map(e => String(e.innerText).trim());
  }) as Promise<string[]>;
  const now = (cents: string) => expect.poll(prices, { timeout: 15_000 }).toEqual([cents]);
  async function toPay(price = true, before?: (page: Visit["page"]) => Promise<unknown>) {
    visit = await shop.visitor(quote, width, before);
    await visit.typeInto("q_email", visit.email); await visit.typeInto("q_nick", "Jo");
    await visit.page.mouse.move(width / 2, 450);
    await visit.press("Continue");
    await visit.page.locator('[data-question-id="p_words"]').waitFor();
    if (price) await now("$19.99");
    return visit;
  }
  async function leave(x: number, y: number) {
    const { page } = visit!, n = await page.evaluate(() => globalThis.__left.length);
    await page.mouse.move(width / 2, 450); await page.waitForTimeout(100);
    // Towards the edge, over it, and out.
    await page.mouse.move(Math.min(Math.max(x, 2), width - 2), Math.min(Math.max(y, 2), 898), { steps: 8 }); await page.mouse.move(x, y);
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => globalThis.__left.length), "SET-UP: the page heard the pointer leave").toBeGreaterThan(n);
  }
  const top = () => leave(width / 2, -10);
  async function opened() { await toPay(); await top(); await claim().waitFor(); await visit!.page.waitForTimeout(600); return visit!; }
  it(c[24]+" "+width, async () => {
    const v=await opened();
    const sheet=v.page.locator(".lg-dyn-popup--sheet:visible");
    const boxes=await Promise.all(["x_claim","x_no"].map(id=>sheet.locator('[data-question-id="'+id+'"]').first().boundingBox()));
    const [a,b]=boxes;
    if(!a||!b||!(a.y+a.height<=b.y || Math.abs(a.y-b.y)<=1 && a.x+a.width<=b.x))
      throw Error("Leave through top → "+JSON.stringify(boxes)+" expected Claim before No thanks in sheet");
  }, 150_000);
});

import { cases as c, scenario } from "./helpers/dyn-t423-cases";
import { exitControl } from "./helpers/shop-panel";
import { stage, pressGift } from "./helpers/dyn-t423-empty";
import { judge, picture as capture } from "./helpers/cms-design";
import { editSection, until } from "./helpers/t39-stage";
import { openParents } from "./helpers/part-style";
import { editor, go as navigate, go_on, openStage, stored, text as bodyText,
  type Locator, type Stage, type Tab } from "./helpers/t41-stage";

const boots = "Bring boots", coat = "Waterproof";
const when = "When?", where = "Where?";
const items = [[when, "Friday"], [where, "Leeds"]] as const;
async function draft(s: Stage) {
  // Same admin writes as the stage's funnel helper, keeping Boots a local draft.
  const made = await s.send("POST", "/quotes", {
    quote_name: "Boots", funnel_name: "Boots", activity: "quote_funnel", verticals: ["finance"], status: "draft",
  });
  const quote = String(made.public_id ?? made.quote.public_id), first = made.funnels[0];
  const section = (name: string) => s.section(name, [bodyText("t_body", name), go_on()]);
  const welcome = await section("Welcome"), details = await section("Details");
  const shared = "/quotes/" + quote + "/shared-page";
  if (!(await s.send("GET", shared)).shared_page) await s.send("POST", shared, {});
  await s.send("PUT", shared, { slots: [{ kind: "fixed", section_id: welcome }] });
  await s.pages(first.variants[0].public_id, [details]);
  const funnel = String(first.public_id);
  const path = "/dyn/looks-move/" + funnel;
  const { token } = await s.send("GET", path + "/compare");
  await s.send("POST", path, { token });
  return { section: details, quote };
}
type Draft = Awaited<ReturnType<typeof draft>>;

const texts = (p: Tab, scope: Tab | Locator = p) => scope.locator("[data-outline-row=part]")
  .filter({ has: p.locator("b").filter({ hasText: /^Text$/ }) });
const listRow = (p: Tab) => p.locator("[data-outline-row=part]")
  .filter({ has: p.locator("b").filter({ hasText: /^Fold-out list$/ }) });
const sectionRow = (p: Tab) => p.locator("[data-outline-current-section]");
async function showLayers(p: Tab) {
  await until(p, sectionRow(p), () => p.locator('[data-rail-tab="layers"]').click());
}

async function add(p: Tab, part: string) {
  const piece = p.locator('[data-part-id="' + part + '"]:visible').first();
  // T118 leaves only Questions open on narrow screens. Reveal the requested tile's group.
  const group = p.locator("[data-part-group]").filter({ has: p.locator('[data-part-id="' + part + '"]') });
  const summary = group.locator("summary:visible").first();
  await until(p, summary, () => p.locator('[data-rail-tab="add"]').click());
  if (!await piece.isVisible()) await summary.click();
  await piece.click();
  const panel = p.locator('[data-insp-entry="' + part + '"]:visible').first();
  await panel.waitFor();
  const content = panel.locator('[data-insp-tab-btn="Content"]');
  if (await content.isVisible() && await content.getAttribute("aria-selected") !== "true") await content.click();
  return panel;
}
async function fill(field: Locator, value: string) {
  await field.fill(value);
  await field.press("Tab");
  expect(await field.inputValue()).toBe(value);
}
async function contents(p: Tab, titled: boolean) {
  const panel = await add(p, "part-foldout");
  // T115 leaves Items in Content and folds both opening settings into More.
  await openParents(panel.locator('[data-insp-control="part-foldout/action/first-item-starts-open"]'));
  for (const name of ["Open first item", "One open item"]) {
    const toggle = panel.getByRole("switch", { name, exact: true });
    expect(await toggle.isChecked(), name).toBe(false);
  }
  if (titled) {
    for (const [i, [q, a]] of items.entries()) {
      await panel.locator("[data-fold-add]:visible").click();
      const table = panel.locator("[data-fold-rows]:visible");
      await fill(table.getByLabel("Title " + (i + 1), { exact: true }), q);
      await fill(table.getByLabel("Opens to " + (i + 1), { exact: true }), a);
    }
  }
  for (const line of titled ? [boots] : [boots, coat]) {
    await showLayers(p);
    await sectionRow(p).click();
    const body = await add(p, "part-text");
    // T115 mirrors the seven Kind buttons in a list. Check the displayed
    // choice as well as the button that owns the value.
    const kind = body.locator('[data-insp-control="part-text/content/role"]');
    expect(await kind.locator('select[data-insp-list]:visible').inputValue()).toBe("Body");
    expect(await kind.locator('[aria-pressed=true]').getAttribute("data-insp-option")).toBe("Body");
    await fill(body.locator('[data-insp-control="part-text/content/text"] textarea:visible'), line);
  }
}

async function save(p: Tab, d: Draft) {
  // Check and drawing requests can carry the same content. Only this response acknowledges a Save.
  const redirect = p.waitForEvent("load", { timeout: 4000 }).catch(() => null);
  const [res] = await Promise.all([
    p.waitForResponse(r => r.request().method() === "PATCH" && new URL(r.url()).pathname === "/api/admin/leadgen/sections/" + d.section),
    p.locator("#lg-section-save").click(),
  ]);
  if (!res.ok()) throw new Error("Save " + res.status() + " " + (await res.text()).slice(0, 300));
  await res.finished();
  // A clean save redirects. With a finding the editor can stay on the same screen.
  await redirect;
  await p.waitForTimeout(500);
}

async function move(p: Tab, line: string) {
  await showLayers(p);
  const row = texts(p).filter({ hasText: line });
  await row.click();
  await p.locator('summary[aria-label="Part actions"]:visible').click();
  const picker = p.locator("[data-outline-move-into]:visible");
  const id = await listRow(p).locator("..").getAttribute("data-outline-qid");
  if (!id) throw new Error("No list in Layers");
  const dialogs = p.asked.length;
  await picker.selectOption({ value: id });
  // Let checks catch up with the move, including the removal of any previous message.
  await p.waitForTimeout(800);
  return [...p.asked.slice(dialogs), ...(await p.locator("body").innerText()).split(/\n+/)].map(t => t.trim()).filter(Boolean);
}

for(const [i,width] of WIDTHS.entries()) describe("piece "+(9+i),()=>{
  scenario(width,[c[23]!],async record=>{
    const me=await stage(width);
    try {
      await me.load();
      await record(c[23]!,"Gift → Open scratch card → visitor presses Gift",async()=>{
        await me.make();
        const warning=await me.p.locator("body").innerText();
        if(/(?:scratch|cover|card).*empty|add (?:text|content|a part).*?(?:scratch|cover|card)/i.test(warning)) return;
        const visitor=await me.visitor(width,844);
        const seen=await pressGift(visitor,visitor);
        if(seen.covers!==1 || !seen.inside || !seen.cover?.width || !seen.cover.height)
          throw Error("saw "+JSON.stringify(seen.cover)+" expected a visible cover or an empty-card warning on creation");
      });
    } finally { await me.s.close(); }
  });
  const design=c[25]+" Design";
  scenario(width,[c[25]!,design],async record=>{
    const s=await openStage({seedOffers:false,usVisitor:true,runtimeAssets:true});
    try {
      const d=await draft(s),p=await editor(s,width);
      const reopen=()=>navigate(p,editSection(d.section,d.quote));
      await reopen();await contents(p,false);await save(p,d);
      const content=stored(s,d.section);
      for(const x of content.components) {
        if(x.props?.text===boots) x.layout={nudge_x:4};
        if(x.props?.text===coat) x.layout={width:"m"};
      }
      await s.send("PATCH","/sections/"+d.section,{content_json:content});
      await reopen();
      for(const line of [boots,coat]) await record(c[25]!,"Move "+line+" into Fold-out",async()=>{
        const messages=await move(p,line);
        const why=messages.filter(t=>/nudge|offset|position|width|fixed|moved|align|wrapper/i.test(t));
        if(!why.some(t=>/fold|collapse|visible|wrap|outside/i.test(t)) || !why.some(t=>/reset|remove|auto|clear|undo|turn off|default|normal|set .* to|without/i.test(t)))
          throw Error("saw "+JSON.stringify(why.slice(-5))+" expected why the positioned line cannot fold and how to reset it");
      });
      await record(design,"Fold-out after move",async()=>{
        await showLayers(p);await listRow(p).click();
        await capture(p,"t423-fold");
        const bad=await judge(p,{root:".studio-cell-inspector",tabsAt:".studio-cell-inspector [data-insp-tab-btn]",tabs:["Content","Style","Animation","Show when"],panelSpacing:true});
        if(bad.length)throw Error(JSON.stringify(bad));
      });
    } finally { await s.close(); }
  });
});
