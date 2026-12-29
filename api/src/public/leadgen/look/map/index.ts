// Mapping rows (draw-api v1 §6; look-shape.v1.json `mapping_row`). Owner: "the sections are, in the CMS logic, a
// designless card, and the theme define the design language" — each existing editor control is a row that says which
// look value it means. One file per catalogue entry, `<entry>.json`: a JSON array of that entry's rows in catalogue
// order, one row per line (S3–S5 edit rows in place). Every Style/Animation control of the part entries and every
// theme-level look control (CONTRACT §22 X8: every theme-frame group, screen-settings Look + Flow) has exactly one
// row: 1,703 (universe: scripts/dyn-look/map-list.ts; rule tests dyn-look-i5-parity and dyn-look-l1-map). A row with
// kind "" is listed, not mapped yet.
// `_`-prefixed files (_template.json) are examples, not rows: never imported here.
//
// The import list below was generated once from the universe. A NEW ENTRY FILE (a catalogue entry added after G1)
// needs one import line here and its name in FILES — dyn-look-l1-map fails until it is added.
import { rowDestinations, rowLookKey } from "../binding-fields";
import { rowRoles } from "../project";
import {
  indexedLookOffered, lookKeyOffered, parseLookKey, validateLook, type LookKey, type LookValue, type LookValues, type RoleId,
} from "../shape";
import partButton from "./part-button.json";
import partChoice from "./part-choice.json";
import partPictureAnswers from "./part-picture-answers.json";
import partMultiSelect from "./part-multi-select.json";
import partYesNo from "./part-yes-no.json";
import partDropdown from "./part-dropdown.json";
import partNumber from "./part-number.json";
import partSlider from "./part-slider.json";
import partDate from "./part-date.json";
import partEmail from "./part-email.json";
import partPhone from "./part-phone.json";
import partName from "./part-name.json";
import partAddress from "./part-address.json";
import partZip from "./part-zip.json";
import partFreeText from "./part-free-text.json";
import partAmount from "./part-amount.json";
import partCar from "./part-car.json";
import partTickBox from "./part-tick-box.json";
import partAnswersTable from "./part-answers-table.json";
import partQuestionGroup from "./part-question-group.json";
import partContact from "./part-contact.json";
import partHeadline from "./part-headline.json";
import partSubheadline from "./part-subheadline.json";
import partText from "./part-text.json";
import partHighlight from "./part-highlight.json";
import partPicture from "./part-picture.json";
import partBeforeafter from "./part-beforeafter.json";
import partTable from "./part-table.json";
import partDivider from "./part-divider.json";
import partIconlist from "./part-iconlist.json";
import partTrust from "./part-trust.json";
import partLegal from "./part-legal.json";
import partCard from "./part-card.json";
import partGroup from "./part-group.json";
import partColumns from "./part-columns.json";
import partGrid from "./part-grid.json";
import partSlides from "./part-slides.json";
import partFoldout from "./part-foldout.json";
import partSticky from "./part-sticky.json";
import partLoadingSteps from "./part-loading-steps.json";
import partRingLoader from "./part-ring-loader.json";
import partLineChart from "./part-line-chart.json";
import partBarsChart from "./part-bars-chart.json";
import partCycle from "./part-cycle.json";
import partScale from "./part-scale.json";
import partRating from "./part-rating.json";
import partReviews from "./part-reviews.json";
import partTimer from "./part-timer.json";
import partInPageProgress from "./part-in-page-progress.json";
import partAnswerToast from "./part-answer-toast.json";
import partScratch from "./part-scratch.json";
import partPopup from "./part-popup.json";
import partPlanStages from "./part-plan-stages.json";
import partStory from "./part-story.json";
import partPlanCards from "./part-plan-cards.json";
import partCheckout from "./part-checkout.json";
import partExitOffer from "./part-exit-offer.json";
import partAddonOffer from "./part-addon-offer.json";
import partCreateAccount from "./part-create-account.json";
import partGetApp from "./part-get-app.json";
import themeFonts from "./theme-fonts.json";
import themeCharts from "./theme-charts.json";
import partDefaults from "./part-defaults.json";
import themeHeader from "./theme-header.json";
import themeProgress from "./theme-progress.json";
import themeFrame from "./theme-frame.json";
import themePopups from "./theme-popups.json";
import screenSettings from "./screen-settings.json";

