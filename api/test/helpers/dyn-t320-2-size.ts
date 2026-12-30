import { historyButton } from "./dyn-t320-visible";
// T320.2. A named size and an exact number are one value: what is picked, what is stored, what is drawn.
import { appendFileSync } from "node:fs";
import { noteBreak } from "./cms-design";
import { waitForSectionSaved } from "./dyn-look-section-save";
import { answers } from "./dyn-t308-pieces";
import { markOlderEngine } from "./dyn-look-engine-marker";
import { API, editSection } from "./t39-stage";
import { canvas, expandStyle, js, N, openEditor, panel, phone, picsDir, quiet, reload, style, visit, world, type Ed, type One, type Tab, type World } from "./dyn-t308-page";
import { go_on, text, type Obj } from "./t41-stage";

/** One pair: the names, the number beside them, and every place either may be stored at. */
export interface Pair { name: string; entry: string; named: string[]; key: string; exact: string; names: [string, string, string]; px: [number, number]; font: boolean;
  older: { name: [string, string[]]; number: string }; owner: RegExp; look?: { role: string; values: Obj; shows: string; other: string } }
const answer = (part: string, title: string, what: "card" | "min"): Pair => ({ name: `${title} ${what === "card" ? "card height" : "least answer height"}`, entry: "part-" + part,
  named: ["/answer-height", "/more-style/height"], key: what === "card" ? "size.height" : "size.min_height", exact: what === "card" ? "/exact-card-height" : "/minimum-answer-height",
  names: ["Large", "Small", "Medium"], px: part === "picture-answers" ? [260, 290] : [150, 180], font: false,
  older: { name: ["design_overrides.size.height", ["large", "small", "medium"]], number: "props.dyn.choice_look." + (what === "card" ? "card_height" : "min_height") },
  // Picture cards and Multi-select store a picked name as look.answer_card.size.min_height (52, 68, 96), the map's "options".
  owner: /^(design_overrides\.size\.height|props\.dyn\.choice_look\.(card|min)_height|look\..*size\.(min_)?height)/ });
export const PAIRS: Pair[] = [
  answer("choice", "Choice", "card"), answer("choice", "Choice", "min"),
  answer("picture-answers", "Picture cards", "card"), answer("picture-answers", "Picture cards", "min"),
  answer("multi-select", "Multi-select", "card"), answer("multi-select", "Multi-select", "min"),
  ...(["choice Choice", "picture-answers Picture cards", "multi-select Multi-select"].map(x => { const [part, ...title] = x.split(" ");
    return { name: title.join(" ") + " answer text size", entry: "part-" + part, named: ["/answer-text-size"], key: "text.size", exact: "/exact-answer-text-size", names: ["Large", "Small", "Medium"], px: [27, 31], font: true,
      older: { name: ["props.choice_text.size", ["l", "s", "m"]], number: "props.choice_text.size_px" }, owner: /^(props\.choice_text\.size(_px)?|look\..*text\.(size|scale))/, // a name there is text.scale 0.9, 1 or 1.1
      look: { role: "answer_card", values: { "text.size": 29 }, shows: "29", other: "Small" } } as Pair; })),
  { name: "Email box height", entry: "part-email", named: ["/box-height"], key: "size.height", exact: "/exact-box-height", names: ["Large", "Small", "Medium"], px: [90, 110], font: false,
    older: { name: ["design_overrides.size.height", ["large", "small", "medium"]], number: "props.dyn.field_appearance.box_height" }, owner: /^(design_overrides\.size\.height|props\.dyn\.field_appearance\.box_height|look\..*size\.(min_)?height)/,
    look: { role: "input", values: { "size.min_height": 60, "box.pad.top": 19, "box.pad.bottom": 19 }, shows: "Large", other: "Small" } },
  { name: "Title size", entry: "part-headline", named: ["/size"], key: "text.size", exact: "/exact-size", names: ["Extra large", "Medium", "Large"], px: [23, 29], font: true,
    older: { name: ["props.dyn.title_appearance.size", ["extra_large", "medium", "large"]], number: "props.dyn.title_appearance.size_px" }, owner: /^(props\.dyn\.title_appearance\.size(_px)?|look\..*text\.size)/,
    look: { role: "headline", values: { "text.size": 23 }, shows: "23", other: "Extra large" } },
];
export const pairOf = (name: string) => PAIRS.find(x => x.name === name)!;
export const WIDTHS = [390, 1280] as const;
const mode = (width: number) => width === 390 ? "Phone" as const : "Desktop" as const;

