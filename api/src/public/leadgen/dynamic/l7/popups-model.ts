import { ownColourHex, type OwnColour } from "../../designs/colour";

export interface PopupSheet {
  font?: "lexend" | "roboto" | "poppins";
  backdrop_ms?: number;
  enter_ms?: number;
  exit_ms?: number;
}

export type PopupTrigger =
  | { kind: "after_answer"; question?: string; value?: string | number | boolean }
  | { kind: "leave" }
  | { kind: "leave_pointer" }
  | { kind: "back_press" }
  | { kind: "time_on_screen"; seconds: number }
  | { kind: "part_percent"; part: string; percent: number }
  | { kind: "timer_end"; timer: string }
  | { kind: "condition"; condition: unknown }
  | { kind: "manual" };

// T5 G12: "sheet_card" = a bottom sheet on phones, a centre card on wider screens.
export const popupShapes = ["sheet", "card", "toast", "sheet_card", "full", "side_drawer"] as const;
export type PopupShape = typeof popupShapes[number];

// The four paired theme panels keep their matching text role. Custom panels
// choose a contrasting ink. Absent = the theme's card colour, as before.
export const POPUP_PANEL_TEXT = {
  page_background: "text_primary",
  text_primary: "page_background",
  button_primary_bg: "button_primary_text",
  button_primary_text: "button_primary_bg",
} as const;
export type PopupPanel = keyof typeof POPUP_PANEL_TEXT;
export const popupPanels = Object.keys(POPUP_PANEL_TEXT) as PopupPanel[];

const overlapChoices = ["wait_then_open", "skip_time", "replace", "open_top"] as const;
type PopupOverlap = typeof overlapChoices[number];

export interface PopupRule {
  id: string;
  popup: string;
  trigger: PopupTrigger;
  where: string[];
  // true = once per visitor, "screen_visit" = once each time the visitor is on the screen.
  once: boolean | "screen_visit";
  // Absent = the theme's pop-up shape.
  shape?: PopupShape;
  // Absent = the theme's card colour.
  panel?: PopupPanel | OwnColour;
  // Absent = always. Otherwise the pop-up opens only while this condition holds (same shape as a condition trigger).
  show_when?: unknown;
  // Existing rules skip a trigger that fires while a pop-up is open.
  if_another_open?: PopupOverlap;
  // K9a-28 (lane 9a turn): never open another pop-up right after this one was declined. Absent = as today.
  exit?: { never_right_after?: boolean };
}

export interface PopupsSettings {
  rules: PopupRule[];
}

type StoredRule = Omit<PopupRule, "where" | "once"> & { where?: string[]; once?: PopupRule["once"] };
type Issue = { path: string; code: string; message: string };
type Report = (path: string, code: string, message: string) => void;

const sectionId = /^[A-Za-z0-9_-]{6,64}$/;
const partId = /^[A-Za-z0-9_-]{1,64}$/;
const maxRules = 20;
// A pop-up that closes after its conversion reports the conversion only (live
// exit offer: Claim sends converted, No thanks sends dismissed). Parts that
// pause behind an open pop-up listen for this event as well as "popup_closed".
export const POPUP_ENDED_EVENT = "lg-dyn-popup-ended";

export function isPopupShape(value: unknown): value is PopupShape {
  return popupShapes.some(shape => shape === value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function matches(value: unknown, pattern: RegExp): value is string {
  return typeof value === "string" && pattern.test(value);
}

function checkKeys(value: Record<string, unknown>, allowed: string[], report: Report, prefix = ""): void {
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) report(prefix + key, "unknown_key", `Unknown pop-up setting "${key}".`);
  }
}

// The rules builder owns the contents of both single and grouped conditions.
function isCondition(condition: unknown): boolean {
  return isRecord(condition) && ((Object.prototype.hasOwnProperty.call(condition, "when") &&
    Object.prototype.hasOwnProperty.call(condition, "op")) || Array.isArray(condition.conditions));
}

function checkTrigger(trigger: unknown, report: Report): void {
  if (!isRecord(trigger)) {
    report("trigger", "invalid_trigger", "Choose when this pop-up should open.");
    return;
  }

  const keys = ["kind"];
  switch (trigger.kind) {
    case "after_answer": {
      keys.push("question", "value");
      if (trigger.question !== undefined && !matches(trigger.question, partId)) {
        report("trigger.question", "invalid_question", "Choose a question for this answer.");
      }
      const answer = trigger.value;
      if (answer !== undefined && typeof answer !== "string" && typeof answer !== "boolean" && !Number.isFinite(answer)) {
        report("trigger.value", "invalid_answer", "Choose a text, number, or yes/no answer.");
      }
      break;
    }
    case "time_on_screen":
      keys.push("seconds");
      if (!(typeof trigger.seconds === "number" && trigger.seconds >= 1 && trigger.seconds <= 600)) {
        report("trigger.seconds", "invalid_seconds", '"Time on a screen" needs between 1 and 600 seconds.');
      }
      break;
    case "part_percent": {
      keys.push("part", "percent");
      const message = "Choose the part and a percent from 1 to 99.";
      if (!matches(trigger.part, partId)) report("trigger.part", "invalid_part", message);
      const percent = trigger.percent;
      if (typeof percent !== "number" || !Number.isInteger(percent) || percent < 1 || percent > 99) {
        report("trigger.percent", "invalid_percent", message);
      }
      break;
    }
    case "timer_end":
      keys.push("timer");
      if (!matches(trigger.timer, /^timer:[A-Za-z0-9_-]+$/)) {
        report("trigger.timer", "invalid_timer", "Choose the timer that opens this pop-up when it ends.");
      }
      break;
    case "condition": {
      keys.push("condition");
      if (!isCondition(trigger.condition)) {
        report("trigger.condition", "invalid_condition", "Choose a condition or group of conditions for this trigger.");
      }
      break;
    }
    case "leave":
    case "leave_pointer":
    case "back_press":
    case "manual":
      break;
    default:
      report("trigger.kind", "invalid_trigger_kind", "Choose one of the eight pop-up triggers.");
      return;
  }
  checkKeys(trigger, keys, report, "trigger.");
}

