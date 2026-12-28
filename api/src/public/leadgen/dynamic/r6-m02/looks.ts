// M02 — "Look for the whole funnel" (catalogue 0-shared.js STD.funnelLook, L1-G4-2 / L8b-07).
// The funnel’s theme_json.part_looks overrides the legacy quote area "part_looks" by kind. Both hold
// { "<catalogue part entry>": { "<stored part path>": value } }. Absent by default: no entry until a person presses
// "Use this look for every part of this kind". Every part of that kind in the funnel draws a stored value at each path
// it does not set itself; a part that sets its own value there keeps it.
// Leaf module (types only): imported by the visitor resolver path, the admin routes and the tests.
import type { DynIssue } from "../registry";
import { applySectionLooks, sectionLookIssues, sectionLookKind } from "./section-looks";
export { sectionLookKind } from "./section-looks";

export const PART_LOOKS_AREA = "part_looks";

// The 31 entries of slice M02 (slices.md § M02). part-button / part-card keep their theme targets (screens-theme.ts).
export const M02_LOOK_ENTRIES = [
  "part-headline", "part-subheadline", "part-text", "part-highlight", "part-picture", "part-beforeafter", "part-table",
  "part-divider", "part-iconlist", "part-trust", "part-legal", "part-group", "part-columns", "part-grid", "part-slides",
  "part-foldout", "part-sticky", "part-loading-steps", "part-ring-loader", "part-line-chart", "part-bars-chart",
  "part-cycle", "part-scale", "part-rating", "part-reviews", "part-timer", "part-scratch", "part-plan-stages",
  "part-story", "part-addon-offer", "part-get-app",
] as const;
export type M02LookEntry = typeof M02_LOOK_ENTRIES[number];

// The inspector's type map (engine.ts mergedTypeMap) for every component type one of these entries uses — including
// the keys that send the same type to another entry (CardPanel → part-card …), so a part resolves to exactly the entry
// the editor opens for it. test/r6-M02-looks.test.ts keeps this equal to the engine's map.
// FULL-INT: regenerated from the merged type maps (P04 Contact routes, P07 containers joined).
export const M02_TYPE_MAP: Readonly<Record<string, string>> = {
  "Stack?children.0.type=NameFieldsGroup&children.1.type=EmailInputQuestion&children.2.type=PhoneInputQuestion&!props.dyn.show_as&!props.dyn.stick&!props.dyn.scratch": "part-contact",
  "Stack?children.0.type=NameFieldsGroup&children.1.type=PhoneInputQuestion&children.2.type=EmailInputQuestion&!props.dyn.show_as&!props.dyn.stick&!props.dyn.scratch": "part-contact",
  "Stack?children.0.type=EmailInputQuestion&children.1.type=NameFieldsGroup&children.2.type=PhoneInputQuestion&!props.dyn.show_as&!props.dyn.stick&!props.dyn.scratch": "part-contact",
  "Stack?children.0.type=EmailInputQuestion&children.1.type=PhoneInputQuestion&children.2.type=NameFieldsGroup&!props.dyn.show_as&!props.dyn.stick&!props.dyn.scratch": "part-contact",
  "Stack?children.0.type=PhoneInputQuestion&children.1.type=NameFieldsGroup&children.2.type=EmailInputQuestion&!props.dyn.show_as&!props.dyn.stick&!props.dyn.scratch": "part-contact",
  "Stack?children.0.type=PhoneInputQuestion&children.1.type=EmailInputQuestion&children.2.type=NameFieldsGroup&!props.dyn.show_as&!props.dyn.stick&!props.dyn.scratch": "part-contact",
  "QuestionHeadline": "part-headline",
  "Subheadline": "part-subheadline",
  "TextBlock": "part-text",
  "TextBlock?props.dyn.icon_list": "part-iconlist",
  "TextBlock?props.role=reassurance": "part-trust",
  "TextBlock?props.role=secure_badge": "part-trust",
  "TextBlock?props.role=legal": "part-legal",
  "TrustBar": "part-trust",
  "LogoStrip": "part-trust",
  "LegalNote": "part-legal",
  "BigNumber": "part-highlight",
  "ImageBlock": "part-picture",
  "ImageBlock?props.dyn.compare": "part-beforeafter",
  "Table": "part-table",
  "Spacer": "part-divider",
  "Stack?props.dyn.show_as.mode=slides": "part-slides",
  "Stack?props.dyn.show_as.mode=collapsible": "part-foldout",
  "Stack?props.dyn.stick": "part-sticky",
  "GridContainer?props.dyn.show_as.mode=slides": "part-slides",
  "GridContainer?props.dyn.show_as.mode=collapsible": "part-foldout",
  "GridContainer?props.dyn.stick": "part-sticky",
  "Columns?props.dyn.show_as.mode=slides": "part-slides",
  "Columns?props.dyn.show_as.mode=collapsible": "part-foldout",
  "Columns?props.dyn.stick": "part-sticky",
  "CardPanel?props.dyn.show_as.mode=slides": "part-slides",
  "CardPanel?props.dyn.show_as.mode=collapsible": "part-foldout",
  "CardPanel?props.dyn.stick": "part-sticky",
  "CardPanel": "part-card",
  "Stack": "part-group",
  "Columns": "part-columns",
  "GridContainer": "part-grid",
  "LoadingSteps": "part-loading-steps",
  "Visual:ring": "part-ring-loader",
  "Visual:line": "part-line-chart",
  "Visual:bars": "part-bars-chart",
  "Visual:cycle": "part-cycle",
  "Visual:scale": "part-scale",
  "Rating": "part-rating",
  "Reviews": "part-reviews",
  "Timer": "part-timer",
  "Stack?props.dyn.scratch.cover=brand_primary": "part-scratch",
  "Stack?props.dyn.scratch": "part-scratch",
  "GridContainer?props.dyn.scratch": "part-scratch",
  "Columns?props.dyn.scratch": "part-scratch",
  "Columns?props.dyn.scratch.cover": "part-columns",
  "GridContainer?props.dyn.scratch.cover": "part-grid",
  "CardPanel?props.dyn.scratch": "part-scratch",
  "PlanStages": "part-plan-stages",
  "Story": "part-story",
  "Checkout": "part-checkout",
  "Checkout?props.show.payment=false": "part-plan-cards",
  "Checkout?props.mode=one_tap": "part-addon-offer",
  "Checkout?props.mode=one_tap&props.show.payment=false": "part-addon-offer",
  "GetApp": "part-get-app",
};