/* ---------- a funnel of its own for every row ---------- */

const at = (o: any, path: string) => path.split(".").reduce((x, k) => x?.[k], o);
const drop = (o: any, path: string) => { const ks = path.split("."), last = ks.pop()!; const up = at(o, ks.join(".") || "") ?? (ks.length ? undefined : o); if (up) delete up[last]; };
const set = (o: any, path: string, v: unknown) => { const ks = path.split("."), last = ks.pop()!; let up = o; for (const k of ks) up = up[k] ??= {}; up[last] = v; };
export const leaves = (o: any, path = ""): Record<string, unknown> => o && typeof o === "object" ? Object.assign({}, ...Object.keys(o).map(k => leaves(o[k], path ? path + "." + k : k))) : { [path]: o };
export type Seed = "clean" | "both" | "look" | { name: string } | { number: number } | { look: Obj };
export interface Mine extends One { variant: string }
let count = 0;
export async function screen(w: World, pair: Pair, seed: Seed, older = false): Promise<Mine> {
  const s = w.s, from = w.parts.get(pair.entry); if (!from) throw Error("no fixture for " + pair.entry + " " + w.failed.get(pair.entry));
  const parts = structuredClone((await s.send("GET", "/sections/" + from.id)).content_json.components) as Obj[], c = parts.find(x => x.question_id === from.q)!;
  for (const path of [pair.older.name[0], pair.older.number, ...pair.key === "text.size" ? [] : ["design_overrides.size.height"], "props.dyn.choice_look.card_height", "props.dyn.choice_look.min_height", "props.dyn.choice_look.picture_height", "props.dyn.field_appearance.box_height"]) drop(c, path);
  delete c.look;
  if (older) for (const x of parts) { delete x.look; delete x.props?.dyn; delete x.props?.continue_timing; delete x.props?.display_mode; } // any of these alone draws with the newer engine (usesDynamic)
  if (seed === "both") { set(c, pair.older.name[0], pair.older.name[1][1]); set(c, pair.older.number, pair.px[0]); }
  else if (seed === "look") set(c, "look." + pair.look!.role, pair.look!.values);
  else if (typeof seed === "object" && "look" in seed) set(c, "look." + pair.look!.role, seed.look);
  else if (typeof seed === "object" && "name" in seed) set(c, pair.older.name[0], pair.older.name[1][pair.names.indexOf(seed.name)]);
  else if (typeof seed === "object") set(c, pair.older.number, seed.number);
  const n = ++count, slug = "t320-" + n, more = { activity: "Sample", vertical: "Sample" };
  const id = await s.section(`T320 ${n} ${pair.name}`, parts, more), last = await s.section("Finish " + n, [text("done", "Done"), go_on("finish")], more);
  const made = await s.send("POST", "/quotes", { quote_name: "T320 " + n, funnel_name: "T320 " + n, activity: "Sample", verticals: ["Sample"], status: "active" });
  const quote = made.public_id ?? made.quote.public_id, funnel = made.funnels[0].public_id, variant = made.funnels[0].variants[0].public_id;
  await s.pages(variant, [id, last]);
  if (older) await markOlderEngine(s.db as never, funnel); // after the pages: the server refuses them on an older funnel
  const t = older ? null : await s.send("GET", `/dyn/looks-move/${funnel}/compare`).catch(() => null);
  if (t?.token) await s.send("POST", `/dyn/looks-move/${funnel}`, { token: t.token }).catch(() => {});
  s.link("one", quote, slug);
  return { entry: pair.entry, q: from.q, id, edit: editSection(id, quote), slug, funnel, variant };
}
export const start = (entries = [...new Set(PAIRS.map(x => x.entry))]) => world(entries);

/* ---------- what is stored, picked and drawn ---------- */

