import type { Context } from "hono";
import type { RuleBuilderField } from "../../../admin/leadgen/rule-fields";
import type { Env } from "../../../env";
import type { LeadgenPublicConfig, PublicSectionComponent, PublicSectionConfig } from "../config-dto";
import { decideEngine } from "../look/engine";
import { elementMoves, hasPartMotion } from "../look/motion-played";
import type { Looks, RoleId } from "../look/shape";
import type { PriceList, Product, ProductOffer } from "./shared/product-offer";

export type DynLane = "f" | "l1" | "l2" | "l3" | "l4" | "l5" | "l6" | "l7" | "l8" | "l9" | "l10" | "l11" | "l12" | "highlight" | "iconlist" | "legal" | "table" | "trust" | "reviews" | "story" | "plan-stages" | "timer" | "loading-steps" | "inpage-progress" | "get-app" | "theme-page"
  // S0: one lane per full-editor slice.
  | "r6-m01" | "r6-m02" | "r6-m03" | "r6-m04" | "r6-m05" | "r6-m06" | "r6-m07" | "r6-m08" | "r6-p01" | "r6-p02" | "r6-p03" | "r6-p04" | "r6-p05" | "r6-p06" | "r6-p07" | "r6-p08" | "r6-p09" | "r6-p10" | "r6-p11" | "r6-p12" | "r6-p13" | "r6-p14" | "r6-p15" | "r6-p16" | "r6-p17"
  // S9 (draw-api v1 §10 CR-S9-1): the look sheet extras, the header area and "Move to the new engine".
  | "looks-css" | "header-area" | "looks-move";

export interface DynIssue {
  path: string;
  code: string;
  message: string;
}

export interface DynComponentDef {
  lane: DynLane;
  type: string;
  catalog: { category: string; scope: string; produces: string; tokenSlots: readonly string[] };
  validate(node: Record<string, unknown>): DynIssue[];
  project(node: Record<string, unknown>): Record<string, unknown>;
  renderServer?(node: Record<string, unknown>, classicStudio?: boolean): string;
  packs: string[];
}

export interface DynPreviewContext {
  runtime: boolean;
  studio?: boolean;
  theme?: Record<string, Record<string, unknown>>;
}

export interface DynOptionGroupDef {
  lane: DynLane;
  key: string;
  forTypes: readonly string[] | "*";
  validate(value: unknown, node: Record<string, unknown>): DynIssue[];
  project(value: unknown, node: Record<string, unknown>): unknown;
  serverAttrs?(value: unknown, node: Record<string, unknown>, classicStudio?: boolean): Record<string, string>;
  // Script-free admin previews only (Studio canvas, preview pane): draw what the
  // visitor pack adds after boot. The visitor page markup never runs this.
  previewMarkup?(value: unknown, node: Record<string, unknown>, html: string, preview?: DynPreviewContext): string;
  // Every render (visitor page, Play, Studio canvas): redraw the part's own markup, before any previewMarkup.
  markup?(value: unknown, node: Record<string, unknown>, html: string, classicStudio?: boolean): string;
  // packs chosen by the stored value (contract part-date "By the visitor's country", L5b-15); node = the part,
  // for a group shared by several slices that serves each part type its own slice's pack (field_appearance).
  valuePacks?(value: unknown, node?: Record<string, unknown>): readonly string[];
  // The look role this group's values can be stored as instead. A save then removes the emptied group from the part;
  // its markup, previewMarkup and serverAttrs still run, with {} as the value, while the part stores that role.
  lookRole?: RoleId;
  packs: string[];
}

export interface DynSectionFieldDef {
  lane: DynLane;
  key: string;
  validate(value: unknown): DynIssue[];
  project(value: unknown): unknown;
  packs: string[];
}

export interface DynContinueTimingDef {
  lane: DynLane;
  validate(value: unknown): DynIssue[];
}

