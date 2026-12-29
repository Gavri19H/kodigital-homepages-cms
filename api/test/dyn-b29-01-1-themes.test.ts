import { expect, it } from "vitest";
import { QUOTE_EDITOR_SCRIPT_V2 } from "../src/admin/leadgen/quotes-tabs/funnel";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { resolveTokens, type ThemeRecord } from "../src/public/leadgen/designs/theme";
import { funnelChromeCss, DEFAULT_FUNNEL_SCOPE } from "../src/public/leadgen/designs/default-funnel/styles";
import { spec } from "../src/admin/leadgen/inspector/spec/parts-motion";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import funnels from "./fixtures/prod-config-fixture/leadgen_funnels.json";
import themes from "./fixtures/prod-config-fixture/kv/lg-funnel-themes.json";
import { miniDocument } from "./helpers/mini-dom";

it("Save after Undo shows the stored 71 when the height box went blank without change", () => {
  const root = miniDocument('<input type="number" data-theme-key="button_defaults.min_height_px">');
  const box = root.querySelector("input")!;
  box.value = "";
  const start = QUOTE_EDITOR_SCRIPT_V2.indexOf("saveBtn.addEventListener('click', function () {");
  const press = QUOTE_EDITOR_SCRIPT_V2.slice(start, QUOTE_EDITOR_SCRIPT_V2.indexOf("saveRunning = true; savePanels()", start));
  const shownTheme = () => ({ button_defaults: { min_height_px: 71 } });
  Function("root","shownTheme","getPath",`
    var saveBtn = {addEventListener: function(_, fn){fn()}}, saveRunning=false, hideMsg=function(){},
      saveTargetFunnelPublicId=function(){},frameDirty=false,allStored=false;
    ${press} });
  `)(root, shownTheme, (o:any,k:string) => k.split(".").reduce((v,p)=>v[p],o));
  expect(box.value).toBe("71");
});

for (const width of [390,1280] as const) it.runIf(process.env.B29_BROWSER === "1")("Undo after exact height Save "+width, async () => {
  const { startWorld } = await import("./helpers/dyn-t121-world");
  const { fold, openThemes, save, reload } = await import("./helpers/dyn-t121-themes");
  const w = await startWorld(width,{theme:{button_defaults:{min_height_px:60}}});
  try {
    await openThemes(w);
    const p=w.page;
    await fold(p,"buttons");
    const input=p.locator('[data-t121=col] [data-theme-key="button_defaults.min_height_px"]').first();
    await input.selectText();
    await p.keyboard.type("71");
    await save(w);
    expect(w.theme(w.a).button_defaults.min_height_px).toBe(71);
    await input.press("ControlOrMeta+z");
    await save(w);
    const shown=await input.inputValue();
    expect(["60","71"]).toContain(shown);
    await reload(w);
    await openThemes(w);
    await fold(p,"buttons");
    expect(await input.inputValue()).toBe(shown);
  } finally {await w.close();}
},120000);

const ref = JSON.parse(funnels.find(row => row.quote_id === 17)!.theme_json!);
const walk = () => structuredClone((themes as unknown as Record<string, ThemeRecord>)[ref.theme_id]!);
const css = (record: ThemeRecord) => funnelChromeCss(resolveTokens(getFunnelDesign(),ref,null,record).design, DEFAULT_FUNNEL_SCOPE);
it("Walk-fit visitor body follows Roboto then Lexend, explicit Inter wins",()=>{
  const rec=walk();
  for (const font of ["Roboto","Lexend"]) {
    Object.assign(rec.typography,{headline_font:font,body_font:"Inter",body_follows_heading:true});
    const body=()=>css(rec).split("\n").find(line=>line.startsWith(DEFAULT_FUNNEL_SCOPE+"{"));
    expect(body()).toContain("font-family:'"+font+"'");
    rec.typography.body_follows_heading=false;
    expect(body()).toContain("font-family:'Inter'");
  }
});
it("Saved reviews use sections and a custom font uses theme media",()=>{
  ensureDynamicRegistered();
  expect(spec.bindings["part-reviews/content/saved-reviews"]).toMatchObject({config:{mode:"library",path:"props.reviews",partType:"Reviews"}});
  expect(validateSectionContent({components:[{type:"Reviews",question_id:"reviews_a",props:{reviews:[{name:"Dana",text:"Easy to follow",stars:5}]}}]}).errors).toEqual([]);
  const rec=walk();
  rec.typography.font_media="fonts/Brand.woff2";
  expect(css(rec)).toContain("url(/media/fonts/Brand.woff2)");
});