export const whole = async (w: World, id: string) => (await w.s.send("GET", "/sections/" + id)).content_json.components as Obj[];
export const part = async (w: World, one: One) => (await whole(w, one.id)).find(x => x.question_id === one.q)!;
// Only the Email panel's input height has this companion in the pairs above.
// storedSize checks both leaves, including their types, before accepting a save.
export function owners(c: Obj, pair: Pair) {
  const fields = leaves(c);
  return Object.entries(fields).filter(([k,v]) => pair.owner.test(k) && v != null && v !== "" &&
    !(pair.entry === "part-email" && k === "look.input.size.min_height" && v === 0 &&
      /^\d+px$/.test(String(fields["look.input.size.height"]))))
    .map(([k,v]) => k + "=" + v);
}
/** The rest of the part: everything but this size and the inner space a named box height brings along. */
export const rest = (c: Obj, pair: Pair) => N(Object.entries(leaves(c)).filter(([k]) => !pair.owner.test(k) && !/box\.pad\.(top|bottom)|size\.box_sizing|size\.pad_y/.test(k)).sort(([a], [b]) => a < b ? -1 : 1));

const find = (pair: Pair) => `const panel=document.querySelector(${N(panel)}),NAMES=["Small","Medium","Large","Extra large","Auto","Theme"],
  seen=e=>e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})&&e.getBoundingClientRect().width>1&&e.getBoundingClientRect().height>1,
  word=e=>{const t=e.innerText.trim(),a=(e.getAttribute("aria-label")||"").trim();return NAMES.includes(t)?t:NAMES.includes(a)?a:""},
  spots=[...panel.querySelectorAll('[data-insp-control],[data-look-preset]')].filter(e=>${N(pair.named)}.some(x=>["data-insp-control","data-look-preset"].some(a=>(e.getAttribute(a)||"")===${N(pair.entry + "/style")}+x))&&seen(e)),
  buttons=[...new Set(spots.flatMap(e=>[...e.querySelectorAll("button,[role=radio]")]))].filter(e=>seen(e)&&word(e)),
  row=[...panel.querySelectorAll('[data-look-key=${N(pair.key)}]')].find(seen)||[...panel.querySelectorAll('[data-insp-control$=${N(pair.exact)}]')].find(seen),
  input=row&&[...row.querySelectorAll('input[type=number]')].find(seen),unit=row&&[...row.querySelectorAll("select")].find(e=>seen(e)&&[...e.options].some(o=>o.text.trim()==="px"));`;
export interface Seen { picked: string[]; number: string; place: boolean; names: string[] }
export async function read(p: Ed, pair: Pair) {
  await expandStyle(p); await quiet(p);
  return visibleSize(p, pair);
}
// Read the row in place, before opening a fold, switching widths or revisiting the part.
function visibleSize(p: Ed, pair: Pair, reset = false) {
  return js<Seen & { marked: boolean; hint: string; unit: string }>(p, `(()=>{
    if(${reset}){
      ${find(pair)}
      const b=[...new Set([...spots,row].filter(Boolean).flatMap(e=>[...e.querySelectorAll("button")]))]
        .find(b=>seen(b)&&!b.disabled&&/^(↺|reset)/i.test((b.getAttribute("aria-label")||b.textContent).trim()));
      if(!b)throw Error("no Reset for "+${N(pair.name)});
      b.click();
    }
    ${find(pair)}
    if(!buttons.length||(!input&&!unit))throw Error("Missing name or number control for "+${N(pair.name)});
    const on=buttons.filter(b=>b.getAttribute("aria-pressed")==="true"||b.getAttribute("aria-checked")==="true").map(word),listed=unit&&unit.selectedOptions[0].text.trim();
    if(listed&&NAMES.includes(listed))on.push(listed);
    if(${reset}){
      const active=[...spots,row].flatMap(el=>[...el.querySelectorAll('[aria-pressed=true],[aria-checked=true]')])
        .filter(e=>seen(e)&&!e.hasAttribute("data-look-desktop"));
      if(active.length||unit?.value)throw Error("Reset left an active size");
    }
    const marked=[...spots,row].some(r=>[...r.querySelectorAll("[data-here-dot],[data-look-reset]")].some(seen));
    return {picked:on,number:input?input.value:"",place:!!(input||unit),names:buttons.map(word),
      marked,hint:input?.placeholder??"",unit:listed??""}})()`);
}
// A zero minimum is a companion while a height is typed. Even that must go on Reset.
export const sizeKeys = (node: Obj, pair: Pair) => Object.keys(leaves(node)).filter(k => pair.owner.test(k));
const mark = (p: Ed) => js(p, `(()=>{window.t308Previous=document.querySelector("${phone}").contentDocument.querySelector(".lg-question-card,[data-question-id]")})()`);
export async function pick(p: Ed, pair: Pair, name: string) {
  await expandStyle(p); await mark(p);
  const ok = await js<boolean>(p, `(()=>{${find(pair)}const b=buttons.find(e=>!e.disabled&&word(e)===${N(name)});b?.scrollIntoView({block:"center"});b?.click();return !!b})()`);
  if (!ok) throw Error(`no ${name} for ${pair.name}`);
  await quiet(p);
}
export async function type(p: Ed, pair: Pair, px: number) {
  await expandStyle(p);
  const handle = async (what: string) => (await p.evaluateHandle(`(()=>{${find(pair)}return ${what}})()`)).asElement() as any;
  let input = await handle("input");
  if (!input) {
    const unit = await handle("unit"); if (!unit) throw Error(`no place for an exact number (${pair.key}) of ${pair.name}`);
    await unit.selectOption({ label: "px" }); await quiet(p); await expandStyle(p); input = await handle("input");
    if (!input) throw Error(`px picked, but no box for the number of ${pair.name}`);
  }
  await mark(p); await input.fill(String(px)); await p.keyboard.press("Tab"); await quiet(p);
}
const font = (one: One, inFrame: boolean) => `(()=>{const d=${inFrame ? `document.querySelector("${phone}").contentDocument` : "document"};
  const all=[...d.querySelectorAll('[data-question-id="${one.q}"],[data-lg-dyn-id="${one.q}"]')].filter(e=>e.checkVisibility()),root=all.map(e=>e.querySelector("[data-lg-choice]")).find(Boolean)||all[0];
  const walk=d.createTreeWalker(root,4);for(let n;n=walk.nextNode();)if(n.data.trim()&&n.parentElement.checkVisibility()&&!n.parentElement.closest("svg,style"))return Math.round(parseFloat(d.defaultView.getComputedStyle(n.parentElement).fontSize)*10)/10;
  throw Error("no words drawn")})()`;