export interface DynQuoteAreaDef {
  lane: DynLane;
  area: string;
  validate(value: unknown): DynIssue[];
  project(value: unknown): unknown;
  sections?(projected: unknown): string[]; // Section public IDs attached outside page order, in delivery order.
  packs: string[];
}

export interface DynThemeGroupDef {
  /** Stored with the theme but never requires visitor scripts or styles. */
  editorOnly?: true;
  lane: DynLane;
  key: "motion" | "popups" | "visuals" | "checkout" | "card_look" | string;
  defaults: Record<string, unknown>;
  validate(value: unknown): DynIssue[];
  cssVars(value: Record<string, unknown>): Record<string, string>;
  css?(value: Record<string, unknown>): string;
  packs?: string[];
}

export interface DynAlwaysPack {
  lane: DynLane;
  pack: string;
}

export interface DynPaymentOffer extends Pick<ProductOffer, "id" | "provider" | "mode" | "currency_display"> {
  name?: string;
  products: Product[];
  price_lists: PriceList[];
  label_settings: Record<string, string>;
  purchase_labels?: import("./l8/model").OfferLabel[];
  forecast?: { cache_seconds: number; timeout_ms: number };
  wallets?: { apple_pay: boolean; google_pay: boolean };
  ab_variant_var?: string;
  payment_settings?: {
    plan_source?: "app_account" | "offer";
    identity?: "app_account" | "email";
    app_api_base?: string;
    ltv?: { enabled: boolean; url?: string };
    predicted_value_var?: string;
    paypro?: { delivery: "iframe" | "redirect"; page_template?: string; parent_domain?: string };
    fallback_offer_id?: string;
  };
}

export interface DynProductOfferReader {
  lane: DynLane;
  read(db: D1Database, env: Env, offerId: string): Promise<DynPaymentOffer | null>;
}

export interface DynRuleFieldProvider {
  lane: DynLane;
  fields(ctx: { db: D1Database; quoteId: number }): Promise<RuleBuilderField[]>;
}

export interface DynServerRuleEvaluator {
  lane: DynLane;
  prefix: string;
  value(fieldId: string, ctx: { answers: Record<string, unknown>; facts: Record<string, unknown> }): unknown;
}

export interface DynCloneStep {
  lane: DynLane;
  name: string;
  onQuoteCopy?(db: D1Database, ids: {
    fromQuoteId: number;
    toQuoteId: number;
    sectionIdMap: Map<number, number>;
  }): Promise<D1PreparedStatement[]>;
  onVariantFork?(db: D1Database, ids: { fromVariantId: number; toVariantId: number }): Promise<D1PreparedStatement[]>;
  onSectionDuplicate?(db: D1Database, ids: { fromSectionId: number; toSectionId: number }): Promise<D1PreparedStatement[]>;
}

export interface DynPublicRoute {
  lane: DynLane;
  method: "GET" | "POST" | "OPTIONS";
  path: string;
  handler(c: Context<{ Bindings: Env }>): Promise<Response>;
}

export interface DynAdminRoute {
  lane: DynLane;
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  path: string;
  handler(c: Context<{ Bindings: Env }>): Promise<Response>;
  publicChange?: { quoteId(c: Context<{ Bindings: Env }>): Promise<number | null> };
}

export interface DynScheduledTask {
  lane: DynLane;
  name: string;
  run(env: Env, now: Date): Promise<void>;
}

export interface DynSiteRootFile {
  lane: DynLane;
  path: string;
  handler(c: Context<{ Bindings: Env }>, siteId: string): Promise<Response>;
}

export interface DynReadyVariable {
  lane: DynLane;
  id: string;
  label: string;
  valueType: "number" | "text" | "date" | "bool" | "money";
  group: string;
}

export interface DynVariableSource {
  lane: DynLane;
  list(ctx: { db: D1Database; quoteId: number }): Promise<Array<{
    id: string;
    label: string;
    valueType: DynReadyVariable["valueType"];
    group: string;
    example?: string;
  }>>;
}

