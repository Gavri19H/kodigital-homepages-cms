import type { ExecLane, SpecFile } from "../types";
import * as partsButton from "./parts-button";
import * as partsQuestions from "./parts-questions";
import * as partsContent from "./parts-content";
import * as partsLayout from "./parts-layout";
import * as partsMotion from "./parts-motion";
import * as screensTheme from "./screens-theme";
import * as screensEditor from "./screens-editor";
import * as screensEngine from "./screens-engine";
import * as screensPictures from "./screens-pictures";
import * as screensFunnel from "./screens-funnel";
import * as partsOffers from "./parts-offers";
import * as screensOffers from "./screens-offers";

// Frozen after wave 0 in the order of the L1 spec-file table.
export const SPEC_FILES: readonly SpecFile[] = [
  partsButton.spec,
  partsQuestions.spec,
  partsContent.spec,
  partsLayout.spec,
  partsMotion.spec,
  screensTheme.spec,
  screensEditor.spec,
  screensEngine.spec,
  screensPictures.spec,
  screensFunnel.spec,
  partsOffers.spec,
  screensOffers.spec,
];

export function buildEntryOwner(files: readonly SpecFile[]): Record<string, ExecLane> {
  const owners: Record<string, ExecLane> = Object.create(null);
  for (const { entries, lane } of files) {
    for (const entry of entries) {
      if (entry in owners) {
        throw new Error(`Duplicate inspector entry "${entry}"`);
      }
      owners[entry] = lane;
    }
  }
  return owners;
}

export const ENTRY_OWNER: Readonly<Record<string, ExecLane>> = buildEntryOwner(SPEC_FILES);

export const TYPE_MAPS: readonly Readonly<Record<string, string>>[] = [
  partsButton.typeMap,
  partsQuestions.typeMap,
  partsContent.typeMap,
  partsLayout.typeMap,
  partsMotion.typeMap,
  partsOffers.typeMap,
];