export async function onCanvas(p: Ed, one: One, pair: Pair, width: number) {
  const box = await canvas(p, one, mode(width));
  return pair.font ? js<number>(p, font(one, true)) : Math.round(box.height * 10) / 10;
}
export async function onPage(w: World, one: One, pair: Pair, width: number) {
  const p = await w.s.open(width, 844); try { const box = await visit(p, one, width); return pair.font ? await js<number>(p, font(one, false)) : Math.round(box.height * 10) / 10; } finally { await p.context().close(); } }
/** One after the other: the canvas has one frame. */
export const both = async <T>(job: (width: number) => Promise<T>) => { const out: T[] = []; for (const x of WIDTHS) out.push(await job(x)); return out; };
export const visitors = (w: World, one: One, pair: Pair) => Promise.all(WIDTHS.map(x => onPage(w, one, pair, x)));
export const sure = (_p: Ed, judge: () => Promise<string>) => judge();
export const near = (a: number[], b: number[]) => a.length === b.length && a.every((v, i) => v === b[i]);

/* ---------- the judges, each proven on a planted fault ---------- */

export const oneOwner = (c: Obj, pair: Pair) => { const o = owners(c, pair); return o.length === 1 ? "" : `stored ${o.length} values: ${o.join(" + ") || "none"}`; };
export const isNumber = (r: Seen, px: number) => [r.picked.length ? `${r.picked.join(" + ")} still picked beside ${r.number || "an empty box"}` : "", r.number === String(px) ? "" : `box shows "${r.number}", not ${px}`].filter(Boolean).join(", ");
/** The box may show the size of the picked name; what it may not show is the number typed before it. */
export const isName = (r: Seen, name: string, typed: number | null) => [N(r.picked) === N([name]) ? "" : `picked ${r.picked.join(" + ") || "nothing"}, not ${name}`, typed !== null && r.number !== "" && Number(r.number) === typed ? `box still holds the typed ${typed}` : ""].filter(Boolean).join(", ");
// The scalar Email box and the look panel's Element height have different
// writers. Each row below is a complete stored size, including any companion.
const exactForms = {
  "/exact-card-height": (n: number) => ({ "props.dyn.choice_look.card_height": n }),
  "/minimum-answer-height": (n: number) => ({ "props.dyn.choice_look.min_height": n }),
  "/exact-answer-text-size": (n: number) => ({ "look.answer_text.text.size": n }),
  "/exact-size": (n: number) => ({ "look.headline.text.size": n }),
  "/exact-box-height": (n: number) => ({ "props.dyn.field_appearance.box_height": n }),
  "input/size.height": (n: number) => ({ "look.input.size.height": n + "px", "look.input.size.min_height": 0 }),
};
export function storedSize(c: Obj, pair: Pair, choice: number | string, editor: "panel" | "scalar" = "panel") {
  const actual = Object.fromEntries(Object.entries(leaves(c)).filter(([key]) => pair.owner.test(key)));
  const matches = (expected: Obj) => Object.keys(actual).length === Object.keys(expected).length &&
    Object.entries(expected).every(([key, value]) => Object.hasOwn(actual, key) && actual[key] === value);
  if (typeof choice === "number") {
    const path = pair.entry === "part-email" && editor === "panel" ? "input/size.height" : pair.exact;
    const expected = exactForms[path as keyof typeof exactForms](choice);
    return matches(expected) ? "" : `expected ${N(expected)} once, found ${N(actual)}`;
  }
  const i = pair.names.indexOf(choice);
  const named = pair.entry === "part-headline" ? { "look.headline.text.size": [40,24,32][i] } :
    pair.entry === "part-email" ? { "look.input.size.min_height": [60,44,52][i] } :
    pair.font ? { "look.answer_text.text.scale": [1.1,0.9,1][i] } : { "look.answer_card.size.min_height": [96,52,68][i] };
  return i >= 0 && (matches({ [pair.older.name[0]]: pair.older.name[1][i] }) || matches(named))
    ? "" : `expected ${choice} once, found ${N(actual)}`;
}
export async function plant(p: Ed, pair: Pair, c: Obj, px: number) {
  const say = (what: string, says: string) => { if (!says) throw Error("the test missed a planted fault: " + what); noteBreak("T320.2 " + pair.name, what, says); };
  await js(p, `(()=>{${find(pair)}const b=buttons.find(e=>!e.disabled&&word(e)===${N(pair.names[0])});b.t320=b.getAttribute("aria-pressed");b.setAttribute("aria-pressed","true")})()`);
  const r = await js<Seen>(p, `(()=>{${find(pair)}return {picked:buttons.filter(b=>b.getAttribute("aria-pressed")==="true").map(word),number:input?input.value:"",place:true,names:[]}})()`);
  say("the name stays picked", isNumber({ ...r, number: String(px) }, px));
  await js(p, `(()=>{${find(pair)}for(const b of buttons)if("t320" in b){b.t320===null?b.removeAttribute("aria-pressed"):b.setAttribute("aria-pressed",b.t320);delete b.t320}})()`);
  say("the typed number stays in the box", isName({ picked: [pair.names[0]], number: String(px), place: true, names: [] }, pair.names[0], px));
  if (isName({ picked: [pair.names[0]], number: String(px + 1), place: true, names: [] }, pair.names[0], px)) throw Error("the test calls the picked name's own size a fault");
  const two = structuredClone(c); set(two, pair.older.name[0], pair.older.name[1][0]); set(two, pair.older.number, px); say("a second value in the store", oneOwner(two, pair));
}

