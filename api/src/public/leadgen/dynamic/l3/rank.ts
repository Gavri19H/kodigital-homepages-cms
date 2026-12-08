import { registerDynReadyVariable, type DynReadyVariable } from "../registry";
import { RANK_COUNT_REF, RANK_POSITION_REF } from "./client/rank-refs";

// The position exists only inside the shown items of a container set to
// "Ranked list"; the count also on the rest of the screen that shows the list
// (W3, B2 screen 24). The visitor's page reads them (l3/client/limit.ts).
// Elsewhere they are empty.
export const L3_RANK_VARIABLES: (DynReadyVariable & { example: string })[] = [
  { lane: "l3", id: RANK_POSITION_REF, label: "Position in ranked list", group: "Ranked list", valueType: "number", example: "1" },
  { lane: "l3", id: RANK_COUNT_REF, label: "Items shown in ranked list", group: "Ranked list", valueType: "number", example: "5" },
];

export function registerL3RankVariables(): void {
  for (const variable of L3_RANK_VARIABLES) registerDynReadyVariable(variable);
}
