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
}

export interface DynInspectorGroup {
  lane: DynLane;
  key: string;
  target: { kind: "component"; forTypes: readonly string[] | "*" } | { kind: "section" };
  tab: "content" | "style" | "motion";
  title: string;
  html(): string;
  script: string;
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

export interface DynThemeShapesOption {
  lane: DynLane;
  key: "card_look";
  render(theme: ThemeRecord): string;
  script?: string;
}

export interface DynOfferKind {
  lane: DynLane;
  key: string;
  label: string;
  href: string;
}

export interface DynWinnerLogicOption {
  lane: DynLane;
  key: string;
  label: string;
  settingsHtml?: string;
}

export interface DynFrameProgressStyle {
  lane: DynLane;
  key: string;
  label: string;
  controlsHtml?: string;
  script?: string;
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
export const { register: registerDynThemeTab, read: dynThemeTabs } =
  createDynRegistry<DynThemeTab>("theme tab", tab => tab.key);
export const { register: registerDynThemeShapesOption, read: dynThemeShapesOptions } =
  createDynRegistry<DynThemeShapesOption>("theme shapes option", option => option.key);
export const { register: registerDynOfferKind, read: dynOfferKinds } =
  createDynRegistry<DynOfferKind>("offer kind", kind => kind.key);
export const { register: registerDynWinnerLogicOption, read: dynWinnerLogicOptions } =
  createDynRegistry<DynWinnerLogicOption>("winner logic option", option => option.key);
export const { register: registerDynFrameProgressStyle, read: dynFrameProgressStyles } =
  createDynRegistry<DynFrameProgressStyle>("frame progress style", style => style.key);
export const { register: registerDynAdminPage, read: dynAdminPages } =
  createDynRegistry<DynAdminPage>("admin page", page => page.path);
