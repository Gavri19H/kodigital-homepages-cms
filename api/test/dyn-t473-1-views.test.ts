import { studioControl } from "./helpers/part-style";
import { waitForSectionSaved } from "./helpers/dyn-look-section-save";
import { readFileSync } from "node:fs";
import { chromium, type Browser, type Frame, type Page } from "playwright";
import { browserArgs } from "./helpers/browser-args";
import { afterAll, beforeAll, expect, it, describe } from "vitest";
import { VEHICLE_LIVE_KEY, vehicleMakeKey, vehicleMakesKey, vehicleMakeUrl } from "../src/leadgen/vehicles/format";
import { resetVehicleStoreMemo } from "../src/leadgen/vehicles/store";
import admin from "../src/admin/router";
import { module as play } from "../src/admin/leadgen/studio/play";
import { previewRequestBody } from "../src/admin/leadgen/studio/preview";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { LG_DYN_ENGINE_FILE, LG_DYN_ENGINE_JS } from "../src/public/leadgen/dynamic/client/dyn-engine.generated";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { sidePicturePixels, TILE_SIZE_PX } from "../src/public/leadgen/dynamic/l2/shared/media-markup";
import { PICTURE_LOOKS } from "../src/public/leadgen/dynamic/r6-p01/answer-style-css";
import { valueCanvasScript } from "../src/public/leadgen/dynamic/r6-p06/preview-values";
import { resolveActivatedFunnelByVariant } from "../src/public/leadgen/resolver";
import { loadFunnelShellInputs, serveFunnelShell } from "../src/public/leadgen/serve";
import { sample, type Data } from "./helpers/catalogue-edits";
import { openCatalogue } from "./helpers/catalogue-store";
import { PROD_CONFIG_DIR } from "./helpers/prod-config-fixture";

const rows: Data[] = JSON.parse(readFileSync(PROD_CONFIG_DIR + "/leadgen_sections.json", "utf8"));
const parts: Data[] = rows.flatMap(r => JSON.parse(r.content_json ?? "{}")?.components ?? []);
function stored(type: string, matches = (_p: Data) => true) {
  const node = structuredClone(parts.find(p => p.type === type && matches(p))!);
  node.props ??= {};
  node.props.dyn ??= {};
  return node;
}
function grid() {
  const node = stored("ImageCardAnswerGrid", p => p.design_overrides?.columns === 2 && !p.props?.dyn?.after_answer);
  node.props.dyn.answer_media = { tile_size: "small" };
  return node;
}
function list() {
  const node = stored("MultiChoiceCardGroup", p => p.design_overrides?.columns === 1);
  const items = Object.fromEntries(node.choices.map((c: Data) => [c.value, { kind: "picture", media: "hero.webp", alt: c.label }]));
  node.props.dyn = { choice_look: { look: "list_circles" }, answer_media: { place: "background", size: "m", items } };
  return node;
}

let db: Awaited<ReturnType<typeof openCatalogue>>;
let browser: Browser, editor: Page, page: Page;
const scripts = new Map(Object.values(LG_DYN_PACKS).map(p => [p.file, p.js]));
scripts.set(LG_DYN_ENGINE_FILE, LG_DYN_ENGINE_JS);
beforeAll(async () => {

  db = await openCatalogue();
  db.store.set("lg-funnel-themes", readFileSync(PROD_CONFIG_DIR + "/kv/lg-funnel-themes.json", "utf8"));
  browser = await chromium.launch({ args: browserArgs });
  const context = await browser.newContext();
  editor = await context.newPage();
  page = await context.newPage();
  await setupPages();
  await editor.setViewportSize({ width: 1440, height: 1000 });
  editor.setDefaultTimeout(4000);
  editor.setDefaultNavigationTimeout(15_000);
  page.setDefaultTimeout(3500);
  await editor.route("**/*", async request => {
    const req = request.request(), url = new URL(req.url());
    if (url.origin !== "https://editor.invalid" || !url.pathname.includes("/admin/leadgen/")) return request.abort();
    if (["PATCH", "PUT", "DELETE"].includes(req.method())) writes.push(url.pathname);
    const background: Promise<unknown>[] = [];
    const response = await admin.request(url.pathname + url.search, {
      method: req.method(), headers: req.headers(), body: req.postData() ?? undefined,
    }, db.environment, {
      waitUntil: promise => { background.push(promise); }, passThroughOnException() {}, props: {},
      exports: { PublicPage: { purgeTags: async () => ({ success: true, errors: [] }) } },
    });
    await Promise.all(background);
    await request.fulfill({ status: response.status, headers: Object.fromEntries(response.headers.entries()),
      body: Buffer.from(await response.arrayBuffer()) });
  });
}, 60_000);
afterAll(async () => { await browser?.close(); db?.close(); });

