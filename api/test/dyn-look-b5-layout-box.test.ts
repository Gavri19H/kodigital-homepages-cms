// Stored layout parts offer Move and Keep above the inspector tabs.
// The surrounding funnel layout never supplies those commands.
import { judge, picture } from "./helpers/cms-design";
import { plant } from "./helpers/t118-repair";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Frame, Locator } from "playwright";
import { markOlderEngine } from "./helpers/dyn-look-engine-marker";
import { startEditor, type Editor, type Obj } from "./helpers/dyn-look-p05-editor";
import { leadgenPublicRouter } from "../src/public/leadgen/runtime-routes";
import { ctxCapture } from "./helpers/leadgen-analytics-harness";
import { env, hasSqlite } from "./helpers/x06-a2-sqlite";

const headline = { type: "QuestionHeadline", question_id: "q_head", bind: "section_headline" };
const question = { type: "ButtonAnswerGroup", question_id: "q_car", internal_field: "car", answer_type: "enum",
  choices: [{ label: "Yes", value: "yes", analytics_id: "yes" }, { label: "No", value: "no", analytics_id: "no" }] };
const oldBar = { type: "ProgressBar", question_id: "q_oldbar", props: { mode: "percent", percent: 40 } };
const LAYOUT = { header: { enabled: true }, progress: { style: "bar" }, disclosure: { enabled: true, link_label: "Advertising disclosure", text: "Sample text" } };