export interface DynConfigProjector {
  lane: DynLane;
  project(ctx: { db: D1Database; quoteId: number; funnelId: number; variantId: number }): Promise<Record<string, unknown> | undefined>;
}

const registries: unknown[][] = [];
let lanesRegistered = false;

// Worker extensions and admin slots share the same ordering and duplicate checks.
export function createDynRegistry<T>(kind: string, keyOf: (entry: T) => string) {
  const entries: T[] = [];
  registries.push(entries);
  return {
    register(entry: T): void {
      const key = keyOf(entry);
      if (entries.some(existing => keyOf(existing) === key)) {
        throw new Error(`Duplicate dynamic ${kind} "${key}"`);
      }
      entries.push(entry);
    },
    read(): readonly T[] {
      return entries;
    },
  };
}

export const { register: registerDynComponent, read: dynComponents } =
  createDynRegistry<DynComponentDef>("component", def => def.type);
const optionGroups = createDynRegistry<DynOptionGroupDef>("option group", def => def.key);
export const registerDynOptionGroup = optionGroups.register;

// S0 option-group type extension hook: a full-editor slice lets an EXISTING stored group accept more component
// types from its own lane folder (e.g. pull_up on Visual, show_as on Reviews), without editing the group's owner
// file (dynamic/l3/options.ts). The group keeps its own validate; validateExtra adds issues on the added types only.
export interface DynOptionGroupTypeExtension {
  lane: DynLane;
  key: string;
  types: readonly string[];
  validateExtra?(value: unknown, node: Record<string, unknown>): DynIssue[];
}
const optionGroupExtensions = createDynRegistry<DynOptionGroupTypeExtension>("option group type extension",
  def => `${def.key}:${def.lane}`);
export function extendDynOptionGroupTypes(
  lane: DynLane, key: string, types: readonly string[],
  validateExtra?: DynOptionGroupTypeExtension["validateExtra"],
): void {
  optionGroupExtensions.register({ lane, key, types: [...types], ...(validateExtra && { validateExtra }) });
}

function extendedGroup(group: DynOptionGroupDef, extensions: readonly DynOptionGroupTypeExtension[]): DynOptionGroupDef {
  if (extensions.length === 0) return group;
  const added = [...new Set(extensions.flatMap(extension => extension.types))];
  return {
    ...group,
    forTypes: group.forTypes === "*" ? "*" : [...group.forTypes, ...added.filter(type => !group.forTypes.includes(type))],
    validate(value, node) {
      const issues = group.validate(value, node);
      for (const extension of extensions) {
        if (extension.validateExtra && extension.types.includes(String(node.type))) {
          issues.push(...extension.validateExtra(value, node));
        }
      }
      return issues;
    },
  };
}

// With no extension registered this returns the registry's own list, exactly as before S0.
export function dynOptionGroups(): readonly DynOptionGroupDef[] {
  const groups = optionGroups.read();
  const extensions = optionGroupExtensions.read();
  if (extensions.length === 0) return groups;
  return groups.map(group => extendedGroup(group, extensions.filter(extension => extension.key === group.key)));
}
export const { register: registerDynSectionField, read: dynSectionFields } =
  createDynRegistry<DynSectionFieldDef>("section field", def => def.key);
export const { register: registerDynContinueTimingValidator, read: dynContinueTimingValidators } =
  createDynRegistry<DynContinueTimingDef>("continue timing validator", def => def.lane);
export const { register: registerDynQuoteArea, read: dynQuoteAreas } =
  createDynRegistry<DynQuoteAreaDef>("quote area", def => def.area);
export const { register: registerDynThemeGroup, read: dynThemeGroups } =
  createDynRegistry<DynThemeGroupDef>("theme group", def => def.key);
export const { register: registerDynAlwaysPack, read: dynAlwaysPacks } =
  createDynRegistry<DynAlwaysPack>("always pack", def => def.pack);
