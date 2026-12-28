// T337.1: every size of the parts' panel, on the page itself. The world, the way to a part and to the visitor are T309's;
// here: the address of each control, what is measured, and the steps. A case never needs another one.
import { appendFileSync } from "node:fs";
import { editor, type Page, type Frame } from "./t41-stage";
import { world, type World, type Obj } from "./dyn-t226-page";
import { settle } from "./dyn-t247-pieces";
import { Row, setup, type Setting, type View } from "./dyn-t309-table";

export const N = JSON.stringify;
export interface Case {
  n: string; part: string; label: string; slug: string; path: string; words?: string[];
  /** switches that must be on first (decision 7) */
  first?: (c: Obj) => void;
}
export const at = (o: any, path: string) => path.split(".").reduce((x, k) => x?.[k], o);
export const put = (o: any, path: string, v: unknown) => {
  const keys = path.split("."), last = keys.pop()!;
  const home = keys.reduce((x, k) => x[k] ??= {}, o);
  if (v === undefined) delete home[last]; else home[last] = v;
};
const SML = ["Small", "Medium", "Large"];
// World() takes the look and the units off the Number: they come back here.
const units = (c: Obj) => { const d = (c.props ??= {}).dyn ??= {};
  d.units = { pair: "custom", start: "a", custom: { a: "m", b: "cm", factor: 100 }, switch_look: "text_links" };
  d.live_value = true; };
const circles = (c: Obj) => put(c, "props.dyn.choice_look.look", "list_circles");
export const CASES: Case[] = [
  { n: "1", part: "addon-offer", label: "Skip size", slug: "skip-size", path: "props.addon_look.skip_size_px" },
  { n: "2", part: "choice", label: "Answer text size", slug: "answer-text-size", path: "props.choice_text.size", words: SML },
  { n: "4", part: "choice", label: "Circle size", slug: "circle-size", path: "props.dyn.choice_look.circle_size", first: circles },
  { n: "5", part: "cycle", label: "Size", slug: "size", path: "props.cycle.size", words: SML },
  { n: "6", part: "dropdown", label: "Box text size", slug: "box-text-size", path: "props.dyn.field_appearance.text_size" },
  { n: "7", part: "in-page-progress", label: "Size", slug: "size", path: "props.size", words: ["Small", "Medium"] },
  { n: "8", part: "multi-select", label: "Circle size", slug: "circle-size", path: "props.dyn.choice_look.circle_size", first: circles },
  { n: "9", part: "number", label: "Live value size", slug: "live-value-size", path: "props.dyn.field_appearance.live_value_size", first: units },
  { n: "10", part: "number", label: "Switch text size", slug: "switch-text-size", path: "props.dyn.field_appearance.switch_size", first: units },
  { n: "11", part: "number", label: "Unit label size", slug: "unit-label-size", path: "props.dyn.field_appearance.unit_size", first: units },
  { n: "12", part: "picture-answers", label: "Tile size", slug: "tile-size", path: "props.dyn.answer_media.tile_size", words: [...SML, "Fill the row"] },
  { n: "13", part: "plan-cards", label: "Size", slug: "size", path: "props.plan_cards_look.size", words: ["Compact", "Regular", "Large"] },
  { n: "14", part: "rating", label: "Size", slug: "size", path: "props.size", words: SML },
  { n: "15", part: "ring-loader", label: "Number size", slug: "number-size", path: "props.dyn.chart.number_size", words: ["Medium", "Large", "Extra large"],
    first: c => put(c, "props.dyn.chart.number_px", undefined) },
  { n: "16", part: "ring-loader", label: "Size", slug: "size", path: "props.ring.size", words: SML },
  { n: "17", part: "scratch", label: "Size", slug: "size", path: "props.dyn.scratch.size", words: ["Small", "Medium", "Full width"] },
  { n: "18", part: "slider", label: "Number size", slug: "number-size", path: "props.dyn.field_appearance.number_size" },
  { n: "19", part: "yes-no", label: "Yes button Size", slug: "yes-button/size", path: "props.yesStyle.size" },
  { n: "20", part: "yes-no", label: "No button Size", slug: "no-button/size", path: "props.noStyle.size" },
];

