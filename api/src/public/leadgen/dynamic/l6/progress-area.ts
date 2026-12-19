import { varsOption } from "../l1/vars-option";
import type { VarSpan } from "../shared/variables";
import type { ProgressSegment, ProgressSettings } from "./progress-types";

export type { ProgressSettings } from "./progress-types";

type Issue = { path: string; code: string; message: string };

function issue(path: string, message: string): Issue {
  return { path, code: "invalid_progress_setting", message };
}

function checkRecord(
  value: unknown, path: string, keys: readonly string[], name: string, issues: Issue[],
): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    issues.push(issue(path, `Use an object for ${name}.`));
    return false;
  }
  for (const key of Object.keys(value)) {
    if (!keys.includes(key)) {
      issues.push(issue(path ? `${path}.${key}` : key, `Remove the unrecognized setting in ${name}.`));
    }
  }
  return true;
}

function readScreens(value: unknown, path: string, issues: Issue[]): string[] {
  if (!Array.isArray(value)) {
    issues.push(issue(path, "Choose screens from the list."));
    return [];
  }
  const screens = new Set<string>();
  for (const [index, id] of value.entries()) {
    if (typeof id === "string" && id.trim()) screens.add(id);
    else issues.push(issue(`${path}[${index}]`, "Choose a screen from the list."));
  }
  return Array.from(screens);
}

function readSections(value: unknown, issues: Issue[]): ProgressSettings["sections"] {
  const keys = ["segments", "hide_on", "hide_unmapped", "count_current", "look", "gap_px", "corner_px", "label"];
  if (!checkRecord(value, "sections", keys, "the section settings", issues)) {
    return undefined;
  }
  const segments: ProgressSegment[] = [];
  const assigned = new Set<string>();
  if (!Array.isArray(value.segments) || value.segments.length < 1 || value.segments.length > 8) {
    issues.push(issue("sections.segments", "Choose between 1 and 8 segments."));
  } else {
    for (const [index, segment] of value.segments.entries()) {
      const path = `sections.segments[${index}]`;
      if (!checkRecord(segment, path, ["label", "screens", "spans"], `segment ${index + 1}`, issues)) continue;
      const label = typeof segment.label === "string" ? segment.label.trim() : "";
      if (!label || label.length > 40) {
        issues.push(issue(`${path}.label`, `Give segment ${index + 1} a label of 1 to 40 characters.`));
      }
      const screens = readScreens(segment.screens, `${path}.screens`, issues);
      if (screens.some(id => assigned.has(id))) {
        issues.push(issue(`${path}.screens`, `A screen in segment ${index + 1} is already in another segment. Choose one segment per screen.`));
      }
      for (const id of screens) assigned.add(id);
      const entry: ProgressSegment = { label, screens };
      if (segment.spans !== undefined) {
        const vars = { spans: segment.spans };
        const problems = varsOption.validate(vars, {});
        issues.push(...problems.map(problem => ({ ...problem, path: `${path}.${problem.path}` })));
        const projected = varsOption.project(vars, {}) as { spans: Record<string, VarSpan> } | undefined;
        if (projected) {
          const used = Object.entries(projected.spans).filter(([key]) => label.includes(`{{v:${key}}}`));
          if (used.length) entry.spans = Object.fromEntries(used);
        }
      }
      segments.push(entry);
    }
  }
  if (typeof value.hide_unmapped !== "boolean") {
    issues.push(issue("sections.hide_unmapped", "Choose whether to hide progress on screens that are in no section."));
  }
  if (value.count_current !== undefined && typeof value.count_current !== "boolean") {
    issues.push(issue("sections.count_current", "Choose whether to count the current screen as done."));
  }
  const sections: NonNullable<ProgressSettings["sections"]> = {
    segments, hide_on: readScreens(value.hide_on, "sections.hide_on", issues),
    hide_unmapped: value.hide_unmapped === true, count_current: value.count_current === true,
  };
  if (value.look === "continuous" || value.look === "segments") sections.look = value.look;
  else if (value.look !== undefined) issues.push(issue("sections.look", "Choose Continuous or Segments."));
  if (value.label === "each" || value.label === "centred") sections.label = value.label;
  else if (value.label !== undefined) issues.push(issue("sections.label", "Choose a label for each step or one centred label."));
  for (const key of ["gap_px", "corner_px"] as const) {
    const px = value[key];
    if (px === undefined) continue;
    if (typeof px === "number" && px >= 0 && px <= 24) sections[key] = px;
    else issues.push(issue(`sections.${key}`, "Enter a size between 0 and 24 pixels."));
  }
  return sections;
}