const writes: string[] = [];
async function open(node: Data, entry: string) {
  writes.length = 0;
  await db.save("part", node, "");
  const path = "/sections/" + db.section.public_id;
  await editor.goto("https://editor.invalid/admin/leadgen" + path + "/edit");
  const panel = editor.locator('[data-insp-entry="' + entry + '"]');
  const button = editor.locator("#lg-section-save");
  async function select() {
    await editor.locator('[data-outline-path="components[0]"]:visible [data-outline-row]').first().click();
    await panel.locator('[data-insp-tab-btn="Style"]').click();
    expect(await button.isDisabled()).toBe(true);
  }
  await select();
  expect(writes).toEqual([]);
  const field = (name: string) => panel.locator('[data-insp-control="' + entry + '/style/' + name + '"]');
  const number = (name: string) => field(name).locator('input[type="number"]');
  const set = async (name: string, value: number | "") => {
    expect(await number(name).count(), name).toBe(1);
    await studioControl(number(name)).fill(String(value));
  };
  const choose = (name: string, label: string) => studioControl(field(name)).pick(label);
  const colour = async (name: string, hex: string) => {
    const row = field(name);
    expect(await row.count(), name).toBe(1);
    await studioControl(row.locator("[data-insp-hex]")).fill(hex);
  };
  async function save() {
    writes.length = 0;
    const [result] = await Promise.all([
      editor.waitForResponse(r => r.request().method() === "PATCH"), waitForSectionSaved(editor), button.click(),
    ]);
    expect(result.status()).toBe(200);
    await select();
    expect(writes).toEqual(["/api/admin/leadgen" + path]);
    const saved: Data = (await db.request("GET", path)).content_json.components[0];
    return saved;
  }
  const readNumber = async (name: string) => {
    const box = await studioControl(number(name)).reveal();
    return box.inputValue();
  };
  return { field, readNumber, set, choose, colour, save };
}

// Run the actual Play island (including frame assembly), the script-free
// canvas response and the public shell. Every request stays in the fixture DB.
const column = 438;
let route: { site_id: string; funnel_public_id: string; variant_public_id: string; quote_id: number };
let documentHtml = "";
let playPage: Page;
async function setupPages() {
  route = db.db.prepare(`SELECT sq.site_id, f.public_id AS funnel_public_id, v.public_id AS variant_public_id, f.quote_id
    FROM leadgen_site_quotes sq JOIN leadgen_funnels f ON f.quote_id = sq.quote_id
    JOIN leadgen_funnel_variants v ON v.funnel_id = f.id
    WHERE sq.enabled=1 AND f.status='active' AND v.status='active' AND v.variant_label='A'
    AND json_extract(f.theme_json,'$.theme_id') IS NOT NULL ORDER BY f.id DESC LIMIT 1`).get() as typeof route;
  db.db.prepare(`UPDATE leadgen_funnels SET frame_config_json=json_set(frame_config_json,
    '$.section_slot',json_object('card','card','max_width_px',?), '$.mobile', json_object('side_margin_px',0))
    WHERE public_id=?`).run(column, route.funnel_public_id);
  await page.route("**/*", request => {
    const url = new URL(request.request().url());
    if (url.pathname === "/") return request.fulfill({ contentType: "text/html", body: documentHtml });
    const js = scripts.get(url.pathname.split("/").at(-1)!);
    if (request.request().resourceType()==="image") return request.fulfill({ contentType:"image/svg+xml",body:'<svg xmlns="http://www.w3.org/2000/svg" width="640" height="400"><rect width="640" height="400" fill="green"/></svg>' });
    if (js) return request.fulfill({ contentType: "text/javascript", body: js });
    return request.abort();
  });
  playPage = await page.context().newPage();
  playPage.setDefaultTimeout(5000);
  await playPage.route("**/*", async request => {
    const req = request.request();
    const url = new URL(req.url());
    if (url.pathname === "/") return request.fulfill({ contentType: "text/html", body: '<!doctype html><body></body>' });
    if (!url.pathname.startsWith("/api/admin/leadgen/")) return request.abort();
    const path = url.pathname.slice("/api/admin/leadgen".length) + url.search;
    const json = await db.request(req.method(), path, req.postData() ? req.postDataJSON() : undefined);
    await request.fulfill({ json });
  });
  await playPage.goto("https://editor.invalid/");
  await playPage.setContent('<iframe name="canvas" id="lg-studio-canvas-frame" height="960"></iframe><div data-play>' + play.html({ sectionPublicId: db.section.public_id, quoteId: route.quote_id, live: false }) +
    '</div><div data-studio-module="preview"><select data-preview-in><option value="' + route.funnel_public_id + '">Sample</option></select>' +
    '<button data-preview-device="mobile" aria-pressed="true"></button></div>' +
    '<div class="studio-cell-canvas" style="height:900px"></div><textarea id="lg-dependency-answers"></textarea>');
  await playPage.addScriptTag({ content: `
    window.__LG_INSPECTOR__ = { on(){}, module(key, impl) {
      impl.mount(document.querySelector('[data-play]'), {on(){}, state:()=>window.draft, draftSection:()=>window.draft});
    }};
    ${play.script}
    (function(inspector) { ${valueCanvasScript} })({studio:{state:()=>window.draft}});` });
}