function checkRule(rule: unknown, index: number, ids: Set<string>, issues: Issue[]): void {
  const base = `rules[${index}]`;
  const report: Report = (field, code, message) => issues.push({
    path: field ? `${base}.${field}` : base, code, message: `Rule ${index + 1}: ${message}`,
  });
  if (!isRecord(rule)) {
    report("", "invalid_rule", "Enter a pop-up rule.");
    return;
  }
  checkKeys(rule, ["id", "popup", "trigger", "where", "once", "shape", "panel", "show_when", "if_another_open", "exit"], report);
  if (!matches(rule.id, /^[a-z0-9][a-z0-9-]{0,31}$/)) {
    report("id", "invalid_id", "Use 1 to 32 lowercase letters, numbers, or hyphens for the rule ID. Start with a letter or number.");
  } else if (ids.has(rule.id)) {
    report("id", "duplicate_id", "Choose a rule ID that is unique in this funnel.");
  } else {
    ids.add(rule.id);
  }
  if (!matches(rule.popup, sectionId)) report("popup", "invalid_popup", "Choose a pop-up section.");
  checkTrigger(rule.trigger, report);
  if (rule.where !== undefined) {
    if (Array.isArray(rule.where)) {
      for (const [i, screen] of rule.where.entries()) {
        if (!matches(screen, sectionId)) report(`where[${i}]`, "invalid_screen", "Choose a screen from the section list.");
      }
    } else {
      report("where", "invalid_where", "Choose the screens where this pop-up can open.");
    }
  }
  if (rule.once !== undefined && typeof rule.once !== "boolean" && rule.once !== "screen_visit") {
    report("once", "invalid_once", "Choose Once per visitor, Once per screen visit, or Every time.");
  }
  if (rule.shape !== undefined && !isPopupShape(rule.shape)) {
    report("shape", "invalid_shape", "Choose Theme default, Card over dimmed page, Sheet from bottom, Side drawer, Full screen, Sheet on phones, card on desktop, or Small toast.");
  }
  if (rule.panel !== undefined && !popupPanels.includes(rule.panel as PopupPanel) && !ownColourHex(rule.panel)) {
    report("panel", "invalid_panel", "Choose Card colour, Page background, Text, Button, or Button text for the panel colour.");
  }
  if (rule.show_when !== undefined && !isCondition(rule.show_when)) {
    report("show_when", "invalid_show_when", "Choose a condition or group of conditions for Only when.");
  }
  if (rule.if_another_open !== undefined && !overlapChoices.includes(rule.if_another_open as PopupOverlap)) {
    report("if_another_open", "invalid_if_another_open", "Choose whether to wait for the open pop-up to close, skip this time, replace it, or open on top.");
  }
  if (rule.exit !== undefined) {
    if (!isRecord(rule.exit)) report("exit", "invalid_exit", "Choose the exit offer settings for this rule.");
    else {
      checkKeys(rule.exit, ["never_right_after"], report, "exit.");
      if (rule.exit.never_right_after !== undefined && typeof rule.exit.never_right_after !== "boolean") {
        report("exit.never_right_after", "invalid_never_right_after", "Turn Never right after another pop-up on or off.");
      }
    }
  }
}

function checkSettings(value: unknown, issues: Issue[]): value is { rules: StoredRule[] } {
  const report: Report = (path, code, message) => issues.push({ path, code, message });
  if (!isRecord(value)) {
    report("rules", "invalid_settings", "Pop-up settings must contain a list of rules.");
    return false;
  }
  checkKeys(value, ["rules"], report);
  if (!Array.isArray(value.rules)) {
    report("rules", "invalid_rules", "Enter a list of pop-up rules.");
    return false;
  }
  if (value.rules.length > maxRules) {
    report("rules", "too_many_rules", `Use at most ${maxRules} pop-up rules per funnel.`);
    return false;
  }
  const ids = new Set<string>();
  for (const [index, rule] of value.rules.entries()) checkRule(rule, index, ids, issues);
  return issues.length === 0;
}

export function validatePopups(value: unknown): Issue[] {
  const issues: Issue[] = [];
  checkSettings(value, issues);
  return issues;
}

export function projectPopups(value: unknown): PopupsSettings {
  if (!checkSettings(value, [])) return { rules: [] };
  return {
    // Publish optional choices only when stored so existing rules keep their bytes.
    rules: value.rules.map(({ id, popup, trigger, where = [], once = true, shape, panel, show_when, if_another_open, exit }) => ({
      id, popup, trigger, where, once, ...(shape !== undefined && { shape }), ...(panel !== undefined && { panel }),
      ...(show_when !== undefined && { show_when }), ...(if_another_open !== undefined && { if_another_open }),
      ...(exit !== undefined && { exit }),
    })),
  };
}
