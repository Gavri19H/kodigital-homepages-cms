// X64. A control and its constants share one old field, even across roles.
import { describe, expect, it } from "vitest";
import type { MapRow } from "../src/public/leadgen/look/map/index";
import { lookSaveRequests, planLookSave } from "../src/public/leadgen/look/save";
import type { Looks } from "../src/public/leadgen/look/shape";
import {
  frameLookEdits, frameReadBack, frameWithoutEchoes, partLookEdits, partReadBack, partWithoutEchoes,
  shownField, writeFrameEdits, writePartEdits,
} from "../src/public/leadgen/look/write-through";

const node = { type: "ButtonAnswerGroup", question_id: "q1" };
const content = (fields: object) => ({ components: [{ ...node, ...fields }] });
const part = (fields: object, rows: MapRow[], section: object = {}) => ({
  scope: "part" as const, targetId: "s", rows, current: { section: { ...section, content_json: content(fields) }, nodePath: [0] },
});
const local: MapRow = {
  control: "test/height", entry: "part-choice", kind: "look", look_kind: "value", role: "answer_card",
  binding: { owner: "part", path: "layout.height", valueMap: [] }, look: ["size.height"], options: {},
  companions: { "size.min_height": 0, "answer_card:box.visible": false, "answer_card:size.height": "auto" },
  desktop: false, owner: "S2", why: "",
};
const desktop: MapRow = {
  ...local, control: "test/position", binding: { owner: "part", path: "layout.position", valueMap: [] },
  look_kind: "preset", look: ["text.align"], desktop: true,
  options: { middle: { "text.align": "center", "box.pad.top": 8 }, inherit: {} },
  companions: { "box.pad.top": 0, "answer_text:text.align": "right", "answer_text:box.visible@desktop": false,
    "answer_picture:box.visible": true },
};
const frame = { ...desktop, binding: { ...desktop.binding, owner: "frame" } };
const field = { layout: { position: "middle" } };
const looks = {
  answer_card: { "text.align@desktop": "center", "box.pad.top@desktop": 8 },
  answer_text: { "text.align@desktop": "right", "box.visible@desktop": false },
  answer_picture: { "box.visible@desktop": true },
};