/** "" = listed, not mapped yet. */
export type MapKind = "" | "look" | "behaviour" | "content";
/** look rows only: value = the control's value is the look value; preset = `options` maps each option to look values. */
export type MapLookKind = "" | "value" | "preset" | "state" | "motion";
export type MapOwner = "" | "S2" | "S3" | "S4" | "S5";

/** The inspector binding kind (inspector/types.ts Binding); "" = the control has no binding. */
export type MapBindingKind = "" | "scalar" | "widget" | "action" | "readonly";

/** Today's binding of the control (read from the inspector bindings by map-list.ts), cut to what says which stored
 *  fields the control writes (look-shape `mapping_row`.binding). owns / clears / typePaths only when the binding has
 *  them. */
export interface MapBinding {
  /** Every map file row has it (dyn-look-l1-map); optional only for rows built by hand. */
  kind?: MapBindingKind;
  owner: string;
  /** "" for a widget (its paths are `owns`). */
  path: string;
  /** `option` = the editor label, `stored` = the value in the data (C6 `path`: stored there instead). */
  valueMap: readonly { option: string; stored: unknown; path?: string }[];
  /** widget: the paths the widget owns (WidgetBinding.owns). */
  owns?: readonly string[];
  /** scalar: sibling paths a touched edit removes (inspector/types.ts ScalarBinding.clears): the array form (WC-3) or
   *  the per-option record (WC-4: option label → paths). Readers branch on Array.isArray. */
  clears?: readonly string[] | Readonly<Record<string, readonly string[]>>;
  /** scalar: part type → the path that type stores the value at (ScalarBinding.typePaths). */
  typePaths?: Readonly<Record<string, string>>;
  /** v2.2: one source per destination. Several destinations may read the same leaf. */
  fields?: readonly { path: string; role: RoleId; key: LookKey; options?: Readonly<Record<string, LookValue>> }[];
}

/** A second old field that changes what the control draws (PLAN-P05 §3.2). Keys may be "<role>:<key>". In a value, "same" is
 *  this control's own stored value and "$with" the second field's, each converted as a direct value is. */
export interface MapWith {
  /** A list only with `absent`: nothing is stored at any of them, in whichever record each path sits. */
  path: string | readonly string[];
  /** The second field's stored value → look values. */
  values?: Readonly<Record<string, LookValues>>;
  /** Nothing is stored at `path`. */
  absent?: LookValues;
  /** A value is stored that `values` does not list. */
  any?: LookValues;
  /** Only for these options of the row. */
  for_options?: readonly string[];
  /** Each number is added to this control's own number for the same key. */
  sum?: boolean;
}

/** One mapping row = look-shape.v2.json `mapping_row`. */
export interface MapRow {
  control: string;
  entry: string;
  binding: MapBinding;
  kind: MapKind;
  look_kind: MapLookKind;
  role: RoleId | "";
  look: readonly LookKey[];
  /** preset rows: option key → the look values its chip writes. The key is the STORED value of the old field (the
   *  valueMap `stored`; its JSON text for a non-string), never the editor label (the valueMap `option`). */
  options: Readonly<Record<string, LookValues>>;
  /** X64: constants written with the primary value. A bare key belongs to this role, "<role>:<key>" to that role. */
  companions?: Readonly<Record<string, LookValue>>;
  /** X64: multiply an old number by this factor for the look unit. Options already use look units. */
  factor?: number;
  /** The generator writes neither field until the product reads it (scripts/dyn-look/map-gen/spec.ts READER). */
  with?: readonly MapWith[];
  /** The element by the kind of node drawn; `role` for every other. */
  role_by_node?: Readonly<Record<string, RoleId>>;
  /** Only on a row without look values: the look keys its old setting draws on `role`. */
  draws?: readonly LookKey[];
  /** Read rows only: the whole choice under a key of its own that this row's value takes the place of (the shadow's step). */
  replaces?: LookKey;
  /** true: the row's keys carry "@desktop". */
  desktop: boolean;
  /** behaviour/content rows only. */
  why: string;
  owner: MapOwner;
}

