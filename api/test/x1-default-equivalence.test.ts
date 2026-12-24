// X1 (review M7, conductor rule C-31 item 3): a catalogue-default row shows its default pressed when the key is absent
// only where that is what the part really does. For every candidate row (engine.catalogueDefaultCandidates) this
// renders live parts of each type the row edits (fixtures/x1-default-samples.json: the first three parts of each type
// in the prod-snapshot-3 sections; a type with no live part uses a bare part of that type) twice: with the key absent
// and with the catalogue default written. Equal visitor output (renderComponent html, which the Studio canvas also
// draws, and the public part data the visitor runtime reads) on every sample = the rule applies. The verified set
// plus the part-data-only rows judged equal from the visitor runtime's code (PART_DATA_ROWS, X9) must equal
// catalogue-defaults.ts ABSENT_IS_DEFAULT exactly.
import { readFileSync } from "node:fs";
import { afterAll, expect, it, vi } from "vitest";
import { ABSENT_IS_DEFAULT } from "../src/admin/leadgen/inspector/catalogue-defaults";
import * as engine from "../src/admin/leadgen/inspector/engine";
import { renderComponent, renderSectionComponents } from "../src/public/leadgen/components/presets";
import { toPublicComponent } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { highlightCss } from "../src/public/leadgen/dynamic/highlight/client/css";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => vi.unstubAllGlobals());
ensureDynamicRegistered();

type Node = Record<string, unknown>;
const samples = (JSON.parse(readFileSync(new URL("./fixtures/x1-default-samples.json", import.meta.url), "utf8")) as {
  types: Record<string, { node: Node }[]>;
}).types;
// A sample without the thing a setting is about compares nothing with nothing: both sides look alike whatever the option
// (S0-0125: Count up on a number without a live line, Shake on a Yes / No that is no tick box). These parts have the thing.
const TEXTS = ["One", "Two"].map(text => ({ type: "TextBlock", question_id: "q_x1_" + text, props: { role: "body", text } }));
const LIVE = { live_line: { live_line_under: { title: "Your result", line: "Day 120 of 200" } } };
const HAS_THE_THING: Record<string, Node[]> = {
  "part-number": [{ type: "NumberInputQuestion", question_id: "q_x1_live", internal_field: "weight", props: { label: "Weight", dyn: LIVE } }],
  "part-date": [{ type: "DateQuestion", question_id: "q_x1_live", internal_field: "day", props: { label: "Day", dyn: LIVE } }],
  "part-tick-box": [{ type: "TwoButtonYesNo", question_id: "q_x1_tick", internal_field: "terms", props: { label: "I agree", dyn: { tick_box: { must_tick: true } } } }],
  "part-beforeafter": [{ type: "ImageBlock", question_id: "q_x1_compare", props: { logoMediaId: "a/left.webp", alt: "Before", dyn: { compare: { right: "a/right.webp" } } } }],
  "part-foldout": [{ type: "Stack", question_id: "q_x1_fold", props: { dyn: { show_as: { mode: "collapsible" } } }, children: TEXTS }],
  "part-scratch": [{ type: "Stack", question_id: "q_x1_scratch", props: { dyn: { scratch: { cover: "brand_primary" } } }, children: TEXTS }],
  "part-plan-stages": [{ type: "PlanStages", question_id: "q_x1_stages", props: { stages: ["Week 1", "Week 2"].map(tab => ({ tab, title: tab, text: "Start" })) } }],
};
// These two draw something of their own only when filled: a bare or plain-text sample compares nothing with nothing.
const FILLED: Record<string, Node[]> = {
  BigNumber: [{ type: "BigNumber", question_id: "q_x1_big", props: { number: { num: 500 }, label: "Saved", tiles_under_number: [{ value: "1", label: "One" }, { value: "2", label: "Two" }] } }],
  TextBlock: [undefined, "tick_list", "tiles", "cards", "lines"].map((look, i) => ({ type: "TextBlock", question_id: "q_x1_list" + i,
    props: { role: "body", text: "One\nTwo", dyn: { icon_list: { items: [{ title: "One" }, { title: "Two" }] }, ...look && { icon_list_style: { look } } } } })),
};
const typeMap = (JSON.parse(engine.inspectorBootstrapJson().replace(/\\u003c/g, "<")) as { typeMap: Record<string, string> }).typeMap;
const typesOf = new Map<string, Set<string>>();
for (const [key, entry] of Object.entries(typeMap)) {
  const set = typesOf.get(entry) ?? new Set<string>();
  set.add(key.split("?")[0]!);
  typesOf.set(entry, set);
}
const design = getFunnelDesign("default");
/** Is this node a part of the entry, and not another entry's part of the same type (a Yes / No that is no tick box)? */
function isPartOf(entry: string, node: Node): boolean {
  return Object.entries(typeMap).some(([key, of]) => {
    const [type, query] = key.split("?");
    return of === entry && type === node.type && (query ?? "").split("&").filter(Boolean).every(term => {
      const [path, value] = term.split("="), stored = path!.split(".").reduce<any>((at, name) => at?.[name], node);
      return value === undefined ? stored !== undefined : String(stored) === value;
    });
  });
}

