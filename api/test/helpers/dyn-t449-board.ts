// T141 board, menus and pointer/keyboard paths. T164 theme and template fixture.
import type { Locator, Page } from "playwright";
import { EDITOR, button, next, openStage, seen, words, type Stage } from "./t39-stage";
import { judge, labels, picture, twice, type Finding } from "./cms-design";

const header = ".lg-editor-head", tabsAt = ".lg-qtabs .lg-qgroup";
const tabs = ["Screens", "Look", "Logic", "Data", "Launch"];
export const longScreen = "Family budget " + "W".repeat(56), theme = "W".repeat(60), template = "Very long template ".repeat(3) + "AB";
const names = ["Welcome", "Details", longScreen, "Finish", "Spare"];
const visible = (root: Locator | Page, css: string) => root.locator(css).filter({ visible: true });
const board = '[data-insp-entry="fn-board"]';
const subTab = (p: Page, name: string) => visible(p, `${board} [data-insp-tab-btn]`).filter({ hasText: new RegExp("^\\s*" + name + "\\s*$") });
const col = (p: Page, name: string) => visible(p, "[data-funnel-col]").filter({
  has: visible(p, "[data-funnel-name]").filter({ hasText: new RegExp("^" + name + "$") })
});
const settle = (p: Page) => p.evaluate(`(async () => {
  await document.fonts.ready;
  for (const a of document.getAnimations()) if (a instanceof CSSTransition) a.finish();
  await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
})()`);
function check(ok: unknown, what: string, got: unknown): asserts ok {
  if (!ok) throw new Error(what + " — saw " + JSON.stringify(got));
}
async function toTab(p: Page, name: string) {
  const tab = subTab(p, name);
  await tab.waitFor({ timeout: 8000 });
  await tab.click();
  await p.waitForLoadState("networkidle", { timeout: 1500 }).catch(() => {});
  await settle(p);
  check(await subTab(p, name).getAttribute("aria-selected") === "true", "Screens / " + name + " selected", await seen(p));
}
// Five screens: Welcome on the shared first page, Details and Family budget in East, Finish in West, Spare unplaced.

async function seed(s: Stage, tab: string) {
  const ids: string[] = [];
  for (const [i, name] of names.entries())
    ids.push(await s.section(name, [words(name, i+1), next(i+1)], {activity:"Insurance", vertical:"Home"}));
  const made = await s.send("POST", "/quotes", { quote_name:"Cover", funnel_name:"East", status:"draft",
    activity:"Insurance", verticals:tab==="Name"?["Home","Travel"]:["Home"] });
  const id = String(made.public_id ?? made.quote?.public_id);
  const east = String(made.funnels[0].variants[0].public_id);
  if (!(await s.send("GET", "/quotes/" + id + "/shared-page")).shared_page)
    await s.send("POST", "/quotes/" + id + "/shared-page", {});
  const fixed = (i: number) => ({kind:"fixed", section_id:ids[i]});
  await s.send("PUT", "/quotes/" + id + "/shared-page", {slots:[fixed(0)]});
  await s.send("PUT", "/variants/" + east, {pages:[{slots:[fixed(1)]}, {slots:[fixed(2)]}]});
  const second = await s.send("POST", "/quotes/" + id + "/funnels", {funnel_name:"West"});
  const west = String(second.variants[0].public_id);
  await s.send("PUT", "/variants/" + west, {pages:[{slots:[fixed(3)]}]});
  const savedTheme = await s.send("POST", "/themes", { name:theme,
    roles:{brand_primary:"#3157AB", accent:"#DD6611", page_bg:"#FFFFFF", card:"#263543", text:"#242424", success:"#007733", error:"#AA3322"},
    typography:{headline_font:"Newsreader", body_font:"Inter", base_px:16}, controls:{field_height:"medium", button_size:"m", corners:"rounded"} });
  const funnel = s.db.prepare("SELECT f.public_id AS id FROM leadgen_funnels f JOIN leadgen_funnel_variants v ON v.funnel_id=f.id WHERE v.public_id=?").get(west) as {id:string};
  await s.send("PUT", "/funnels/" + funnel.id + "/theme", {theme_json:{theme_id:savedTheme.item.id}});
  s.db.prepare("UPDATE leadgen_frame_templates SET name=? WHERE id=(SELECT frame_template_id FROM leadgen_funnels WHERE public_id=?)").run(template, funnel.id);
  s.db.prepare("UPDATE leadgen_funnels SET status='active' WHERE quote_id=(SELECT id FROM leadgen_quotes WHERE public_id=?)").run(id);
  for (let priority=1;priority<=7;priority++) await s.send("POST", "/quotes/"+id+"/routing-rules", {
    rule_name:priority===1 ? "W".repeat(60) : "Rule "+priority, priority, status:"disabled",
    conditions_json:{groups:[{field:"utm_source",op:"eq",value:"s"+priority}]}, target_funnel_id:(s.db.prepare("SELECT id FROM leadgen_funnels WHERE public_id=?").get(funnel.id) as {id:number}).id
  });
  return {east,west,id,ids,funnel:funnel.id,url:EDITOR + "/admin/leadgen/quotes/" + id + "/edit"};
}
async function visit(width: number, tab = "Pages") {
  const s = await openStage({runtimeAssets:true, seedOffers:false, hasTouch:width===390, usVisitor:true});
  const close = async () => { try { await s.close(); } finally { s.db.close(); } };
  try {
    const data = await seed(s,tab), p = await s.open(width, width===390 ? 844 : 900);
    p.setDefaultTimeout(4000);
    p.setDefaultNavigationTimeout(10000);
    await p.goto(data.url);
    await visible(p, board + " [data-funnel-col]").first().waitFor({timeout:8000});
    await p.waitForLoadState("networkidle", {timeout:1500}).catch(() => {});
    await toTab(p, tab);
    return {s, p, width, close,...data};
  } catch (e) { await close(); throw e; }
}
type Visit = Awaited<ReturnType<typeof visit>>;