describe.skipIf(!hasSqlite)("the box about old layout parts in the section editor", () => {
  let editor: Editor, quote: string, framePath: string;
  const sections: Record<string, string> = {};
  const asked: string[] = [];
  beforeAll(async () => {
    editor = await startEditor();
    // The P05 stand-in normally aborts runtime assets. The panel needs the
    // actual Inter faces for both layout and computed-style checks.
    await editor.page.route("https://studio.test/lg/runtime/**",async route=>{
      const {ctx,promises}=ctxCapture();
      const reply=await leadgenPublicRouter.request(route.request().url(),undefined,{...env(editor.db),EDGE_INNER:"1"},ctx);
      await Promise.all(promises);
      await route.fulfill({status:reply.status,headers:Object.fromEntries(reply.headers),body:Buffer.from(await reply.arrayBuffer())});
    });
    editor.page.on("dialog", d => {
      if (d.type()==="beforeunload") void d.accept();
      else { asked.push(d.message()); void d.dismiss(); }
    });
    const send = async (method: string, path: string, body?: unknown) => {
      const res = await editor.call(method, path, body);
      if (res.status > 299) throw new Error(`${method} ${path}: ${res.status} ${res.text.slice(0, 400)}`);
      return JSON.parse(res.text) as Obj;
    };
    for (const [name, components] of Object.entries({ plain: [headline, question], stored: [headline, oldBar, question], small: [headline, oldBar, question], wide: [headline, oldBar, question] })) {
      sections[name] = (await send("POST", "/sections", { section_name: name, activity: "Sample", vertical: "Sample", headline_text: "Sample headline",
        status: "active", continue_mode: "button", content_json: { components } })).public_id;
    }
    // A funnel on the older engine, as the visitors' funnels are: nothing moves it to the newer one.
    const made = await send("POST", "/quotes", { quote_name: "Older", funnel_name: "Older", activity: "Sample", verticals: ["Sample"], status: "active" });
    quote = made.public_id;
    const funnel = made.funnels[0];
    framePath="/funnels/"+funnel.public_id+"/frame";
    await markOlderEngine(editor.db as never, funnel.public_id); // a new funnel is born on the newer engine
    await send("PUT", `/funnels/${funnel.public_id}/frame`, { frame_config_json: LAYOUT });
    await send("PUT", `/variants/${funnel.variants[0].public_id}`, { pages: Object.keys(sections).map(name => ({ name, slots: [{ kind: "fixed", section_id: sections[name] }] })) });
    expect((await send("GET", `/funnels/${funnel.public_id}/engine`)).dyn_engine).toBe(false);
  }, 300_000);
  afterAll(async () => { await editor?.stop(); });

  async function open(name: string, width: number): Promise<Frame> {
    editor.errors.length = 0;
    await editor.page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await editor.page.goto(`https://studio.test/admin/leadgen/sections/${sections[name]}/edit?quote_id=${quote}`);
    const frame = await (await editor.page.waitForSelector("#lg-studio-canvas-frame")).contentFrame() as Frame;
    // The canvas draws the funnel's layout around the section only after the editor's first request.
    await frame.waitForSelector('[data-question-id="frame_progress"]', { state: "attached", timeout: 60_000 });
    await frame.waitForSelector(`[data-question-id="q_car"]`);
    return frame;
  }
  const boxes = (frame: Frame) => frame.locator("[data-frame-badge]").evaluateAll(all => all.map(el => (el as unknown as { getAttribute(n: string): string }).getAttribute("data-frame-badge")));

  const panel = ".studio-cell-inspector";
  const explanation = "Belongs to the page frame.";
  const prompt = () => editor.page.locator(panel).getByText(explanation).filter({ visible: true });
  const oldWords = /Part of the funnel layout|Move to funnel layout|Keep as-is|Belongs to the page frame|Move there|Keep here/i;
  async function drawing(frame: Frame) {
    const page = editor.page;
    const read = async () => {
      const issues: string[] = [];
      for (const root of [frame.locator("body"),page.locator(".studio-cell-canvas")]) {
        const text = await root.innerText();
        const actions = await root.locator("[data-frame-badge],[data-frame-move],[data-frame-keep],.studio-frame-badge").count();
        if (oldWords.test(text) || actions) issues.push("Canvas layout commands in phone " + JSON.stringify({ text, actions }));
      }
      return issues;
    };
    const probe = await frame.locator("body").evaluateHandle((body: any) => {
      const el = body.ownerDocument.createElement("div");
      el.setAttribute("data-lake-probe", "");
      el.style.cssText = "display:block!important;height:18px!important;width:100px!important";
      body.appendChild(el);
      return el;
    });
    try {
      const issues = await plant(page,frame.locator("[data-lake-probe]"),"Canvas","layout action in phone",{text:"Move there"},read);
      expect(issues,JSON.stringify(issues)).toEqual([]);
    } finally { await probe.evaluate((e:any)=>e.remove()); await probe.dispose(); }
    expect(await boxes(frame)).toEqual([]);
  }

  async function pick(name:string,width:number) {
    const frame = await open(name,width), page = editor.page;
    await drawing(frame);
    await page.locator('[data-outline-qid="q_oldbar"] > [data-outline-row]').click();
    const move = page.locator(panel).getByRole("button",{name:"Move there",exact:true});
    await move.waitFor();
    const box = move.locator("xpath=ancestor::*[contains(.,'Belongs to the page frame.') and .//button[normalize-space(.)='Keep here']][1]");
    await box.evaluate((e:any)=>e.setAttribute("data-lake-frame-box",""));
    await box.scrollIntoViewIfNeeded();
    await drawing(frame);
    const measure = async () => {
      const info = await box.evaluate((el:any)=>{
        const rect=el.getBoundingClientRect();
        const tab=[...el.closest(".studio-cell-inspector").querySelectorAll("[data-insp-tab-btn]")].find(e=>e.checkVisibility() && e.getBoundingClientRect().height);
        return {text:el.innerText,buttons:[...el.querySelectorAll("button")].map(b=>b.innerText),
          color:el.ownerDocument.defaultView.getComputedStyle(el).backgroundColor,bottom:rect.bottom,top:tab?.getBoundingClientRect().top};
      });
      return await prompt().count()===1 && info.color==="rgb(255, 255, 255)" && info.bottom<=info.top+1 &&
        info.buttons.join("|")==="Move there|Keep here" && info.text.replace(/\s/g,"")==="Belongstothepageframe.MovethereKeephere"
        ? [] : ["Layout page frame box "+JSON.stringify(info)];
    };
    await picture(page,"canvas-phone-page-frame");
    const issues: unknown[] = await judge(page,{root:"[data-lake-frame-box]"});
    issues.push(...await plant(page,box,"Look","amber layout box",{css:"background-color:#fff3cd"},measure));
    issues.push(...await plant(page,box,"Layout","layout box below tabs",{css:"position:relative;top:100px"},measure));
    expect(issues,JSON.stringify(issues)).toEqual([]);
    return {frame,move,keep:box.getByRole("button",{name:"Keep here",exact:true})};
  }

  async function moveWindow(move: Locator, inspect=false) {
    const {page}=editor;
    asked.length=0;
    await move.click();
    const question="Move to the page frame of “Older”?";
    const hint="This saves the section now.";
    const title=page.getByText(question,{exact:true}).filter({visible:true});
    await title.waitFor({timeout:3000}).catch(()=>{});
    expect(asked,JSON.stringify(asked)).toEqual([]);
    expect(await title.count(),await page.locator("body").innerText()).toBe(1);
    const window=title.locator("xpath=ancestor::*[.//button[normalize-space(.)='Cancel'] and .//button[normalize-space(.)='Move there']][1]");
    await window.evaluate((e:any)=>e.setAttribute("data-lake-move",""));
    const root="[data-lake-move]", box=page.locator(root);
    const confirm=box.getByRole("button",{name:"Move there",exact:true});
    const cancel=box.getByRole("button",{name:"Cancel",exact:true});
    const words=async()=>{
      const content=(await box.innerText()).replace(/\s+/g," ").trim();
      return content.includes(question) && content.includes(hint) && await confirm.isVisible() && await cancel.isVisible()
        ? [] : ["Words missing Move confirmation or affected funnel "+JSON.stringify(content)];
    };
    const problems:unknown[]=await words();
    if (inspect) {
      await picture(page,"canvas-phone-frame-confirm");
      problems.push(...await judge(page,{root,fits:true}));
      problems.push(...await plant(page,title,"Words","canvas-phone Move names a different funnel",
        {text:"Move to the page frame of “Elsewhere”?"},words));
      const row=async()=>{
        const buttons=await box.locator("button:visible").evaluateAll((all:any[])=>all.map(b=>({label:b.innerText,box:b.getBoundingClientRect().toJSON()})));
        return buttons.length===2 && Math.abs(buttons[0]!.box.top-buttons[1]!.box.top)<1 &&
          buttons[0]!.box.right<=buttons[1]!.box.left ? [] : ["Phone and computer Move buttons "+JSON.stringify(buttons)];
      };
      problems.push(...await plant(page,cancel,"Controls","canvas-phone Move without Cancel",{css:"display:none"},words));
      problems.push(...await plant(page,cancel,"Look","canvas-phone Move with pink Cancel",{css:"color:#ff0099"},
        async()=>(await judge(page,{root,fits:true})).map(f=>f.rule+" "+f.says)));
      problems.push(...await plant(page,confirm,"Phone and computer","canvas-phone Move on another row",
        {css:"position:relative;top:32px"},row));
    }
    expect(problems,JSON.stringify(problems)).toEqual([]);
    return {confirm,cancel,box};
  }

  for (const width of [390,1280,1440]) describe(width+"px",()=>{
    const name = width===390 ? "small" : width===1280 ? "wide" : "stored";
    const components = async () => JSON.parse((await editor.call("GET", "/sections/"+sections[name])).text).content_json.components.map((c: Obj) => c.question_id);

    it("T118.1 row 1 — a section without its own layout part has no box",async()=>{
      await drawing(await open("plain",width));
      expect(await prompt().count()).toBe(0);
      expect(editor.errors).toEqual([]);
    },120_000);

    it("T118.1 row 4 — Design Canvas canvas-phone "+width+" Keep hides the panel box until reload",async()=>{
      const {keep,frame}=await pick(name,width);
      await keep.click();
      await prompt().waitFor({state:"hidden"});
      await drawing(frame);
      expect(await components()).toEqual(["q_head","q_oldbar","q_car"]);
      await pick(name,width);
      expect(editor.errors).toEqual([]);
    },120_000);

    it("T118.1 row 4 — Design Controls canvas-phone "+width+" Cancel leaves the frame and section alone",async()=>{
      const {move}=await pick(name,width);
      const snapshot=async()=>Promise.all([framePath,"/sections/"+sections[name]].map(async path=>{
        const reply=await editor.call("GET",path);
        expect(reply.status,reply.text).toBe(200);
        return JSON.parse(reply.text);
      }));
      const before=await snapshot(), start=editor.writes.length;
      const {cancel,box}=await moveWindow(move,true);
      await cancel.click();
      await box.waitFor({state:"hidden"});
      await move.waitFor();
      const writes=editor.writes.slice(start).filter(w=>["PUT","PATCH"].includes(w.method));
      expect(writes,JSON.stringify(writes)).toEqual([]);
      const after=await snapshot();
      expect(after,JSON.stringify({before,after})).toEqual(before);
      expect(asked,JSON.stringify(asked)).toEqual([]);
    },120_000);

    // T365.4 line 3. One guarded PATCH, with the part’s location after refusal.
    it("T118.1 row 4 — Design Words canvas-phone "+width+" refused Move",async()=>{
      const method = "PATCH";
      const {move}=await pick(name,width), page=editor.page;
      const path="**/api/admin/leadgen/sections/"+sections[name];
      const server="PrivateLayoutProblem".padEnd(200,"x");
      let refused=0;
      const intercept: Parameters<typeof page.route>[1]=async route=>{
        if (route.request().method()!==method) return route.fallback();
        refused++;
        await route.fulfill({status:500,json:{error:server}});
      };
      await page.route(path,intercept);
      try {
        const {confirm}=await moveWindow(move);
        expect(refused).toBe(0);
        await confirm.click();
        const message="Not moved. It’s still in the section.";
        const line=page.getByText(message,{exact:true}).filter({visible:true}).first();
        await line.waitFor({timeout:4000}).catch(()=>{});
        const measure=async()=>{
          const text=await page.locator("body").innerText();
          return !text.includes("PrivateLayoutProblem") && text.includes(message) ? [] : ["Words move refusal "+JSON.stringify(text)];
        };
        if (await line.isVisible()) await line.scrollIntoViewIfNeeded();
        await picture(page,"canvas-phone-frame-refused-"+method.toLowerCase());
        const issues=await plant(page,line,"Words","raw "+method+" error after Move",{text:server},measure);
        expect({issues,refused},JSON.stringify({issues,refused})).toEqual({issues:[],refused:1});
        expect(await components()).toEqual(["q_head","q_oldbar","q_car"]);
      } finally { await page.unroute(path,intercept); }
    },120_000);

    it("T118.1 row 4 — Move takes the stored bar out of the section after confirmation",async()=>{
      const {move}=await pick(name,width);
      const {confirm}=await moveWindow(move);
      const [saved]=await Promise.all([
        editor.page.waitForResponse(res=>res.request().method()==="PATCH" && res.url().includes(sections[name]!)),
        confirm.click(),
      ]);
      expect(saved.ok()).toBe(true);
      expect(asked,JSON.stringify(asked)).toEqual([]);
      expect(await components()).toEqual(["q_head","q_car"]);
    },120_000);
  });
});
