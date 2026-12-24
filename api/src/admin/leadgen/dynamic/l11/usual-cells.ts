import { PRESETS } from "../../../../public/leadgen/dynamic/l11/shared/presets";

// R7-078: a new Google connection starts with an empty column, and each cell needs the measurement ID (tid).
// The ready-made Google cells come from one saved funnel (presets.ts canonicalWalk): what only that funnel sends stays out,
// such as its version, its forecast, the state of its Google Ads conversion and its fixed texts.
const OWN = new Set(["funnel_version", "ltv_model", "predicted_ltv", "google_conversion"]);

export const USUAL_CELLS = {
  ga4_server: Object.fromEntries(Object.entries(PRESETS.ga4_server.defaultCells).flatMap(([moment, cells]) => {
    const kept = (cells ?? []).filter(cell => !cell.rules.screens && !cell.rules.parts).map(cell => {
      const amount = cell.fields.find(field => field.name === "amount");
      return { ...cell, fields: cell.fields.filter(field => !OWN.has(field.name) && !("const" in field.source))
        .map(field => field.name === "value" && amount ? { ...amount, name: "value" } : field) };
    });
    return kept.length ? [[moment, kept]] : [];
  })),
};
