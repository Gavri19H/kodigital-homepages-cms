// R-d (S2 spec-fix1; CONTRACT §8 B3 "settings save where edited"; owner decision D9, approved 12-17: "the funnel's own
// edit wins for values edited after the release; every stored value today draws exactly as now").
// Class: in the QUOTE editor (a funnel's editor) of a funnel that uses a saved theme (theme_json = {theme_id}), every
// theme-screen control that edits a saved-theme value, and the look panel's funnel-scope save, are saved the way the
// editor saves them (the control set on the page, then the page's own Save; helpers/dyn-look-b3.ts runs the page's own
// scripts against the real admin router) and checked: (1) the request stores the value on the FUNNEL, in its theme_json
// beside theme_id; (2) the saved theme record stays byte-identical; (3) this funnel draws the new value (as it draws
// with the value on the saved theme); (4) another funnel on the same saved theme keeps its page bytes; (5) opening the
// editor and saving nothing writes nothing and every page draws as before.
// The value each control is set to: the first the control offers (option, choice or number) that the saved theme's own
// validator accepts and that changes the funnel's page; a control none of whose values changes the page is still
// checked on (1), (2) and (4).
// describe("planted"): a writer that still PATCHes the saved theme from the funnel's editor → the check is red.
import { describe, expect, it, vi } from "vitest";
import { renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { savedThemeProviderScript, THEME_SCREEN_ENTRIES } from "../src/admin/leadgen/inspector/screen-host";
import { SAVED_BUTTON_DEFAULT_ROWS, SAVED_THEME_DEFAULT_ROWS } from "../src/admin/leadgen/inspector/spec/screens-theme";
import { lookPanelKinds } from "../src/admin/leadgen/look-panel/model";
import { lookKeyOffered } from "../src/public/leadgen/look/index";
import {
  b3Setup, masked, openQuoteEditor, referencePage, saveProblems, type B3Harness, type Expected, type Plant,
} from "./helpers/dyn-look-b3";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });

type Obj = Record<string, unknown>;
// Not a value a funnel draws: Library › Theme name renames the saved theme itself (reported to the S2 lead).
const NOT_A_FUNNEL_VALUE = ["theme-library/library/theme-name"];

/** The theme screens' controls that edit a saved-theme value (owner "theme" in the saved-theme format the quote editor
 *  serves to a funnel that only names a saved theme: the spec bindings plus themeScreenClientScript("theme")'s rows). */
function themeScreenControls(): { entry: string; id: string }[] {
  const doc = miniDocument("<html><body>" + renderInspectorV2({ live: true, quoteId: null, sectionPublicId: null },
    { entries: [...THEME_SCREEN_ENTRIES] }) + "</body></html>");
  const bindings: Record<string, { owner?: unknown; kind?: unknown }> = { ...(JSON.parse(doc.getElementById("lg-inspector-bootstrap")!
    .textContent) as { bindings: Record<string, Obj> }).bindings, ...SAVED_BUTTON_DEFAULT_ROWS, ...SAVED_THEME_DEFAULT_ROWS };
  return THEME_SCREEN_ENTRIES.flatMap(entry => [...new Set(doc.querySelectorAll(`[data-insp-entry="${entry}"] [data-insp-control]`)
    .map(n => n.getAttribute("data-insp-control")!))]
    .filter(id => bindings[id]?.owner === "theme" && bindings[id]?.kind !== "readonly").map(id => ({ entry, id })));
}
const ALL = themeScreenControls();
// T127: the bar's track is the Chart colours' own setting; in the quote editor it stands there alone, not in Progress too.
const ELSEWHERE = ["theme-progress/look/track-same-colour-as-chart-colours-track"];
const CONTROLS = ALL.filter(c => !NOT_A_FUNNEL_VALUE.includes(c.id) && !ELSEWHERE.includes(c.id));
const LOOK_KEY = "box.corners.all";
const KINDS = lookPanelKinds().map(k => k.role);

type Outcome = { problems: string[]; drawn: boolean };
type Candidate = { label: string; apply(): void };
/** The values a control offers on the page, as a person would set them: an unpressed option or picture button, a button
 *  of a settings group, another option of a select, a flipped tick, a number inside the field's own bounds, a text
 *  (a colour code in a colour box, a font file name in a font file box). `rows`: the control's row and the rows it
 *  draws (data-insp-covered-by). */
