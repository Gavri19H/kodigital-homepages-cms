// S2-B4 (spec-fix1 R-a; CONTRACT §6 rule 2 "Each value is stored once."): the record the editor opens shows a mapped
// control's value from the new key through its row, and a save of that view stores the record exactly as it was.
// Owner: "the sections are, in the CMS logic, a designless card, and the theme define the design language".
// Class: every part- and frame-owner look row of the map files (read at run time) × one stored value of the control
// whose forward reading (project.ts oldFieldOf) is a valid look: stored as the new key only, the view shows the control
// that value; sent back unchanged → nothing to write and the stored record back byte for byte; the field left out →
// a reset (null) only when the save says it was made from the view.
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { describe, expect, it } from "vitest";
import { snapshotToSql } from "../scripts/dyn-guard/seed-sql";
import admin from "../src/admin/router";
import { createDb, env, page } from "./helpers/x06-a2-sqlite";
import { PART_LOOK_TYPES, lookEntryOf } from "../src/public/leadgen/dynamic/r6-m02/looks";
import { PART_ENTRIES } from "../src/public/leadgen/look/save";
import { MAP_ROWS, type MapRow } from "../src/public/leadgen/look/map/index";
import { oldFieldOf, rowFor } from "../src/public/leadgen/look/project";
import { validateLook } from "../src/public/leadgen/look/index";
import {
  frameLookEdits, frameReadBack, frameWithoutEchoes, partLookEdits, partReadBack, partWithoutEchoes, shownField,
} from "../src/public/leadgen/look/write-through";

type Obj = Record<string, unknown>;
const SAMPLES: unknown[] = [12, 400, "12px", "own_123456", "brand_primary"];
const setPath = (o: Obj, path: string, v: unknown) => {
  const segs = path.split(".");
  let at = o;
  for (const [i, k] of segs.slice(0, -1).entries()) {
    at = (at[k] ??= /^\d+$/.test(segs[i + 1]!) ? [] : {}) as Obj;
  }
  at[segs.at(-1)!] = v;
  return o;
};
function nodeOf(entry: string) {
  for (const [key, mapped] of Object.entries(PART_ENTRIES)) {
    if (mapped !== entry) continue;
    const [base, path] = key.split("?");
    const [type, kind] = base!.split(":");
    const node: { type: string; props?: Obj } = { type: type! };
    if (kind) node.props = { kind };
    for (const clause of path?.split("&") ?? []) {
      if (clause.startsWith("!")) continue;
      const [field, value] = clause.split("=");
      setPath(node, field!, value === "false" ? false : value === "true" ? true : value ?? (field === "props.dyn.icon_list" ? {} : true));
    }
    if (lookEntryOf(PART_ENTRIES, node) === entry) return node;
  }
  throw new Error(`No matching node for ${entry}`);
}
function oneValuePreset(row: MapRow): boolean {
  if (row.look_kind !== "preset") return false;
  const options = Object.values(row.options);
  return options.length > 0 && options.every(look => isDeepStrictEqual(look, options[0]));
}
/** One stored value of the control whose look values are valid at `scope`, as the new keys it means. */
function newKeysOf(row: MapRow, node: Obj = {}, scope: "part" | "funnel"): Obj | undefined {
  const path = (typeof node.type === "string" && row.binding.typePaths?.[node.type]) || row.binding.path;
  const keys = Object.keys(row.options);
  const options = keys.length ? keys : row.binding.valueMap.map(v => v.stored);
  const samples = row.factor === 1000 ? [0.2, ...SAMPLES] : SAMPLES;
  for (const v of oneValuePreset(row) ? options : [...options, ...samples]) {
    const look = oldFieldOf(row, setPath(structuredClone(node), path, v))?.look;
    if (look && Object.keys(look).length && !validateLook({ [row.role]: look }, scope).length) return look;
  }
  return undefined;
}

/** The row on each element its part can draw: a Text part's kind picks the element (role_by_node), without a kind it is a heading. */
function onEachKind(mapped: MapRow, skeleton: Obj): { row: MapRow; node: Obj; kind: string }[] {
  if (!mapped.role_by_node) return [{ row: mapped, node: skeleton, kind: "" }];
  return [undefined, "body", ...Object.keys(mapped.role_by_node)].map(kind => {
    const node = kind ? setPath(structuredClone(skeleton), "props.role", kind) : skeleton;
    return { row: rowFor(mapped, node), node, kind: kind ? `, kind ${kind}` : ", no kind" };
  });
}

