import { existsSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, it } from "vitest";
import { bindingCensus, inspectorBindings } from "../scripts/dyn-look/binding-census";
import { bindingEvidence, bindingProblems } from "../scripts/dyn-look/binding-evidence";
import { mapUniverse } from "../scripts/dyn-look/map-list";
import { SPEC_FILES } from "../src/admin/leadgen/inspector/spec";
import { PENDING_CONTROLS } from "../src/admin/leadgen/inspector/spec/pending";
import { MAP_ROWS, assertBindingFields } from "../src/public/leadgen/look/map/index";
import { requireNone, source, suite } from "./helpers/dyn-t458-release";

describe("piece 1", () => {
  it("T458.1-1 P01:CRA-120 S4 projects field arrays with the strict writer proof", () => {
    const projection = suite("s4-map").split("export function projectionProblems")[1]?.split("export function")[0] ?? "";
    const issues: string[] = [];
    const fields = MAP_ROWS.filter(r => r.look_kind === "value" && r.binding.fields?.length);
    for (const row of fields) {
      try {
        assertBindingFields(row);
        issues.push(...bindingProblems(row));
        const proof = bindingEvidence(row);
        for (const field of row.binding.fields!) {
          if (!proof?.paths.includes(field.path)) issues.push(row.control + " " + field.path);
        }
      } catch (e) { issues.push(String(e)); }
    }
    if (/if\s*\(!r\.binding\?\.path\)/.test(projection) || !/bindingProblems\(|bindingEvidence\(|strictProblems\(/.test(projection))
      issues.push("S4 requires a single path or bypasses strict evidence");
    requireNone("Project old fields of " + fields.length + " multi-field rows", issues, "strict evidence for each destination");
  });

  it("T458.1-3 P01:FL-7 G2 maps the full I5 inventory without G1 exceptions", () => {
    const faults: string[] = [];
    const controls = new Set(mapUniverse().map(u => u.control));
    for (const row of MAP_ROWS) {
      if (!controls.delete(row.control)) faults.push(row.control + " duplicate or unknown");
      if (row.kind === "look") {
        if (!row.look.length || !row.role) faults.push(row.control + " missing destination");
        faults.push(...bindingProblems(row));
      } else if (!row.kind || !row.why?.trim()) faults.push(row.control + " unmapped");
    }
    const inventory = "src/public/leadgen/look/i5-g1-unmapped.txt";
    const list = (existsSync(inventory) ? source(inventory) : "").split(/\r?\n/).filter(s => s.trim() && !s.startsWith("#"));
    requireNone("Compare I5 with inspector", [...faults, ...controls, ...list], "one complete mapping per control, no exceptions");
  });

  it("T458.1-8 P01:P01-REG-SC14-PLANS SC14 proves the registered plan height action", () => {
    const actions = [...bindingCensus([]).controls.values()].filter(c => c.binding?.kind === "action");
    const height = actions.filter(c => c.binding?.kind === "action" && /plan/i.test(c.entry + c.binding.action) && /height/i.test(c.control + c.binding.action));
    const faults = height.length ? [] : ["no plan height action"];
    for (const c of height) {
      const paths = bindingEvidence(c)?.paths;
      if (!paths?.some(p => /height/i.test(p))) faults.push(c.control + " has no height writer");
    }
    const test = suite("sc14-evidence");
    const pin = /actions\.filter\(c => bindingEvidence\(c\)\)\)\.toHaveLength\((\d+)\)/.exec(test);
    if (pin && (+pin[1]! === 121 || +pin[1]! !== actions.filter(c => bindingEvidence(c)).length)) faults.push("SC14 pins " + pin[1]);
    requireNone("Select plan height", faults, "registered height evidence and a current SC14 count");
  });

  it("T458.1-9 P01:R7-453 shared reasons belong only to pending controls", () => {
    const pending = new Set(SPEC_FILES.flatMap(s => s.pending));
    const bound = inspectorBindings();
    requireNone("Join pending reasons to inspector", Object.entries(PENDING_CONTROLS)
      .filter(([id, reason]) => bound[id] || !pending.has(id) || !reason.trim() || /Lane 3 will bind/i.test(reason))
      .map(([id]) => id), "only current pending IDs with current reasons");
  });

  it("T458.2-10 order:110 P05_FINAL alone opens every held item-break case", () => {
    const guard = suite("p05-item-breaks").match(/const HELD\s*=\s*([^,;]+)/)?.[1];
    if (!guard) throw new Error("Read item-breaks HELD — missing guard, expected the release flag truth table");
    const faults: string[] = [];
    for (const final of ["0", "1", undefined]) for (const held of ["0", "1", undefined]) {
      const env = { P05_FINAL: final, P05_RUN_HELD: held };
      if (runInNewContext(guard, { process: { env } }) !== (final !== "1" && held !== "1"))
        faults.push("FINAL=" + final + " RUN_HELD=" + held);
    }
    requireNone("Run held cases", faults, "either switch set to 1 enables the suite");
  });

  it("T458.2-12 P01:ST-025 X23 uses a monotonic elapsed timer in I4", () => {
    const lines = suite("i4-four-places").split("\n");
    requireNone("Scan I4 clock", lines.filter(line => /\bDate\.now\s*\(|new Date\(\)/.test(line)), "no wall-clock reads");
  });
});

import { LOOK_SHAPE, ROLES, lookKeyOffered } from "../src/public/leadgen/look/index";
import { checkOf, phaseKeys } from "../scripts/dyn-look/check7";
import { gaps, offers, targets } from "./helpers/dyn-t458-keys";

describe("piece 2", () => {
  const offered = targets.flatMap(role => offers(role).map(key => role.id + " " + key));
  const missing = (tests: RegExp[]) => tests.filter(re => !offered.some(s => re.test(s))).map(String);
  it("T458.1-5 P01:TR-148 part kinds, sign, ratio, stagger and open/stuck readers", () => {
    const failures = missing([/fold.*(sign|marker)|fold.*place.variant/, /[._]ratio\b/, /stagger/, /state\.open\./, /state\.stuck\./]);
    for (const role of targets.filter(r => new Set(r.elements.map(e => e.part)).size > 1)) {
      for (const key of offers(role).filter(k => k === "place.variant" || k === "place.region")) {
        if (!checkOf(key)) failures.push(role.id + " " + key);
      }
    }
    requireNone("Open part options", failures, "offered options with check 7 readers");
  });
  it("T458.1-6 P01:NT-33 withdrawn options are available and measurable", () => {
    const failures = missing([/anchor/, /state\.\w+\.effect/, /[._]ratio\b/, /tint/, /auto_?ink/, /state\.stuck\..*(inset|top|bottom)/]);
    const size = JSON.stringify(Object.entries(LOOK_SHAPE.values).filter(([k]) => /size|width|height/.test(k)));
    for (const unit of ["rem", "em"]) if (!size.includes('"' + unit + '"')) failures.push(unit);
    for (const key of ["place.variant", "place.region"]) {
      const spec = LOOK_SHAPE.values[key];
      const roles = Object.keys(typeof spec === "object" ? spec.enum_per_role ?? {} : {});
      for (const id of roles) {
        const role = ROLES.find(r => r.id === id);
        if (!role || !lookKeyOffered(id, key) || !phaseKeys(role).keys.includes(key) || !checkOf(key)) failures.push(id + " " + key);
      }
      if (key === "place.variant" && roles.length < 7 + 9) failures.push(roles.length + " variant sets (7 at START, 9 withdrawn)");
    }
    if (!LOOK_SHAPE.field_forms?.indexed_markup.some(f => /row/.test(f.key))) failures.push("per-item rows");
    requireNone("Open withdrawn options", failures, "readers and checks for all options");
  });
  it("T458.1-7 P05:TR-146 every offered pair has an expectation and a Check 7 cell", () => {
    const faults = targets.flatMap(gaps);
    if (!offered.length) faults.push("empty offer list");
    requireNone("Join " + offered.length + " offered pairs to expectations", faults, "no missing keys");
  });
});

// The seven blocking rules from REQUESTS 3645. Keep the clean control and the
// single mutation together, as in p05-asold-planted. No production records.
describe("piece 3", () => {
  it("T458.2-11 order:219 each rehearsal blocker catches its own planted fault", () => {
    const clean = () => ({
      settings: ["part", "question", "popup", "old"], clicked: ["part", "question", "popup", "old"],
      starts: ["phone", "refused neighbour", "empty", "reset", "next field", "overlap"],
      sha: "release", ship: "release", loaded: ["look"], results: ["look"],
      passed: 8, applicable: 8, unresolved: 0, dry: true, minutes: 21, trial: true,
      ledger: [{ owner: "P05", time: "18:00" }], boxes: { page: 44, canvas: 44, preview: 44, play: 44 },
    });
    type Run = ReturnType<typeof clean>;
    function faults(r: Run) {
      const red: number[] = [];
      if (r.settings.some(s => !r.clicked.includes(s))) red.push(14);
      if (clean().starts.some(s => !r.starts.includes(s))) red.push(15);
      if (r.ship !== r.sha || r.loaded.some(s => !r.results.includes(s)) || r.passed !== r.applicable || r.unresolved) red.push(17);
      if (!r.dry) red.push(18);
      if (r.minutes > 20 && !r.trial) red.push(19);
      if (r.ledger.some(l => !l.owner || !l.time)) red.push(22);
      if (Object.values(r.boxes).some(h => h !== r.boxes.page)) red.push(23);
      return red;
    }
    const plants: [number, (r: Run) => void][] = [
      [14, r => r.clicked.splice(2, 1)], [15, r => r.starts.pop()], [17, r => { r.ship = "old"; }],
      [17, r => r.results.pop()], [17, r => r.passed--], [17, r => r.unresolved++],
      [18, r => { r.dry = false; }], [19, r => { r.trial = false; }],
      [22, r => { r.ledger[0]!.owner = ""; }], [23, r => r.boxes.play++],
    ];
    const failed = faults(clean()).map(n => "clean " + n);
    for (const [rule, plant] of plants) {
      const run = clean();
      plant(run);
      if (faults(run).join() !== String(rule)) failed.push("plant " + rule);
    }
    requireNone("Plant release faults", failed, "only the damaged rule to turn red");
  });

  it("T458.3-17 P01:CRA-067 S2 owns X34 X46 and RH for all four places", async () => {
    const places = await import("./helpers/dyn-look-places");
    const shared = places as unknown as Record<string, unknown>;
    const normalize = shared.approvedSinceBase ?? shared.normalizeBytes ?? shared.normaliseBytes ?? shared.X34;
    const failures: string[] = [];
    const s9 = suite("s9-custom-css");
    if (/(?:const|function) (?:X34|X46|RH)\b/.test(s9)) failures.push("local S9 replacements");
    if (typeof normalize !== "function") failures.push("no shared approvedSinceBase(html)");
    else {
      const role = ":root{--lg-dyn-role-ink:#222}";
      const dim = '#lg-funnel-root .lg-btn[aria-disabled="true"]{opacity:.4}';
      const font = (w: number) => "<style>@font-face{font-family:'Poppins';font-style:normal;font-weight:" + w +
        ';src:url(face)}</style><link rel="preload" as="font" type="font/woff2" crossorigin href="/lg/runtime/lgfonts/poppins-' + w + '.a.woff2"><meta name="robots">';
      for (const [from, to] of [
        ['<b data-lg-step-on="" data-lg-progress-fill>Keep</b>', "<b>Keep</b>"],
        [role + dim + role, role + dim], [dim + role, dim + role], [role + dim + role.replace("222", "333"), role + dim + role.replace("222", "333")],
        [font(300), '<meta name="robots">'], [font(800), '<meta name="robots">'], [font(900), '<meta name="robots">'],
        [font(400), font(400)], ["<b data-lg-progress-other>", "<b data-lg-progress-other>"],
      ] as const) if (normalize(from) !== to) failures.push(from);
    }
    requireNone("Normalize BASE bytes", failures, "only approved changes in the shared places helper");
  });

  it("T458.3-18 P01:OM2-07 every BASE omission retains identity, reason and closure", () => {
    const capture = source("scripts/dyn-look/corpus-hashes.ts");
    const i1 = suite("i1-identity");
    const problems: string[] = [];
    if (/if\s*\(!CORPUS\)[\s\S]{0,400}it\.skip/.test(i1)) problems.push("missing snapshot skips I1");
    const loop = capture.slice(capture.indexOf("for (const item of corpusItems"));
    if (/catch\s*\{[^}]*skipped\+\+;\s*continue;/.test(loop)) problems.push("discarded BASE exception");
    if (!/reason|message/i.test(loop) || !/item\.id|itemId\(/.test(loop) || !/closed|closure|resolved/i.test(loop + i1))
      problems.push("no per-item closure check");
    requireNone("Capture a BASE draw failure", problems, "ID, reason and checked closure, missing corpus fails");
  });
});