function candidates(rows: MiniNode[]): Candidate[] {
  const out: Candidate[] = [];
  const all = (selector: string) => rows.flatMap(r => r.querySelectorAll(selector));
  const buttons = [...all("[data-insp-option]"), ...all('[data-insp-widget-slot] button[aria-pressed="false"]'),
    ...all('[data-insp-widget-slot="dyn-group"] button')];
  for (const b of new Set(buttons)) {
    if (!b.disabled && b.getAttribute("aria-pressed") !== "true") {
      out.push({ label: `press ${b.getAttribute("data-insp-option") ?? b.textContent.trim()}`, apply: () => { b.click(); } });
    }
  }
  for (const s of all("select")) {
    const now = s.value;
    for (const v of s.querySelectorAll("option").filter(o => !o.disabled).map(o => o.value)) {
      if (v !== now) out.push({ label: `choose ${v}`, apply: () => { s.value = v; s.fire("input"); s.fire("change"); } });
    }
  }
  for (const i of all("input")) {
    const type = (i.getAttribute("type") ?? "text").toLowerCase();
    if (i.disabled || type === "hidden" || type === "file") continue;
    if (type === "checkbox") { const on = !i.checked; out.push({ label: `tick ${on}`, apply: () => { i.checked = on; i.fire("change"); } }); continue; }
    const set = (v: string) => () => { i.value = v; i.fire("input"); i.fire("change"); };
    if (type !== "number") {
      const texts = i.hasAttribute("data-insp-media-key") ? ["fonts/b3-edit.woff2"]
        : /^#[0-9a-f]{3,8}$/i.test(i.value) ? ["#123456", "#C0FFEE"] : ["B3 edit", "#123456"];
      for (const v of texts) if (v !== i.value) out.push({ label: `type ${v}`, apply: set(v) });
      continue;
    }
    const num = (name: string) => i.getAttribute(name) === null ? NaN : Number(i.getAttribute(name));
    const min = num("min"), max = num("max"), step = num("step") || 1, now = i.value === "" ? NaN : Number(i.value);
    const values = [now + step, now - step, min + step, min, max, 12, 32, 300, 2].filter(v => Number.isFinite(v)
      && String(v) !== i.value && !(v < min) && !(v > max));
    for (const v of [...new Set(values)]) out.push({ label: `type ${v}`, apply: set(String(v)) });
  }
  return out;
}