function setPath(node: Node, path: string, value: unknown): void {
  const keys = path.split(".");
  let at: Record<string, unknown> = node;
  for (const key of keys.slice(0, -1)) {
    const next = at[key];
    if (next === null || typeof next !== "object" || Array.isArray(next)) {
      if (value === undefined) return;
      at[key] = {};
    }
    at = at[key] as Record<string, unknown>;
  }
  if (value === undefined) delete at[keys.at(-1)!];
  else at[keys.at(-1)!] = structuredClone(value);
}
function visitor(node: Node): [string, string] {
  // On a screen of its own: a part's place (layout.align, layout.width) is drawn around it.
  return [renderComponent(node as never, design) + renderSectionComponents([node] as never, design), JSON.stringify(toPublicComponent(node as never))];
}

export function verdicts() {
  const equal: string[] = [];
  const different: string[] = [];
  const unverifiable: string[] = [];
  const htmlAndData = new Set<string>();
  // Rows with a sample on which another option than the default changes something.
  const shows = new Set<string>();
  // Same html on every sample, but the public part data the visitor runtime reads differs (reported, not applied).
  const htmlOnly: string[] = [];
  for (const candidate of engine.catalogueDefaultCandidates()) {
    const { binding } = candidate;
    const types = [...(typesOf.get(candidate.entry) ?? [])].filter(type =>
      (binding.typePaths && Object.hasOwn(binding.typePaths, type)) || !binding.forTypes || binding.forTypes.includes(type));
    let compared = 0;
    let same = true;
    let htmlSame = true;
    for (const type of types) {
      const path = binding.typePaths?.[type] ?? binding.path;
      if (path.includes("$row")) continue;
      const nodes = [...samples[type]?.map(sample => sample.node) ?? [{ type, question_id: "q_x1_" + type.toLowerCase(), props: {} }],
        ...candidate.entry === "part-highlight" || candidate.entry === "part-iconlist" ? FILLED[type] ?? [] : [],
        ...(HAS_THE_THING[candidate.entry] ?? []).filter(node => node.type === type),
        // Alignment shows on a part narrower than its screen alone: once by its own width, once by its place's.
        ...path === "layout.align" ? [{ design_overrides: { size: { width: "m" } } }, { layout: { width: "m" } }].map(narrow =>
          ({ ...structuredClone(samples[type]?.find(sample => isPartOf(candidate.entry, sample.node))?.node ?? { type, question_id: "q_x1_narrow", props: {} }), ...narrow })) : []];
      for (const live of nodes) {
        const absent = structuredClone(live);
        setPath(absent, path, undefined);
        const written = structuredClone(absent);
        setPath(written, path, candidate.stored);
        let va: [string, string], vb: [string, string];
        try { va = visitor(absent); vb = visitor(written); } catch { continue; }
        compared++;
        if (isPartOf(candidate.entry, live) && binding.valueMap!.some(({ option, stored }) => {
          if (option === candidate.drawn || stored === undefined) return false;
          const other = structuredClone(absent);
          setPath(other, path, stored);
          try { return visitor(other).join("\n") !== va.join("\n"); } catch { return false; }
        })) shows.add(candidate.id);
        if (va[0] !== vb[0]) htmlSame = false;
        if (va[0] !== vb[0] && va[1] !== vb[1]) htmlAndData.add(candidate.id);
        const a = va.join("\n"), b = vb.join("\n");
        if (a !== b) {
          same = false;
          if (process.env.X1_DIFF && candidate.id.includes(process.env.X1_DIFF)) {
            let i = 0;
            while (i < a.length && a[i] === b[i]) i++;
            console.log(candidate.id, type, "| absent:", a.slice(Math.max(0, i - 80), i + 80), "| default:", b.slice(Math.max(0, i - 80), i + 120));
          }
        }
      }
    }
    // Three tiles per row write a mark of their own, and the style sheet gives an unmarked row three as well (highlight/client/css.ts).
    if (candidate.id === "part-highlight/style/tiles-per-row" && highlightCss().includes("repeat(3, minmax(0, 1fr))")) same = true;
    (compared === 0 ? unverifiable : same ? equal : different).push(candidate.id);
    if (compared && !same && htmlSame) htmlOnly.push(candidate.id);
  }
  return { equal, different, unverifiable, htmlOnly, htmlAndData, shows };
}

