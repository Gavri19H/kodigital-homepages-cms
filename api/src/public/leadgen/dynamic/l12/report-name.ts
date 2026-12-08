import { registerDynReadyVariable, type DynReadyVariable } from "../registry";
import { AB_REPORT_NAME } from "./client/ab-name";
import { SCREEN_REPORT_NAME } from "./client/back";

export const L12_SCREEN_REPORT_NAME: DynReadyVariable = {
  lane: "l12", id: SCREEN_REPORT_NAME, label: "Screen name for reports", group: "Visit", valueType: "text",
};

// Flow > "A/B version names in reports"; a version without a name gives its version label.
export const L12_AB_REPORT_NAME: DynReadyVariable = {
  lane: "l12", id: AB_REPORT_NAME, label: "A/B version name for reports", group: "Visit", valueType: "text",
};

export function registerL12ReportName(): void {
  registerDynReadyVariable(L12_SCREEN_REPORT_NAME);
  registerDynReadyVariable(L12_AB_REPORT_NAME);
}