// The same resolution as the inspector engine's resolveEntry (engine.ts:49), over the map above.
export function lookEntryOf(typeMap: Readonly<Record<string, string>>, node: { type?: unknown; props?: unknown }): string | null {
  if (!node || typeof node.type !== "string" || !node.type) return null;
  var hasOwn = Object.prototype.hasOwnProperty;
  var type = node.type;
  var prefix = type + "?";
  var bestKey = "";
  var bestRank = 0;
  var bestLength = 0;
  Object.keys(typeMap).forEach(function (key) {
    if (key.indexOf(prefix) !== 0) return;
    var terms = key.slice(prefix.length).split("&");
    var rank = terms.every(function (term) { return term.indexOf("=") >= 0; }) ? 2 : 1;
    var length = 0;
    for (var i = 0; i < terms.length; i++) {
      // "!path" needs the path absent (engine.ts resolveEntry, FULL-INT2).
      var absent = terms[i]!.charAt(0) === "!";
      var path = absent ? terms[i]!.slice(1) : terms[i]!;
      var equals = path.indexOf("=");
      if (equals === 0 || !path || (absent && equals > 0)) return;
      length += equals < 0 ? path.length : equals;
    }
    if (rank < bestRank || (rank === bestRank && length <= bestLength)) return;
    var matches = terms.every(function (term) {
      var not = term.charAt(0) === "!";
      if (not) term = term.slice(1);
      var at = term.indexOf("=");
      var value = term.slice(0, at < 0 ? undefined : at).split(".").reduce<unknown>(function (parent, field) {
        return parent !== null && typeof parent === "object" && hasOwn.call(parent, field)
          ? (parent as Record<string, unknown>)[field] : undefined;
      }, node);
      if (not) return value === undefined;
      if (value === undefined) return false;
      return at < 0 ? value !== null && value !== false : String(value) === term.slice(at + 1);
    });
    if (matches) { bestKey = key; bestRank = rank; bestLength = length; }
  });
  if (bestKey) return typeMap[bestKey]!;
  var props = node.props as Record<string, unknown> | undefined;
  if (props && typeof props === "object" && typeof props.kind === "string") {
    var variant = type + ":" + props.kind;
    if (hasOwn.call(typeMap, variant)) return typeMap[variant]!;
  }
  return hasOwn.call(typeMap, type) ? typeMap[type]! : null;
}

