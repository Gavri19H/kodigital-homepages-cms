// Throw-away measurement, never merged: each part of the picker, canvas against page at 390. It prints, it judges nothing.
import sharp from "sharp";
import { afterAll, beforeAll, it } from "vitest";
import "../src/admin/router";
import { ADD_PART_TYPES } from "../src/admin/leadgen/studio/add-part";
import { next, startBoth, text, type Both, type Obj } from "./helpers/dyn-look-editor-page";
import { plainPart } from "./helpers/dyn-look-p05-asold";
import { MAP_ROWS } from "../src/public/leadgen/look/map/index";
import { call } from "./helpers/x06-a2-sqlite";
import { SEC } from "./helpers/dyn-look-s6-apply";

const own: Record<string, Obj> = {
  "part-highlight": { label: "kg", tiles_under_number: [{ label: "Age", value: "42" }] }, "part-legal": { html: "<p>Some terms</p>" },
  "part-table": { columns: ["One", "Two"], rows: [["a", "b"], ["c", "d"]] }, "part-trust": { items: [{ text: "Checked" }, { text: "Safe" }] },
};
let both: Both;
beforeAll(async () => { both = await startBoth({ cars: true });
  const quote = both.db.prepare("SELECT public_id FROM leadgen_quotes WHERE id = 61").get() as Obj;
  const res = await call(both.db, "PUT", `/api/admin/leadgen/dyn/l1/variables?quote_id=${quote.public_id}`, { v: 1, calcs: [], samples: {}, timers: [{ id: "t1", label: "Offer lasts", start: SEC.a, seconds: 3000 }] });
  console.log("CANVASTIMER", res.status, JSON.stringify(res.json).slice(0, 200)); }, 120_000);
afterAll(async () => { await both?.stop(); });

const read = (id: string) => {
  const w = globalThis as any, d = w.document;
  let root = d.querySelector(`[data-question-id="${id}"],[data-lg-dyn-id="${id}"]`);
  const first = d.querySelector('[data-question-id="q_first"],[data-lg-dyn-id="q_first"]');
  if (!first) return null;
  if (!root) return { none: true, words: "", box: [0, 0], sheets: 0, list: [] as any[] };
  const o = root.getBoundingClientRect(), list: any[] = [];
  for (const e of [root, ...root.querySelectorAll("*")]) {
    const r = e.getBoundingClientRect(), s = w.getComputedStyle(e);
    if (!r.width || !r.height || s.visibility === "hidden" || s.opacity === "0" || e.closest("svg") && e.tagName !== "svg") continue;
    list.push({ tag: e.tagName.toLowerCase() + "." + String(e.getAttribute("class") ?? "").split(" ")[0], at: [r.left - o.left, r.top - o.top].map(Math.round).join(), size: [r.width, r.height].map(Math.round).join("x"),
      colour: s.color, background: s.backgroundColor, border: s.borderTopWidth + " " + s.borderTopStyle, radius: s.borderTopLeftRadius, display: s.display });
  }
  return { none: false, words: root.innerText.replace(/\s+/g, " ").slice(0, 160), box: [Math.round(o.width), Math.round(o.height)], sheets: d.querySelectorAll("style").length, list };
};

const W = [390, 1280] as const, PICTURE = "pictures/a.jpg", TIMER = "t1";
const kids = [text("q_k1", "First words"), text("q_k2", "Second words"), text("q_k3", "Third words")];
const HOLDS = ["columns", "grid", "slides", "scratch", "foldout", "card", "group", "sticky"].map(n => "part-" + n);
type Choice = { control: string; option: string; path: string; stored: unknown };
const CHOICES: Record<string, Choice[]> = {};
for (const r of MAP_ROWS as readonly any[]) {
  if (!r.binding?.valueMap || r.binding.owner !== "part" || !Object.hasOwn(ADD_PART_TYPES, r.entry) || ["part-plan-cards", "part-checkout", "part-addon-offer"].includes(r.entry)) continue;
  if (!/\/style\/([a-z-]*-)?(look|layout|shape|style|show-as|arrange)$/.test(r.control)) continue;
  for (const v of r.binding.valueMap) (CHOICES[r.entry] ??= []).push({ control: r.control, option: v.option, path: v.path ?? r.binding.path, stored: v.stored });
}
const put = (o: Obj, path: string, value: unknown) => { const k = path.split("."), last = k.pop()!; k.reduce((a: Obj, x) => a[x] ??= {}, o)[last] = value; };
function example(entry: string): Obj {
  const part = structuredClone(plainPart(entry, { props: own[entry] ?? {} })) as Obj;
  part.question_id = "q_m"; part.props ??= {};
  if (HOLDS.includes(entry)) part.children = structuredClone(kids);
  if (["part-picture", "part-beforeafter"].includes(entry)) Object.assign(part.props, { source: "media", logoMediaId: PICTURE, alt: "A picture" });
  if (entry === "part-beforeafter") put(part, "props.dyn.compare.right", "pictures/b.jpg");
  if (entry === "part-table") Object.assign(part.props, { columns: ["One", "Two"], rows: [[{ text: "a" }, { text: "b" }], [{ text: "c" }, { text: "d" }]] });
  if (entry === "part-number") Object.assign(part.props, { label: "Your number" });
  if (entry === "part-timer") part.props.timer_id = TIMER;
  return part;
}
const cases = Object.keys(ADD_PART_TYPES).filter(e => !["part-plan-cards", "part-checkout", "part-addon-offer"].includes(e))
  .flatMap(entry => [undefined, ...(CHOICES[entry] ?? [])].map(c => [entry, c ? `${c.control.split("/").pop()} ${c.option}` : "as added", c] as const));