const FILES: readonly (readonly unknown[])[] = [
  partButton, partChoice, partPictureAnswers, partMultiSelect, partYesNo, partDropdown, partNumber, partSlider,
  partDate, partEmail, partPhone, partName, partAddress, partZip, partFreeText, partAmount, partCar, partTickBox,
  partAnswersTable, partQuestionGroup, partContact, partHeadline, partSubheadline, partText, partHighlight,
  partPicture, partBeforeafter, partTable, partDivider, partIconlist, partTrust, partLegal, partCard, partGroup,
  partColumns, partGrid, partSlides, partFoldout, partSticky, partLoadingSteps, partRingLoader, partLineChart,
  partBarsChart, partCycle, partScale, partRating, partReviews, partTimer, partInPageProgress, partAnswerToast,
  partScratch, partPopup, partPlanStages, partStory, partPlanCards, partCheckout, partExitOffer, partAddonOffer,
  partCreateAccount, partGetApp, themeFonts, themeCharts, partDefaults, themeHeader, themeProgress, themeFrame,
  themePopups, screenSettings,
];

/** CR-S2-35. Check the declaration before indexing. I5 independently proves the binding paths against the inspector. */
export function assertBindingFields(row: MapRow): void {
  const b = row.binding;
  if (!Object.hasOwn(b, "fields")) return;
  const fail = (reason: string): never => { throw new Error(`${row.control} binding.fields: ${reason}`); };
  const scope = b.owner === "part" || b.owner === "section" ? "part"
    : b.owner === "frame" || b.owner === "funnel-theme" ? "funnel" : b.owner === "theme" ? "theme" : undefined;
  if (!scope || row.kind !== "look" || !["value", "preset", "state", "motion"].includes(row.look_kind)
    || (b.kind !== undefined && !["scalar", "widget", "action"].includes(b.kind))) {
    return fail("expected a writable look binding");
  }
  if (b.kind === "widget" && (b.path !== "" || !b.owns)) return fail("a widget must use owned paths");
  // A conditional-only row reads its primary path but emits no unconditional value.
  if (Array.isArray(b.fields) && !b.fields.length && row.with?.length && b.path) return;
  if (!Array.isArray(b.fields) || !b.fields.length) return fail("expected a non-empty array");
  const paths = new Set([b.path, ...(b.owns ?? []), ...b.valueMap.map(e => e.path)]);
  const destinations = new Set<string>();
  for (const field of b.fields) {
    if (!field || typeof field !== "object" || Array.isArray(field)
      || Object.keys(field).some(k => !["path", "role", "key", "options"].includes(k))) return fail("unsupported field");
    const { path, role, key, options } = field;
    if (typeof path !== "string" || !path || !paths.has(path)) return fail(`undeclared source ${path}`);
    if (typeof role !== "string" || typeof key !== "string") return fail("expected a role and look key");
    const target = rowLookKey(row, key);
    const destination = `${role}:${target}`;
    if (!lookKeyOffered(role, target)) return fail(`unavailable destination ${destination}`);
    const group = parseLookKey(target)!.group;
    // The row's own look keys decide its kind. A key for another element, or beside them, may be of another family.
    if (role === row.role && row.look.includes(key)
      && ((group === "state") !== (row.look_kind === "state") || (group === "motion") !== (row.look_kind === "motion"))) {
      return fail(`${destination} does not match ${row.look_kind}`);
    }
    if (destinations.has(destination)) return fail(`duplicate destination ${destination}`);
    destinations.add(destination);
    const indexed = path.split(".").includes("$row");
    if (indexed && !indexedLookOffered(role, target, scope, path)) {
      return fail(`unsupported item path ${path} for ${destination}`);
    }
    if (!Object.hasOwn(field, "options")) continue;
    if (!options || typeof options !== "object" || Array.isArray(options) || !Object.keys(options).length) {
      return fail(`expected options for ${destination}`);
    }
    for (const [stored, value] of Object.entries(options)) {
      if (b.valueMap.length && !b.valueMap.some(e => (e.path ?? (b.path || path)) === path
        && (typeof e.stored === "string" ? e.stored : JSON.stringify(e.stored)) === stored)) {
        return fail(`unknown option ${stored} for ${path}`);
      }
      // An indexed option supplies one item. The outer items record belongs to the stored look.
      const [issue] = validateLook({ [role]: { [target]: indexed ? { items: { 0: value } } : value } }, scope);
      if (issue) return fail(`${destination} option ${stored}: ${issue.message}`);
    }
  }
}

