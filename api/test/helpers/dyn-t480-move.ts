// Use B5's real I2 refusal and S9 compare panel, with one editor per width.
import { row } from "./dyn-t480-rows";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { headlineStyle, revealSetting } from "./dyn-look-style-fields";
import admin from "../../src/admin/router";
import { markNewerEngine, markOlderEngine } from "./dyn-look-engine-marker";
import { makeKvStub } from "./leadgen-analytics-harness";
import { addSite, createDb, env, hasSqlite, type SqliteDb } from "./x06-a2-sqlite";

const ORIGIN = "https://studio.test";
type Obj = Record<string, any>;

export function moveCases(width:number){
describe("piece 6",()=>{
  let db: SqliteDb, browser: Browser, context: BrowserContext, page: Page, quote: Obj, screen = "", firstScreen = "";
  const asked: string[] = [];
  let ask: (path: string, init: RequestInit) => Promise<Response>;
  const send = async (method: string, path: string, body?: unknown): Promise<Obj> => {
    const res = await ask(`/api/admin/leadgen${path}`, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${text.slice(0, 300)}`);
    return JSON.parse(text) as Obj;
  };
  beforeAll(async () => { browser = await chromium.launch(); });
  afterAll(async () => { await browser?.close(); });
  beforeAll(async () => {
    asked.length = 0;
    db = createDb();
    addSite(db, "main", "Main", "finance");
    const { kv, store } = makeKvStub();
    kv.list = async ({ prefix } = {}) => ({ keys: [...store.keys()].filter(n => n.startsWith(prefix ?? "")).map(name => ({ name })), list_complete: true, cacheStatus: null });
    const bindings = { ...env(db), CACHE: kv };
    ask = async (path, init) => {
      const later: Promise<unknown>[] = [];
      const res = await admin.request(path, init, bindings, { waitUntil: (p: Promise<unknown>) => { later.push(p); }, passThroughOnException() {}, props: {},
        exports: { PublicPage: { purgeTags: async () => ({ success: true, errors: [] }) } } } as never);
      await Promise.all(later);
      return res;
    };
    const section = async (section_name: string) => send("POST", "/sections", { section_name, activity: "quote_funnel", vertical: "finance",
      headline_text: section_name, status: "active", continue_mode: "button", content_json: { components: [
        { type: "QuestionHeadline", question_id: "q_title", bind: "section_headline" },
        { type: "CardPanel", question_id: "q_card", children: [{ type: "TextBlock", question_id: "q_in", props: { text: "In the card" } }] },
        { type: "ContinueButton", question_id: "q_next", props: { label: "Next" } }] } });
    const shared = await section("First screen"); firstScreen = shared.public_id;
    const first = shared, here = await section("Your day");
    screen = here.public_id;
    quote = await send("POST", "/quotes", { quote_name: "Harbour quote", funnel_name: "Harbour funnel", activity: "quote_funnel", verticals: ["finance"], status: "active" });
    await send("PUT", `/quotes/${quote.id}/shared-page`, { sections: [{ section_id: first.id }] });
    await send("PUT", `/variants/${quote.funnels[0].variants[0].id}`, { sections: [{ section_id: here.id }] });
    context = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: "block" });
    context.setDefaultTimeout(30_000);
    await context.route("**/*", async route => {
      const req = route.request(), url = new URL(req.url());
      if (url.origin !== ORIGIN || !url.pathname.includes("/admin/leadgen/")) return route.abort();
      const res = await ask(url.pathname + url.search, { method: req.method(), headers: req.headers(), body: req.postData() ?? undefined });
      const body = Buffer.from(await res.arrayBuffer());

      await route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body }).catch(() => {});
    });
    context.on("page", p => p.on("dialog", d => { asked.push(d.message()); d.accept().catch(() => {}); }));
  });
  afterAll(async () => { await context?.close(); db?.close(); });

  const funnel = () => quote.funnels[0].public_id as string;
  const move = async () => { const { token } = await send("GET", `/dyn/looks-move/${funnel()}/compare`); await send("POST", `/dyn/looks-move/${funnel()}`, { token }); };
  const live = () => send("PUT", `/quotes/${quote.id}/activation/main`, { enabled: true, slug: "harbour" });
  const open = async (id = screen, editing = funnel()) => {
    page = await context.newPage();
    await page.goto(`${ORIGIN}/admin/leadgen/sections/${id}/edit?quote_id=${quote.public_id}&funnel=${editing}`);
    await page.locator("[data-outline-path]").first().waitFor();
    await page.waitForTimeout(1_500); // the panels read their records first
  };
  const pick = (qid: string) => page.locator(`[data-outline-qid="${qid}"] [data-outline-row="part"]`).first().click();
  const stored = () => (db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id = ?").get(screen) as { content_json: string }).content_json;
  const expectSize = (content: string) => {
    expect(JSON.parse(content).components[0]).toMatchObject({ question_id: "q_title", look: { headline: { "text.size": 31 } } });
  };
  /** The title gets an exact size, a value only the new engine draws. */
  // T115 leaves the original size field in Style on the older engine.
  // A look plan for a mixed section would stop before the section PATCH.
  const sizeBox = (newer = false) => headlineStyle(page).locator(newer
    ? '[data-look-key="text.size"] [data-look-input] input[type=number]'
    : '[data-insp-control="part-headline/style/exact-size"] input[data-insp-input]');
  const exactSize = async (newer = false) => {
    await pick("q_title");
    await page.locator('[data-insp-entry="part-headline"] [data-insp-tab-btn="Style"]').click();
    const size = sizeBox(newer);
    await revealSetting(size);
    await size.fill("31");
    await size.blur();
  };

  let there: Page;
  beforeAll(async()=>{
    db.prepare("UPDATE leadgen_funnels SET theme_json = NULL").run();
    await open();
    const before = stored();
    await exactSize();

    const reply = page.waitForResponse(r=>r.request().method()==="PATCH" && r.url().includes("/sections/"));
    await page.locator("#lg-section-save").click();
    const said = page.locator("#lg-section-error");
    await said.filter({ hasText: "engine" }).waitFor({ state: "visible" });

    const res=await reply;
    refusal={body:await res.json(),status:res.status,before};
    const go = said.locator("[data-engine-way]");
    [there] = await Promise.all([context.waitForEvent("page"), go.click()]);

    await there.locator("[data-lg-looks-move-open]").waitFor();
  }, 120000);
  let refusal: {body:Obj;status:number;before:string};
  row(2,width,"save size 31 then follow the refusal link",async c=>{
    c.is("refused section remained unchanged",stored(),refusal.before);
    c.ok("refusal response",refusal.status>=400,refusal.status);
    const way=page.locator("#lg-section-error [data-engine-way]");
    c.is("refusal button",await way.innerText(),"Move to the new engine");
    c.is("Fix target",await way.getAttribute("href"),refusal.body.fix_url);
    c.is("named older funnel",new URL(there.url()).searchParams.get("funnel"),funnel());
    c.ok("Harbour funnel visible in destination",(await there.locator("body").innerText()).includes("Harbour funnel"));
    const button=there.locator("[data-lg-looks-move-open]");
    c.is("Move receives focus",await button.evaluate((el:any)=>el.ownerDocument.activeElement===el),true);
    c.is("original draft retained",await sizeBox().inputValue(),"31");
  });
  row(1,width,"open both engines, compare first paint, load per-card percentages and confirm",async c=>{
    // Capture frame contents as soon as they can paint, before load and asset completion.
    const frames=await there.evaluate(()=>{
      const w=globalThis as any,d=w.document;
      return new Promise<any[]>(resolve=>{
        const seen=new Set(),drawn:any[]=[];
        function tick(){
          for(const frame of d.querySelectorAll("[data-lg-looks-compare-card] iframe")){
            const doc=frame.contentDocument;
            if(seen.has(frame)||!doc?.body?.innerText.trim()||!frame.getBoundingClientRect().width) continue;
            seen.add(frame);
            const rects=[...doc.querySelectorAll("body *")].filter((n:any)=>n.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})&&n.textContent.trim()&&n.children.length===0).map((n:any)=>{
              const b=n.getBoundingClientRect(); return [n.innerText, b.x,b.y,b.width,b.height];
            });
            drawn.push({card:frame.closest("section").getAttribute("data-lg-looks-compare-card"),rects});
          }
          if(drawn.length===4) resolve(drawn); else w.requestAnimationFrame(tick);
        }
        w.requestAnimationFrame(tick);
        d.querySelector("[data-lg-looks-move-open]").click();
        w.setTimeout(()=>resolve(drawn),6000);
      });
    });
    const cards=there.locator("[data-lg-looks-compare-card]");
    const ids=await cards.evaluateAll((els:any[])=>els.map(e=>e.getAttribute("data-lg-looks-compare-card") as string));
    c.is("served cards",ids.length,2);
    const report=ids.map((id,i)=>({sections:[id],width,pixelPct:1.25+i}));
    await there.locator("[data-lg-looks-compare-picture-file]").setInputFiles({name:"remaining.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify({cards:report}))});
    for(const [i,id] of ids.entries()){
      const first=frames.filter(f=>f.card===id);
      c.is(id+" visible frames",first.length,2);
      c.ok(id+" first paint has visible content",!!first[0]?.rects.length);
      c.is(id+" first visible words and boxes",first[0]?.rects,first[1]?.rects);
      const slot=cards.nth(i).locator("[data-lg-looks-compare-picture-diff]");
      await slot.filter({hasText:"%"}).waitFor();
      c.is(id+" operator difference",await slot.innerText(),"Picture difference: "+report[i]!.pixelPct+" % at "+width);
    }
    const marker=()=>JSON.parse((db.prepare("SELECT theme_json FROM leadgen_funnels WHERE public_id=?").get(funnel()) as Obj).theme_json||"{}").engine;
    c.is("before confirm",marker(),undefined);
    await there.locator("[data-lg-looks-move-confirm]").click();
    await there.locator("[data-lg-looks-move-result]").filter({ hasText: "Moved" }).waitFor();

    c.is("confirmation names older funnel",asked,["Move Harbour funnel to the new engine? Live pages will use the new engine."]);
    c.is("stored marker",marker(),"dyn");
    await page.bringToFront();
    await page.locator("#lg-section-save").click();
    await expect.poll(stored, { timeout: 8_000 }).toContain("31");
    expectSize(stored());

  });
});
}