describe("X64 companion saves", () => {
  it("writes local constants once alongside the converted primary at the source scope", () => {
    const look = { "size.height": "24px", "size.min_height": 0, "box.visible": false };
    const changes = { answer_card: look };
    for (const [scope, owner] of [["theme", "theme"], ["funnel", "theme"], ["funnel", "funnel-theme"],
      ["funnel", "frame"], ["part", "part"], ["part", "section"]] as const) {
      const row = { ...local, binding: { owner, path: "dyn.layout.height", valueMap: [] } };
      const input = scope === "part" ? part({}, [row]) : { scope, rows: [row], targetId: "t", current: {} };
      const plan = planLookSave({ ...input, control: { id: row.control, value: 24 } });
      expect(plan.looks).toEqual(changes);
      expect(lookSaveRequests(plan).map(r => r.body)).toEqual([scope === "part"
        ? { content_json: content({ look: changes }) } : { looks: changes }]);
      expect(shownField(row, {}, changes)).toEqual({ path: row.binding.path, stored: 24, look });
      expect(shownField(row, {}, { answer_card: { ...look, "box.visible": true } })).toBeUndefined();
      const mixed = { ...row, companions: { ...row.companions, "answer_text:box.visible": true,
        "unknown:text.size": 20, "progress_label:text.weight": 700, "answer_text:box.unknown": 1 } };
      const resolved = { ...changes, answer_text: { "box.visible": true } };
      const multi = planLookSave({ ...input, rows: [mixed], control: { id: row.control, value: 24 } });
      expect(lookSaveRequests(multi).map(r => r.body)).toEqual([scope === "part"
        ? { content_json: content({ look: resolved }) } : { looks: resolved }]);
      expect(shownField(mixed, {}, resolved)?.stored).toBe(24);
    }
  });

  it("writes the qualified desktop preset through part and frame edits and only echoes complete matches", () => {
    const saved = content({ look: looks });
    const view = content({ ...field, look: looks });
    const edits = partLookEdits(content({}), content(field), [desktop]);
    expect(writePartEdits(content(field), edits, [desktop])).toEqual(content({ layout: {}, look: looks }));
    expect(partReadBack(saved, [desktop])).toEqual(view);
    expect(partLookEdits(saved, view, [desktop], true)).toEqual([]);
    expect(partWithoutEchoes(saved, view, [desktop])).toEqual(saved);
    expect(frameReadBack({}, looks, [frame])).toEqual(field);
    expect(frameLookEdits({}, field, looks, [frame])).toEqual([]);
    expect(frameWithoutEchoes({}, field, looks, [frame])).toEqual({});
    expect(writeFrameEdits("f", {}, field, frameLookEdits({}, field, {}, [frame]), [frame]))
      .toEqual({ theme: { looks }, frame: { layout: {} } });
    for (const [role, values] of Object.entries(looks)) {
      for (const key of Object.keys(values)) {
        const partial: Looks = structuredClone(looks);
        delete partial[role]![key];
        const before = content({ look: partial }), after = content({ ...field, look: partial });
        expect(partReadBack(before, [desktop])).toBe(before);
        expect(partLookEdits(before, after, [desktop], true)).toEqual(edits);
        expect(partWithoutEchoes(before, after, [desktop])).toBe(after);
        expect(frameReadBack({}, partial, [frame])).toEqual({});
        expect(frameLookEdits({}, field, partial, [frame])).toEqual([{ row: frame, value: "middle" }]);
        expect(frameWithoutEchoes({}, field, partial, [frame])).toBe(field);
      }
    }
    expect(planLookSave({ ...part({}, [desktop]), control: { id: desktop.control, value: "inherit" } }))
      .toEqual(planLookSave({ ...part({}, [desktop]), control: { id: desktop.control, value: null } }));
  });

  it("resets all row destinations only when the removed control's keys are unchanged", () => {
    const kept = { answer_text: { "text.align": "left" } };
    const look = { ...looks, answer_text: { ...looks.answer_text, ...kept.answer_text } };
    const before = content({ look });
    const edits = partLookEdits(before, before, [desktop], true);
    expect(edits).toEqual([{ row: desktop, value: null, nodePath: [0] }]);
    expect(writePartEdits(before, edits, [desktop])).toEqual(content({ look: kept }));
    for (const value of [null, undefined, "inherit"]) {
      const plan = planLookSave({ ...part({ ...field, look }, [desktop]), control: { id: desktop.control, value } });
      expect(plan.looks).toEqual({
        answer_card: { "text.align@desktop": null, "box.pad.top@desktop": null },
        answer_text: { "text.align@desktop": null, "box.visible@desktop": null },
        answer_picture: { "box.visible@desktop": null },
      });
      expect(lookSaveRequests(plan)[0]!.body).toEqual({ content_json: content({ layout: {}, look: kept }) });
    }
    for (const role of ["answer_text", "answer_picture"] as const) {
      const changed = { ...look, [role]: { ...look[role], "box.visible@desktop": !look[role]["box.visible@desktop"] } };
      expect(partLookEdits(before, content({ look: changed }), [desktop], true)).toEqual([]);
      expect(shownField(desktop, {}, changed)).toBeUndefined();
    }
  });

  it("clears competing frame and inline theme owners together while keeping other fields and roles", () => {
    const other = { ...local, control: "test/other", role: "answer_text", look: ["text.align"], desktop: true,
      companions: undefined, binding: { owner: "frame", path: "layout.align", valueMap: [] } };
    const before = { layout: { align: "left", gap: 3 } };
    const after = { layout: { ...before.layout, ...field.layout } };
    const cleared = { layout: { gap: 3 } };
    const saved = { headline: { "text.size": 20 } };
    const theme = { dyn: { layout: { align: "left", gap: 4 }, extra: {} }, looks: saved };
    const next = { dyn: { layout: { gap: 4 }, extra: {} }, looks: { ...saved, ...looks } };
    for (const owner of ["theme", "funnel-theme"]) {
      const inline = { ...other, control: "test/inline", binding: { owner, path: "dyn.layout.align", valueMap: [] } };
      const rows = [frame, other, inline];
      const plan = planLookSave({ scope: "funnel", targetId: "f", rows, current: { theme, frame: after },
        control: { id: frame.control, value: "middle" } });
      expect(plan.role).toBe("answer_card");
      expect(plan.looks).toEqual(looks);
      expect(plan.clear.map(c => c.control)).toEqual(rows.map(r => r.control));
      expect(lookSaveRequests(plan).map(r => r.body)).toEqual([
        owner === "theme" ? { looks, dyn: { layout: { gap: 4 } } } : { theme_json: next },
        { frame_config_json: cleared },
      ]);
      expect(writeFrameEdits("f", theme, after, frameLookEdits(before, after, saved, rows), rows))
        .toEqual({ theme: next, frame: cleared });
    }
  });

  it("carries only lost values across roles when a direct edit or reset clears a shared source", () => {
    const sibling = { ...local, control: "test/width", role: "answer_picture", desktop: true, look: ["size.width"],
      binding: { owner: "section", path: "dyn.layout.width", valueMap: [] }, companions: { "answer_card:box.pad.top": 3 } };
    const rows = [sibling, desktop];
    for (const role of ["answer_card", "answer_text"]) for (const value of ["right", null]) {
      const other = role === "answer_card" ? "answer_text" : "answer_card";
      const look = { [other]: { "text.align@desktop": "left" }, answer_picture: { "box.visible@desktop": false } };
      const changes = { "text.align@desktop": value };
      const plan = planLookSave({ ...part({ ...field, look }, rows, { dyn: { layout: { width: 12 } } }), role, changes });
      expect(plan.clear.map(c => c.path)).toEqual(["dyn.layout.width", "layout.position"]);
      expect(plan.looks).toEqual({
        answer_card: { "box.pad.top@desktop": 8, ...(role === "answer_card" && changes) },
        answer_text: { "box.visible@desktop": false, ...(role === "answer_text" && changes) },
        answer_picture: { "size.width@desktop": "12px" },
      });
      expect(lookSaveRequests(plan)[0]!.body).toEqual({ dyn: { layout: {} }, content_json: content({ layout: {}, look: {
        answer_card: { "box.pad.top@desktop": 8, ...(look.answer_card ?? (value && changes)) },
        answer_text: { "box.visible@desktop": false, ...(look.answer_text ?? (value && changes)) },
        answer_picture: { "size.width@desktop": "12px", "box.visible@desktop": false },
      } }) });
      expect(planLookSave({ ...part({}, rows), role, changes }).looks).toEqual({ [role]: changes });
    }
  });

  it("refuses an undrawn part destination without partially moving its old field", () => {
    const row = { ...desktop, companions: { "progress_label:place.variant": "label" } };
    const input = part(field, [row]);
    for (const value of ["middle", null]) {
      expect(() => planLookSave({ ...input, control: { id: row.control, value } })).toThrow(/does not draw the progress label/);
    }
    expect(() => planLookSave({ ...input, role: row.role, changes: { "text.align@desktop": "right" } }))
      .toThrow(/does not draw the progress label/);
    const after = content(field);
    expect(writePartEdits(after, partLookEdits(content({}), after, [row]), [row])).toBe(after);
    expect(() => planLookSave({ ...input, rows: [frame], control: { id: frame.control, value: "middle" } }))
      .toThrow(/kept on the funnel's frame/);
  });
});