const productOfferReaders = createDynRegistry<DynProductOfferReader>("product offer reader", () => "payments");
export const registerDynProductOfferReader = productOfferReaders.register;
export function dynProductOfferReader(): DynProductOfferReader | undefined {
  return productOfferReaders.read()[0];
}

export const { register: registerDynRuleFieldProvider, read: dynRuleFieldProviders } =
  createDynRegistry<DynRuleFieldProvider>("rule field provider", def => def.lane);
export const { register: registerDynServerRuleEvaluator, read: dynServerRuleEvaluators } =
  createDynRegistry<DynServerRuleEvaluator>("server rule evaluator", def => def.prefix);
export const { register: registerDynCloneStep, read: dynCloneSteps } =
  createDynRegistry<DynCloneStep>("clone step", def => def.name);
export const { register: registerDynPublicRoute, read: dynPublicRoutes } =
  createDynRegistry<DynPublicRoute>("public route", def => `${def.method} ${def.path}`);
export const { register: registerDynAdminRoute, read: dynAdminRoutes } =
  createDynRegistry<DynAdminRoute>("admin route", def => `${def.method} ${def.path}`);
export const { register: registerDynScheduledTask, read: dynScheduledTasks } =
  createDynRegistry<DynScheduledTask>("scheduled task", def => def.name);
export const { register: registerDynSiteRootFile, read: dynSiteRootFiles } =
  createDynRegistry<DynSiteRootFile>("site root file", def => def.path);
export const { register: registerDynReadyVariable, read: dynReadyVariables } =
  createDynRegistry<DynReadyVariable>("ready variable", def => def.id);
export const { register: registerDynVariableSource, read: dynVariableSources } =
  createDynRegistry<DynVariableSource>("variable source", def => def.lane);
export const { register: registerDynConfigProjector, read: dynConfigProjectors } =
  createDynRegistry<DynConfigProjector>("config projector", def => def.lane);

export function registerDynamicLanes(lanes: readonly { register(): void }[]): void {
  if (lanesRegistered) return;
  const lengths = registries.map(entries => entries.length);
  lanesRegistered = true;
  try {
    for (const lane of lanes) lane.register();
  } catch (error) {
    // A duplicate in a later lane must not leave a partially installed registry.
    registries.forEach((entries, index) => { entries.length = lengths[index] ?? 0; });
    lanesRegistered = false;
    throw error;
  }
}

export function __resetDynamicRegistryForTests(): void {
  for (const entries of registries) entries.length = 0;
  lanesRegistered = false;
}

function* componentsIn(components: PublicSectionComponent[]): Generator<PublicSectionComponent> {
  for (const component of components) {
    yield component;
    if (component.children) yield* componentsIn(component.children);
  }
}

function carriesDynamicKey(value: unknown): boolean {
  if (value === null || typeof value !== "object") return false;
  return Object.hasOwn(value, "dyn") || Object.hasOwn(value, "display_mode") ||
    Object.hasOwn(value, "continue_timing") || Object.values(value).some(carriesDynamicKey);
}

