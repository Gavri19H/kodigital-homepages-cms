import { Script } from "node:vm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { collect, load, touch } from "../src/admin/leadgen/inspector/binder";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { entryForNode, inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { spec as content } from "../src/admin/leadgen/inspector/spec/parts-content";
import { spec as motion } from "../src/admin/leadgen/inspector/spec/parts-motion";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { ALL_KEYS } from "../src/public/leadgen/dynamic/keys";
import { defaultVisualProps } from "../src/public/leadgen/dynamic/l6/visual-model";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

const TIMER_FACE_BINDINGS: Record<string, unknown> = {
  // X6 (ruling C-19): the exact R6 P12 bindings, not only "defined".
  "part-timer/content/show": { kind: "widget", owner: "part", widget: "r6-p12-2", covers: ["part-timer/content/show"],
    owns: ["props.dyn.timer_face.format"], config: { mode: "format" } },
  "part-timer/content/words-under-the-digits": { kind: "scalar", owner: "part", forTypes: ["Timer"],
    path: "props.dyn.timer_face.under", key: "KR6-P12-05", absentOption: "" },
};

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });

type Part = { type: string; question_id: string; props: Record<string, unknown> };
interface Inspector {
  select(node: Part): void;
  collect(node: Part): { record: Part; changed: boolean };
  changes(): { path: string }[];
}

const roleId = "part-text/content/role";
const lookId = "part-ring-loader/style/look";
const timerIds = ["part-timer/content/show", "part-timer/content/words-under-the-digits"];
const roles: Record<string, string> = {
  Heading: "heading", Body: "body", Kicker: "category_label", Helper: "helper",
  Legal: "legal", Reassurance: "reassurance", "Secure badge": "secure_badge",
};
const looks: Record<string, string | undefined> = { Ring: undefined, "Ring with dot": "dot", "Half ring": "half" };

function unexpected(id: string): never { throw new Error("Unexpected binder read of " + id); }
function valid(node: unknown) { expect(validateSectionContent({ components: [node] }).errors).toEqual([]); }
const textNode = (role?: string): Part =>
  ({ type: "TextBlock", question_id: "copy", props: { ...(role && { role }), text: "Your plan is ready" } });
const ringNode = (look?: string): Part => {
  const props = defaultVisualProps("ring") as unknown as Record<string, unknown>;
  return { type: "Visual", question_id: "ring", props: look ? { ...props, ring: { look } } : props };
};

let html: string;
let scripts: Script;
beforeAll(() => {
  ensureDynamicRegistered();
  html = `<main>${renderInspectorV2({ live: true, quoteId: null, sectionPublicId: null },
    { entries: ["part-text", "part-ring-loader"] })}</main>`;
  scripts = new Script(inspectorClientScript());
});

function open(node: Part) {
  const document = miniDocument(html);
  const window = { addEventListener() {} } as { addEventListener(): void; __LG_INSPECTOR__: Inspector };
  scripts.runInNewContext({ document, window, Event });
  const client = window.__LG_INSPECTOR__;
  Object.assign(client, { studio: { selected: () => node, state: () => ({ content: { components: [node] } }), on() {} } });
  client.select(node);
  return { client, field: (id: string) => document.querySelector(`[data-insp-control="${id}"]`)! };
}
function press(field: MiniNode, label: string) {
  const button = field.querySelectorAll("[data-insp-option]").find(item => item.getAttribute("data-insp-option") === label);
  expect(button, label).toBeDefined();
  button!.click();
}
function pressed(field: MiniNode): string[] {
  return field.querySelectorAll('[data-insp-option][aria-pressed="true"]').map(item => item.getAttribute("data-insp-option")!);
}

describe("part-text Content › Role (pictures on today's props.role)", () => {
  it("is bound to props.role with all seven catalogue pictures and is out of pending", () => {
    const control = CATALOGUE.find(entry => entry.id === "part-text")!.controls.find(c => c.id === roleId)!;
    expect(control.t).toBe("pics");
    expect(control.options!.map(option => option.label)).toEqual(Object.keys(roles));
    expect(content.bindings[roleId]).toMatchObject({ kind: "scalar", path: "props.role", key: "existing:props.role" });
    expect(content.pending).not.toContain(roleId);
  });

  it.each(Object.keys(roles))("opens, saves untouched and picks %s changing only props.role", label => {
    for (const start of Object.values(roles)) {
      const node = textNode(start);
      valid(node);
      expect(entryForNode(node)).toBe(start === "legal" ? "part-legal"
        : start === "reassurance" || start === "secure_badge" ? "part-trust" : "part-text");
      const before = JSON.stringify(node);
      expect(collect(load(node, { live: true }), content.bindings, unexpected, unexpected))
        .toEqual({ changed: false, paths: [], record: node });
      const state = load(node, { live: true });
      touch(state, roleId);
      const result = collect(state, content.bindings, id => id === roleId ? label : unexpected(id), unexpected);
      expect(JSON.stringify(node)).toBe(before);
      expect(result.record).toEqual({ ...node, props: { ...node.props, role: roles[label] } });
      expect(result.paths).toEqual(start === roles[label] ? [] : ["props.role"]);
      valid(result.record);
    }
  });

  it("drives the real client on a TextBlock: no write on open, a picture writes only props.role", () => {
    const node = textNode("body");
    const before = JSON.stringify(node);
    const { client, field } = open(node);
    expect(pressed(field(roleId))).toEqual(["Body"]);
    expect(client.changes()).toEqual([]);
    expect(JSON.stringify(client.collect(node).record)).toBe(before);
    expect(client.collect(node).changed).toBe(false);
    press(field(roleId), "Kicker");
    const saved = client.collect(node);
    expect(saved).toEqual({ changed: true, record: { ...node, props: { ...node.props, role: "category_label" } } });
    valid(saved.record);
  });

  it("an absent role presses no picture and writes nothing on open", () => {
    const node = textNode();
    valid(node);
    const { client, field } = open(node);
    expect(pressed(field(roleId))).toEqual([]);
    expect(client.collect(node)).toEqual({ changed: false, record: node });
  });
});