// X9 (conductor item 2): the rows whose html is equal but whose public part data differs. For each, the visitor
// runtime's reading of the key (or, where no visitor client code reads it, the one renderer that does): "equal" when
// its fallback with the key absent is the catalogue default value, so the row joins ABSENT_IS_DEFAULT; "differs" when
// absent takes another branch (no fallback to the default). [row, verdict, file under src/public/leadgen, code line].
type PartDataRow = [id: string, verdict: "equal" | "differs", file: string, code: string];
const PART_DATA_ROWS: PartDataRow[] = [
  // Answer order: only "shuffled" shuffles; absent = As listed.
  ["part-choice/content/answer-order", "equal", "dynamic/l2/client/only-this.ts", 'order?.order === "shuffled"'],
  ["part-picture-answers/content/answer-order", "equal", "dynamic/l2/client/only-this.ts", 'order?.order === "shuffled"'],
  ["part-multi-select/content/answer-order", "equal", "dynamic/l2/client/only-this.ts", 'order?.order === "shuffled"'],
  // Answer text size: only S / L scale (no client reader of props.choice_text); absent = Medium.
  ["part-choice/style/answer-text-size", "equal", "components/presets.ts", 'if (el.size === "s" || el.size === "l")'],
  ["part-picture-answers/style/answer-text-size", "equal", "components/presets.ts", 'if (el.size === "s" || el.size === "l")'],
  ["part-multi-select/style/answer-text-size", "equal", "components/presets.ts", 'if (el.size === "s" || el.size === "l")'],
  ["part-car/style/answer-text-size", "equal", "components/presets.ts", 'if (el.size === "s" || el.size === "l")'],
  // When the answer is valid: only "tick_appears" draws ticks; absent = None (conductor: equal, applied).
  ["part-name/animation/when-the-answer-is-valid", "equal", "dynamic/l2/client/choice-look.ts", 'if (motion.valid === "tick_appears")'],
  ["part-free-text/animation/when-the-answer-is-valid", "equal", "dynamic/l2/client/choice-look.ts", 'if (motion.valid === "tick_appears")'],
  ["part-amount/animation/when-the-answer-is-valid", "equal", "dynamic/l2/client/choice-look.ts", 'if (motion.valid === "tick_appears")'],
  // Inside a tile (server render only): absent = value over label.
  ["part-highlight/style/inside-a-tile", "equal", "dynamic/highlight/render.ts", 'layout === "label_above_value_icon" ? label + value : value + label'],
  // Before / after width (ImageBlock, M05 wrapper; no client reader): absent and Full (100%) both leave the markup.
  ["part-beforeafter/style/width", "equal", "components/presets.ts", 'if (width === undefined || width === "100%") return html;'],
  // Table (server render only): absent look = card, size = medium, alignment = left.
  ["part-table/style/look", "equal", "dynamic/table/render.ts", 'props.look ?? "card"'],
  ["part-table/style/text-size", "equal", "dynamic/table/render.ts", 'if (props.text_size === "small")'],
  ["part-table/style/alignment", "equal", "dynamic/table/render.ts", 'if (props.alignment === "centre")'],
  // Reviews: only "shuffled" shuffles; only "above_photo" moves the name; only false hides the stars.
  ["part-reviews/content/order", "equal", "dynamic/reviews/client/pack.ts", 'if (comp.props.order === "shuffled")'],
  ["part-reviews/style/more-style/name", "equal", "dynamic/reviews/render.ts", 'name_place === "above_photo"'],
  ["part-reviews/style/more-style/stars", "equal", "dynamic/reviews/render.ts", "stars_shown !== false"],
  // Story: only full-screen photo / card change the look; only slow_zoom moves the photo.
  ["part-story/style/look", "equal", "dynamic/story/client/pack.ts", 'if (look !== "full_screen_photo" && look !== "card") return;'],
  ["part-story/animation/photo", "equal", "dynamic/story/client/pack.ts", 'if (part.props.photo_motion === "slow_zoom")'],
  // Payment method picked first: absent and None both start on the wallet.
  ["part-checkout/content/payment-methods/payment-method-picked-first", "equal", "dynamic/l10/client/choice.ts",
    'form.getAttribute("data-lg-pay-picked") === "card" ? "card" : "wallet"'],
  // Get app buttons: only "visitor_store" filters; absent = Both.
  ["part-get-app/content/buttons-shown", "equal", "dynamic/get-app/client/pack.ts", 'part.props.buttons_shown === "visitor_store"'],

  // Fold-out opening: only "instant" opens at once; absent = Smooth.
  ["part-foldout/animation/opening", "equal", "dynamic/l3/client/collapsible.ts", 'const animate = visitor && opening !== "instant"'],

  // Absent takes another branch than the default value:
  // S0-0125: nothing stored = no counting, no look of its own, no entrance, the picture's own shape, a plain show.
  ["part-number/animation/when-the-live-line-appears", "differs", "dynamic/l1/client/inputs-stepper.ts", 'appears === "count_up" ? countLiveLine(host, write) : write'],
  ["part-number/style/live-line-look", "differs", "dynamic/l1/client/inputs-stepper.ts", 'host.setAttribute("data-l1-live-look", look);'],
  ["part-date/animation/when-the-live-line-appears", "differs", "dynamic/l1/client/inputs-stepper.ts", 'if (appears === "fade_up" || appears === "slide_down") {'],
  ["part-beforeafter/style/shape", "differs", "dynamic/l3/client/compare.ts", "} else if (options.shape) {"],
  ["part-scratch/animation/gift-appears", "differs", "dynamic/l3/client/scratch.ts", "if (options.gift_appears) giftAppears(card);"],
  // Big number is drawn big only when it is stored (or the theme says so): absent is a plain box.
  ["part-number/style/look", "differs", "dynamic/l2/client/units.ts", '?.look === "big" || (!comp.dyn?.field_appearance?.look && themeBig(input))'],
  // Absent falls back to the section gap (design_overrides.gapDefault) before the design's 0.5rem.
  ["part-picture-answers/style/gap-between-answers", "differs", "components/presets.ts", 'ov(node, "gridGap") ?? sectionGapDefault(ctx, design) ?? design.iconCardGrid.gap'],
  ["part-multi-select/style/gap-between-answers", "differs", "components/presets.ts", 'ov(node, "gridGap") ?? sectionGapDefault(ctx, design) ?? design.iconCardGrid.gap'],
  ["part-yes-no/content/saved-as", "differs", "dynamic/l11/client/emitters.ts", "if (part.internal_field || part.answer_type)"],
  ["part-slider/content/number-format", "differs", "dynamic/l1/client/inputs-slider.ts", "const formatter = look.number_format ?"],
  ["part-date/style/date-order", "differs", "dynamic/l1/client/inputs.ts", 'else if (order === "by_country") orderDateByCountry(host);'],
  ["part-question-group/style/look", "differs", "dynamic/l1/client/inputs.ts", "if (!group || (!group.look && !group.line_between_questions)) return;"],
  ["part-contact/style/look", "differs", "dynamic/l1/client/inputs.ts", "if (!group || (!group.look && !group.line_between_questions)) return;"],
  ["part-sticky/style/stick-to", "differs", "dynamic/l3/client/stick.ts", 'if (edge !== "top" && edge !== "bottom" && edge !== "bottom_after_first") return;'],
  ["part-reviews/style/card", "differs", "dynamic/reviews/client/css.ts", 'if (look !== "plain" && look !== "outline" && look !== "filled") return;'],
  ["part-reviews/style/more-style/columns-on-desktop", "differs", "dynamic/reviews/client/css.ts",
    'if (props.layout === "grid" && (columns === 1 || columns === 2 || columns === 3))'],
  ["part-plan-cards/style/badge-look", "differs", "dynamic/l9/client/plans.ts", 'if (badgeLook) host.setAttribute("data-l9-badge-look", badgeLook);'],
  ["part-plan-cards/style/ribbon-look", "differs", "dynamic/l9/client/plans.ts", '"ribbon-look": cardLook?.ribbon_look,'],
  ["part-checkout/style/summary-look", "differs", "dynamic/l9/client/pack.ts", "if (props.summary_look?.summary_look || secureLine) installSummaryLook"],
  ["part-checkout/animation/while-paying", "differs", "dynamic/l10/client/ui.ts", "if (look?.while_paying) whilePaying("],
  ["part-addon-offer/style/steps-on-top", "differs", "dynamic/l9/client/onetap.ts", 'if (props.addon_look?.steps_shown === "shown") renderAddonSteps(host);'],
];
// These styles now have to differ on the first paint as well as in the hydrated button.
const BUTTON_STYLE_ROWS: PartDataRow[] = [
  ["part-button/style/width", "differs", "dynamic/l4/client/pack.ts", 'if (settings.width) el.setAttribute("data-l4-width"'],
  ["part-button/style/letters", "differs", "dynamic/l4/client/pack.ts", 'if (settings.letters) el.setAttribute("data-l4-letters"'],
];
const runtimeEqual = PART_DATA_ROWS.filter(row => row[1] === "equal").map(row => row[0]);
const result = verdicts();