/* ---------- pressing ---------- */

export async function open(w: World, one: One, before?: (p: Ed) => Promise<void>) { const p = await openEditor(w.s, one, 1280, before); await style(p, one.q); return p; }
export async function again(p: Ed, one: One) { await reload(p); await style(p, one.q); }
/** Save, for every funnel; a slow machine gets its time. True when the page came back by itself, which is a reload. */
export async function saveSection(p: Ed, one: One): Promise<void> {
  await p.waitForTimeout(400); if (await p.locator("#lg-section-save").isDisabled()) throw Error("Save is grey: the last press changed nothing");
  const mine = patchOf(one), sent = p.waitForResponse(r => mine(r.request().method(), new URL(r.url()).pathname), { timeout: 45_000 }), saved = waitForSectionSaved(p, 45_000); let loads = 0; const heard = () => { loads++; }; p.on("load", heard);
  sent.catch(() => {}); saved.catch(() => {});
  try { await p.locator("#lg-section-save").click(); const all = p.locator("[data-insp-save-all]");
    if (await Promise.race([sent.then(() => false), all.waitFor({ timeout: 45_000 }).then(() => true, () => false)])) await all.click();
    const res = await sent; if (!res.ok()) throw Error(`the save was refused (${res.status()}): ${(await res.text()).slice(0, 200)}`);
    await saved.catch(async () => { throw Error("stored, but the page never said Saved: " + await says(p)); });
    await p.waitForTimeout(400); if (!loads) await p.reload(); p.busy.clear(); await p.locator("[data-outline-current-section]").first().waitFor({ state: "attached" }); await quiet(p); await style(p, one.q);
  } finally { p.off("load", heard); } }