const PATH_RE = /^(?:props|design_overrides|layout)(?:\.[A-Za-z_][A-Za-z0-9_]{0,63}){1,5}$/;
const MAX_JSON_BYTES = 16384;
// The original action rows for questions and checkout used to be hidden
// because only Button and Card have targets in the theme. They share the
// same per-kind store as the other parts, including its subtype resolution.
const questionTypes: Readonly<Record<string, string>> = {
  ButtonAnswerGroup: "part-choice", IconCardAnswerGrid: "part-choice", ImageCardAnswerGrid: "part-picture-answers",
  MultiChoiceCardGroup: "part-multi-select", TwoButtonYesNo: "part-yes-no", "TwoButtonYesNo?props.dyn.tick_box": "part-tick-box",
  DropdownQuestion: "part-dropdown", SearchableDropdownQuestion: "part-dropdown", NumberInputQuestion: "part-number",
  NumberRangeQuestion: "part-slider", DateQuestion: "part-date", EmailInputQuestion: "part-email", PhoneInputQuestion: "part-phone",
  NameFieldsGroup: "part-name", AddressAutocompleteQuestion: "part-address", ZIPInputQuestion: "part-zip",
  FreeTextQuestion: "part-free-text", CurrencyInputQuestion: "part-amount", QuestionGrid: "part-question-group",
  InPageProgress: "part-in-page-progress",
  ...Object.fromEntries(["ButtonAnswerGroup", "IconCardAnswerGrid", "ImageCardAnswerGrid", "DropdownQuestion",
    "SearchableDropdownQuestion"].map(type => [type + "?props.choice_source=vehicle", "part-car"])),
};
export const ACTION_LOOK_ENTRIES = [...new Set([...Object.values(questionTypes), "part-contact", "part-checkout", "part-plan-cards"])];
export const PART_LOOK_TYPES = { ...M02_TYPE_MAP, ...questionTypes };
export const M02_ENTRY_SET: ReadonlySet<string> = new Set([...M02_LOOK_ENTRIES, ...ACTION_LOOK_ENTRIES]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

// Structure only (the admin PUT also checks each path against the part's own Style controls and each value with the
// section validator, r6-m02/routes.ts).
export function validatePartLooks(value: unknown): DynIssue[] {
  if (!isRecord(value)) {
    return [{ path: "", code: "invalid_part_looks", message: "Funnel looks must be grouped by kind of part." }];
  }
  const issues: DynIssue[] = [];
  if (JSON.stringify(value).length > MAX_JSON_BYTES) {
    issues.push({ path: "", code: "part_looks_too_large", message: "These funnel looks are too large to save." });
  }
  for (const [entry, look] of Object.entries(value)) {
    // FULL-FD (C-18, step 16): the pop-up and create-account looks live here too, keyed "dyn.<field>.<key>".
    const sectionKind = sectionLookKind(entry);
    if (sectionKind) {
      issues.push(...sectionLookIssues(sectionKind, look));
      continue;
    }
    if (!M02_ENTRY_SET.has(entry)) {
      issues.push({ path: entry, code: "unknown_part_kind", message: `"${entry}" is not a kind of part with a funnel look.` });
      continue;
    }
    if (!isRecord(look) || Object.keys(look).length === 0) {
      issues.push({ path: entry, code: "invalid_part_look", message: "Save at least one look setting for this kind of part." });
      continue;
    }
    const paths = Object.keys(look);
    for (const path of paths) {
      const setting = look[path];
      if (!PATH_RE.test(path)) {
        issues.push({ path: `${entry}.${path}`, code: "invalid_look_path", message: "This look setting is not a part setting." });
      } else if (paths.some(other => other !== path && other.startsWith(path + "."))) {
        issues.push({ path: `${entry}.${path}`, code: "overlapping_look_path", message: "A look setting is listed twice." });
      } else if (setting === undefined || setting === null) {
        issues.push({ path: `${entry}.${path}`, code: "empty_look_setting", message: "Leave out a look setting that has no value." });
      }
    }
  }
  return issues;
}

export function projectPartLooks(value: unknown): Record<string, Record<string, unknown>> | undefined {
  if (validatePartLooks(value).length) return undefined;
  const looks = value as Record<string, Record<string, unknown>>;
  return Object.keys(looks).length ? looks : undefined;
}

// A stored default at `path` reaches a part only where the part keeps no value of its own: not at the path, not under
// it, and no plain value on the way to it. Alternative storage of the same control (units) counts as its own value.
function holdsValue(node: Record<string, unknown>, path: string): boolean {
  let at: unknown = node;
  for (const key of path.split(".")) {
    if (!isRecord(at)) return at !== undefined && at !== node;
    if (!Object.hasOwn(at, key)) return false;
    at = at[key];
  }
  return at !== undefined;
}

function writeDefault(node: Record<string, unknown>, path: string, value: unknown): void {
  const keys = path.split(".");
  let at = node;
  for (const key of keys.slice(0, -1)) {
    if (!isRecord(at[key])) at[key] = {};
    at = at[key] as Record<string, unknown>;
  }
  at[keys[keys.length - 1]!] = structuredClone(value);
}

// Single badges and ordinary text share one Background setting, including an explicit None.
const textBox = [
  "props.dyn.text_look.background", "props.dyn.text_look.box_shape", "props.dyn.text_look.box_colour",
  "props.dyn.text_look.box_strength", "props.dyn.text_look.box_width",
] as const;

const pictureColumn = ["props.dyn.picture.column_width", "props.dyn.picture.column_inset"] as const;

// Paths one control stores in more than one place (valueMap.path / clears), per entry. A part holding any of them
// keeps its own choice for that control. test/r6-M02-looks.test.ts derives these from the bindings and compares.
// FULL-INT: regenerated from the merged bindings (P06 headline/text, P10 bars, P11 reviews, P12 loading steps joined).
export const M02_LOOK_UNITS: Readonly<Record<string, readonly (readonly string[])[]>> = {
  "part-bars-chart": [
    ["props.bars.look", "props.bars.segments"],
    ["props.bars.segments.count", "props.bars.segments"],
  ],
  "part-beforeafter": [pictureColumn],
  "part-group": [["props.gap", "props.gap_px"]],
  "part-headline": [["props.dyn.text_look.look", "props.dyn.title_appearance.line"]],
  "part-highlight": [["props.dyn.highlight_style.number_size", "props.dyn.highlight_style.number_size_px"]],
  "part-loading-steps": [["props.bars.height_px", "props.bars.thickness"], ["props.fill.show", "props.bars.tick"]],
  "part-picture": [["design_overrides.size.width", "props.dyn.picture.edge_to_edge"], pictureColumn],
  "part-reviews": [["props.layout", "props.dyn.show_as"]],
  "part-scale": [
    ["props.scale.track", "props.scale.blocks"],
    ["props.scale.blocks.count", "props.scale.blocks"],
  ],
  "part-story": [["props.story_bars", "props.dyn.show_as"]],
  "part-text": [textBox],
  "part-trust": [textBox, ["props.layout", "props.dyn.trust_look.badges_look"]],
};

function unitOf(entry: string, path: string): readonly string[] {
  return (M02_LOOK_UNITS[entry] ?? []).find(unit => unit.includes(path)) ?? [path];
}

export function applyPartLooksToNode(
  node: Record<string, unknown>, looks: Readonly<Record<string, Readonly<Record<string, unknown>>>>,
): Record<string, unknown> {
  let out = node;
  const children = node.children;
  if (Array.isArray(children)) {
    const next = applyPartLooksToNodes(children, looks);
    if (next !== children) out = { ...out, children: next };
  }
  const entry = lookEntryOf(PART_LOOK_TYPES, node);
  // A scratch reveal on a grid or columns reopens in the layout panel.
  // Keep that layout's own defaults and inherit the reveal's appearance too.
  const base = entry && M02_ENTRY_SET.has(entry) ? looks[entry] : undefined;
  const reveal = (entry === "part-grid" || entry === "part-columns") && holdsValue(node, "props.dyn.scratch.cover")
    ? looks["part-scratch"] : undefined;
  const look = reveal ? { ...reveal, ...base } : base;
  if (!look) return out;
  const dropdown = node.type === "DropdownQuestion" || node.type === "SearchableDropdownQuestion";
  let copied = false;
  for (const [path, stored] of Object.entries(look)) {
    let value = stored;
    if (entry === "part-trust") {
      if (node.type !== "TextBlock" && path.startsWith("props.dyn.text_look.")) continue;
      if (node.type !== "TrustBar" && (path === "props.dyn.trust_look.badges_look" || path === "props.layout")) continue;
      if (node.type !== "LogoStrip" && path === "props.dyn.trust_look.logos_motion") continue;
    }
    if (entry === "part-bars-chart" && path === "props.bars.items") continue;
    if (entry === "part-car" && dropdown && (path === "design_overrides.columns" || path.startsWith("props.choice_text."))) continue;
    // Only a dropdown has a text colour. The other Car questions would drop their whole group because of it.
    if (entry === "part-car" && !dropdown) {
      if (path === "props.dyn.field_appearance.text_colour") continue;
      if (path === "props.dyn.field_appearance" && isRecord(value) && "text_colour" in value) {
        const { text_colour: _colour, ...rest } = value;
        if (!Object.keys(rest).length) continue;
        value = rest;
      }
    }
    if (path === "props.dyn.units.switch_look" && !holdsValue(node, "props.dyn.units.pair")) continue;
    if (unitOf(entry!, path).some(unit => holdsValue(node, unit))) continue;
    if (!copied) {
      const { children: kept, ...rest } = out;
      out = structuredClone(rest);
      if (kept !== undefined) out.children = kept;
      copied = true;
    }
    writeDefault(out, path, value);
  }
  return out;
}

// Returns the same array when nothing changes (byte-identical pages for funnels without funnel looks).
export function applyPartLooksToNodes<T>(nodes: readonly T[], looks: unknown): T[] {
  const list = nodes as unknown as T[];
  const projected = projectPartLooks(looks);
  if (!projected) return list;
  let changed = false;
  const next = list.map(node => {
    if (!isRecord(node)) return node;
    const applied = applyPartLooksToNode(node, projected);
    if (applied !== node) changed = true;
    return applied as T;
  });
  return changed ? next : list;
}

// A stored section row's content_json with the funnel looks drawn in; the same string when nothing applies.
export function applyPartLooksToContentJson(contentJson: string, looks: unknown): string {
  if (!projectPartLooks(looks)) return contentJson;
  let content: unknown;
  try { content = JSON.parse(contentJson); } catch { return contentJson; }
  if (!isRecord(content) || !Array.isArray(content.components)) return contentJson;
  const next = applyPartLooksToNodes(content.components, looks);
  return next === content.components ? contentJson : JSON.stringify({ ...content, components: next });
}

// The resolver hook (integrator hunk, r6-m02 integrator-hunks.md): every section of the served bundle draws the
// quote's funnel looks. Mutates only the in-memory rows of this request.
export function applyQuotePartLooks(
  sections: readonly { section: { content_json?: unknown; dyn_json?: unknown; display_mode?: unknown } }[],
  dyn: Record<string, unknown> | undefined,
): void {
  const looks = isRecord(dyn?.quote) ? (dyn!.quote as Record<string, unknown>)[PART_LOOKS_AREA] : undefined;
  const projected = projectPartLooks(looks);
  if (!projected) return;
  for (const { section } of sections) {
    // The pop-up / create-account funnel look is a section setting (section-looks.ts): drawn into dyn_json.
    const sectionDyn = applySectionLooks(section, projected);
    if (sectionDyn !== section.dyn_json) section.dyn_json = sectionDyn;
    if (typeof section.content_json !== "string") continue;
    const next = applyPartLooksToContentJson(section.content_json, looks);
    if (next !== section.content_json) section.content_json = next;
  }
}

// Older looks can store a group where another editor stores its individual paths.
// Keep arrays and values outside the part path grammar together.
function settings(entry: string, look: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  function add(path: string, value: unknown) {
    // A group that represents one choice must still compete with its alternative paths.
    if (isRecord(value) && unitOf(entry, path).length === 1) {
      const keys = Object.keys(value);
      if (keys.length && keys.every(key => PATH_RE.test(path + "." + key) && !key.includes(".") &&
          key !== "__proto__" && value[key] != null)) {
        for (const key of keys) add(path + "." + key, value[key]);
        return;
      }
    }
    out[path] = value;
  }
  for (const [path, value] of Object.entries(look)) add(path, value);
  return out;
}

export function mergedLooks(base: unknown, overrides: unknown) {
  const quote = projectPartLooks(base);
  const own = projectPartLooks(overrides);
  if (!own) return quote;
  const result = { ...quote };
  for (const [entry, look] of Object.entries(own)) {
    const lower = quote?.[entry];
    const next = settings(entry, look);
    if (lower) {
      const paths = Object.keys(next);
      for (const [path, value] of Object.entries(settings(entry, lower))) {
        if (paths.some(key => unitOf(entry, key).includes(path) || key.startsWith(path + ".") || path.startsWith(key + "."))) continue;
        next[path] = value;
      }
    }
    result[entry] = next;
  }
  return result;
}
