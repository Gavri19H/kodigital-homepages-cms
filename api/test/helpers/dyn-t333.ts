// The setting "Icon colour" on every part that has it: from the panel to the visitor's page.
import { API } from "./t39-stage";
import { resetVehicleStoreMemo } from "../../src/leadgen/vehicles/store";
import { editor, type Frame, type Page } from "./t41-stage";
import { phone, world, type Obj } from "./dyn-t226-page";
import { answers, settle } from "./dyn-t247-pieces";
import { chooseElement, openParents } from "./part-style";
import { carrier, Row, setup, type Setting } from "./dyn-t309-table";

export const PARTS17 = ["address","amount","date","email","free-text","name","number","phone","zip","dropdown","car","choice",
  "multi-select","picture-answers","iconlist","trust","answer-toast"];
export const boxes = ["address","amount","date","email","free-text","name","number","phone","zip"];
const flat = ["answer-toast","iconlist","trust"];
export const say = (s: string) => { process.stdout.write(s + "\n"); };

const isColour = (k: string, at: string) => /^(iconColor|icon_colou?r)$/.test(k) || /list_icon\.text\.colour$|icon_list\.colour$|answer_picture\.text\.colour$/.test(at);
/** Every stored icon colour of one part: where it lies and what it is. */
export function colours(o: any, at = ""): Record<string,string> {
  const out: Record<string,string> = {};
  if (o && typeof o === "object") for (const [k,v] of Object.entries(o)) {
    const here = at ? at + "." + k : k;
    if (isColour(k, here)) out[here] = String(v);
    else Object.assign(out, colours(v, here));
  }
  return out;
}
export function strip(o: any, at = "") {
  if (o && typeof o === "object") for (const [k,v] of Object.entries(o)) {
    if (isColour(k, at + "." + k)) delete o[k]; else strip(v, at + "." + k);
  }
}
export const node = (body: Obj) => body.content_json.components[1] as Obj;
/** The part as a visitor meets it with icons, and without any colour for them. */
export function prepare(part: string, body: Obj) {
  const c = node(body); strip(c);
  c.props ??= {};
  if (part === "name") { c.props.firstIcon = "user"; c.props.lastIcon = "user"; }
  else if (boxes.includes(part)) c.props.icon = "user";
  // Icons on the answers: Choice as icon cards, Multi-select and Picture cards by 'Answer pictures' > Icon (a picture card keeps
  // the picture the server asks for, the icon is drawn in its place), Car as buttons with the small car.
  if (["choice","car"].includes(part)) for (const k of ["answer_style","choice_look","field_appearance"]) delete c.props.dyn?.[k];
  if (part === "car") { c.type = "ButtonAnswerGroup"; Object.assign(c.props, { choice_source: "vehicle", vehicle_asks: "make", vehicle_featured_makes: [448,474] }); }
  if (part === "choice") { c.type = "IconCardAnswerGrid"; for (const x of c.choices) { x.icon = "star"; delete x.imageMediaId; } }
  if (["multi-select","picture-answers"].includes(part))
    (c.props.dyn ??= {}).answer_media = { place: "left", size: "m", items: Object.fromEntries(c.choices.map((x: Obj) => [x.value, { kind: "icon", icon: "star" }])) };
  if (part === "iconlist") for (const x of c.props.dyn.icon_list.items) delete x.icon;
}
const CARS: Obj = { "vehicles/live.json": { snapshot: "2026-10-05" }, "vehicles/2026-10-05/makes.json": { snapshot: "2026-10-05", makes: [
  { make_id: 474, name: "Honda", slug: "honda" }, { make_id: 448, name: "Toyota", slug: "toyota" }] } };