function readCounter(value: unknown, issues: Issue[]): ProgressSettings["counter"] {
  if (!checkRecord(value, "counter", ["hide_on", "bar_hide_on", "place", "format", "side", "total", "start_offset"], "the counter settings", issues)) {
    return undefined;
  }
  const counter: NonNullable<ProgressSettings["counter"]> = {
    hide_on: readScreens(value.hide_on, "counter.hide_on", issues),
    ...(value.bar_hide_on !== undefined && { bar_hide_on: readScreens(value.bar_hide_on, "counter.bar_hide_on", issues) }),
  };
  for (const key of ["total", "start_offset"] as const) {
    const n = value[key];
    if (n === undefined) continue;
    if (typeof n !== "number" || !Number.isSafeInteger(n) || n < (key === "total" ? 1 : 0)) {
      issues.push(issue("counter." + key, key === "total" ? "Enter a positive whole total." : "Enter a whole offset of zero or more."));
    } else counter[key] = n;
  }
  if (counter.total !== undefined && (counter.start_offset ?? 0) >= counter.total) {
    issues.push(issue("counter.start_offset", "Start offset must be less than Counter total."));
  }
  if (value.place === undefined) {
    for (const key of ["format", "side"]) {
      if (value[key] !== undefined) {
        issues.push(issue(`counter.${key}`, "Choose to show the counter in the header first."));
      }
    }
    return counter;
  }
  if (value.place !== "header") {
    issues.push(issue("counter.place", "Choose a counter for the header or turn it off."));
    return counter;
  }
  counter.place = value.place;
  if (value.format === "number" || value.format === "step_words") counter.format = value.format;
  else if (value.format !== undefined) {
    issues.push(issue("counter.format", 'Choose "5 / 52" or "Step 5 of 52" for the counter.'));
  }
  if (value.side === "left" || value.side === "right") counter.side = value.side;
  else if (value.side !== undefined) {
    issues.push(issue("counter.side", "Choose Left or Right for the counter."));
  }
  return counter;
}

function readProgress(value: unknown): { settings: ProgressSettings; issues: Issue[] } {
  const settings: ProgressSettings = {};
  const issues: Issue[] = [];
  if (checkRecord(value, "", ["sections", "counter", "fill"], "the progress settings", issues)) {
    if (value.sections !== undefined) settings.sections = readSections(value.sections, issues);
    if (value.counter !== undefined) settings.counter = readCounter(value.counter, issues);
    if (value.fill !== undefined && checkRecord(value.fill, "fill", ["fills"], "the fill settings", issues)) {
      const { fills } = value.fill;
      if (fills === "steps_passed") settings.fill = { fills };
      else if (fills !== undefined && fills !== "screens_passed") {
        issues.push(issue("fill.fills", "Choose Screens passed or Steps passed."));
      }
    }
  }
  return { settings, issues };
}

export const progressArea = {
  lane: "l6" as const,
  area: "progress",
  packs: ["l1", "l6-text", "l6-progress"],
  validate(value: unknown): Issue[] {
    return readProgress(value).issues;
  },
  project(value: unknown): ProgressSettings | undefined {
    const { settings, issues } = readProgress(value);
    return issues.length ? undefined : settings;
  },
};
