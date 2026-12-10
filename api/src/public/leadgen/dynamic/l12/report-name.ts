import type { LeadgenPublicConfig } from "../../config-dto";
import type { ResolvedFunnelSection } from "../../resolver";
import { dynReadyVariables, registerDynReadyVariable, type DynReadyVariable } from "../registry";
import type { L12PublicSettings } from "./area";
import { AB_REPORT_NAME } from "./client/ab-name";
import { SCREEN_REPORT_NAME } from "./client/back";

export const L12_SCREEN_REPORT_NAME: DynReadyVariable = {
  lane: "l12", id: SCREEN_REPORT_NAME, label: "Screen name for reports", group: "Visit", valueType: "text",
};

// The Flow tab labels a screen with section_name (flow-routes.ts, quoteScreens).
// Supply that default in the public screen list read by L12's ready-variable getter.
export function projectScreenReportNames(config: LeadgenPublicConfig, rows: readonly ResolvedFunnelSection[]): void {
  if (!dynReadyVariables().includes(L12_SCREEN_REPORT_NAME)) return;
  const quote = config.dyn?.quote;
  const flow = quote?.flow as L12PublicSettings | undefined;
  const screens = new Map(flow?.screens?.map(screen => [screen.section, screen] as const));
  let added = false;
  for (const { section } of rows) {
    const entry = screens.get(section.public_id);
    if (section.section_name && !entry?.report_name) {
      screens.set(section.public_id, { ...entry, section: section.public_id, report_name: section.section_name });
      added = true;
    }
  }
  if (added) {
    config.dyn = { ...config.dyn, quote: { ...quote, flow: { v: 1, ...flow, screens: [...screens.values()] } } };
  }
}

// Flow > "A/B version names in reports"; a version without a name gives its version label.
export const L12_AB_REPORT_NAME: DynReadyVariable = {
  lane: "l12", id: AB_REPORT_NAME, label: "A/B version name for reports", group: "Visit", valueType: "text",
};

export function registerL12ReportName(): void {
  registerDynReadyVariable(L12_SCREEN_REPORT_NAME);
  registerDynReadyVariable(L12_AB_REPORT_NAME);
}
