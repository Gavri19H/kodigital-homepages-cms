import type { Context } from "hono";
import type { ThemeRecord } from "../../../public/leadgen/designs/theme";
import type { DynLane } from "../../../public/leadgen/dynamic/registry";
import { createDynRegistry } from "../../../public/leadgen/dynamic/registry";

export interface DynLibraryTile {
  lane: DynLane;
  dataName: string;
  label: string;
  defaultType: string;
  svg: string;
  defaultProps?: Record<string, unknown>;
  // X5 (M5 red line): what the flag-off (classic) Studio palette inserts, when the full editor's defaultProps
  // changed after it (the classic palette keeps its bytes).
  classicDefaultProps?: Record<string, unknown>;
}

export interface DynInspectorGroup {
  lane: DynLane;
  key: string;
  target: { kind: "component"; forTypes: readonly string[] | "*" } | { kind: "section" };
  tab: "content" | "style" | "motion";
  title: string;
  html(): string;
  script: string;
  // X5 (M5 red line): the flag-off (classic) Studio serves exactly the bytes it served before the full editor.
  // A change made for the full editor rides these: v2Script replaces script there, and a v2Only
  // group is drawn only there. The classic Studio reads script / html() unchanged.
  v2Script?: string;
  v2Only?: boolean;
}

// The island script one Studio draws for a group: v2 = the full editor.
export function dynGroupScript(group: DynInspectorGroup, v2: boolean): string {
  return v2 && group.v2Script !== undefined ? group.v2Script : group.script;
}

/**
 * The top Save of the funnel editor also runs the Save of every changed tab. A tab that can hold unsaved changes puts
 * itself on the list as its script starts: `${joinTopSave("dyn-flow", "Flow")} { dirty: …, save: … };`
 *   dirty()  is something here not saved yet? The page asks before it is left as long as this is true.
 *   save()   the tab's own Save. It gives a promise: "" when the server took it, else the sentence that says why not
 *            (or { text, way } with the button that belongs to the sentence). A second call while it runs gives the same promise.
 */
export function joinTopSave(key: string, label: string): string {
  return `var editorPage = typeof window === 'undefined' ? {} : window;
  var topSave = editorPage.__LG_TOP_SAVE__ = editorPage.__LG_TOP_SAVE__ || { tabs: {} };
  topSave.tabs[${JSON.stringify(key)}] = Object.assign({ label: ${JSON.stringify(label)} },`;
}

export interface DynQuoteTab {
  lane: DynLane;
  key: "variables" | "popups" | "connectors" | "flow";
  label: string;
  render(ctx: { db: D1Database; quoteId: number }): Promise<string>;
  script?: string;
}

export interface DynThemeTab {
  lane: DynLane;
  key: "motion" | "popups" | "visuals" | "checkout";
  label: string;
  render(theme: ThemeRecord): string;
  script?: string;
}

export interface DynThemeTabSection {
  lane: DynLane;
  tab: DynThemeTab["key"];
  key: string;
  title: string;
  render(theme: ThemeRecord): string;
  script?: string;
}

export interface DynThemeShapesOption {
  lane: DynLane;
  key: string;
  render(theme: ThemeRecord): string;
  script?: string;
}

export interface DynOfferKind {
  lane: DynLane;
  key: string;
  label: string;
  href: string;
}

export interface DynFrameProgressStyle {
  lane: DynLane;
  key: string;
  label: string;
  controlsHtml?: string;
  script?: string;
  // Visitor packs a page needs to draw this style, even when the quote saved no settings for it.
  packs?: readonly string[];
}

export interface DynAdminPage {
  lane: DynLane;
  path: string;
  title: string;
  render(c: Context): Promise<Response>;
}

export const { register: registerDynLibraryTile, read: dynLibraryTiles } =
  createDynRegistry<DynLibraryTile>("library tile", tile => tile.dataName);
export const { register: registerDynInspectorGroup, read: dynInspectorGroups } =
  createDynRegistry<DynInspectorGroup>("inspector group", group => group.key);
export const { register: registerDynQuoteTab, read: dynQuoteTabs } =
  createDynRegistry<DynQuoteTab>("quote tab", tab => tab.key);
export const { register: registerDynThemeTabSection, read: dynThemeTabSections } =
  createDynRegistry<DynThemeTabSection>("theme tab section", section => `${section.tab}:${section.key}`);
const themeTabs = createDynRegistry<DynThemeTab>("theme tab", tab => tab.key);
export const dynThemeTabs = themeTabs.read;

export function registerDynThemeTab(tab: DynThemeTab): void {
  if (dynThemeTabs().some(existing => existing.key === tab.key)) {
    throw new Error(`Duplicate dynamic theme tab "${tab.key}"`);
  }
  // A section collision must leave the legacy tab list untouched.
  registerDynThemeTabSection({
    lane: tab.lane, tab: tab.key, key: tab.key, title: tab.label, render: theme => tab.render(theme),
    ...(tab.script !== undefined && { script: tab.script }),
  });
  themeTabs.register(tab);
}

export const { register: registerDynThemeShapesOption, read: dynThemeShapesOptions } =
  createDynRegistry<DynThemeShapesOption>("theme shapes option", option => option.key);
export const { register: registerDynOfferKind, read: dynOfferKinds } =
  createDynRegistry<DynOfferKind>("offer kind", kind => kind.key);
export const { register: registerDynBannerDesign, read: dynBannerDesigns } =
  createDynRegistry<{ lane: DynLane; id: string }>("banner design", entry => entry.id);
export const { register: registerDynFrameProgressStyle, read: dynFrameProgressStyles } =
  createDynRegistry<DynFrameProgressStyle>("frame progress style", style => style.key);
export const { register: registerDynAdminPage, read: dynAdminPages } =
  createDynRegistry<DynAdminPage>("admin page", page => page.path);
