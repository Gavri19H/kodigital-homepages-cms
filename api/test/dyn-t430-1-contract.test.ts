import { describe, expect, it } from "vitest";
import { check, title } from "./helpers/dyn-t430-cases";
import "../src/admin/leadgen/inspector/engine";
import { collect, load, touch } from "../src/admin/leadgen/inspector/binder";
import { spec, themeScreenClientScript } from "../src/admin/leadgen/inspector/spec/screens-theme";
import { MAP_ROWS } from "../src/public/leadgen/look/map/index";
import { lookCss, validateLook, LOOK_ROLES, lookKeyOffered } from "../src/public/leadgen/look";
import { validateThemeTypographyExtras } from "../src/public/leadgen/designs/theme";
import { createHash } from "node:crypto";
import { DEFAULT_FUNNEL_SCOPE, displayFontPreloadPath, funnelChromeCss } from "../src/public/leadgen/designs/default-funnel/styles";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import leadgenRouter from "../src/public/leadgen/runtime-routes";
import {
  isThemeRecordFontName, resolveTokens, THEME_FONT_IDS, THEME_RECORD_FONT_NAMES,
  type ThemeFontId, type ThemeRecord,
} from "../src/public/leadgen/designs/theme";
import { addSite, createDb, env } from "./helpers/x06-a2-sqlite";
const origin = "https://font-test.example";
const sha16 = (text: string) => createHash("sha256").update(text).digest("hex").slice(0, 16);
type Design = Parameters<typeof funnelChromeCss>[0];
const chrome = (design: Design) => funnelChromeCss(design, DEFAULT_FUNNEL_SCOPE);
const inlineDesign = (id: string) => resolveTokens(defaultFunnelDesign, { typography: { display: id, body: id } } as never, null, null).design;
const recordDesign = (name: string) => resolveTokens(defaultFunnelDesign, null, null, {
  id: "thm_t12", name: "T12",
  roles: { brand_primary: "#111111", accent: "#222222", page_bg: "#ffffff", card: "#ffffff", text: "#333333", success: "#117733", error: "#bb2222" },
  typography: { headline_font: name, body_font: name, base_px: 16 }, controls: { field_height: "medium", button_size: "m", corners: "rounded" },
} as unknown as ThemeRecord).design;
const fingerprint = (design: Design) => sha16(chrome(design) + "|" + (displayFontPreloadPath(design) ?? ""));