let targetWidth=390, visitorOnly=false;
async function screens(components: Data[], check: (frame: Frame, width: number, source: string) => Promise<void>, next?: Data) {
  const { variant_public_id, funnel_public_id, site_id } = route;
  const resolved = (await resolveActivatedFunnelByVariant(db.environment, site_id, variant_public_id))!;
  const draft = { public_id: db.section.public_id, content: { components }, headline_text: "Headline", subheadline_text: "Subheadline",
    continue_mode: "button" as const, design_overrides: {} };
  const first = resolved.sections[0]!, second = resolved.sections[1]!;
  resolved.sections = [{ ...first, section: { ...first.section, ...draft, content_json: JSON.stringify(draft.content) } }];
  if (next) resolved.sections.push({ ...second, section: { ...second.section, content_json: JSON.stringify({ components: [next] }) } });
  if (photoLook) resolved.funnel = {...resolved.funnel,theme_json:JSON.stringify({...JSON.parse(resolved.funnel.theme_json ?? "{}"),engine:"dyn",dyn:{card_look:photoLook}})};
  const shell = await loadFunnelShellInputs(db.environment, resolved);
  const visitor = await serveFunnelShell({
    env: db.environment, get: () => ({ siteId: site_id, hostname: "visitor.invalid" }), req: { header: () => undefined },
  } as unknown as Parameters<typeof serveFunnelShell>[0], null, { resolved, shell });
  expect(visitor.status).toBe(200);
  const html = await visitor.text();
  for (const width of [targetWidth]) {
    const viewport = width === 390 ? "mobile" : "desktop";
    const { preview } = await db.request("POST", "/sections/preview", {
      ...previewRequestBody({ content: draft.content, viewport, funnelPublicId: funnel_public_id, variantPublicId: variant_public_id }),
      section_public_id: draft.public_id, headline: draft.headline_text, subheadline: draft.subheadline_text, continue_mode: draft.continue_mode,
    });
    await page.setViewportSize({ width, height: 960 });
    documentHtml = html;
    await page.goto("https://visitor.invalid/");
    await check(page.mainFrame(), width, "visitor");
    if(visitorOnly)return;
    const canvas = '<!doctype html><style>body{margin:0}' + preview.css + '</style><div id="lg-studio-canvas-render">' + preview.html + '</div>';
    await playPage.evaluate(({ draft, viewport, canvas, width }) => {
      const w = globalThis as Data;
      w.draft = draft;
      w.document.querySelector("[data-preview-device]").setAttribute("data-preview-device", viewport);
      const frame = w.document.getElementById("lg-studio-canvas-frame");
      frame.width = String(width);
      return new Promise<void>(resolve => {
        frame.addEventListener("load", () => resolve(), { once: true });
        frame.srcdoc = canvas;
      });
    }, { draft, viewport, canvas, width });
    await check(playPage.frame("canvas")!, width, "canvas");
    await playPage.locator("[data-play-screen]").click();
    await playPage.locator('[data-play-status]').filter({ hasText: "Playing" }).waitFor({ state: "attached" });
    const frame = playPage.frames().find(f => f.name() === "" && f.parentFrame()?.parentFrame() === playPage.mainFrame())!;
    expect(await frame.evaluate(() => (globalThis as Data).innerWidth)).toBe(width);
    await check(frame, width, "Play");
  }
}

