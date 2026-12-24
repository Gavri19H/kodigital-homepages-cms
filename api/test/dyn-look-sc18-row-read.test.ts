import { expect, it } from "vitest";
import { bindingCensus } from "../scripts/dyn-look/binding-census";
import { bindingEvidence, bindingProblems } from "../scripts/dyn-look/binding-evidence";
import { REMOVE_FROM_ROW_ACTION, SIDE_BY_SIDE_ACTION } from "../src/admin/leadgen/inspector/spec/std/M03";
import type { MapRow } from "../src/public/leadgen/look/map/index";
import { effectiveLook, lookSources, oldFieldOf, type StoredLooks } from "../src/public/leadgen/look/project";
import type { Looks } from "../src/public/leadgen/look/shape";

const controls = bindingCensus([]).controls;
const key = "place.row";
function candidates(action: string): MapRow[] {
  const shortcut = action === REMOVE_FROM_ROW_ACTION;
  return [...controls.values()].filter(c => c.binding?.kind === "action" && c.binding.action === action).map((c): MapRow => {
    const proof = bindingEvidence(c, controls)!;
    return { ...c.row!, kind: "look", role: "slot", look: [key], why: "",
      binding: { kind: proof.binding.kind, owner: proof.owner, path: "", owns: proof.paths, valueMap: [] },
      look_kind: shortcut ? "preset" : "value", options: shortcut ? { own: { [key]: "own" } } : {} };
  });
}
const joins = candidates(SIDE_BY_SIDE_ACTION), shortcuts = candidates(REMOVE_FROM_ROW_ACTION);
const member = (question_id: string, row = "shared", keep = false, choice?: string) => ({
  question_id, layout: { row, ...(keep && { mobile: "keep" }) }, ...(choice && { look: { slot: { [key]: choice } } }),
});
const section = (...components: unknown[]) => ({ content_json: { components } });

function check(rows: MapRow[], node: { look?: Looks }, section: unknown, want?: string) {
  const src: StoredLooks = { rows, node: node.look, old: { part: { node, section } } };
  const before = structuredClone(src);
  const control = rows[0]!.control;
  const source = node.look ? { from: "part" } : { from: "old", level: "part", control };
  expect(effectiveLook("slot", src), control).toEqual(want ? { [key]: want } : {});
  expect(lookSources("slot", src), control).toEqual(want ? { [key]: source } : {});
  expect(src).toStrictEqual(before);
}

it("reads every outgoing join in pairs and triples, including keep on any member, and catches a false terminal join", () => {
  expect(joins.length + shortcuts.length).toBe(66);
  for (const row of [...joins, ...shortcuts]) {
    expect(bindingProblems(row, controls), row.control).toEqual([]);
    expect(row.binding.owns).toEqual(["layout.row", "layout.mobile"]);
  }
  for (const row of joins) {
    const fields = [{ path: "layout.row", role: "slot", key }];
    for (const candidate of [row, { ...row, binding: { ...row.binding, fields } }]) {
      for (const size of [2, 3]) for (let keep = -1; keep < size; keep++) {
        // Planted: treating this opaque id as the look value would give the last member a join too.
        const run = Array.from({ length: size }, (_, i) => member(String(i), "with_next", i === keep));
        const choice = keep < 0 ? "with_next" : "with_next_keep";
        run.forEach((node, i) => check([candidate], node, section(...run), i === size - 1 ? undefined : choice));
      }
    }
  }
});

it("keeps repeated ids and phone settings local to one contiguous run in one sibling list", () => {
  const a = member("a"), b = member("b"), c = member("c"), d = member("d", "shared", true);
  const tree = section({ children: [a, b] }, { children: [{ children: [c, d] }] });
  for (const row of joins) {
    check([row], a, tree, "with_next");
    check([row], b, tree);
    check([row], c, tree, "with_next_keep");
    check([row], d, tree);
    check([row], a, section(a, b, member("gap", "other"), c, d), "with_next");
    check([row], b, section(a, b, member("gap", "other"), c, d));
    check([row], structuredClone(c), { content_json: JSON.stringify(tree.content_json) }, "with_next_keep");
    const duplicate = section({ children: [member("c"), b] }, { children: [c, d] });
    check([row], c, duplicate, "with_next_keep");
    check([row], structuredClone(c), duplicate);
    for (const node of [a, b, c, d]) check([row], node, section(a, b, c, d));
  }
});

it("needs a real next sibling even for enum-shaped ids and leaves non-action X64 options alone", () => {
  for (const row of joins) {
    for (const id of ["", "own", "with_next", "with_next_keep"]) {
      const node = member("a", id, true);
      check([row], node, undefined);
      check([row], node, section(node));
      check([row], node, section(member("b", id), member("c", id)));
      expect(oldFieldOf(row, node)).toBeUndefined();
    }
    const empty = member("empty", "");
    check([row], empty, section(empty, member("also-empty", "")));
    check([row], member("a"), { content_json: "{" });
    check([{ ...row, binding: { ...row.binding, kind: "widget" }, look_kind: "preset",
      options: { shared: { [key]: "with_next" } } }], member("a"), undefined, "with_next");
  }
});

it("preserves explicit local sources, breaks both sides at own and never reads take-out as a stored choice", () => {
  const a = member("a"), b = member("b", "shared", true, "own"), c = member("c");
  for (const row of joins) {
    check([row], a, section(a, b, c));
    check([row], b, section(a, b, c), "own");
    for (const choice of ["with_next", "with_next_keep"]) {
      const first = member("first", "shared", choice === "with_next", choice);
      check([row], first, section(first, c), choice);
    }
  }
  for (const shortcut of shortcuts) {
    const row = joins.find(r => r.entry === shortcut.entry)!;
    const first = member("first", "own"), last = member("last", "own");
    check([row, shortcut], first, section(first, last), "with_next");
    check([row, shortcut], last, section(first, last));
    check([row, { ...shortcut, options: { with_next: { [key]: "own" } } }], first, section(first, last), "with_next");
  }
  // The panel passes the full catalogue. The source should be the selected part's control.
  for (const [type, entry] of [["QuestionHeadline", "part-headline"], ["ContinueButton", "part-button"]] as const) {
    const first = { ...a, type }, matching = joins.find(r => r.entry === entry)!;
    check([matching, ...joins.filter(r => r !== matching), ...shortcuts], first, section(first, c), "with_next");
  }
  const terminal: StoredLooks = { rows: joins, old: { part: { node: c, section: section(a, c) } },
    savedTheme: { slot: { [key]: "own" } } };
  const before = structuredClone(terminal);
  // OL-47, ST-220: row placement is a part's own. One a theme still stores from before is no source for a part.
  expect(effectiveLook("slot", terminal)).toEqual({});
  expect(lookSources("slot", terminal)).toEqual({});
  expect(terminal).toStrictEqual(before);
});