/** One theme-screen control: opened in A's quote editor, set, saved with the page's Save, checked. */
async function controlCase(h: B3Harness, entry: string, id: string, plant?: Plant): Promise<Outcome> {
  const ed = await openQuoteEditor(h, plant);
  ed.inspector.screens.open(entry);
  await ed.settle();
  const panel = ed.document.querySelector(`[data-insp-entry="${entry}"]`);
  const field = panel?.querySelector(`[data-insp-control="${id}"]`);
  if (!panel || !field) return { problems: [`the control ${id} is not on the quote editor's ${entry} screen`], drawn: false };
  const rows = [field, ...panel.querySelectorAll(`[data-insp-covered-by="${id}"]`)];
  const tried: string[] = [];
  let chosen: { expected: Expected; ref: string; apply(): void } | undefined, fallback: typeof chosen;
  let drawn = 0;
  for (const c of candidates(rows)) {
    if (drawn === 6) break;
    c.apply();
    const edits = ed.inspector.collectOwners().filter(e => e.owner !== "screen");
    if (!edits.length) { tried.push(`${c.label}: nothing to save`); continue; }
    const expected: Expected = edits.flatMap(e => e.paths.map(p => [p.split("."),
      p.split(".").reduce<unknown>((v, k) => v !== null && typeof v === "object" ? (v as Obj)[k] : undefined, e.record)] as Expected[number]));
    // Back to the theme's own default is a reset, not a value edited here: not this rule's value.
    if (expected.some(([, v]) => v === undefined || v === null)) { tried.push(`${c.label}: a reset`); continue; }
    drawn++;
    const ref = await referencePage(h, expected);
    if ("refused" in ref) { tried.push(`${c.label}: the saved theme refuses it (${ref.refused.slice(0, 120)})`); continue; }
    const pick = { expected, ref: ref.page, apply: c.apply };
    if (masked(ref.page) !== masked(h.pageA0)) { chosen = pick; break; }
    fallback ??= pick;
  }
  chosen ??= fallback;
  if (!chosen) {
    // A widget whose browser part needs what mini-dom cannot run (the readability fix reads the live colour rows): the
    // page's own record provider for its owner writes a colour code at the colour path the widget owns, as Save does.
    const binding = ed.bindings()[id] as { owner?: string; owns?: string[] } | undefined;
    const provider = binding?.owner ? ed.providers.get(binding.owner) : undefined;
    const path = binding?.owns?.find(p => /colour$/.test(p));
    if (provider && path) {
      const keys = path.split("."), expected: Expected = [[keys, "#123456"]];
      const ref = await referencePage(h, expected);
      if ("refused" in ref) return { problems: [`the saved theme refuses the test's value: ${ref.refused}`], drawn: false };
      const record = structuredClone(await provider.read()) as Obj;
      let node = record;
      keys.slice(0, -1).forEach(k => { node = (node[k] !== null && typeof node[k] === "object" ? node[k] : (node[k] = {})) as Obj; });
      node[keys[keys.length - 1]!] = "#123456";
      return saveProblems(h, ed, expected, ref.page, async () => {
        try { await provider.write(record, [path]); return []; } catch (e) { return [`(1) the editor's Save failed (${binding!.owner}): ${(e as Error).message}`]; }
      });
    }
    return { problems: [`the test found no value to set on ${id} (${tried.join("; ") || "no input"})`], drawn: false };
  }
  chosen.apply();
  return saveProblems(h, ed, chosen.expected, chosen.ref, async () =>
    (await ed.inspector.saveOwners()).failed.map(f => `(1) the editor's Save failed (${f.owner}): ${f.message}`));
}

/** The look panel (Part defaults › Answers) in A's quote editor: one element kind opened, LOOK_KEY set, Save pressed. */
async function lookCase(h: B3Harness, role: string, plant?: Plant): Promise<Outcome> {
  const ed = await openQuoteEditor(h, plant);
  ed.inspector.screens.open("part-defaults");
  await ed.settle();
  const kind = ed.document.querySelector(`[data-look-kind="${role}"]`);
  if (!kind) return { problems: [`the look panel lists no ${role}: ${ed.document.querySelector("[data-look-message]")?.textContent ?? "no panel"}`], drawn: false };
  kind.querySelector(`[data-look-kind-toggle="${role}"]`)!.click();
  await ed.settle();
  const input = kind.querySelector(`[data-look-key="${LOOK_KEY}"]`)?.querySelector('[data-look-input] input[type="number"]');
  if (!input) return { problems: [`the ${role} kind shows no ${LOOK_KEY} number box`], drawn: false };
  input.value = "12";
  input.fire("change");
  const expected: Expected = [[["looks", role, LOOK_KEY], 12]];
  const ref = await referencePage(h, expected);
  if ("refused" in ref) return { problems: [`the saved theme refuses the test's value: ${ref.refused}`], drawn: false };
  return saveProblems(h, ed, expected, ref.page, async () => {
    kind.querySelector("[data-look-save]")!.click();
    await ed.settle();
    const status = kind.querySelector("[data-look-status]")?.textContent ?? "";
    return status === "Saved." ? [] : [`(1) the look panel's Save says: ${status || "nothing"}`];
  });
}

const drawnNothing: string[] = [];
describe("R-d: a theme-screen control saved in the quote editor stays with that funnel (B3, D9)", () => {
  it("the class: the theme screens' saved-theme controls, and the look panel's element kinds", () => {
    expect(ALL.filter(c => NOT_A_FUNNEL_VALUE.includes(c.id)).map(c => c.id)).toEqual(NOT_A_FUNNEL_VALUE);
    expect(ALL.filter(c => ELSEWHERE.includes(c.id)).map(c => c.id)).toEqual(ELSEWHERE);
    expect(CONTROLS.length).toBeGreaterThan(0);
    expect(KINDS.length).toBeGreaterThan(0);
    for (const role of KINDS) expect(lookKeyOffered(role, LOOK_KEY), role).toBe(true);
    console.log(`[R-d] class: ${CONTROLS.length} theme-screen controls, ${KINDS.length} look panel kinds`);
  });

  for (const { entry, id } of CONTROLS) {
    it(`${id}: stored on the funnel beside theme_id, saved theme untouched, drawn here only`, async () => {
      const outcome = await controlCase(await b3Setup(), entry, id);
      if (!outcome.drawn) drawnNothing.push(id);
      expect(outcome.problems).toEqual([]);
    }, 60_000);
  }
});

