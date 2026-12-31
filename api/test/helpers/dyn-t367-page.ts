import type { Locator, Page } from "playwright";
import { EDITOR } from "./t02-nothing-lost";
import { startWorld, type World } from "./dyn-t121-world";
import { settle } from "./dyn-t229-pieces";
import { design } from "./dyn-t229-design";
import { Rows, type Width } from "./dyn-t367-rows";

export const accent = "#7541AC";
export const bar = ".tm-topbar-v2";
export const buttons = "[data-insp-screens] [data-insp-screen]";
export const field = '[data-insp-control="theme-colours/main/more-colours-8/accent"] [data-colour-code]';
export const topSave = (p: Page) => p.locator(".tm-topbar-v2 [data-insp-host-save]:visible").or(p.getByRole("button", {name:"Save", exact:true})).first();
export const title = "Winter collection for the annual neighbourhood walking challenge";
export async function library(width: Width, name = "Autumn", uses = 1) {
  const w = await startWorld(width);
  try {
    // T27 themeEditor, served by the T121 quote kit.
    const { item } = await w.kit.send("POST", "/themes", {
      name, roles: { brand_primary: "#1B3A5C", accent: "#E85D26", page_bg: "#F5F7FA", card: "#FFFFFF",
        text: "#1A1F36", success: "#0E7C3A", error: "#D32F2F" },
      typography: { headline_font: "Newsreader", body_font: "Inter", base_px: 16 },
      controls: { field_height: "medium", button_size: "m", corners: "rounded" },
    }, { "X-Look-Version": "1" });
    const names: string[] = [];
    for (let i=0; i<uses; i++) {
      const f = i===0 ? w.a : i===1 ? w.b : await w.kit.send("POST", "/quotes/"+w.id+"/funnels", { funnel_name:"Neighbourhood walk "+i });
      const id = f.public_id ?? f.funnel.public_id;
      await w.kit.send("PUT", "/funnels/"+id+"/theme", {theme_json:{theme_id:item.id}});
      names.push(i===0 ? "Funnel A" : i===1 ? "Birch" : "Neighbourhood walk "+i);
    }
    const open = async (p = w.page) => {
      await p.goto(EDITOR+"/admin/leadgen/themes?theme="+item.id+"&funnel="+w.a.public_id);
      await p.locator(bar).waitFor({state:"visible"});
      await settle(p);
    };
    await open();
    return Object.assign(w, { themeId:item.id as string, names, open });
  } catch(e) { await w.close(); throw e; }
}

export async function showAccent(p: Page) {
  const input = p.locator(field).first();
  for (const css of ['[data-insp-screen="theme-colours"]','[data-insp-tab-btn="Main"]','summary:has-text("More colours")']) {
    if (await input.isVisible()) break;
    const target = p.locator(css+":visible").first();
    if (await target.count()) await target.click({timeout:2500});
  }
  await input.waitFor({state:"visible",timeout:5000});
  return input;
}
export async function typeColour(p: Page, value: string) {
  const input = await showAccent(p);
  await input.focus();
  await input.selectText();
  await p.keyboard.insertText(value);
  await p.keyboard.press("Tab");
  await settle(p);
}
export async function finger(p: Page, save: Locator, r: Rows) {
  const hit = await save.evaluate((e:any) => {
    const b=e.getBoundingClientRect(), d=e.ownerDocument, v=d.defaultView;
    return [0.05,0.5,0.95].flatMap(x => [0.1,0.5,0.9].map(y => {
      const at=d.elementFromPoint(b.left+b.width*x,b.top+b.height*y);
      return b.left>=0 && b.top>=0 && b.right<=v.innerWidth && b.bottom<=v.innerHeight && e.contains(at)
        ? "" : at?.outerHTML.slice(0,70) ?? "outside window";
    })).filter(Boolean);
  });
  r.check("type colour then point at Save",hit,"all of Save in sight and uncovered",!hit.length);
  const b=(await save.boundingBox())!;
  await p.mouse.click(b.x+b.width/2,b.y+b.height/2);
}
export async function checkDesign(p: Page, r: Rows, name: string, root: string, tabs = true, names: string[] = []) {
  const result = await design(p,name,p.viewportSize()!.width,{root,tabs,fits:false,names});
  r.check("open "+name,result,"shared CMS design",result.length===0);
}
export async function sections(w: World) {
  for (let i=0;i<30;i++) await w.kit.send("POST","/sections",{
    section_name:"Festival "+(i<4?"Spring ":"Autumn ")+i,headline_text:"Walk "+i,
    activity:"Insurance", vertical:"Home", status:"active", continue_mode:"button",
    content_json:{components:[{type:"QuestionHeadline",question_id:"fest_"+i,bind:"section_headline"},{type:"ContinueButton",question_id:"go_"+i,props:{label:"Continue"}}]},
  });
}
