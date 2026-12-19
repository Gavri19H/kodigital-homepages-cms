import type { Engine } from "../../look/engine";
import type { DynIssue } from "../registry";

const slots = ["left", "centre", "right"] as const;
// Same public section ID format as the pop-up quote area.
const sectionId = /^[A-Za-z0-9_-]{6,64}$/;

export interface HeaderArea {
  section: string;
  // One entry per part, in section order. Several parts can share a slot.
  slots: (typeof slots[number])[];
}

function checkHeaderArea(value: unknown, issues: DynIssue[]): value is HeaderArea {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    issues.push({ path: "", code: "invalid_header", message: "Choose a header section and its slots." });
    return false;
  }
  for (const key of Object.keys(value)) {
    if (key !== "section" && key !== "slots") {
      issues.push({ path: key, code: "unknown_key", message: `Unknown header setting "${key}".` });
    }
  }
  if (!("section" in value) || typeof value.section !== "string" || !sectionId.test(value.section)) {
    issues.push({ path: "section", code: "invalid_section", message: "Choose a header section." });
  }
  if (!("slots" in value) || !Array.isArray(value.slots)) {
    issues.push({ path: "slots", code: "invalid_slots", message: "Choose a slot for each header part." });
  } else {
    for (const [index, slot] of value.slots.entries()) {
      if (!slots.includes(slot)) {
        issues.push({ path: `slots[${index}]`, code: "invalid_slot", message: "Choose Left, Centre or Right." });
      }
    }
  }
  return issues.length === 0;
}

export function validateHeaderArea(value: unknown): DynIssue[] {
  const issues: DynIssue[] = [];
  checkHeaderArea(value, issues);
  return issues;
}

export function projectHeaderArea(value: unknown): HeaderArea | undefined {
  if (!checkHeaderArea(value, [])) return undefined;
  return { section: value.section, slots: [...value.slots] };
}

export function headerDisplayModeIssues(engine: Engine): DynIssue[] {
  return engine === "dyn" ? [] : [{
    path: "display_mode", code: "header_requires_dyn",
    message: "Move this funnel to the new engine before using a header section.",
  }];
}