async function box(frame: Frame, selector: string) {
  return frame.locator(selector).first().evaluate((el: any) => {
    const w = globalThis as Data;
    const style = w.getComputedStyle(el);
    const { x, y, width, height, right } = el.getBoundingClientRect();
    return { x, y, width, height, right, size: style.fontSize, ink: style.color, background: style.backgroundColor,
      placeholder: w.getComputedStyle(el, "::placeholder").color, border: parseFloat(style.borderRightWidth) };
  });
}

// Live-fix 14, edited through the original panel. Compare the same saved records across all three views.
for (const [i,width] of [390,1280].entries()) describe("piece "+(6+i),()=>{
  it("T473.1-6 P10:R7-170 live-fix 14 sizing, colour, picture and type in all views "+width,async()=>{
    targetWidth=width; visitorOnly=false;
    const components:Data[]=[];
    let pic:Data, insetPic:Data, fixed:Data;
    {
  const base = grid();
  base.props.dyn.choice_look = { phone_cols: 2 };
  const ui = await open(base, "part-picture-answers");
  await ui.set("exact-tile-width", 91);
  await ui.set("exact-tile-height", 117);
  await ui.set("exact-card-width", 175);
  await ui.set("exact-card-height", 183);
  const saved = await ui.save();
  expect(saved.props.dyn.choice_look).toMatchObject({ card_width: 175, card_height: 183 });
      components.push(saved);
    }
    {
  const node = stored("ImageBlock", p => !!p.props.logoMediaId);
  node.design_overrides = { size: { width: { custom_px: 267, exact: true }, height: { custom_px: 191, exact: true } } };
  node.props.dyn.picture = { extend_to_frame: true };
  const ui = await open(node, "part-picture");
  await ui.choose("column-width", "Edge to edge");
  const saved = await ui.save();
  expect(saved.props.dyn.picture.column_width).toBe("edge");
  expect(saved.design_overrides).toEqual(node.design_overrides);
  await ui.set("column-side-space", 17);
  const inset = await ui.save();
  expect(inset.props.dyn.picture.column_inset).toBe(17);
  await ui.set("column-side-space", "");
  await ui.choose("column-width", "Use width setting");
  const reset = await ui.save();
  expect(reset.props.dyn.picture).toEqual(node.props.dyn.picture);
  expect(reset.design_overrides).toEqual(node.design_overrides);

      pic=saved; insetPic=inset; fixed=reset;
      components.push(pic,{...insetPic,question_id:"inset"},{...fixed,question_id:"fixed"});
    }
    {
  const node = stored("NumberInputQuestion", p => p.props.dyn?.units?.pair === "cm_ftin" && p.props.dyn.units.start === "a");
  node.props.dyn.live_value = true;
  node.props.dyn.field_appearance = { unit_position: "beside", unit_size: 19, live_value_size: 26 };
  node.props.dyn.number_look = { look: "big" };
  const ui = await open(node, "part-number");
  await ui.set("number-size", 51);
  await ui.colour("number-colour", "#657184");
  const saved = await ui.save();
  expect(saved.props.dyn.field_appearance).toMatchObject({ number_size: 51, number_colour: "own_657184" });
      components.push(saved);
    }
    {
  const ui = await open(list(), "part-multi-select");
  await ui.colour("card-colour", "#eadcbc");
  const saved = await ui.save();
      components.push(saved);
    }
    {
  const nodes = [];
  for (const [type, entry, size] of [["Subheadline", "part-subheadline", 13], ["TextBlock", "part-text", 15],
    ["QuestionHeadline", "part-headline", 23]] as const) {
    const node = stored(type);
    const ui = await open(node, entry);
    await ui.set("exact-size", size);
    const saved = await ui.save();
    expect((saved.props.dyn.title_appearance ?? saved.props.dyn.text_look).size_px).toBe(size);
    nodes.push(saved);
  }
      components.push(...nodes);
    }
    {
  const ui = await open(sample("CurrencyInputQuestion", "part-amount"), "part-amount");
  await ui.set("number-size", 31);
  await studioControl(ui.field("number-colour").locator("select")).select("success");
  const saved = await ui.save();
  expect(saved.props.dyn.field_appearance).toMatchObject({ number_size: 31, number_colour: "success" });
      components.push(saved);
    }
    const views:Record<string,unknown>={};
    await screens(components,async(frame,w,source)=>{
      const label=source+" at "+w;
      const card=await box(frame,'[data-question-id="'+components[0]!.question_id+'"] > button[data-lg-choice]');
      const tile=await box(frame,'.lg-card-img');
      expect.soft(card,label+" outer box").toMatchObject({width:175,height:183});
      expect.soft(tile,label+" photo").toMatchObject({width:91,height:117});
      const images=await frame.locator(".lg-image-block-img").evaluateAll(els=>els.map(el=>{
        const {x,width,height}=el.getBoundingClientRect();return {x,width,height};
      }));
      for(const [i,n] of [Math.min(width,column),Math.min(width,column)-34,267].entries()){
        expect.soft(images[i],label+" picture "+i).toMatchObject({width:n,height:191});
        if(i<2)expect.soft(images[i]?.x,label+" side space").toBe((width-n)/2);
      }
      const digits=await box(frame,"[data-l2-proxy=value]");
      expect.soft(digits,label+" editable digits").toMatchObject({size:"51px",ink:"rgb(101, 113, 132)",placeholder:"rgb(101, 113, 132)"});
      const listColour=(await box(frame,'[data-question-id="'+components[5]!.question_id+'"] > button[data-lg-choice]')).background;
      expect.soft(listColour,label+" list fill").toBe("rgb(234, 220, 188)");
      const sizes=[];
      for (const [type,size] of [["Subheadline",13],["TextBlock",15],["QuestionHeadline",23]] as const) {
        const got=(await box(frame,'[data-component-type="'+type+'"]')).size;
        expect.soft(got,label+" "+type).toBe(size+"px"); sizes.push(got);
      }
      const amount=await box(frame,'input.lg-input[data-question-id="'+components.at(-1)!.question_id+'"]');
      const success=await frame.evaluate(()=>{
        const test=document.createElement("span");test.style.color="var(--lg-dyn-role-success)";
        document.body.append(test);const c=getComputedStyle(test).color;test.remove();return c;
      });
      expect.soft(amount.ink,label+" amount success role").toBe(success);
      expect.soft(amount.size,label+" amount").toBe("31px");
      views[source]={card:[card.width,card.height],tile:[tile.width,tile.height],images,digits:[digits.size,digits.ink,digits.placeholder],listColour,sizes,amount:[amount.size,amount.ink]};
    });
    for(const source of ["canvas","Play"]) expect.soft(views[source],source+" vs visitor "+width).toEqual(views.visitor);
  },120000);
});