describe("part-ring-loader Style › Look (K7a-75 props.ring.look)", () => {
  it("binds the K7a-75 key with the same path and record as the keys index", () => {
    const binding = motion.bindings[lookId];
    expect(binding).toMatchObject({ kind: "scalar", owner: "part", key: "K7a-75", path: "props.ring.look",
      forTypes: ["Visual"], absentOption: "Ring" });
    const key = ALL_KEYS.find(item => item.id === "K7a-75")!;
    expect(key.path).toBe("props.ring.look");
    expect(key.record).toBe("part-type:Visual");
    expect(motion.pending).not.toContain(lookId);
    expect(entryForNode(ringNode())).toBe("part-ring-loader");
    expect(entryForNode({ type: "Visual", props: defaultVisualProps("scale") as unknown as Record<string, unknown> }))
      .not.toBe("part-ring-loader");
  });

  it.each(Object.keys(looks))("picks %s from every start look, changing only props.ring.look", label => {
    for (const start of [undefined, "ring", "dot", "half"]) {
      const node = ringNode(start);
      valid(node);
      expect(collect(load(node, { live: true }), motion.bindings, unexpected, unexpected))
        .toEqual({ changed: false, paths: [], record: node });
      const state = load(node, { live: true });
      touch(state, lookId);
      const result = collect(state, motion.bindings, id => id === lookId ? label : unexpected(id), unexpected);
      const stored = looks[label];
      const ring = { ...(node.props.ring as Record<string, unknown> | undefined) };
      if (stored === undefined) delete ring.look; else ring.look = stored;
      const props = { ...node.props };
      if (stored !== undefined || node.props.ring !== undefined) props.ring = ring;
      expect(result.record).toEqual({ ...node, props });
      expect(result.paths).toEqual((start ?? undefined) === stored ? [] : ["props.ring.look"]);
      valid(result.record);
    }
  });

  it("drives the real client on a ring Visual: absent shows Ring, untouched save is byte-identical, Half ring writes one path", () => {
    const node = ringNode();
    const before = JSON.stringify(node);
    const { client, field } = open(node);
    expect(pressed(field(lookId))).toEqual(["Ring"]);
    expect(client.changes()).toEqual([]);
    const untouched = client.collect(node);
    expect(untouched.changed).toBe(false);
    expect(JSON.stringify(untouched.record)).toBe(before);
    press(field(lookId), "Half ring");
    const saved = client.collect(node);
    expect(saved).toEqual({ changed: true, record: { ...node, props: { ...node.props, ring: { look: "half" } } } });
    valid(saved.record);
    press(field(lookId), "Ring");
    expect(client.collect(node)).toEqual({ changed: false, record: node });
  });

  it("an unknown stored look is kept on an untouched save", () => {
    const node = ringNode();
    node.props.ring = { look: "spiral" };
    const state = load(node, { live: true });
    expect(collect(state, motion.bindings, unexpected, unexpected)).toEqual({ changed: false, paths: [], record: node });
  });
});

describe("part-timer Position / Show / Words under the digits", () => {
  // Slice P12 stores the timer face (props.dyn.timer_face: Show through the r6-p12-2 widget, Words under the digits as
  // a field), so neither stays pending.
  it("uses the stick editor for Position and binds the timer face fields", () => {
    for (const id of timerIds) {
      expect(motion.bindings[id], id).toEqual(TIMER_FACE_BINDINGS[id]);
      expect(motion.pending, id).not.toContain(id);
      expect(motion.pendingReasons?.[id], id).toBeUndefined();
    }
    // contract part-timer Position, L4-27
    expect(motion.bindings["part-timer/style/position"]).toMatchObject({ kind: "widget", config: { groupKey: "stick" } });
  });
});