// ---- The three menus ----
type Kind = "page" | "own" | "shared";
const menus = {
  page:   { row:1, screen:"screens-page-menu", title:"⋯ of Page 2", options:"Page options", rows:["Move up","Move down","Delete page"] },
  own:    { row:2, screen:"screens-own-menu", title:"⋯ of Details", options:"Section options", rows:["A/B this slot","Slot rule","Move up","Move down","Remove"] },
  shared: { row:3, screen:"screens-shared-menu", title:"⋯ of Welcome", options:"Section options", rows:["A/B this slot","Slot rule","Remove"] },
} as const;
const mark = "[data-t141-region]";
// The thing a ⋯ belongs to, and the place on it that is pointed at. "at" names the screen on it.
function thing(p: Page, kind: Kind, at = "Details") {
  if (kind === "shared") {
    const chip = visible(p, '[data-sec-chip][data-chip-scope="shared"]').filter({ has: visible(p, ".lg-sc-name").filter({ hasText: /^Welcome$/ }) });
    return { chip, spot: visible(chip, ".lg-sc-name") };
  }
  const card = visible(col(p, "East"), "[data-page-card]").filter({ has: visible(p, ".lg-sc-name").filter({ hasText: new RegExp("^" + at + "$") }) });
  if (kind === "page") return { chip: card, spot: visible(card, ".lg-page-num") };
  const chip = visible(card, "[data-sec-chip]");
  return { chip, spot: visible(chip, ".lg-sc-name") };
}
async function point(v: Visit, kind: Kind, at?: string) {
  const { chip, spot } = thing(v.p, kind, at);
  if (v.width === 390) await spot.tap(); else await spot.hover();
  await settle(v.p);
  const dots = chip.getByRole("button", { name: menus[kind].options, exact: true });
  check(await dots.count() === 1 && await dots.evaluate((e: any) => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })),
    menus[kind].title + " shows once pointed at or tapped", await seen(v.p));
  return dots;
}
const openMenus = `[...document.querySelectorAll("[role=menu]")].filter(e => e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) && e.getBoundingClientRect().height > 1)`;
async function opened(p: Page, what: string) {
  await p.waitForFunction(`${openMenus}.length > 0`, undefined, { timeout: 3000 });
  await settle(p);
  const count = await p.evaluate(`(() => { document.querySelectorAll(${JSON.stringify(mark)}).forEach(e => e.removeAttribute("data-t141-region"));
    const l = ${openMenus}; if (l.length === 1) l[0].setAttribute("data-t141-region", ""); return l.length; })()`);
  check(count === 1, what + " opens one menu", count);
}
async function open(v: Visit, kind: Kind, by: "keys" | "pointer" = "keys", at?: string) {
  const dots = await point(v, kind, at);
  if (by === "keys") { await dots.focus(); await v.p.keyboard.press("Enter"); }
  else if (v.width === 390) await dots.tap();
  else await dots.click();
  await opened(v.p, menus[kind].title);
}
export { visit, type Visit, open, thing, settle, visible, col, board, toTab, check, header, tabs, tabsAt, mark };
const headActions = [["Back",/back|quotes|‹/i],["Preview",/preview|▶/i],["Publish",/^publish$/i],["Save",/^save$/i]] as const;
async function topBar(p: Page): Promise<Finding[]> {
  const out: Finding[] = [], head = visible(p, header), row = [];
  for (const [name, match] of headActions) {
    const action = button(head, match);
    if (!await action.isVisible()) out.push({ rule:"Funnel editor", says:name + " missing — saw " + JSON.stringify(await seen(head)) });
    else row.push(await action.boundingBox());
  }
  const mid = row.flatMap(b => b ? [b.y+b.height/2] : []);
  if (Math.max(...mid)-Math.min(...mid) > 2) out.push({ rule:"Phone and computer", says:"top actions on different lines — saw " + JSON.stringify(row) });
  return out;
}

export async function design(p:Page, root:string, name:string, fits=true, content=".lg-menu-name,.lg-sc-name,[data-qr-name]") {
  await settle(p);
  await picture(p, "T449-"+name+"-"+p.viewportSize()?.width);
  const findings = [...await judge(p,{root,content,tabs,tabsAt,fits}),...twice(await labels(p,root)),...await topBar(p)];
  return findings.map(f=>f.rule+" "+f.says);
}
export async function report(press:string, work:(errors:string[])=>Promise<void>) {
  const errors:string[]=[];
  try { await work(errors); } catch (e) { errors.push(String(e).split("\n")[0]!.slice(0,220)); }
  if(errors.length) throw new Error((press+" — saw "+errors.join(" | ")).replace(/\s+/g," "));
}
