import { readFileSync, writeFileSync } from "node:fs";
import { expect, it } from "vitest";
import admin from "../src/admin/router";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { FUNNEL, SEC, seed } from "./helpers/dyn-look-s6-apply";
import { call, env } from "./helpers/x06-a2-sqlite";
type Obj = Record<string, any>;
const fx = JSON.parse(readFileSync(new URL("./fixtures/dyn-look-p05-allparts.json", import.meta.url), "utf8"));
const all: Record<string, Obj> = {};
(function walk(o: any) { if (Array.isArray(o)) o.forEach(walk); else if (o && typeof o === "object") { if (o.question_id && o.type) all[o.question_id] ??= o; Object.values(o).forEach(walk); } })(fx);
const URL_A = "/api/admin/leadgen/sections/" + SEC.a;
const at = (o: any, p: string[]) => p.reduce((x, k) => x?.[k], o);
const put = (o: any, p: string[], v: unknown) => { const home = p.slice(0, -1).reduce((x, k) => x[k] ??= {}, o), k = p.at(-1)!; if (v === undefined) delete home[k]; else home[k] = v; };
const out: string[] = [];
const say = (...x: unknown[]) => process.stdout.write("ZZ " + x.join(" ") + "\n");
const cases: [string, string, unknown[]][] = [
  ["q_allparts_15", "props.dyn.field_appearance.number_size", [20, 40, undefined]],
  ["q_allparts_13", "props.dyn.field_appearance.number_size", [20, 40, undefined]],
  ["q_allparts_97", "props.dyn.scratch.size", ["small", "medium", undefined]],
  ["q_allparts_3", "props.dyn.choice_look.circle_size", [20, 40, undefined]],
  ["q_allparts_7", "props.dyn.choice_look.circle_size", [20, 40, undefined]],
  ...Object.values(all).filter(n => n.type === "PictureCardGroup" || n.type === "ImageChoiceCardGroup" || n.props?.dyn?.answer_media).slice(0, 3)
    .map(n => [n.question_id, "props.dyn.answer_media.tile_size", ["small", "large", undefined]] as [string, string, unknown[]]),
  ["q_allparts_3", "props.choice_text.size_px", [20, 40, undefined]],
];
it("canvas as saved", async () => {
  const db = seed(); await markNewerEngine(db, FUNNEL);
  const opened = async () => { const r = await call(db, "GET", URL_A + "?look_view=1"); const c = (r.json as Obj).content_json; return typeof c === "string" ? JSON.parse(c) : c; };
  const raw = () => JSON.parse((db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id = ?").get(SEC.a) as Obj).content_json).components[0];
  const drawn = async (content: Obj, more: Obj = {}) => {
    const r = await call(db, "POST", "/api/admin/leadgen/sections/preview", { content_json: JSON.stringify(content), viewport: "mobile", picture_editor: true, picture_quote: 61, section_public_id: SEC.a, look_read_back: true, ...more });
    if (r.status !== 200) return { html: "status " + r.status + JSON.stringify(r.json).slice(0, 200), css: "" };
    return (r.json as Obj).preview as { html: string; css: string };
  };
  const save = async (content: Obj) => { const r = await admin.request(URL_A, { method: "PATCH", headers: { "Content-Type": "application/json", "X-Lg-Look-Read-Back": "1" }, body: JSON.stringify({ content_json: content }) }, env(db)); if (r.status !== 200) say("  save " + r.status + " " + (await r.text()).slice(0, 300)); };
  const diff = (a: string, b: string) => { if (a === b) return "same"; let i = 0; while (a[i] === b[i]) i++; return `@${i} [${a.slice(Math.max(0, i - 50), i + 50)}] / [${b.slice(Math.max(0, i - 50), i + 50)}]`.replace(/\n/g, " "); };
  for (const [id, path, picks] of cases) {
    const segs = path.split(".");
    if (!all[id]) { say(id + " missing"); continue; }
    const part = structuredClone(all[id]!); put(part, segs, picks[0]);
    const r = await call(db, "PATCH", URL_A, { content_json: { components: [part] } });
    say(`${id} ${path}: first store ${r.status} ${r.status === 200 ? "" : JSON.stringify(r.json).slice(0, 300)}`);
    await save(await opened());
    say("  stored look " + JSON.stringify(raw().look ?? null).slice(0, 500) + " field " + at(raw(), segs));
    const back = await opened(); say("  view field " + at(back.components[0], segs));
    for (const pick of picks.slice(1)) for (const [mode, more] of [["unit", {}], ["frame", { frame_context: { funnel_public_id: FUNNEL }, match_live: true }]] as const) {
      const draft = await opened(), was = await drawn(draft, more);
      put(draft.components[0], segs, pick);
      const before = await drawn(draft, more), old = db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id = ?").get(SEC.a) as Obj;
      await save(draft); const after = await drawn(await opened(), more), stored = at(raw(), segs);
      db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?").run(old.content_json, SEC.a);
      say(`  pick ${pick} ${mode} (saved as ${stored}): seen ${before.html !== was.html || before.css !== was.css}; html ${diff(before.html, after.html)}; css ${diff(before.css, after.css)}`);
    }
  }
  // Every stored leaf of every part: taken away, and a number changed.
  const more = { frame_context: { funnel_public_id: FUNNEL }, match_live: true }, start = Date.now();
  let same = 0, bad = 0, refused = 0, parts = 0; const wrong: string[] = [], notStored: string[] = [];
  const leaves = (o: any, p: string[] = []): string[][] => o && typeof o === "object" && !Array.isArray(o) ? Object.entries(o).flatMap(([k, v]) => leaves(v, [...p, k])) : [p];
  for (const [id, sample] of Object.entries(all)) {
    if (Date.now() - start > 140_000) { say("time, stopped at " + id); break; }
    const r = await call(db, "PATCH", URL_A, { content_json: { components: [sample] } });
    if (r.status !== 200) { notStored.push(id.slice(11)); continue; }
    parts++;
    await save(await opened());
    const base = await opened(), old = db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id = ?").get(SEC.a) as Obj;
    const node = base.components[0];
    for (const p of [...leaves(node.props?.dyn, ["props", "dyn"]), ...leaves(node.props?.choice_text, ["props", "choice_text"]), ...leaves(node.design_overrides, ["design_overrides"])]) {
      const v = at(node, p); if (v === undefined) continue;
      for (const pick of typeof v === "number" ? [undefined, v + 1] : [undefined]) {
        const draft = structuredClone(base); put(draft.components[0], p, pick);
        const res = await admin.request(URL_A, { method: "PATCH", headers: { "Content-Type": "application/json", "X-Lg-Look-Read-Back": "1" }, body: JSON.stringify({ content_json: draft }) }, env(db));
        if (res.status !== 200) { refused++; continue; }
        const after = await drawn(await opened(), more);
        db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?").run(old.content_json, SEC.a);
        const before = await drawn(draft, more);
        if (before.css === after.css && before.html === after.html) same++;
        else { bad++; wrong.push(`${node.type} ${id.slice(11)} ${p.join(".")} -> ${pick}: html ${diff(before.html, after.html).slice(0, 130)}; css ${diff(before.css, after.css).slice(0, 230)}`); }
      }
    }
  }
  say(`SWEEP parts ${parts}, same ${same}, different ${bad}, refused ${refused}; not stored: ${notStored.join(" ")}; ${Date.now() - start} ms`);
  for (const w of wrong) say("  W " + w);
}, 190_000);