/** The list of makes the answers of Car come from; the stage has none. */
export function cars(w: { s: any }) {
  resetVehicleStoreMemo(); const media = w.s.env.MEDIA, get = media.get;
  media.get = async (key: string) => { const text = CARS[key] && JSON.stringify(CARS[key]); return text ? { httpEtag: '"made-up"', body: text, text: async () => text } : get.call(media, key); };
}
export class IconRow extends Row {
  override get controlId() { return `part-${this.part}/style/${flat.includes(this.part) ? "" : "more-style/"}icon-colour`; }
  // On Choice the old row is hidden: the colour stands in Style, 'Different here' = Answer picture.
  get entryBox() { return this.p.locator(`[data-insp-entry="part-${this.part}"]`).filter({ visible: true }).first(); }
  override get control() { return this.part === "choice" ? this.entryBox.locator('[data-look-key="text.colour"]').filter({ visible: true }) : super.control; }
  override async open() {
    const choice = this.part === "choice";
    if (choice) this.setting.keepToastPosition = true; // the shared opener ends at the Style tab
    await super.open(); if (!choice) return;
    await chooseElement(this.entryBox, "answer_picture"); await settle(this.p);
    const row = this.entryBox.locator('[data-look-key="text.colour"]').first();
    await row.waitFor({ state: "attached" }); await openParents(row); await settle(this.p);
  }
  arrow = false; // Car as a list draws an arrow instead of the small car
  frame = async () => (await (await this.p.locator(phone).elementHandle())!.contentFrame())!;
}
export const setting = (more: Partial<Setting> = {}): Setting =>
  ({ task: "T333.1", name: "Icon colour", slug: "icon-colour", parts: PARTS17, prepare, run: async () => {}, ...more });
export async function withIcon(part: string, test: (r: IconRow) => Promise<void>, more: Partial<Setting> = {}) {
  const w = await world([carrier(part)]);
  if (part === "car") cars(w);
  let r: IconRow | undefined;
  try {
    r = new IconRow(w, part, setting(more), await setup(w, part), await editor(w.s, 1280));
    await test(r);
  } finally {
    for (const v of r?.visitors.values() ?? []) await v.context().close().catch(() => {});
    await w.close();
  }
}

