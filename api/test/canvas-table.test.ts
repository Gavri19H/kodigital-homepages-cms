// Throw-away measurement, never merged: each part of the picker, canvas against page at 390. It prints, it judges nothing.
import { afterAll, beforeAll, it } from "vitest";
import { ADD_PART_TYPES } from "../src/admin/leadgen/studio/add-part";
import { next, startBoth, text, type Both, type Obj } from "./helpers/dyn-look-editor-page";
import { plainPart } from "./helpers/dyn-look-p05-asold";
import { SEC } from "./helpers/dyn-look-s6-apply";

const own: Record<string, Obj> = {
  "part-highlight": { label: "kg", tiles_under_number: [{ label: "Age", value: "42" }] }, "part-legal": { html: "<p>Some terms</p>" },
  "part-table": { columns: ["One", "Two"], rows: [["a", "b"], ["c", "d"]] }, "part-trust": { items: [{ text: "Checked" }, { text: "Safe" }] },
};
const ROLES = "big_number chart_label list_icon answer_card answer_list answer_text input field_label button headline sub_line body_text legal_text review_card review_text rating_mark progress_track progress_label info_card unit_switch slider picture divider group_box compare_label slide_control chip slot".split(" ");
const SETS: Obj[] = [{ "box.fill.colour": "#E3FAEF" }, { "box.pad.top": 30 }, { "text.size": 23 }, { "text.colour": "#123456" }, { "place.above": 20 }];
let both: Both;
beforeAll(async () => { both = await startBoth({ cars: true }); }, 120_000);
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

it.each(Object.keys(ADD_PART_TYPES))("%s", async entry => {
  const out: Obj = { part: entry };
  try {
    const id = "q_m", make = (look?: Obj): Obj[] => [text("q_first", "Words before"), { ...plainPart(entry, { props: own[entry] ?? {} }), question_id: id, ...(look && { look }) }, next()];
    await both.show(make());
    let look: Obj = {};
    for (const role of ROLES) for (const set of SETS) {
      if (Object.keys(look).length >= 3 && !look[role]) break;
      const more = { ...look, [role]: { ...look[role], ...set } };
      try { await both.show(make(more)); look = more; } catch { /* not a setting of this part */ }
    }
    await both.show(make(look));
    const row = both.db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id = ?").get(SEC.a) as { content_json: string };
    out.look = JSON.parse(row.content_json).components[1].look;
    const page = await both.measure("page", 390, read, id), canvas = await both.measure("canvas", 390, read, id);
    const diff: string[] = [];
    if (page.words !== canvas.words) diff.push(`words: page "${page.words}" canvas "${canvas.words}"`);
    const left = [...canvas.list];
    for (const p of page.list) {
      const i = left.findIndex(c => c.tag === p.tag);
      if (i < 0) { diff.push(`${p.tag}: not on canvas`); continue; }
      const c = left.splice(i, 1)[0];
      for (const k of Object.keys(p)) if (p[k] !== c[k]) diff.push(`${p.tag} ${k}: page ${p[k]} canvas ${c[k]}`);
    }
    for (const c of left) diff.push(`${c.tag}: only on canvas`);
    Object.assign(out, { missing: [page.none && "page", canvas.none && "canvas"].filter(Boolean), words: page.words, box: [page.box, canvas.box], elements: [page.list.length, canvas.list.length], sheets: [page.sheets, canvas.sheets], result: diff.length ? "different" : "same", count: diff.length, diff: diff.slice(0, 3) });
  } catch (e) { out.result = "NOT MEASURED"; out.why = String(e).slice(0, 250); }
  console.log("CANVASTABLE " + JSON.stringify(out));
}, 150_000);