const group = (entry: string) => Object.keys(ADD_PART_TYPES).indexOf(entry) % 6;
for (let g = 0; g < 6; g++) it.each(cases.filter(c => group(c[0]) === g))(`walk${g} %s: %s`, async (entry, choice, c) => {
  let parts: Obj[] = [], why = "";
  try {
    const part = example(entry);
    if (c) put(part, c.path, c.stored);
    parts = [text("q_first", "Words before"), part, next()];
    await both.show(parts);
  } catch (e) { why = String(e).slice(0, 220); }
  for (const width of W) {
    const out: Obj = { part: entry, choice, width };
    try {
      if (why) throw new Error(why);
      const page = await both.measure("page", width, read, "q_m"), canvas = await both.measure("canvas", width, read, "q_m");
      const diff: string[] = [], left = [...canvas.list];
      if (page.words !== canvas.words) diff.push(`words: page "${page.words.slice(0, 60)}" canvas "${canvas.words.slice(0, 60)}"`);
      for (const p of page.list) {
        const i = left.findIndex(x => x.tag === p.tag);
        if (i < 0) { diff.push(`${p.tag}: not on canvas`); continue; }
        const x = left.splice(i, 1)[0];
        for (const k of Object.keys(p)) if (!(k === "radius" && x[k] === "4px" && p[k] === "0px") && p[k] !== x[k]) diff.push(`${p.tag} ${k}: page ${p[k]} canvas ${x[k]}`);
      }
      for (const x of left) if (!/studio-|lg-get-app-hint/.test(x.tag)) diff.push(`${x.tag}: only on canvas`);
      Object.assign(out, { box: [page.box, canvas.box], result: !page.list.length ? "EMPTY" : diff.length ? "different" : "same", count: diff.length, diff: diff.slice(0, 4) });
    } catch (e) { out.result = "NOT MEASURED"; out.why = String(e).slice(0, 220); }
    console.log("CANVASWALK " + JSON.stringify(out));
  }
}, 150_000);

const SHOTS: [string, RegExp][] = [["part-in-page-progress", /^(as added|look Dots)$/], ["part-story", /^(as added|look Card)$/], ["part-contact", /^(as added|look Labels above)$/],
  ["part-reviews", /^layout Carousel$/], ["part-name", /^layout /], ["part-slider", /^look Ruler$/], ["part-number", /^look Stepper/], ["part-cycle", /^as added$/], ["part-beforeafter", /^as added$/],
  ["part-foldout", /^as added$/], ["part-slides", /^as added$/], ["part-scratch", /^as added$/]];
it.each(cases.filter(c => SHOTS.some(([e, r]) => e === c[0] && r.test(c[1]))))("shots %s: %s", async (entry, choice, c) => {
  const part = example(entry), name = (entry.slice(5) + "-" + choice).toLowerCase().replace(/[^a-z0-9]+/g, "-");
  if (c) put(part, c.path, c.stored);
  try {
    await both.show([text("q_first", "Words before"), part, next()]);
    const wheres = /foldout|slides|scratch/.test(entry) ? ["page", "preview"] as const : ["page", "canvas"] as const, pics: Buffer[] = [];
    for (const where of wheres) {
      const seen = await both.measure(where, 390, read, "q_m");
      await both.editor.waitForTimeout(3000);
      const host = where === "page" ? both.page : both.editor;
      let shot: Buffer | undefined;
      for (const f of host.frames()) {
        const el = f.locator('[data-question-id="q_m"],[data-lg-dyn-id="q_m"]').first();
        if (await el.count() && await el.isVisible()) { shot = await el.screenshot({ timeout: 8000 }).catch(() => undefined); if (shot) break; }
      }
      console.log("SHOTINFO", name, where, JSON.stringify([seen.words, seen.box]));
      pics.push(shot ? await sharp(shot).resize({ width: 350, height: 600, fit: "inside" }).flatten({ background: "#fff" }).png().toBuffer() : await sharp({ create: { width: 350, height: 40, channels: 3, background: "#f0f" } }).png().toBuffer());
    }
    const both2 = await sharp({ create: { width: 720, height: 600, channels: 3, background: "#888" } }).composite([{ input: pics[0]!, left: 0, top: 0 }, { input: pics[1]!, left: 370, top: 0 }]).jpeg({ quality: 55 }).toBuffer();
    console.log("SHOT " + name + " " + both2.toString("base64"));
  } catch (e) { console.log("SHOTFAIL", name, String(e).slice(0, 300)); }
}, 150_000);