const partRows = MAP_ROWS.filter(r => r.kind === "look" && r.role !== "" && r.binding.owner === "part" && r.binding.path);
const frameRows = MAP_ROWS.filter(r => r.kind === "look" && r.role !== "" && r.binding.owner === "frame" && r.binding.path);

describe("S2-B4 read-back: the view shows the new key and a save of it stores the record unchanged", () => {
  it("the class is not empty", () => {
    console.log(`b4_part_rows=${partRows.length} b4_frame_rows=${frameRows.length}`);
    expect(partRows.length + frameRows.length).toBeGreaterThan(0);
  });

  for (const { row, node: skeleton, kind } of partRows.flatMap(r => onEachKind(r, nodeOf(r.entry)))) {
    it(`part ${row.control}${kind}${oneValuePreset(row) ? " (one preset value: stored and read back unchanged)" : ""}`, () => {
      expect(skeleton, `a node type for ${row.entry}`).toBeDefined();
      const look = newKeysOf(row, skeleton, "part");
      expect(look, `a valid stored value of ${row.control}`).toBeDefined();
      const content = { components: [{ ...skeleton, question_id: "q1", props: { ...skeleton.props as Obj, text: "x" }, look: { [row.role]: look } }] };
      const stored = JSON.stringify(content);
      const view = partReadBack(content) as typeof content;
      const node = view.components[0]! as Obj;
      expect(shownField(row, content.components[0]! as Obj, content.components[0]!.look), "shown").toBeDefined();
      // The view shows what is stored (the forward reading of the shown field gives the stored new keys).
      for (const [k, v] of Object.entries(oldFieldOf(row, node)?.look ?? {})) expect(v).toEqual((look as Obj)[k]);
      expect(JSON.stringify(content), "the stored record is not changed").toBe(stored);
      // Sent back unchanged: no edit, and the stored record exactly.
      expect(partLookEdits(content, view, MAP_ROWS, true)).toEqual([]);
      expect(JSON.stringify(partWithoutEchoes(content, view))).toBe(stored);
      // The field left out: a reset only from the view.
      const reset = partWithoutEchoes(content, content);
      expect(reset).toBe(content);
      const edits = partLookEdits(content, content, MAP_ROWS, true).filter(e => e.row.control === row.control);
      expect(edits.map(e => e.value)).toEqual([null]);
      expect(partLookEdits(content, content, MAP_ROWS, false)).toEqual([]);
    });
  }

  for (const row of frameRows) {
    it(`frame ${row.control}${oneValuePreset(row) ? " (one preset value: stored and read back unchanged)" : ""}`, () => {
      const look = newKeysOf(row, undefined, "funnel");
      expect(look, `a valid stored value of ${row.control}`).toBeDefined();
      const looks = { [row.role]: look };
      const frame = { template: "standard", progress: { enabled: true } };
      const stored = JSON.stringify(frame);
      const view = frameReadBack(frame, looks);
      expect(view).not.toBe(frame);
      for (const [k, v] of Object.entries(oldFieldOf(row, view)?.look ?? {})) expect(v).toEqual((looks[row.role] as Obj)[k]);
      expect(frameLookEdits(frame, view, looks)).toEqual([]);
      expect(JSON.stringify(frameWithoutEchoes(frame, structuredClone(view), looks))).toBe(stored);
      expect(JSON.stringify(frame)).toBe(stored);
    });
  }

  // Planted (S2 lead, item 4): the editor opens the read-back view, and its first save must not be refused as "changed
  // by someone else": the page's revision (If-Match) is the stored record's, never the view's.
  it("planted: reopen a newer-engine part shown from its new key, then save: not 412, the part stored unchanged", async () => {
    const db = createDb() as ReturnType<typeof createDb> & { exec(sql: string): void };
    try {
      db.exec(snapshotToSql(fileURLToPath(new URL("./fixtures/prod-config-fixture/", import.meta.url))));
      const row = db.prepare("SELECT public_id, content_json FROM leadgen_sections WHERE id = 84").get() as { public_id: string; content_json: string };
      const content = JSON.parse(row.content_json) as { components: Obj[] };
      const node = content.components.find(n => n.internal_field)!;
      const shown = partRows.find(r => lookEntryOf(PART_LOOK_TYPES, node) === r.entry && !oldFieldOf(r, node) && newKeysOf(r, node, "part"))!;
      node.look = { [shown.role]: newKeysOf(shown, node, "part")! };
      const stored = JSON.stringify(content);
      db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE id = 84").run(stored);
      const html = await page(db, `/admin/leadgen/sections/${row.public_id}/edit?inspector=2`);
      const blob = JSON.parse(/<script type="application\/json" id="lg-section-data">([\s\S]*?)<\/script>/.exec(html)![1]!
        .replace(/\\u003c/g, "<")) as { content: unknown; revision: string };
      expect(JSON.stringify(blob.content), "the editor opened the read-back view").not.toBe(stored);
      const res = await admin.request(`/api/admin/leadgen/sections/${row.public_id}`, { method: "PATCH",
        headers: { "content-type": "application/json", "If-Match": blob.revision, "X-Lg-Look-Read-Back": "1" },
        body: JSON.stringify({ content_json: blob.content }) }, env(db));
      expect(res.status).toBe(200);
      expect((db.prepare("SELECT content_json FROM leadgen_sections WHERE id = 84").get() as { content_json: string }).content_json).toBe(stored);
    } finally {
      db.close();
    }
  });

  // Planted (S2 lead, k4 reset): the reset save from the view only takes the shown field away, so its content is byte
  // for byte the stored record; the look key it showed must still be cleared.
  it("planted: reopen a part shown from its new key, clear the shown field and save: the look key is gone", async () => {
    const db = createDb() as ReturnType<typeof createDb> & { exec(sql: string): void };
    try {
      db.exec(snapshotToSql(fileURLToPath(new URL("./fixtures/prod-config-fixture/", import.meta.url))));
      const row = db.prepare("SELECT public_id, content_json FROM leadgen_sections WHERE id = 84").get() as { public_id: string; content_json: string };
      const content = JSON.parse(row.content_json) as { components: Obj[] };
      const node = content.components.find(n => n.internal_field)!;
      const shown = partRows.find(r => lookEntryOf(PART_LOOK_TYPES, node) === r.entry && !oldFieldOf(r, node) && newKeysOf(r, node, "part"))!;
      node.look = { [shown.role]: newKeysOf(shown, node, "part")! };
      const path = shownField(shown, node, node.look)!.path.split(".");
      db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE id = 84").run(JSON.stringify(content));
      const html = await page(db, `/admin/leadgen/sections/${row.public_id}/edit?inspector=2`);
      const blob = JSON.parse(/<script type="application\/json" id="lg-section-data">([\s\S]*?)<\/script>/.exec(html)![1]!
        .replace(/\\u003c/g, "<")) as { content: { components: Obj[] }; revision: string };
      const viewed = blob.content.components.find(n => n.question_id === node.question_id)!;
      expect(path.reduce<unknown>((o, k) => (o as Obj)[k], viewed), "the editor shows the stored value").toBeDefined();
      // Cleared as the Studio clears a field: the leaf, then each container it leaves empty.
      for (let n = path.length; n > 0; n--) {
        const parent = path.slice(0, n - 1).reduce<Obj>((o, k) => o[k] as Obj, viewed);
        if (n < path.length && Object.keys(parent[path[n - 1]!] as Obj).length) break;
        delete parent[path[n - 1]!];
      }
      const res = await admin.request(`/api/admin/leadgen/sections/${row.public_id}`, { method: "PATCH",
        headers: { "content-type": "application/json", "If-Match": blob.revision, "X-Lg-Look-Read-Back": "1" },
        body: JSON.stringify({ content_json: JSON.stringify(blob.content) }) }, env(db)); // the Studio sends a string
      expect(res.status).toBe(200);
      const after = JSON.parse((db.prepare("SELECT content_json FROM leadgen_sections WHERE id = 84").get() as { content_json: string })
        .content_json) as { components: Obj[] };
      expect(after.components.find(n => n.question_id === node.question_id)).toEqual(JSON.parse(row.content_json).components
        .find((n: Obj) => n.question_id === node.question_id));
    } finally {
      db.close();
    }
  });
});