export interface Panel { kind: "list" | "bar" | "number" | "none"; names: string[]; picked: string; reset: number; html?: string }
export const readPanel = (r: SizeRow, html = false): Promise<Panel> => r.control.first().evaluate((e: any, html) => {
  const w = globalThis as any, seen = (x: any) => x.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
  const clean = (x: any) => (x.innerText || x.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim();
  const all = (s: string) => [...e.querySelectorAll(s)].filter(seen);
  const buttons = all("button,[role=radio]"), reset = buttons.filter(b => /^(reset|↺)/i.test(clean(b))).length;
  const list = all("select")[0], box = all("input:not([type=radio]):not([type=checkbox])")[0];
  const out = { names: [] as string[], picked: "", reset, ...(html ? { html: e.outerHTML.replace(/\s+/g, " ").slice(0, 900) } : {}) };
  if (list) return { ...out, kind: "list", names: [...list.options].map((o: any) => o.text.trim()), picked: list.selectedOptions[0]?.text.trim() ?? "" };
  if (box) return { ...out, kind: "number", picked: box.value };
  const bar = buttons.filter(b => !/^(reset|↺)/i.test(clean(b)));
  const on = bar.filter(b => b.matches("[aria-pressed=true],[aria-checked=true],[aria-selected=true]") || w.getComputedStyle(b).backgroundColor === "rgb(27, 58, 92)");
  return { ...out, kind: bar.length ? "bar" : "none", names: bar.map(clean), picked: on.map(clean).join("+") };
}, html).catch(e => ({ kind: "none", names: [], picked: "no control: " + String(e).slice(0, 160), reset: 0 })) as Promise<Panel>;

/** Every drawn thing of the part: name, own words, font size, box. For the finders. */
export const DUMP = (sel: string) => `(()=>{const root=[...document.querySelectorAll(${N(sel)})].find(e=>e.checkVisibility()&&e.getBoundingClientRect().height);
  if(!root)return ["no part; "+document.body.innerText.slice(0,200)];
  return [root,...root.querySelectorAll("*")].filter(e=>e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})&&e.getBoundingClientRect().width).slice(0,120).map(e=>{
    const r=e.getBoundingClientRect(),own=[...e.childNodes].filter(n=>n.nodeType===3).map(n=>n.data.trim()).join("").slice(0,18);
    const mark=[...e.attributes].filter(a=>/^data-/.test(a.name)&&!/question-id|dyn-id/.test(a.name)).map(a=>a.name).slice(0,3).join(",");
    return e.tagName.toLowerCase()+"."+String(e.getAttribute("class")??"").split(" ").slice(0,2).join(".")+(mark?"["+mark+"]":"")+(own?" '"+own+"'":"")+" f"+getComputedStyle(e).fontSize.replace("px","")+" "+Math.round(r.width*10)/10+"x"+Math.round(r.height*10)/10})})()`;

export class SizeRow extends Row {
  constructor(w: World, readonly c: Case, f: Awaited<ReturnType<typeof setup>>, p: any, prepare: (c: Obj) => void) {
    super(w, c.part, { task: "T337.1", name: c.label, slug: c.slug, parts: [c.part], run: async () => {},
      prepare: (_: string, body: Obj) => prepare(body.content_json.components[1]) } as Setting, f, p);
  }
  override get controlId() { return `part-${this.part}/style/${this.c.slug}`; }
  look: (page: Page | Frame, where: string) => Promise<unknown> = async page => page.evaluate(DUMP(`[data-question-id="${this.f.q}"]`));
  override async measure(page: Page | Frame, where: string): Promise<View> { return { seen: await this.look(page, where) } as unknown as View; }
  seen = async (where: "canvas" | "visitor", width: number) => ((await this[where === "canvas" ? "canvas" : "visit"](width)) as any).seen;
  async pick(v: string) {
    const now = await readPanel(this);
    if (now.kind === "list") await this.control.first().locator("select").filter({ visible: true }).first().selectOption({ label: v });
    else if (now.kind === "number") {
      const box = this.control.first().locator("input").filter({ visible: true }).first();
      await box.fill(v); await box.press("Tab");
    } else await this.press(v);
    await settle(this.p); await this.p.waitForTimeout(250);
  }
  stored = async () => (await this.f.read()).content_json.components[1] as Obj;
}
export const say = (...x: string[]) => process.stdout.write("T337 | " + x.join(" | ") + "\n");

/** The first look: control, choices, and what of the part changes size when the farthest choice is picked. */
export async function finders(out: string) {
  const w = await world([...new Set(CASES.map(c => "part-" + c.part))]);
  const log = (x: string) => appendFileSync(out, x + "\n");
  const parts = [...new Set(CASES.map(c => c.part))];
  const one = async () => {
    for (let part; (part = parts.shift());) {
      const f = await setup(w, part);
      for (const c of CASES.filter(x => x.part === part)) {
        const p = await editor(w.s, 1280), t = Date.now();
        const r = new SizeRow(w, c, f, p, x => { c.first?.(x); put(x, c.path, undefined); });
        try {
          await r.start();
          const panel = await readPanel(r, true);
          log(`\n## ${c.n} ${part} ${c.label}\npanel ${N(panel)}`);
          const [v3, v12] = await Promise.all([r.seen("visitor", 390), r.seen("visitor", 1280)]) as string[][];
          const c3 = await r.seen("canvas", 390) as string[], at390 = await readPanel(r), c12 = await r.seen("canvas", 1280) as string[];
          log("at 390 " + N(at390) + "\nVISITOR 390\n" + v3!.join("\n"));
          for (const [k, x] of [["visitor 1280", v12], ["canvas 390", c3], ["canvas 1280", c12]] as const)
            log("only " + k + ": " + x!.filter(l => !v3!.includes(l)).join(" ; ").slice(0, 1800));
          const far = panel.kind === "number" ? "40" : panel.names.filter(n => n !== panel.picked && !/custom|not set/i.test(n)).at(-1)!;
          await r.pick(far);
          const now = await readPanel(r), c2 = await r.seen("canvas", 390) as string[];
          await r.save();
          const v2 = await r.seen("visitor", 390) as string[];
          log(`PICKED ${far}: panel ${N(now)} stored ${N(at(await r.stored(), c.path))}`);
          log("canvas 390 changed: " + c2.filter(l => !c3.includes(l)).join(" ; ").slice(0, 1800));
          log("visitor 390 changed: " + v2.filter(l => !v3!.includes(l)).join(" ; ").slice(0, 1800));
          say("T337.1-" + c.n, part, "finder", "", panel.kind + " " + panel.names.join("/"), "now " + panel.picked, far + " changes " + v2.filter(l => !v3!.includes(l)).length + " things", "stored " + N(at(await r.stored(), c.path)), (Date.now() - t) + " ms");
        } catch (e) { log("FAILED " + String(e).slice(0, 700)); say("T337.1-" + c.n, part, "finder", "WRONG: " + String(e).replace(/\s+/g, " ").slice(0, 300)); }
        finally { await Promise.all([p, ...r.visitors.values()].map(x => x.context().close())); }
      }
    }
  };
  try { await Promise.all([one(), one()]); } finally { await w.close(); }
}