export async function history(p: Ed, what: "undo" | "redo") {
  await mark(p); await historyButton(p, what); await quiet(p); await expandStyle(p); return true;
}
export async function reset(p: Ed, pair: Pair) {
  await mark(p);
  const shown = await visibleSize(p, pair, true);
  if (shown.picked.length) throw Error("Reset left a pick: " + N(shown.picked));
  if (!shown.hint.trim() && !/^Theme: .+/.test(shown.unit)) throw Error("Reset shows no inherited value for " + pair.name);
  await quiet(p);
  return shown;
}
/** Another setting of the same part: its weight, which moves neither a height nor a size. */
export async function other(p: Ed): Promise<string> {
  await expandStyle(p); await mark(p);
  const did = await js<string>(p, `(()=>{const panel=document.querySelector(${N(panel)}),seen=e=>e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})&&e.getBoundingClientRect().width>1;
    for(const r of panel.querySelectorAll('[data-insp-control$="weight"],[data-look-preset$="weight"],[data-look-key="text.weight"]')){if(!seen(r))continue;
      const b=[...r.querySelectorAll("button[aria-pressed=false]")].find(e=>seen(e)&&!/reset|different|desktop|custom/i.test(e.getAttribute("aria-label")||e.textContent));if(b){b.click();return "weight "+b.textContent.trim()}
      const s=[...r.querySelectorAll("select")].find(seen);if(s){const o=[...s.options].find(o=>!o.selected&&o.value&&!o.disabled&&!o.hidden);s.value=o.value;s.dispatchEvent(new Event("input",{bubbles:true}));s.dispatchEvent(new Event("change",{bubbles:true}));return "weight "+o.text}}return ""})()`);
  if (!did) throw Error("no weight to change on this part"); await quiet(p); return did;
}
export { answers, API, N, quiet, picsDir, js, type Ed, type Tab, type World };
export const patchOf = (one: One) => (method: string, path: string) => method === "PATCH" && path === API + "/sections/" + one.id;
export async function pressSave(p: Ed, twice = false) {
  const b = p.locator("#lg-section-save"), all = p.locator("[data-insp-save-all]");
  await (twice ? b.dblclick() : b.click()); await all.waitFor({ timeout: 2500 }).then(() => twice ? all.dblclick() : all.click(), () => {});
}
export const says = (p: Ed) => js<string>(p, `[...document.querySelectorAll('[role=status],[role=alert],[role=dialog],[role=alertdialog],dialog[open],#lg-section-error,[data-insp-save-status]')].filter(e=>e.checkVisibility()&&e.getBoundingClientRect().width>1).map(e=>e.innerText.replace(/\\s+/g," ").trim()).filter(Boolean).join(" / ").slice(0,300)`);

/* ---------- three at a time, and one line for each row and width ---------- */

let busy = 0; const line: (() => void)[] = [];
export async function turn<T>(job: () => Promise<T>) { if (busy >= 3) await new Promise<void>(go => line.push(go)); else busy++; try { return await job(); } finally { const next = line.shift(); if (next) next(); else busy--; } }
export function record(id: string, widths: readonly number[], result: string, why: string) {
  const dir = picsDir(); if (dir) appendFileSync(dir + "/ROWS.csv", widths.map(x => [id, x, result, `"${why.replaceAll('"', "'").replace(/\s+/g, " ").slice(0, 600)}"`].join(",") + "\n").join("")); }
export async function row(id: string, body: (red: (why: string) => void, note: (s: string) => void) => Promise<void>, widths: readonly number[] = WIDTHS) {
  const red: string[] = [], notes: string[] = [];
  try { await body(x => { if (x) red.push(x); }, x => { if (x) notes.push(x); }); }
  catch (e) { red.push("stopped: " + String(e).slice(0, 300)); }
  record(id, widths, red.length ? "RED" : "RIGHT", [...red, ...notes].join("; "));
  if (red.length) throw Error(id + " " + red.join("; "));
}
