import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join, relative } from "node:path";
import { tmpdir } from "node:os";
import { Script } from "node:vm";
import { generateCatalogue } from "../scripts/inspector/spec-gen";
import moves from "./fixtures/r7-assertion-moves.json";
import { revision, runPreviousEditor } from "./helpers/previous-editor";
import ts from "typescript";
import { expect, it } from "vitest";
import { choiceInputs, productionIds, styleRowIds } from "./helpers/catalogue-rows";
import { allControlsOf, inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { styleMembers } from "../src/admin/leadgen/inspector/spec/exact-style";
import { miniDocument } from "./helpers/mini-dom";
import { sample } from "./helpers/catalogue-edits";
import { openCatalogue } from "./helpers/catalogue-store";

const api = join(import.meta.dirname, "..");
const git = (...args: string[]) => execFileSync("git", args, { cwd: api, encoding: "utf8", maxBuffer: 64 << 20 });

// Also compare local initializers referenced by the matcher. Merely keeping
// "toEqual(approved)" would allow assigning the candidate to approved.
function expectedValues(call: ts.CallExpression) {
  const names = new Set<string>();
  function collect(n: ts.Node) {
    if (ts.isIdentifier(n) && !(ts.isPropertyAccessExpression(n.parent) && n.parent.name === n) &&
        !(ts.isPropertyAssignment(n.parent) && n.parent.name === n)) names.add(n.text);
    ts.forEachChild(n, collect);
  }
  const values = new Map<string, string>();
  if (!call.expression.getText().startsWith("expect(")) return values;
  call.arguments.forEach(collect);
  for (let scope = call.parent; scope && names.size; scope = scope.parent) {
    if (!ts.isBlock(scope) && !ts.isSourceFile(scope)) continue;
    for (const statement of scope.statements) {
      if (!ts.isVariableStatement(statement)) continue;
      for (const d of statement.declarationList.declarations) {
        if (ts.isIdentifier(d.name) && names.delete(d.name.text)) values.set(d.name.text, d.getText());
      }
    }
  }
  return values;
}

// Record whole calls, including the subject, modifiers, matcher and expected
// value. Comments and text literals containing a copy of a check do not count.
function assertions(file: string, source: string, declarations?: Set<string>) {
  const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const out: { line: number; text: string; condition: string; values: Map<string, string> }[] = [];
  function condition(call: ts.Node) {
    const guards: string[] = [];
    for (let n = call.parent; n; n = n.parent) {
      if (ts.isCallExpression(n) && /^(?:describe|test|it)\.(?:skip|skipIf|runIf|only|todo)\b/.test(n.expression.getText(ast))) {
        guards.push(n.expression.getText(ast));
      }
      if (ts.isIfStatement(n) && /^(?:false|0)$/.test(n.expression.getText(ast))) guards.push("unreachable");
      if (ts.isBlock(n) && n.statements.some(s => s.end < call.pos && ts.isReturnStatement(s))) guards.push("returned");
    }
    return guards.join("/");
  }
  function visit(n: ts.Node) {
    if (ts.isVariableDeclaration(n)) declarations?.add(n.getText(ast));
    if (ts.isCallExpression(n) && /^(?:expect(?:TypeOf)?|assert\w*)(?:[.(]|$)/.test(n.expression.getText(ast))) {
      const parent = n.parent;
      if (!((ts.isPropertyAccessExpression(parent) || ts.isElementAccessExpression(parent) || ts.isCallExpression(parent)) &&
          parent.expression === n)) {
        out.push({ line: ast.getLineAndCharacterOfPosition(n.getStart()).line + 1, text: n.getText(ast), condition: condition(n), values: expectedValues(n) });
        return;
      }
    }
    ts.forEachChild(n, visit);
  }
  visit(ast);
  return out;
}

// The keys are locations in the immutable production blob. A rule is an
// alternative to a specific assertion, never permission to omit it. Each
// reviewed V2 expression must occur in full, in order, under the same guards.
type Rule = { reason: string; require: string[] };
const alternatives: Record<string, Record<number, Rule>> = moves.alternatives;
const initializers: Record<string, string[]> = moves.initializers;
function compare(file: string, before: string, current: string) {
  const declarations = new Set<string>();
  const original = assertions(file, before, declarations);
  const candidate = assertions(file, current);
  const moved: number[] = [];
  let cursor = 0;
  for (const { line, text, condition, values } of original) {
    const find = (call: string) => candidate.findIndex((a, i) => i >= cursor && a.text === call && a.condition === condition);
    const match = find(text);
    if (match >= 0) {
      const actual = candidate[match]!.values;
      const names = new Set([...values.keys(), ...actual.keys()]);
      const changed = [...names].filter(name => values.get(name) !== actual.get(name));
      for (const name of changed) {
        if (!initializers[file]?.includes(actual.get(name) ?? ""))
          throw Error(file + ":" + line + " changed expectation " + name);
      }
      if (changed.length) moved.push(line);
      cursor = match + 1;
      continue;
    }
    const rule = alternatives[file]?.[line];
    if (!rule?.require.length || !Object.hasOwn(moves.reasons, rule.reason)) {
      throw Error(file + ":" + line + " missing production assertion " + text.slice(0, 140));
    }
    for (const call of rule.require) {
      const replacement = find(call);
      if (replacement < 0) throw Error(file + ":" + line + " missing reviewed " + rule.reason + " assertion " + call.slice(0, 160));
      for (const declaration of candidate[replacement]!.values.values()) {
        if (!declarations.has(declaration) && !initializers[file]?.includes(declaration))
          throw Error(file + ":" + line + " unreviewed V2 expectation " + declaration.slice(0, 120));
      }
      cursor = replacement + 1;
    }
    moved.push(line);
  }
  return { checked: original.length, moved };
}

function audit() {
  const paths = ["test", "test-ui", "../acceptance-tests", "scripts/acceptance",
    "scripts/dyn-guard", "scripts/p8", "scripts/perf", "scripts/smoke", "scripts/verify"];
  const tree = (ref: string) => new Map(git("ls-tree", "-rz", ref, "--", ...paths).split("\0")
    .filter(s => /\.(?:[cm]?[jt]sx?|sh|py|html)$/.test(s)).map(row => {
      const [meta, path] = row.split("\t");
      return [path!, meta!.split(" ")[2]!];
    }));
  const production = tree(revision), head = tree("HEAD");
  // CI reads HEAD blobs. Also inspect local edits before commit, including
  // deletions and partial restores in an otherwise changed file.
  const dirty = new Set(git("diff", "--no-renames", "--name-only", "-z", "HEAD", "--", ...paths).split("\0"));
  const moved = new Map<string, number[]>();
  const failures: string[] = [];
  let checked = 0, changed = 0;
  for (const [file, blob] of production) {
    const path = join(api, file);
    const edited = dirty.has(relative(join(api, ".."), path));
    if (!edited && head.get(file) === blob) continue;
    try {
      if (!head.has(file) || !existsSync(path)) throw Error("Removed production file " + file);
      const before = git("cat-file", "blob", blob);
      const current = edited ? readFileSync(path, "utf8") : git("cat-file", "blob", head.get(file)!);
      if (before === current) continue;
      if (!/\.[cm]?[jt]sx?$/.test(file)) throw Error("Changed non-TS fixture " + file);
      const result = compare(file, before, current);
      checked += result.checked;
      changed++;
      if (result.moved.length) moved.set(file, result.moved);
    } catch (error) { failures.push(String(error)); }
  }
  console.info(production.size, "sources,", changed, "changed,", checked, "production assertions,",
    [...moved.values()].flat().length, "moved in", moved.size, "files");
  return { failures, files: [...moved.keys()] };
}

let inspected: ReturnType<typeof audit> | undefined;
const inspection = () => inspected ??= audit();

it("I4 retains production assertions in order, including duplicates and reviewed V2 alternatives", () => {
  expect(inspection().failures).toEqual([]);
}, 30000);

const widgetFile = "test/inspector-engine-widgets.test.ts";
const productionWidgets = () => git("show", revision + ":./" + widgetFile);
const count = "expect(widgets).toHaveLength(94)";
it.each([
  ["removed assertion", "// " + count],
  ["disabled assertion", "if (false) " + count],
  ["loosened matcher", "expect(widgets.length).toBeGreaterThan(0)"],
  ["candidate-derived expectation", "expect(widgets).toHaveLength(inspectorWidgets().length)"],
])("I4 rejects a %s even at a reviewed production location", (_, replacement) => {
  const source = productionWidgets();
  expect(source).toContain(count);
  expect(() => compare(widgetFile, source, source.replace(count, replacement!))).toThrow("missing reviewed");
});

it("I4 rejects a candidate-derived local even when the production matcher stays verbatim", () => {
  const file = "test/inspector-engine-catalogue.test.ts";
  const source = git("show", revision + ":./" + file);
  const changed = source.replace(/const approved = generateCatalogue[^;]+;/, "const approved = entries;");
  expect(() => compare(file, source, changed)).toThrow("changed expectation approved");
});

it("I4 accepts additions and full or partial verbatim restores without a replay entry for a restored file", () => {
  const source = productionWidgets();
  const extra = source.replace(count, "expect(widgets[0]).toBeDefined();\n    " + count);
  expect(compare(widgetFile, source, extra).moved).toEqual([]);
  const changed = extra.replace(count, "expect(widgets).toHaveLength(95)");
  expect(compare(widgetFile, source, changed).moved).toEqual([15]);
});

it("I4 rejects a move that swaps production assertions or drops a duplicate", () => {
  const source = productionWidgets();
  const ids = "expect(widgets.map(({ id }) => id)).toEqual(WIDGET_IDS)";
  const swapped = source.replace(count, ids).replace(ids + ";\n    expect(widgets.map(({ id, lane })", count + ";\n    expect(widgets.map(({ id, lane })");
  expect(() => compare(widgetFile, source, swapped)).toThrow("missing production");
  const duplicate = source.replace(count, count + "; " + count);
  expect(() => compare(widgetFile, duplicate, source)).toThrow("missing reviewed");
});

it("I4 runs every moved case with the production editor and the current server", () => {
  const directory = mkdtempSync(join(tmpdir(), "r7-client-"));
  try {
    const { files, failures } = inspection();
    expect(failures).toEqual([]);
    if (!files.length) return;
    const report = runPreviousEditor(directory, files);
    if (existsSync(join(api, "../../kodigital-homepages-cms-builder-evidence/W0/live-copy/sections.json"))) {
      expect(report.passed).toBe(report.total);
    }
    expect(report.passed + report.skipped).toBe(report.total);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}, 30 * 60_000);

// This fingerprint is independent of the layout transformer. A broken
// transformer cannot rename a row or nest it on both sides and still pass.
it("I4 pins the approved labels, order and nesting independently of the candidate generator", () => {
  const directory = join(api, "../../funnel-cms-plan/lanes/FINAL/catalogue/specs");
  const shipped = join(api, "src/admin/leadgen/inspector/catalogue.generated.ts");
  const text = readFileSync(shipped, "utf8");
  expect(createHash("sha256").update(text).digest("hex")).toBe("d3e88c11ac2709629437f1142d1babf62f4d60cf0c2105c648b7d1091d7c99da");
  if (existsSync(directory)) expect(generateCatalogue(directory).text).toBe(text);
});

// The binding tests for these five panels use the mapping to find the
// controls. Check the mapping itself against the original card dimensions.
it("I4 preserves the production width and height IDs in the combined preset rows", () => {
  for (const entry of ["part-choice", "part-multi-select", "part-picture-answers", "part-car", "part-yes-no"]) {
    const prefix = entry + "/style/";
    const parent = prefix + (entry === "part-yes-no" ? "more-style/height" : "answer-height");
    const axes = { width: prefix + "exact-card-width", height: prefix + "exact-card-height" };
    expect(productionIds(entry)).toEqual(expect.arrayContaining(Object.values(axes)));
    expect(styleMembers[parent], parent).toMatchObject(axes);
  }
});

// A deleted control must not also disappear from the expected inventory.
it("I4 rejects an incomplete candidate inventory even if the panel and mapping agree", () => {
  const entry = "part-multi-select";
  const missing = entry + "/style/gap-between-answers";
  const ids = allControlsOf([entry]);
  expect(() => styleRowIds(entry, ids.filter(id => id !== missing))).toThrow(missing);
});

// Use the actual panel and bootstrap. Selection changes flush through
// applyEdits, then the section PATCH validator and GET reload exercise the
// same saved values as Studio. Each control gets a distinct probe.
it.each([
  ["part-choice", "ButtonAnswerGroup"],
  ["part-multi-select", "MultiChoiceCardGroup"],
] as const)("I4 applies, saves and reopens every moved numeric input on %s", async (entry, type) => {
  const db = await openCatalogue();
  try {
    const html = renderInspectorV2({ live: true, quoteId: null, sectionPublicId: db.section.public_id }, { entries: [entry] });
    const script = new Script(inspectorClientScript() + "\nwindow.__LG_INSPECTOR__");
    function open(record: object) {
      const document = miniDocument(html);
      const client = script.runInNewContext({ window: { document }, document });
      client.populate(entry, record);
      const panel = document.querySelector('[data-insp-entry="' + entry + '"]')!;
      expect(panel.querySelectorAll("[data-insp-control]").map(field => field.getAttribute("data-insp-control")))
        .toEqual(styleRowIds(entry));
      expect(panel.querySelectorAll('[data-insp-widget-slot="exact-style"] select[aria-label="Element"]')).toHaveLength(1);
      const inputs = choiceInputs(document, entry);
      expect(client.collect(record)).toEqual({ record, changed: false });
      return { client, document, inputs };
    }
    // A fixed height can migrate the minimum to the responsive store.
    // Verify the original minimum on its own and again after the other edits.
    const initial = sample(type, entry);
    const first = open(initial);
    const minimum = first.inputs.find(row => row.id.endsWith("/minimum-answer-height"))!;
    minimum.input.value = String(minimum.value);
    minimum.input.fire("change");
    first.client.populate(entry, null);
    const part = await db.save("part", initial, "props");
    expect(part.props.dyn.choice_look.min_height).toBe(57);
    const before = JSON.stringify(part);
    const { client, inputs } = open(part);
    const controls = allControlsOf([entry]);
    const rows = styleRowIds(entry, controls);
    const moved = controls.filter(id => !rows.includes(id) && !id.endsWith("/more-style/height"));
    expect(inputs.map(row => row.id).sort()).toEqual(moved.sort());
    for (const { input, value, id } of inputs) {
      if (id === minimum.id) {
        expect(input.value).toBe("57");
        continue;
      }
      input.value = String(value);
      input.fire("change");
    }
    const edit = client.collect(part);
    expect(edit.changed).toBe(true);
    expect(JSON.stringify(part)).toBe(before);
    client.populate(entry, null);
    expect(part).toEqual(edit.record);
    const saved = await db.save("part", part, "props");
    expect(saved.props.dyn.choice_look).toMatchObject({
      card_width: 173, card_height: 89, corner_radius: 13, picture_width: 72, picture_height: 56,
    });
    expect(saved.props.choice_text.size_px).toBe(21);
    const reopened = open(saved);
    for (const { input, id, value } of reopened.inputs) expect(input.value, id).toBe(String(value));
    // Simulate a missing input with the entire mapping and binding registry
    // intact. The same observer used in the source test must reject it.
    const { input, id } = reopened.inputs[0]!;
    input.parentNode!.removeChild(input);
    expect(() => choiceInputs(reopened.document, entry)).toThrow(id);
  } finally {
    db.close();
  }
}, 30000);