export function usesDynamic(config: LeadgenPublicConfig, themeDyn?: Record<string, unknown> | null): boolean {
  if (themeDyn && dynThemeGroups().some(group => !group.editorOnly && Object.hasOwn(themeDyn, group.key))) return true;
  if (carriesDynamicKey(config)) return true;
  const definitions = dynComponents();
  if (definitions.length === 0) return false;
  for (const section of config.sections) {
    for (const component of componentsIn(section.components)) {
      if (definitions.some(def => def.type === component.type)) return true;
    }
  }
  return false;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function dynFields(node: object): Record<string, unknown> | undefined {
  return "dyn" in node && isRecord(node.dyn) ? node.dyn : undefined;
}

// Both projections keep tree order, but either can flatten a layout. A rule
// can keep it only in storage, a markup look only in the drawing. Match the
// common parts once so their option packs still follow registry order.
function* packParts(stored: PublicSectionComponent[], drawn?: PublicSectionComponent[]):
  Generator<[PublicSectionComponent, PublicSectionComponent?]> {
  const markup = drawn && componentsIn(drawn);
  let next: PublicSectionComponent | undefined = markup?.next().value;
  const key = (part: PublicSectionComponent) => part.type + ":" + part.question_id;
  let storedKeys: Set<string> | undefined;
  for (const part of componentsIn(stored)) {
    while (next && (next.type !== part.type || next.question_id !== part.question_id)) {
      storedKeys ??= new Set(Array.from(componentsIn(stored), key));
      if (storedKeys.has(key(next))) break;
      yield [next];
      next = markup?.next().value;
    }
    if (next && next.type === part.type && next.question_id === part.question_id) {
      yield [part, next];
      next = markup?.next().value;
    } else yield [part];
  }
  if (next) yield [next];
  if (markup) for (const part of markup) yield [part];
}

function* sectionPacks(
  section: PublicSectionConfig,
  themeDyn?: Record<string, unknown> | null,
  markupParts?: PublicSectionComponent[],
): Generator<string> {
  for (const [component, view] of packParts(section.components, markupParts)) {
    const definition = dynComponents().find(def => def.type === component.type);
    if (definition) yield* definition.packs;
    // A movement saved as a look of the part is played by the same pack as one saved in its motion group.
    if (hasPartMotion((component as { look?: Looks }).look)) yield "l5";

    const options = dynFields(component);
    const drawn = view && dynFields(view);
    if (!options && !drawn && !themeDyn) continue;
    // Keep registry order even when a look restores an earlier group on this part.
    for (const group of dynOptionGroups()) {
      const onPart = options && Object.hasOwn(options, group.key);
      const onView = drawn && Object.hasOwn(drawn, group.key);
      const onTheme = themeDyn && Object.hasOwn(themeDyn, group.key) &&
        dynThemeGroups().some(theme => theme.key === group.key);
      if (!onPart && !onView && !onTheme) continue;
      if (group.forTypes !== "*" && !group.forTypes.includes(component.type)) continue;
      if (group.valuePacks) {
        const part = component as unknown as Record<string, unknown>;
        if (onPart) yield* group.valuePacks(options[group.key], part);
        if (onView) yield* group.valuePacks(drawn[group.key], view as unknown as Record<string, unknown>);
        if (onTheme) yield* group.valuePacks(themeDyn[group.key], part);
      }
      yield* group.packs;
    }
  }

  const settings = dynFields(section);
  for (const field of dynSectionFields()) {
    const direct = field.key === "display_mode" || field.key === "continue_timing";
    if ((settings && Object.hasOwn(settings, field.key)) || (direct && Object.hasOwn(section, field.key))) {
      yield* field.packs;
    }
  }
}

// The scripts a stored look needs, by its keys (RQ-P04-33). A name without a client/pack-<name>.ts yet loads nothing.
const LOOK_PACKS: readonly (readonly [key: RegExp, pack: string])[] = [
  [/^(?:motion\.|state\.\w+\.effect\b)/, "l5-look"],
  [/^motion\.loop\./, "l5-look-loop"],
  [/^motion\.out\./, "l5-look-leave"],
  [/^motion\.count\./, "l5-look-count"],
  [/^state\.(?:\w+\.effect\b|pressed\.filter\b|(?:open|busy|done|ending)\.)/, "l5-look-effects"],
];

function* lookPacks(looks: Looks | undefined): Generator<string> {
  if (!isRecord(looks)) return;
  for (const [role, values] of Object.entries(looks)) {
    if (!isRecord(values)) continue;
    // null = cleared at this level. A movement stored on an element that nothing moves asks for no script.
    const keys = Object.keys(values).filter(key => values[key] !== null && (elementMoves(role) || !/^motion\.(?:in|out|loop)\./.test(key)));
    for (const [key, pack] of LOOK_PACKS) if (keys.some(name => key.test(name))) yield pack;
    // Today's player reads the entrance and the loop of the element that is the part. The page's own entrance comes with its
    // theme group (withPageMotion), the pop-up's with the pop-up: on any other element the player would move the wrong thing.
    if (hasPartMotion({ [role]: Object.fromEntries(keys.map(key => [key, values[key]])) } as Looks)) yield "l5";
    if (role === "page" && keys.some(key => key.startsWith("motion."))) yield "l5-look-screen";
  }
}

export function packsFor(
  config: LeadgenPublicConfig,
  themeDyn?: Record<string, unknown> | null,
  markupParts?: readonly (PublicSectionComponent[] | undefined)[],
  marker?: boolean,
  // The theme's and the funnel's looks, merged. A part's own look comes with the part.
  themeLooks?: Looks,
  // The drawn part tree, first screen and whole page: a projection drops a plain layout box, and its look with it.
  tree: { first?: readonly unknown[]; all?: readonly unknown[] } = {},
): { first: string[]; later: string[] } {
  const first = new Set<string>();
  const later = new Set<string>();
  const choiceTypes = dynOptionGroups().find(group => group.key === "answer_order")?.forTypes;
  for (const [index, section] of config.sections.entries()) {
    const target = index === 0 ? first : later;
    for (const pack of sectionPacks(section, themeDyn, markupParts?.[index])) target.add(pack);
    for (const component of componentsIn(section.components)) for (const pack of lookPacks(component.look)) target.add(pack);
    // Choices share the container limit setting but draw the reveal in l2-choice.
    if (Array.isArray(choiceTypes) && target.has("l3-layout") && !target.has("l2-choice")) {
      for (const component of componentsIn(section.components)) {
        const limit = component.dyn?.limit;
        if (isRecord(limit) && limit.reveal === "one_by_one" && choiceTypes.includes(component.type)) {
          target.add("l2-choice");
          break;
        }
      }
    }
  }

  const quote = dynFields(config)?.quote;
  if (isRecord(quote)) {
    for (const area of dynQuoteAreas()) {
      if (Object.hasOwn(quote, area.area)) {
        for (const pack of area.packs) first.add(pack);
      }
    }
  }
  if (themeDyn) {
    for (const group of dynThemeGroups()) {
      if (group.packs && Object.hasOwn(themeDyn, group.key)) {
        for (const pack of group.packs) first.add(pack);
      }
    }
  }
  for (const pack of lookPacks(themeLooks)) first.add(pack);
  for (const [nodes, target] of [[tree.first, first], [tree.all, later]] as const) {
    for (const node of componentsIn((nodes ?? []) as PublicSectionComponent[])) for (const pack of lookPacks(node.look)) target.add(pack);
  }
  const always = dynAlwaysPacks();
  if (always.length > 0 && decideEngine({ config, themeDyn, marker }) === "dyn") {
    for (const { pack } of always) first.add(pack);
  }
  if (dynFields(config)?.prior_answers === true) first.add("l1-prior"); // #14: only funnels with "Show earlier answers in later boxes" on
  // The dynamic engine leaves Places address autocomplete (runtime/maps.ts) to
  // l1-inputs, or to l1-maps when that pack is not served; presets.ts renders
  // data-lg-maps only on these two question types. It joins the first list so
  // every engine host (served page, studio preview) has it before boot wires
  // the fields, exactly where the classic runtime does.
  if (!first.has("l1-inputs") && !later.has("l1-inputs") && decideEngine({ config, themeDyn, marker }) === "dyn" &&
    config.sections.some(section => [...componentsIn(section.components)]
    .some(component => component.type === "AddressAutocompleteQuestion" || component.type === "ZIPInputQuestion"))) {
    first.add("l1-maps");
  }
  return { first: [...first], later: [...later].filter(pack => !first.has(pack)) };
}