export const THEME = { accent: "rgb(194, 87, 26)", error: "rgb(179, 38, 30)", success: "rgb(46, 125, 79)" };
export const OWN = { own: "own_2244aa", drawn: "rgb(34, 68, 170)" };
export type Seen = string[];
const READ = (q: string, part: string) => `(()=>{
  const q=${JSON.stringify(q)},part=${JSON.stringify(part)},first=document.querySelector('[data-question-id="'+q+'"],[data-lg-dyn-id="'+q+'"]');
  if(!first&&part!=="answer-toast")return ["no part"];
  let top=first;const other=n=>[...n.querySelectorAll("[data-question-id]")].some(e=>e.getAttribute("data-question-id")!==q&&!first.contains(e));
  while(top?.parentElement&&top.parentElement!==document.body&&!other(top.parentElement))top=top.parentElement;
  const all=(s,at=top)=>[...at.querySelectorAll(s)].filter(e=>e.checkVisibility()),css=e=>getComputedStyle(e),clear="rgba(0, 0, 0, 0)";
  const ink=e=>{const c=css(e);if(!/^(svg|path|circle|rect|line|g)$/i.test(e.tagName))return c.color;
    const inner=[...e.querySelectorAll("*"),e].map(css);const s=inner.find(c=>c.stroke!=="none"),f=inner.find(c=>c.fill!=="none"&&c.fill!==clear);return s?.stroke??f?.fill??c.color};
  let hit=[];
  if(part==="amount")hit=[...all(".lg-currency-prefix").map(ink),...all(".lg-field-icon svg").map(ink)];
  else if(${JSON.stringify(boxes)}.includes(part))hit=all(".lg-field-icon svg").map(ink);
  else if(part==="dropdown")hit=[first,...all("select")].filter(e=>e.matches("select")).slice(0,1).map(e=>{
    // The arrow is a background picture: every colour in it, in the picture's own code or in a gradient.
    const bg=decodeURIComponent(css(e).backgroundImage.replace(/%(?![0-9a-f]{2})/gi,"%25")),i=document.createElement("i");document.body.append(i);
    const found=[...new Set((bg.match(/#[0-9a-f]{3,8}\\b|rgba?\\([^)]*\\)/gi)||[]).map(c=>{i.style.color="";i.style.color=c;return css(i).color}).filter(c=>c!==clear))];
    i.remove();return found.length?found.join(" + "):"no colour in "+bg.slice(0,200)});
  // The small car: a mask before the words of an answer, filled with the colour.
  else if(part==="car")hit=all("button",first).map(e=>getComputedStyle(e,"::before")).filter(c=>c.content!=="none"&&c.maskImage!=="none"&&parseFloat(c.width)>0).map(c=>c.backgroundColor);
  else if(part==="trust")hit=all(".lg-trustbar-icon").map(ink);
  // The tick: a round span in the canvas, the ::before of the message on the visitor's page.
  else if(part==="answer-toast"){const t=[...document.querySelectorAll("[data-l2-toast],[data-r6-toast-preview],[data-r6-toast]")].flatMap(e=>[e,...e.querySelectorAll("*")]).filter(e=>e.checkVisibility());
    hit=[...t.filter(e=>e.tagName==="SPAN").map(css),...t.map(e=>getComputedStyle(e,"::before")).filter(c=>c.content!=="none"&&c.content!=="normal")].map(c=>c.backgroundColor).filter(c=>c!==clear).slice(0,1)}
  else{hit=all("svg",first).filter(e=>!e.parentElement.closest("svg")).map(ink);if(!hit.length)hit=all("[class*=icon]",first).filter(e=>!e.querySelector("[class*=icon]")).map(ink)}
  return [...new Set(hit)];
})()`;
/** The colours of the drawn thing itself; [] = nothing of it is drawn. */
export const read = (at: Page | Frame, r: IconRow) => at.evaluate(READ(r.f.q, r.arrow ? "dropdown" : r.part)) as Promise<Seen>;
export async function drawn(r: IconRow, widths = [390,1280], canvases = widths): Promise<Record<string,Seen>> {
  const out: Record<string,Seen> = {}, was = r.measure;
  (r as any).measure = async (at: Page | Frame, where: string) => { out[where] = await read(at, r); return {}; };
  try {
    for (const w of widths) await r.visit(w);
    const back = r.p.viewportSize()!;
    for (const w of canvases) await r.canvas(w);
    if (r.size !== back.width) { await r.p.setViewportSize(back); await settle(r.p); }
  } finally { r.measure = was; }
  return out;
}
export const plain = (v: string) => { const m = /^(?:own_|#)([0-9a-f]{6})$/i.exec(v); return m ? "own_" + m[1]!.toLowerCase() : v; };
export async function picked(r: IconRow): Promise<string> {
  const list = await r.control.locator("select").first().inputValue(), v = list === "off-theme" ? "" : list;
  // The look's row keeps a colour of one's own in its hex box; the list then stands on "Off theme" or on nothing.
  const hex = r.part === "choice" ? await r.control.locator("[data-insp-hex]").first().inputValue() : "";
  if (!v && /^#[0-9a-f]{6}$/i.test(hex)) return plain(hex);
  if (!v || /^Theme/.test(v)) return "theme";
  return /^(own_|#)[0-9a-f]{6}$/i.test(v) || /^[a-z_]+$/.test(v) && v !== "custom" && v !== "own" ? plain(v) : plain(await r.control.locator('input[type="color"]').inputValue());
}
export async function pick(r: IconRow, colour: string) {
  if (/^own_/.test(colour)) await r.control.locator('input[type="color"]').fill("#" + colour.slice(4));
  else await r.control.locator("select").first().selectOption(colour === "theme" ? { label: "Theme" } : colour);
  await settle(r.p);
}
export const stored = async (r: IconRow) => colours(node(await r.f.read()));
/** Puts a colour where an older Save left it; a kind the server refuses today goes straight into the store. */
export async function put(r: IconRow, places: Record<string,string>) {
  const body = structuredClone(r.body), c = node(body);
  for (const [path,value] of Object.entries(places)) {
    const at = /^look\..+\.text\.colour$/.test(path) ? ["look",path.split(".")[1]!,"text.colour"] : path.split(".");
    let o: any = c; for (const k of at.slice(0,-1)) o = o[k] ??= {}; o[at.at(-1)!] = value;
  }
  // A Save of today may move an older place: then the record is written as it stood.
  const lies = async () => Object.keys(await stored(r)).sort().join() === Object.keys(places).sort().join();
  if (!await r.seed(body).then(lies, () => false)) { r.w.s.db.prepare("UPDATE leadgen_sections SET content_json=? WHERE public_id=?").run(JSON.stringify(body.content_json), r.f.id); }
}
export const OLDER = "design_overrides.iconColor";