let photoLook:Data|undefined;
const part=(id:number,...path:number[])=>{
  const nodes=JSON.parse(rows.find(r=>r.id===id)!.content_json).components;
  return path.slice(1).reduce<Data>((node,i)=>node.children[i],nodes[path[0]!]);
};
const next = {type:"ContinueButton",question_id:"q_next",props:{label:"Next"}};

for(const [i,width] of [390,1280].entries()) describe("piece "+(8+i),()=>{
  beforeAll(()=>{visitorOnly=true;targetWidth=width;});
  it("T473.1-4 P10:R7-252 photo shape, selected band and tick "+width,async()=>{
    const node=grid(); delete node.props.dyn.answer_media;
    await db.save("part",node,"");
    const saved=(await db.request("GET","/sections/"+db.section.public_id)).content_json.components[0];
    const look={picture:"round",label:"band",selected_band:"own_13579B",selected_tick:true};
    const getTheme=()=>JSON.parse((db.db.prepare("SELECT theme_json FROM leadgen_funnels WHERE public_id=?").get(route.funnel_public_id) as Data).theme_json);
    const old=getTheme();
    const put=(theme:Data)=>db.db.prepare("UPDATE leadgen_funnels SET theme_json=? WHERE public_id=?").run(JSON.stringify(theme),route.funnel_public_id);
    try {
      put({...old,dyn:{...old.dyn,card_look:look}});
      photoLook=getTheme().dyn.card_look;
      expect(photoLook).toEqual(look);
      await screens([saved,next],async frame=>{
        const cards=frame.locator(".lg-card-grid > button.lg-card");
        const inspect=(n:number)=>cards.nth(n).evaluate(card=>{
          const img=card.querySelector(".lg-card-img")!,title=card.querySelector(".lg-card-title")!;
          const b=img.getBoundingClientRect();
          return {radius:getComputedStyle(img).borderTopLeftRadius,square:Math.abs(b.width-b.height)<1 && b.width>0,
            tick:getComputedStyle(title,"::after").content.includes("✓"),band:getComputedStyle(title).backgroundColor};
        });
        expect.soft(await inspect(0),"Photo before selecting").toMatchObject({radius:"50%",square:true,tick:false});
        for(const n of [0,1]){
          await cards.nth(n).click();
          expect.soft(await inspect(n),"Selected picture "+n).toMatchObject({tick:true,band:"rgb(19, 87, 155)"});
          const other=await inspect(1-n);
          expect.soft(other.tick,"Other photo has no tick").toBe(false);
          expect.soft(other.band,"Other photo has no selected band").not.toBe("rgb(19, 87, 155)");
        }
      });
    } finally {photoLook=undefined;put(old)}
  },35000);

  it("T473.1-10 P10:HO-162 EDGE on four Walk root pictures "+width,async()=>{
    const roots=[108,94,99,105].map(id=>{
      const node=JSON.parse(rows.find(r=>r.id===id)!.content_json).components.find((p:Data)=>p.type==="ImageBlock");
      node.props.dyn={picture:{edge_to_edge:true,extend_to_frame:true}};
      return node;
    });
    await screens([...roots,next],async frame=>{
      const gaps=await frame.locator(".lg-image-block img").evaluateAll(async images=>{
        await Promise.all(images.map(img=>(img as HTMLImageElement).decode()));
        return images.map(img=>{
          const slot=img.closest(".lg-frame-slot")!.getBoundingClientRect(), box=img.getBoundingClientRect();
          return [box.left-slot.left,slot.right-box.right];
        });
      });
      expect(gaps,"Four root images compared with their actual frame edges").toHaveLength(4);
      gaps.forEach((pair,i)=>expect.soft(pair.map(Math.round),"Walk "+[2,9,34,35][i]+" left/right inset").toEqual([0,0]));
    });
  },35000);

  it("T473.1-11 P10:R7-125 Walk 29 four age branches, captions and chip geometry through a drag "+width,async()=>{
    const nodes=Array.from({length:4},(_,i)=>{
      const node=part(112,2,i); delete node.conditional;
      Object.assign(node.props.dyn.compare,{left_label:"NOW",right_label:"GOAL",left_caption:"80 kg",right_caption:"65 kg",
        height_px:380,label_size_px:11,label_weight:"bold",caption_size_px:36,caption_weight:"extra_bold",overlay_colour:"own_FFFFFF",
        chip_position:"bottom",left_chips:["80 kg","27.7"],right_chips:["22.5","High"]});
      delete node.props.dyn.compare.spans;
      return node;
    });
    await screens([...nodes,next],async frame=>{
      const sliders=frame.locator("[data-lg-compare]");
      await sliders.first().waitFor();
      expect(await sliders.count(),"Walk 29 age branches").toBe(4);
      for(let j=0;j<4;j++){
        const slider=sliders.nth(j);await slider.scrollIntoViewIfNeeded();
        const b=(await slider.boundingBox())!;
        const labels=await slider.locator("[data-lg-compare-label] > *").evaluateAll(lines=>lines.map(el=>{
          const c=getComputedStyle(el);return [el.textContent,c.fontSize,c.fontWeight,c.color];
        }));
        expect.soft(labels,"Age "+j+" captions and values").toEqual(["NOW","80 kg","GOAL","65 kg"].map((v,k)=>[v,k%2?"36px":"11px",k%2?"800":"700","rgb(255, 255, 255)"]));
        let first:number[]|undefined;
        for(const ratio of [.25,.75]){
          await page.mouse.move(b.x+b.width*ratio,b.y+b.height/2);
          if (!first) await page.mouse.down(); else await page.mouse.up();
          const chips=await slider.locator("[data-lg-compare-chips] > span").evaluateAll(els=>els.map(el=>{
            const r=el.getBoundingClientRect();return {word:el.textContent,x:r.x,y:r.y,right:r.right,bottom:r.bottom};
          }));
          expect.soft(chips.map(c=>c.word),"bottom chips").toEqual(["80 kg","27.7","22.5","High"]);
          expect.soft(chips.every((c,i)=>Math.abs(c.y-chips[0]!.y)<2 && c.bottom<=b.y+b.height && c.bottom>b.y+b.height-40 && c.x>=(i?chips[i-1]!.right:b.x)-1 && c.right<=b.x+b.width+1),"One bottom row at "+ratio+" saw "+JSON.stringify(chips)).toBe(true);
          const handle=(await slider.locator("[data-lg-compare-handle]").boundingBox())!;
          expect.soft(Math.abs(handle.x+handle.width/2-b.x-b.width*ratio),"drag handle to "+ratio).toBeLessThan(3);
          if(first)expect.soft(chips.map(c=>c.x),"chips follow slider").not.toEqual(first);
          first=chips.map(c=>c.x);
        }
      }
    });
  },35000);

  it("T473.1-16 P10:R7-278 warmed pictures are ready on the first painted frame "+width,async()=>{
    const node=stored("ImageBlock",p=>!!p.props.logoMediaId);
    await screens([next],async frame=>{
      const pic=frame.locator("section[data-lg-section]").nth(1).locator("img").first();
      await expect.poll(()=>pic.evaluate((img:HTMLImageElement)=>img.complete && img.naturalWidth>0 && img.loading!=="lazy")).toBe(true);
      const result=await frame.evaluate(async()=>{
        const pic=document.querySelectorAll("section[data-lg-section]")[1]!.querySelector("img")!;
        const before=performance.getEntriesByName(pic.currentSrc).length;
        const start=performance.now();
        (document.querySelector("[data-lg-continue]") as HTMLElement).click();
        for(let n=0;n<120;n++){
          await new Promise(requestAnimationFrame);
          if(pic.getClientRects().length){
            const ready=pic.complete&&pic.naturalWidth>0;
            await pic.decode();await new Promise(requestAnimationFrame);
            return {ready,ms:performance.now()-start,reloads:performance.getEntriesByName(pic.currentSrc).length-before};
          }
        }
      });
      expect.soft(result,"Next → decoded paint "+JSON.stringify(result)).toMatchObject({ready:true,reloads:0});
      console.info("T473.1-16",width,"click through decoded frame (ms)",result?.ms);
    },node);
  },35000);

  it("T473.1-24 P10:R7-103 three plan buttons and P1 claim pulse every two seconds "+width,async()=>{
    const buttons=[part(82,1,4),part(82,10),part(82,29),part(103,12)];
    for(const node of buttons){delete node.conditional; node.props.dyn={motion:{loop:"pulse",pulse_s:2}};}
    await screens(buttons,async frame=>{
      const hosts=frame.locator('[data-lg-loop="pulse"]');
      await expect.poll(()=>hosts.count()).toBe(4);
      const periods=await hosts.evaluateAll(els=>Promise.all(els.map(el=>new Promise<number>(resolve=>{
        let last=0;
        el.addEventListener("animationiteration",event=>{
          if(event.target!==el)return;
          if(last)resolve(event.timeStamp-last);
          last=event.timeStamp;
        });
      }))));
      periods.forEach((ms,i)=>expect.soft(Math.abs(ms-2000),"Pulse "+i+" observed "+ms+"ms expected 2000ms").toBeLessThanOrEqual(50));
    });
  },20000);
});