it("every row that applies was compared on a part where the setting shows", () => {
  expect([...ABSENT_IS_DEFAULT].filter(id => !result.shows.has(id)).sort()).toEqual([]);
});

it("the catalogue-default rows that apply are exactly the rows whose absent key draws the default", () => {
  const { equal, different, unverifiable, htmlOnly } = result;
  console.log(JSON.stringify({ candidates: equal.length + different.length + unverifiable.length, equal: equal.length,
    different: different.length, unverifiable: unverifiable.length, differentInPartDataOnly: htmlOnly.length,
    partDataRuntimeEqual: runtimeEqual.length, partDataRuntimeDiffers: PART_DATA_ROWS.filter(row => row[1] === "differs").length }));
  if (process.env.X1_PRINT) console.log(JSON.stringify({ equal, different, unverifiable, htmlOnly }, null, 1));
  // Every part-data-only row is judged once in PART_DATA_ROWS, and nothing else is.
  expect(PART_DATA_ROWS.map(row => row[0]).sort()).toEqual([...htmlOnly].sort());
  expect([...ABSENT_IS_DEFAULT].sort()).toEqual([...equal, ...runtimeEqual].sort());
});

for (const [id, verdict, file, code] of [...PART_DATA_ROWS, ...BUTTON_STYLE_ROWS]) {
  it(`${id}: absent ${verdict === "differs" ? "≠" : "="} default — ${file}: ${code}`, () => {
    const source = readFileSync(new URL("../src/public/leadgen/" + file, import.meta.url), "utf8");
    expect(source.includes(code), `${file} no longer has: ${code}`).toBe(true);
    if (BUTTON_STYLE_ROWS.some(row => row[0] === id)) expect(result.htmlAndData.has(id)).toBe(true);
    else expect(result.htmlOnly).toContain(id);
    expect(ABSENT_IS_DEFAULT.has(id as never)).toBe(verdict === "equal");
  });
}