async function renderShell(display: ThemeFontId, body: ThemeFontId): Promise<string> {
  const db = createDb();
  const id = (prefix: string) => prefix + "_" + "1".padStart(26, "0");
  try {
    addSite(db, "font-test", "Home Insurance", "health");
    db.prepare("INSERT INTO domains (site_id, hostname, status) VALUES (?, ?, 'active')").run("font-test", new URL(origin).hostname);
    db.prepare(`INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json, status)
      VALUES (1, ?, 'Home Insurance', 'quote_funnel', '[]', 'active')`).run(id("lgq"));
    db.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled, slug) VALUES (?, 1, 1, 'home-insurance')").run("font-test");
    db.prepare(`INSERT INTO leadgen_funnels (id, public_id, quote_id, funnel_name, status, theme_json)
      VALUES (1, ?, 1, 'Home', 'active', ?)`).run(id("lgf"), JSON.stringify({ typography: { display, body } }));
    db.prepare(`INSERT INTO leadgen_funnel_variants (id, public_id, funnel_id, variant_label, traffic_allocation_bp)
      VALUES (1, ?, 1, 'A', 10000)`).run(id("lgn"));
    db.prepare(`INSERT INTO leadgen_sections (id, public_id, section_name, activity, vertical, headline_text, content_json)
      VALUES (1, ?, 'Home', 'quote_funnel', 'health', 'Do you own your home?', ?)`).run(id("lgs"),
      JSON.stringify({ components: [{ type: "QuestionHeadline", question_id: "q_home", bind: "section_headline" }] }));
    db.prepare("INSERT INTO leadgen_funnel_variant_sections (variant_id, section_id, position) VALUES (1, 1, 0)").run();
    const response = await leadgenRouter.request(origin + "/lg/home-insurance", {
      headers: { "x-cms-variant": "lg:" + id("lgn") },
    }, { ...env(db), EDGE_INNER: "1" });
    expect(response.status).toBe(200);
    return await response.text();
  } finally {
    db.close();
  }
}
const bp = { desktopMin:"760px", mobileMax:"490px" };
const row = (control:string) => MAP_ROWS.find(r=>r.control===control)!;
describe("piece 6",()=>{
  it(title(1)+" legacy",()=>{
    check("Render unchanged Poppins",fingerprint(inlineDesign("poppins")),"START CSS and preload",
      fingerprint(inlineDesign("poppins"))==="08f196da3db0fa71" && fingerprint(recordDesign("Poppins"))==="b9e81dac2e9a1dd8");
  });
  it(title(1),async()=>{
    const names=THEME_RECORD_FONT_NAMES.filter(n=>/poppins/i.test(n));
    const ids=THEME_FONT_IDS.filter(n=>/poppins/i.test(n));
    check("Choose a funnel font",[names,ids],"Poppins 3.010 beside 4.004",ids.length>=2 && names.length>=2);
    const paths:string[][]=[];
    for(const id of ids){
      const page=await renderShell(id,id);
      paths.push([...new Set(page.match(/[^"'()\s]*poppins[^"'()\s]*\.woff2/gi)??[])]);
    }
    check("Open each stored funnel",paths,"different versioned font files",paths.every(p=>p.length) &&
      paths[0]!.every(url=>!paths[1]!.includes(url)));
  });
  for(const unit of ["rem","em"]) it(title(7)+" "+unit,()=>{
    const size="1.25"+unit, look={body_text:{"text.size":size}};
    const errors=validateLook(look,"theme"), css=lookCss(".root",look,bp);
    check("Set "+size,[errors,css],"valid font-size:"+size,!errors.length && css.includes("font-size:"+size) && !css.includes(size+"px"));
    for(const bad of ["-1"+unit,"1"+unit+";color:red","1"+unit+"px"])
      check("Set "+bad,bad,"invalid size",validateLook({body_text:{"text.size":bad}},"theme").length);
  });
  it(title(9)+" links",()=>{
    const rows=MAP_ROWS.filter(r=>/^part-(headline|subheadline|text)\/(style\/(look|size|weight|exact-size)|animation\/(words-appear|count-up-time|how-it-appears|keeps-drawing-attention))$/.test(r.control));
    const missing=rows.filter(r=>!r.role || !r.look.length || r.kind!=="look").map(r=>r.control);
    check("Open text looks",missing,"linked style and motion controls",rows.length && !missing.length);
    // T430-cases.csv line 10: "each headline/subheadline/text look listed is a linked look that draws; typed-out words
    // have a player". The counting switch is not in it: it turns counting on and off, and filed as a look, saving the
    // start number lost it. So it is off the list above and held here as behaviour (S0-1036).
    const switches=["headline","subheadline","text"].map(p=>`part-${p}/animation/count-up-when-shown`);
    const misfiled=switches.filter(c=>{
      const found=MAP_ROWS.filter(r=>r.control===c);
      return found.length!==1 || found.some(r=>r.kind!=="behaviour" || r.role || r.look.length || !r.why.trim());
    });
    check("Open the counting switch",misfiled,"filed as behaviour with a written reason, not as a look",!misfiled.length);
  });
  for(const ref of ["Brand.TTF","fonts/brand.woff2","/media/fonts/brand.woff2","https://example.org/font.woff","../font.woff","X</style><script>bad()</script>"])
    it(title(11)+" reject "+ref,()=>{
      const out=validateThemeTypographyExtras({font_media:ref});
      check("Save uploaded font "+ref,out,"only a media identifier",out.errors["typography.font_media"] && !out.value.font_media);
    });
  it(title(11)+" generated family",()=>{
    const name='Operator</style><script>alert(1)</script>';
    const ref="med_00000000000000000000000001";
    const parsed=validateThemeTypographyExtras({font_media:ref});
    const theme={id:"thm_t12",name,typography:{headline_font:"Inter",body_font:"Inter",base_px:16,font_media:ref}};
    const css=chrome(resolveTokens(defaultFunnelDesign,{theme_id:theme.id},null,theme as unknown as ThemeRecord).design);
    check("Resolve uploaded font",parsed,"media id and generated family without operator text",
      parsed.value.font_media===ref && css.includes("lg-own-font") && !css.includes(name) && !css.includes("<script>"));
  });
  for(const family of ["Alegreya Sans","Atkinson Hyperlegible","Bungee Spice","Noto Sans Thai","Vollkorn"])
    it(title(12)+" "+family, async()=>{
      const id=THEME_FONT_IDS.find(n=>n.replace(/[_-]/g,"")===family.toLowerCase().replaceAll(" ",""));
      check("Choose "+family,id,"free font on a saved and inline theme",id && isThemeRecordFontName(family));
      const page=await renderShell(id!,id!);
      const paths=page.match(/[^"'()\s]*\.woff2/g)??[];
      const key=family.toLowerCase().replaceAll(" ","");
      check("Visit "+family,paths,"only the chosen family, served locally",
        paths.length && paths.every(path=>path.includes("/lg/runtime/lgfonts/") && path.toLowerCase().replace(/[-_]/g,"").includes(key)));
    });
  it(title(14),()=>{
    for(const slug of ["strength","text-colour-on-the-card"]){
      const r=row("part-card/style/"+slug);
      check("Set "+slug,[r.role,r.look],"projected Card look",r.kind==="look" && r.look.length && r.look.every(k=>lookKeyOffered(r.role,k)));
    }
  });
  const popup="theme-popups/pop-up-frame/panel-colour";
  for(const owner of ["theme","funnel-theme"] as const) it(title(16)+" "+owner,()=>{
    const source=themeScreenClientScript(owner);
    const bindings={...spec.bindings};
    if(owner==="funnel-theme"){
      const raw=/Object\.assign\(data\.bindings, (\{.*?\})\);/.exec(source)?.[1];
      check("Load inline theme",!!raw,"inline bindings",raw);
      Object.assign(bindings,JSON.parse(raw));
    }
    const state=load({roles:{card:"#FFFFFF"},dyn:{popups:{backdrop:40}}},{live:true});
    touch(state,popup);
    const edit=collect(state,bindings,()=>"#F7F6F3",()=>{});
    const out=edit.record as any;
    check("Set popup panel colour",edit,"only dyn.popups.panel_colour changes",
      edit.paths.join()==="dyn.popups.panel_colour" && out.roles.card==="#FFFFFF" &&
      out.dyn.popups.panel_colour==="#F7F6F3" && out.dyn.popups.backdrop===40);
  });
  it(title(17)+" offered roles",()=>{
    const roles=LOOK_ROLES.filter(r=>lookKeyOffered(r,"box.overlay.colour"));
    const missing=roles.filter(r=>!lookKeyOffered(r,"box.overlay.direction"));
    check("Open Overlay",missing,"paired colour and direction",roles.length && !missing.length);
  });
  it(title(18),()=>{
    const rows=MAP_ROWS.filter(r=>r.control.startsWith("part-defaults/cards/"));
    const bad=rows.filter(r=>r.role!=="question_card" || !r.look.length || r.kind!=="look").map(r=>r.control);
    check("Open Card defaults",bad,"question_card links including both corner controls",rows.length>=7 && !bad.length);
  });
  for(const [id,key] of [["part-button/style/letters","caps_spaced"],["part-picture-answers/style/picture-shape","round_pop"]] as const)
    it(title(19)+" "+key,()=>{
      const r=row(id), preset=(r.options as Record<string,Record<string,unknown>>)?.[key];
      check("Choose "+key,[r.look_kind,preset],"preset writing existing look values",
        r.look_kind==="preset" && preset && Object.keys(preset).length && Object.keys(preset).every(k=>lookKeyOffered(r.role,k)));
    });
});