describe("R-d: the look panel's funnel-scope save in the quote editor stays with that funnel (B3, D9)", () => {
  for (const role of KINDS) {
    it(`look panel › ${role} › ${LOOK_KEY}: stored on the funnel beside theme_id, saved theme untouched, drawn here only`, async () => {
      const outcome = await lookCase(await b3Setup(), role);
      if (!outcome.drawn) drawnNothing.push(`look ${role}`);
      expect(outcome.problems).toEqual([]);
    }, 60_000);
  }
});

describe("R-d: every stored value today draws as before", () => {
  it("opening the quote editor on every theme screen and the look panel and saving nothing writes nothing; both pages keep their bytes", async () => {
    const h = await b3Setup();
    h.reset();
    const ed = await openQuoteEditor(h);
    for (const entry of THEME_SCREEN_ENTRIES) { ed.inspector.screens.open(entry); await ed.settle(); }
    expect(ed.document.querySelectorAll("[data-look-kind]").length).toBe(KINDS.length);
    expect(await ed.inspector.saveOwners()).toEqual({ saved: [], failed: [] });
    await ed.settle();
    expect(ed.writes()).toEqual([]);
    expect(h.themesNow()).toBe(h.themesJson);
    expect([JSON.stringify(h.themeJson(h.a)), JSON.stringify(h.themeJson(h.b))]).toEqual([h.stored.a, h.stored.b]);
    expect(await h.draw(h.a)).toBe(h.pageA0);
    expect(await h.draw(h.b)).toBe(h.pageB0);
    console.log(`[R-d] values that change no drawing on funnel A's page (checked on (1), (2), (4) only): ${drawnNothing.length}`
      + (drawnNothing.length ? ` — ${drawnNothing.join(", ")}` : ""));
  }, 60_000);
});

describe("planted", () => {
  const sentToSavedTheme = (o: Outcome) => o.problems.some(p => /^\(1\) the funnel's editor sent PATCH .*\/themes\//.test(p));
  const themeChanged = (o: Outcome) => o.problems.some(p => p.startsWith("(2) the saved theme record changed"));
  const otherFunnelMoved = (o: Outcome) => o.problems.some(p => p.startsWith("(4) funnel B"));

  it("a theme-screen writer that still PATCHes the saved theme from the funnel's editor → red", async () => {
    const h = await b3Setup();
    // The Themes page's own saved-theme provider (screen-host.ts), registered after the records as on that page: it
    // PATCHes the saved theme. Planted into the funnel's editor.
    const plant: Plant = ([theme, records, host]) => [theme!, records!, savedThemeProviderScript(h.themeId), host!];
    const control = CONTROLS.find(c => c.id === "part-defaults/buttons/background")!;
    expect(control).toBeDefined();
    const outcome = await controlCase(h, control.entry, control.id, plant);
    expect(sentToSavedTheme(outcome)).toBe(true);
    expect(themeChanged(outcome)).toBe(true);
    expect(otherFunnelMoved(outcome)).toBe(true);
  }, 60_000);

  it("a look panel whose quote-editor Save PATCHes the saved theme → red", async () => {
    const h = await b3Setup();
    const from = "start('funnel', row.public_id)";
    const plant: Plant = ([theme, ...rest]) => {
      expect(theme).toContain(from);
      return [theme!.replace(from, "start('theme', row.theme_json.theme_id)"), ...rest];
    };
    const outcome = await lookCase(h, "answer_card", plant);
    expect(sentToSavedTheme(outcome)).toBe(true);
    expect(themeChanged(outcome)).toBe(true);
    expect(otherFunnelMoved(outcome)).toBe(true);
  }, 60_000);
});
