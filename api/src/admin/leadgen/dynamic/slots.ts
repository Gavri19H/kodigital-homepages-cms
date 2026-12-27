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

/** ES5: two settings as text, whatever the order of their keys (a value cleared and typed again moves to the end). */
export const PLAIN_JSON_SCRIPT = `function plainJson(settings) {
    return JSON.stringify(settings, function (key, value) {
      if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
      return Object.keys(value).sort().reduce(function (sorted, name) { sorted[name] = value[name]; return sorted; }, {});
    });
  }`;

export interface DynQuoteTab {
  lane: DynLane;
  key: "variables" | "popups" | "connectors" | "flow";
  label: string;
  render(ctx: { db: D1Database; quoteId: number }): Promise<string>;
  script?: string;
  classicScript?: string;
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