/** Every mapping row, entry files in catalogue order. */
// Direct look controls have no old prop to project or clear. Desktop edits use
// the same storage as the panel's other width-specific values.
function direct(entry: string, role: RoleId, key: string, desktop = false): MapRow {
  return { entry, role, control: entry + "/style/" + key + (desktop ? "@desktop" : ""),
    kind: "look", look_kind: "value", look: [key], options: {}, desktop, why: "", owner: "S5",
    binding: { kind: "", owner: "", path: "", valueMap: [] } };
}
const rows = FILES.flat() as MapRow[];
rows.push(direct("part-grid", "answer_list", "size.max_height"),
  direct("theme-progress", "progress_row", "size.max_width"),
  direct("part-button", "pinned_bar", "box.overlay.height"),
  direct("part-button", "pinned_bar", "box.overlay.stop"),
  direct("part-answer-toast", "popup", "place.above"),
  direct("part-answer-toast", "popup", "place.below"));
const widthKey = /^(size\.|place\.(layout|align|gap|columns|above|below|left|right)$|box\.pad[._]|text\.size$)/;
const desktopRows = new Map<string, MapRow>();
for (const r of rows) {
  if (r.kind !== "look" || !r.role || r.desktop || !r.look.some(key => !key.includes("@") && widthKey.test(key))) continue;
  for (const key of r.look) {
    if (key.includes("@") || rows.some(t => t.entry === r.entry && t.role === r.role && t.desktop && t.look.includes(key))) continue;
    desktopRows.set([r.entry, r.role, key].join("/"), direct(r.entry, r.role, key, true));
  }
}
export const MAP_ROWS: readonly MapRow[] = [...rows, ...desktopRows.values()];

/** One index entry per destination, including options and companions that share a key. */
function rowKeys(r: MapRow): string[] {
  return [...new Set(rowDestinations(r).map(t => `${t.role} ${t.key}`))];
}

function group(rows: readonly MapRow[], keysOf: (r: MapRow) => readonly string[]): ReadonlyMap<string, readonly MapRow[]> {
  const out = new Map<string, MapRow[]>();
  for (const r of rows) for (const k of keysOf(r)) {
    const list = out.get(k);
    if (list) list.push(r);
    else out.set(k, [r]);
  }
  return out;
}

export function lookIndexes(rows: readonly MapRow[]) {
  for (const row of rows) assertBindingFields(row);
  const look = rows.filter(r => r.kind === "look" && r.role !== "");
  return { byRole: group(look, rowRoles), byKey: group(look, rowKeys) };
}
const BY_ENTRY = group(MAP_ROWS, r => [r.entry]);
const { byRole: BY_ROLE, byKey: BY_KEY } = lookIndexes(MAP_ROWS);
const NONE: readonly MapRow[] = [];

/** The rows of one catalogue entry (= map/<entry>.json), in catalogue order. */
export const rowsFor = (entry: string): readonly MapRow[] => BY_ENTRY.get(entry) ?? NONE;
/** The look rows of one role. */
export const rowsForRole = (role: RoleId): readonly MapRow[] => BY_ROLE.get(role) ?? NONE;
/** The look rows of one role that write `key` (a shape key, "@desktop" twin for desktop rows). */
export const rowsForKey = (role: RoleId, key: LookKey): readonly MapRow[] => BY_KEY.get(`${role} ${key}`) ?? NONE;

// Former Column destinations of the Cards bindings. These are reads only, outside the
// writable indexes. Corners and shadow use the same preset maps as the existing controls.
const columnRead: Readonly<Record<string, { look: readonly LookKey[]; options?: MapRow["options"] }>> = {
  "card_defaults.background_role": { look: ["box.fill.colour"] },
  "card_defaults.border_role": { look: ["box.border.colour"] },
  "card_defaults.radius": rowsFor("part-defaults").find(r => r.control === "part-defaults/buttons/corners")!,
  "card_defaults.shadow": rowsFor("part-card").find(r => r.control === "part-card/style/shadow")!,
  "card_defaults.padding_px": { look: ["box.pad.top", "box.pad.right", "box.pad.bottom", "box.pad.left"] },
  "card_defaults.margin_px": { look: ["place.above", "place.below"] },
  "card_defaults.border_width_px": { look: ["box.border.width"] },
  "card_defaults.radius_px": { look: ["box.corners.all"] },
};

export function columnReadRow(row: MapRow): MapRow | undefined {
  if (row.role !== "question_card" || row.binding?.owner !== "funnel-theme") return;
  const read = columnRead[row.binding.path];
  if (read) return { ...row, kind: "look", role: "column", look_kind: read.options ? "preset" : "value",
    look: read.look, options: read.options ?? row.options,
    ...(read.look.includes("box.shadow.blur") && { replaces: "box.shadow.step" as LookKey }) };
}
