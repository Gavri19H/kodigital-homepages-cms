import type { LeadgenConditionOp } from "../../../../admin/leadgen/db-types";
import { isPendingMediaRef, mediaUrl } from "../../../view-models/media-url";
import { isFunnelColour, type FunnelColour } from "../../designs/colour";
import { validateLook, type Looks } from "../../look/shape";
import { LG_DYN_PACKS } from "../packs.generated";
import { registerDynQuoteArea, type DynIssue, type DynQuoteAreaDef } from "../registry";
import { CLICK_ID_PARAMS } from "../shared/attribution";

export const L12_AREA = "flow";

export type L12Settings = {
  v: 1;
  remember?: { days: number };
  links?: Array<{ id: string; section: string; who: "anyone" | "returning" }>;
  ads?: { extra_click_ids?: string[] };
  codes?: true;
  test_all?: true;
  screens?: L12Screen[];
  ab_names?: L12AbName[];
  prefill?: L12Prefill[];
};

// Per-screen Flow choices: where Back goes (another screen, or stay on this
// screen), the screen's name in reports, its address name (?screen=<name>) and
// "Show this screen only when" (show_when) and "The quiz ends after this screen"
// (quiz_end: Quote completed is sent when the visitor moves on from it).
// Header, logo, background and keep-on-top overrides apply to this screen only.
export type L12Screen = {
  section: string; back?: string; stay?: true; report_name?: string; address?: string; show_when?: L12ScreenRule;
  quiz_end?: true;
  header?: "hide";
  footer?: "hide";
  frame_looks?: Looks;
  logo?: "hide";
  logo_align?: "left" | "center" | "right";
  counter_number?: number;
  // Screen settings › Back button. Absence inherits the theme, including the button position.
  back_button?: "hide" | "arrow_only";
  background?: "role" | "image";
  background_role?: FunnelColour;
  background_media?: string;
  keep_on_top?: "none" | "progress" | "timer_bar";
};
// "Show this screen only when": picked conditions joined by Match ALL / ANY, the
// same rows, operators and values as a part's show-when. The page config adds it
// to every published part of the screen (config-dto.ts), so the engine skips the
// screen exactly as it skips a screen whose parts are all hidden.
type RuleScalar = string | number | boolean;
export type L12ScreenCondition = {
  when: string; op: LeadgenConditionOp; value?: RuleScalar; values?: RuleScalar[]; from?: number; to?: number;
};
export type L12ScreenRule = { match: "all" | "any"; conditions: L12ScreenCondition[] };
// Public Flow settings resolve picked images and name the packs these screens use.
export type L12PublicSettings = Omit<L12Settings, "screens"> & {
  screens?: Array<Omit<L12Screen, "background_media"> & { background_url?: string }>;
  nav_pack?: string;
  progress_pack?: string;
  stick_pack?: string;
};
export const L12_NAV_PACK = "l12-nav";
// Flow > "A/B version names in reports": the name partners receive for one A/B version.
export type L12AbName = { variant: string; name: string };
// Flow > "Fill answers from the link": the link parameter's name (as it is in the
// URL) and the picked question it fills when that question has no answer yet.
export type L12Prefill = { param: string; question: string };

const settingKeys = new Set(["v", "remember", "links", "ads", "codes", "test_all", "screens", "ab_names", "prefill"]);
const screenKeys = new Set([
  "section", "back", "stay", "report_name", "address", "show_when", "quiz_end",
  "header", "footer", "frame_looks", "logo", "logo_align", "counter_number", "back_button", "background", "background_role", "background_media", "keep_on_top",
]);
const ruleKeys = new Set(["match", "conditions"]);
const conditionKeys = new Set(["when", "op", "value", "values", "from", "to"]);
const RULE_OPS: ReadonlySet<string> = new Set<LeadgenConditionOp>(["eq", "neq", "gt", "lt", "gte", "lte", "range", "in", "not_in"]);
export const MAX_SCREEN_RULE_CONDITIONS = 20;
const MAX_RULE_VALUES = 50;
export const MAX_FLOW_SCREENS = 200;
export const MAX_AB_NAMES = 50;
export const MAX_PREFILL = 20;
const builtInClickIds: ReadonlySet<string> = new Set(CLICK_ID_PARAMS);

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function issue(path: string, code: string, message: string): DynIssue {
  return { path, code, message };
}

function validateLinks(links: unknown): DynIssue[] {
  if (!Array.isArray(links)) return [issue("links", "invalid_links", "Enter screen links as a list.")];
  if (links.length > 20) return [issue("links", "too_many_links", "Use up to 20 screen links.")];

  const issues: DynIssue[] = [];
  const ids = new Set<string>();
  const sections = new Set<string>();
  for (const [index, link] of links.entries()) {
    const path = `links[${index}]`;
    if (!isRecord(link)) {
      issues.push(issue(path, "invalid_link", "Enter a link with an id, a screen and an audience."));
      continue;
    }
    const { id, section, who } = link;
    if (typeof id !== "string" || !/^[a-z][a-z0-9_]{0,31}$/.test(id)) {
      issues.push(issue(`${path}.id`, "invalid_link_id",
        "Start the link id with a lowercase letter and use up to 32 lowercase letters, numbers or underscores."));
    } else if (ids.has(id)) {
      issues.push(issue(`${path}.id`, "duplicate_link_id", "Give each link a different id."));
    } else {
      ids.add(id);
    }
    if (typeof section !== "string" || !section.trim() || section.length > 64) {
      issues.push(issue(`${path}.section`, "invalid_link_section", "Choose a screen with an id of 1 to 64 characters."));
    } else if (sections.has(section)) {
      issues.push(issue(`${path}.section`, "duplicate_link_section", "Choose a different screen for each link."));
    } else {
      sections.add(section);
    }
    if (who !== "anyone" && who !== "returning") {
      issues.push(issue(`${path}.who`, "invalid_link_audience", "Choose anyone or returning visitors for this link."));
    }
  }
  return issues;
}

function validateAds(ads: unknown): DynIssue[] {
  if (!isRecord(ads)) return [issue("ads", "invalid_ads", "Enter ad tracking settings as an object.")];
  if (!Object.hasOwn(ads, "extra_click_ids")) return [];
  const extras = ads.extra_click_ids;
  const path = "ads.extra_click_ids";
  if (!Array.isArray(extras)) return [issue(path, "invalid_click_ids", "Enter extra click id names as a list.")];
  if (extras.length > 10) return [issue(path, "too_many_click_ids", "Use up to 10 extra click id names.")];

  const issues: DynIssue[] = [];
  const names = new Set<string>();
  for (const [index, name] of extras.entries()) {
    const field = `${path}[${index}]`;
    if (typeof name !== "string" || !/^[A-Za-z0-9_]{1,40}$/.test(name)) {
      issues.push(issue(field, "invalid_click_id", "Use 1 to 40 letters, numbers or underscores for a click id name."));
      continue;
    }
    // Picker ids are lowercase, while the URL parameter keeps its original spelling.
    const normalized = name.toLowerCase();
    if (normalized.startsWith("utm_") || builtInClickIds.has(normalized)) {
      issues.push(issue(field, "reserved_click_id", "This parameter is already tracked. Choose another click id name."));
    } else if (names.has(normalized)) {
      issues.push(issue(field, "duplicate_click_id", "Give each extra click id a different name, even when capitalized differently."));
    }
    names.add(normalized);
  }
  return issues;
}

function validScreenId(value: unknown): value is string {
  return typeof value === "string" && value.trim() !== "" && value.length <= 64;
}

function validReportName(name: unknown): name is string {
  return typeof name === "string" && name.trim() === name && name !== "" && name.length <= 64
    && !/[\u0000-\u001f\u007f]/.test(name);
}

function validateAbNames(rows: unknown): DynIssue[] {
  if (!Array.isArray(rows)) return [issue("ab_names", "invalid_ab_names", "Enter A/B version names as a list.")];
  if (rows.length > MAX_AB_NAMES) {
    return [issue("ab_names", "too_many_ab_names", `Use names for up to ${MAX_AB_NAMES} A/B versions.`)];
  }
  const issues: DynIssue[] = [];
  const versions = new Set<string>();
  for (const [index, row] of rows.entries()) {
    const path = `ab_names[${index}]`;
    if (!isRecord(row)) {
      issues.push(issue(path, "invalid_ab_name", "Enter an A/B version with its name in reports."));
      continue;
    }
    for (const key of Object.keys(row)) {
      if (key !== "variant" && key !== "name") {
        issues.push(issue(`${path}.${key}`, "unknown_ab_name_setting", "Remove this unrecognized A/B version setting."));
      }
    }
    if (!validScreenId(row.variant)) {
      issues.push(issue(`${path}.variant`, "invalid_ab_version", "Choose an A/B version with an id of 1 to 64 characters."));
    } else if (versions.has(row.variant)) {
      issues.push(issue(`${path}.variant`, "duplicate_ab_version", "Give each A/B version one name."));
    } else {
      versions.add(row.variant);
    }
    if (!validReportName(row.name)) {
      issues.push(issue(`${path}.name`, "invalid_ab_report_name",
        "Enter a name in reports of 1 to 64 characters, without spaces at the start or end."));
    }
  }
  return issues;
}

function validatePrefill(rows: unknown): DynIssue[] {
  if (!Array.isArray(rows)) return [issue("prefill", "invalid_prefill", "Enter the answers to fill from the link as a list.")];
  if (rows.length > MAX_PREFILL) {
    return [issue("prefill", "too_many_prefill", `Fill up to ${MAX_PREFILL} answers from the link.`)];
  }
  const issues: DynIssue[] = [];
  const questions = new Set<string>();
  for (const [index, row] of rows.entries()) {
    const path = `prefill[${index}]`;
    if (!isRecord(row)) {
      issues.push(issue(path, "invalid_prefill_row", "Enter a link parameter name and the question it fills."));
      continue;
    }
    for (const key of Object.keys(row)) {
      if (key !== "param" && key !== "question") {
        issues.push(issue(`${path}.${key}`, "unknown_prefill_setting", "Remove this unrecognized link answer setting."));
      }
    }
    if (typeof row.param !== "string" || !/^[A-Za-z0-9_.-]{1,40}$/.test(row.param)) {
      issues.push(issue(`${path}.param`, "invalid_prefill_param",
        "Enter the link parameter name as it is in the link: 1 to 40 letters, numbers, dots, dashes or underscores."));
    }
    if (typeof row.question !== "string" || !/^answer:[A-Za-z0-9_.-]{1,64}$/.test(row.question)) {
      issues.push(issue(`${path}.question`, "invalid_prefill_question", "Choose the question this link parameter fills."));
    } else if (questions.has(row.question)) {
      issues.push(issue(`${path}.question`, "duplicate_prefill_question", "Fill each question from one link parameter."));
    } else {
      questions.add(row.question);
    }
  }
  return issues;
}

function isRuleScalar(value: unknown): value is RuleScalar {
  return typeof value === "string" || typeof value === "boolean" || (typeof value === "number" && Number.isFinite(value));
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function validateCondition(condition: unknown, path: string, n: number): DynIssue[] {
  if (!isRecord(condition)) return [issue(path, "invalid_screen_rule_condition", `Choose a field, a comparison and a value for condition ${n}.`)];
  const issues: DynIssue[] = [];
  for (const key of Object.keys(condition)) {
    if (!conditionKeys.has(key)) issues.push(issue(`${path}.${key}`, "unknown_screen_rule_setting", "Remove this unrecognized rule setting."));
  }
  const { when, op } = condition;
  if (typeof when !== "string" || when.trim() === "" || when.length > 200) {
    issues.push(issue(`${path}.when`, "invalid_screen_rule_field", `Choose the field condition ${n} checks.`));
  }
  if (typeof op !== "string" || !RULE_OPS.has(op)) {
    issues.push(issue(`${path}.op`, "invalid_screen_rule_op", `Choose how condition ${n} compares.`));
  } else if (op === "range") {
    if (!isFiniteNumber(condition.from) || !isFiniteNumber(condition.to)) {
      issues.push(issue(path, "invalid_screen_rule_range", `Enter both numbers for "between" in condition ${n}.`));
    }
  } else if (op === "in" || op === "not_in") {
    const values = condition.values;
    if (!Array.isArray(values) || values.length === 0 || values.length > MAX_RULE_VALUES || !values.every(isRuleScalar)) {
      issues.push(issue(`${path}.values`, "invalid_screen_rule_values", `Choose 1 to ${MAX_RULE_VALUES} values for condition ${n}.`));
    }
  } else if (op === "eq" || op === "neq") {
    if (!isRuleScalar(condition.value)) {
      issues.push(issue(`${path}.value`, "invalid_screen_rule_value", `Choose or enter the value condition ${n} compares with.`));
    }
  } else if (!isFiniteNumber(condition.value)) {
    issues.push(issue(`${path}.value`, "invalid_screen_rule_number", `Enter a number for condition ${n}.`));
  }
  return issues;
}

function validateScreenRule(rule: unknown, path: string): DynIssue[] {
  if (!isRecord(rule)) return [issue(path, "invalid_screen_rule", "Add the conditions that show this screen, or remove the rule.")];
  const issues: DynIssue[] = [];
  for (const key of Object.keys(rule)) {
    if (!ruleKeys.has(key)) issues.push(issue(`${path}.${key}`, "unknown_screen_rule_setting", "Remove this unrecognized rule setting."));
  }
  if (rule.match !== "all" && rule.match !== "any") {
    issues.push(issue(`${path}.match`, "invalid_screen_rule_match", "Choose Match ALL or Match ANY of these conditions."));
  }
  const conditions = rule.conditions;
  if (!Array.isArray(conditions) || conditions.length === 0) {
    issues.push(issue(`${path}.conditions`, "invalid_screen_rule", "Add the conditions that show this screen, or remove the rule."));
  } else if (conditions.length > MAX_SCREEN_RULE_CONDITIONS) {
    issues.push(issue(`${path}.conditions`, "too_many_screen_rule_conditions", `Use up to ${MAX_SCREEN_RULE_CONDITIONS} conditions for a screen.`));
  } else {
    conditions.forEach((condition, index) => issues.push(...validateCondition(condition, `${path}.conditions[${index}]`, index + 1)));
  }
  return issues;
}

// The public rule keeps only the keys its operator reads.
function projectScreenRule({ match, conditions }: L12ScreenRule): L12ScreenRule {
  return {
    match,
    conditions: conditions.map(({ when, op, value, values, from, to }) => op === "range" ? { when, op, from, to }
      : op === "in" || op === "not_in" ? { when, op, values } : { when, op, value }),
  };
}

// The same storage-key rule as isMediaKey in l3/options.ts.
function isMediaKey(value: unknown): value is string {
  if (typeof value !== "string" || value.trim() !== value || isPendingMediaRef(value)) return false;
  return !/^[a-z][a-z\d+.-]*:/i.test(value) && !/[\\?#]/.test(value)
    && value.split("/").every(segment => segment !== "" && segment !== "." && segment !== "..");
}

// The screen owns only these frame values. Other roles and page-wide styling stay with the funnel.
export const SCREEN_FRAME_KEYS = ["box.fill.colour", "box.border.width", "box.border.colour", "box.corners.all",
  "box.pad.top", "box.pad.bottom"];
export function validFrameLooks(looks: unknown): looks is Looks {
  return isRecord(looks) && Object.entries(looks).every(([role, values]) =>
    ["header_row", "progress_row", "footer_row"].includes(role) && isRecord(values) &&
    Object.keys(values).every(key => SCREEN_FRAME_KEYS.includes(key.replace(/@desktop$/, "")))) &&
    validateLook(looks, "funnel").length === 0;
}

function validateScreenLook(screen: Record<string, unknown>, path: string): DynIssue[] {
  const { header, logo, back_button, background, background_role, background_media, keep_on_top } = screen;
  const issues: DynIssue[] = [];
  function report(field: string, instruction: string) {
    const label = validScreenId(screen.section) ? `screen "${screen.section}"` : "this screen";
    issues.push(issue(`${path}.${field}`, `invalid_screen_${field}`, `For ${label}, ${instruction}.`));
  }
  if (header !== undefined && header !== "hide") report("header", "choose Theme or Hide on this screen for Header");
  if (screen.footer !== undefined && screen.footer !== "hide") report("footer", "choose Theme or Hide on this screen for Footer");
  if (screen.frame_looks !== undefined && !validFrameLooks(screen.frame_looks)) report("frame_looks", "check the frame settings");
  if (logo !== undefined && logo !== "hide") report("logo", "choose Theme or Hide on this screen for Logo");
  if (screen.logo_align !== undefined && !["left", "center", "right"].some(align => screen.logo_align === align)) {
    report("logo_align", "choose Theme, Left, Centre or Right for Logo alignment");
  }
  if (screen.counter_number !== undefined &&
      (typeof screen.counter_number !== "number" || !Number.isSafeInteger(screen.counter_number) || screen.counter_number < 1)) {
    report("counter_number", "enter a positive whole number for the counter");
  }
  if (back_button !== undefined && back_button !== "hide" && back_button !== "arrow_only") {
    report("back_button", "choose Theme, Hide on this screen or Arrow only for Back button");
  }
  if (background !== undefined && background !== "role" && background !== "image") {
    report("background", "choose Theme, A theme colour or An image for Background");
  }
  if (background === "role" && !isFunnelColour(background_role)) {
    report("background_role", "pick a theme colour for the background");
  } else if (background !== "role" && background_role !== undefined) {
    report("background_role", "choose A theme colour to use a background colour");
  }
  if (background === "image" && !isMediaKey(background_media)) {
    report("background_media", "pick a background image from the media library");
  } else if (background !== "image" && background_media !== undefined) {
    report("background_media", "choose An image to use a background image");
  }
  if (keep_on_top !== undefined && keep_on_top !== "none" && keep_on_top !== "progress" && keep_on_top !== "timer_bar") {
    report("keep_on_top", "choose Funnel setting, Nothing, Progress or Timer bar for Keep on top");
  }
  return issues;
}

function validateScreens(screens: unknown): DynIssue[] {
  if (!Array.isArray(screens)) return [issue("screens", "invalid_screens", "Enter screen settings as a list.")];
  if (screens.length > MAX_FLOW_SCREENS) {
    return [issue("screens", "too_many_screens", `Use settings for up to ${MAX_FLOW_SCREENS} screens.`)];
  }
  const issues: DynIssue[] = [];
  const sections = new Set<string>();
  const addresses = new Set<string>();
  let quizEnd = false;
  for (const [index, screen] of screens.entries()) {
    const path = `screens[${index}]`;
    if (!isRecord(screen)) {
      issues.push(issue(path, "invalid_screen", "Enter a screen with its Back choice or its name in reports."));
      continue;
    }
    let hasSetting = false;
    for (const key of Object.keys(screen)) {
      if (!screenKeys.has(key)) {
        issues.push(issue(`${path}.${key}`, "unknown_screen_setting", "Remove this unrecognized screen setting."));
      } else if (key !== "section" && screen[key] !== undefined) {
        hasSetting = true;
      }
    }
    const { section, back, stay, report_name: name, address, show_when: showWhen, quiz_end: quizEndsHere } = screen;
    if (!validScreenId(section)) {
      issues.push(issue(`${path}.section`, "invalid_screen_section", "Choose a screen with an id of 1 to 64 characters."));
    } else if (sections.has(section)) {
      issues.push(issue(`${path}.section`, "duplicate_screen_section", "Give each screen one row of settings."));
    } else {
      sections.add(section);
    }
    if (back !== undefined) {
      if (!validScreenId(back)) {
        issues.push(issue(`${path}.back`, "invalid_back_screen", "Choose the screen Back goes to."));
      } else if (back === section) {
        issues.push(issue(`${path}.back`, "back_to_same_screen", "Choose a different screen for Back."));
      }
    }
    if (stay !== undefined && stay !== true) {
      issues.push(issue(`${path}.stay`, "invalid_stay", "Set Stay on this screen to true, or leave this setting out."));
    } else if (stay && back !== undefined) {
      issues.push(issue(`${path}.back`, "back_and_stay", "Choose a screen for Back or Stay on this screen, not both."));
    }
    if (name !== undefined && !validReportName(name)) {
      issues.push(issue(`${path}.report_name`, "invalid_report_name",
        "Enter a name in reports of 1 to 64 characters, without spaces at the start or end."));
    }
    if (address !== undefined) {
      if (typeof address !== "string" || !/^[a-z0-9][a-z0-9-]{0,39}$/.test(address)) {
        issues.push(issue(`${path}.address`, "invalid_address",
          "Enter an address name of 1 to 40 lowercase letters, numbers or dashes, starting with a letter or number."));
      } else if (addresses.has(address)) {
        issues.push(issue(`${path}.address`, "duplicate_address", "Give each screen a different address name."));
      } else {
        addresses.add(address);
      }
    }
    if (showWhen !== undefined) issues.push(...validateScreenRule(showWhen, `${path}.show_when`));
    if (quizEndsHere !== undefined && quizEndsHere !== true) {
      issues.push(issue(`${path}.quiz_end`, "invalid_quiz_end", "Set The quiz ends after this screen to true, or leave this setting out."));
    } else if (quizEndsHere && quizEnd) {
      issues.push(issue(`${path}.quiz_end`, "duplicate_quiz_end", "Choose one screen after which the quiz ends."));
    } else if (quizEndsHere) {
      quizEnd = true;
    }
    issues.push(...validateScreenLook(screen, path));
    if (!hasSetting) {
      issues.push(issue(path, "empty_screen", "Choose where Back goes or a name in reports, or remove this screen."));
    }
  }
  return issues;
}

function validateSettings(value: unknown): DynIssue[] {
  if (!isRecord(value)) return [issue("", "invalid_flow", "Enter Flow settings as an object.")];
  const issues: DynIssue[] = [];
  for (const key of Object.keys(value)) {
    if (!settingKeys.has(key)) issues.push(issue(key, "unknown_flow_setting", "Remove this unrecognized Flow setting."));
  }
  if (value.v !== 1) issues.push(issue("v", "invalid_version", "Use version 1 for Flow settings."));
  if (Object.hasOwn(value, "remember")) {
    const days = isRecord(value.remember) ? value.remember.days : undefined;
    if (typeof days !== "number" || !Number.isInteger(days) || days < 1 || days > 365) {
      issues.push(issue("remember.days", "invalid_remember_days", "Choose a whole number from 1 to 365 days to remember progress."));
    }
  }
  if (Object.hasOwn(value, "links")) issues.push(...validateLinks(value.links));
  if (Object.hasOwn(value, "ads")) issues.push(...validateAds(value.ads));
  if (Object.hasOwn(value, "codes") && value.codes !== true) {
    issues.push(issue("codes", "invalid_codes", "Set link codes to true to apply them, or leave this setting out."));
  }
  if (Object.hasOwn(value, "test_all") && value.test_all !== true) {
    issues.push(issue("test_all", "invalid_test_all", "Set test visits to true to mark every visit, or leave this setting out."));
  }
  if (Object.hasOwn(value, "screens")) issues.push(...validateScreens(value.screens));
  if (Object.hasOwn(value, "ab_names")) issues.push(...validateAbNames(value.ab_names));
  if (Object.hasOwn(value, "prefill")) issues.push(...validatePrefill(value.prefill));
  return issues;
}

function isL12Settings(value: unknown): value is L12Settings {
  return validateSettings(value).length === 0;
}

export const flowArea: DynQuoteAreaDef = {
  lane: "l12",
  area: L12_AREA,
  packs: ["l12"],
  validate: validateSettings,
  project(value) {
    if (!isL12Settings(value)) return undefined;
    // Saving Flow enables visit facts even when every optional setting is off.
    const projected: L12PublicSettings = { v: 1 };
    if (value.remember) projected.remember = { days: value.remember.days };
    if (value.links?.length) projected.links = value.links.map(({ id, section, who }) => ({ id, section, who }));
    if (value.ads) {
      // The presence of ads enables the built-in ids even when there are no extras.
      const extras = value.ads.extra_click_ids;
      projected.ads = extras?.length ? { extra_click_ids: extras } : {};
    }
    if (value.codes) projected.codes = true;
    if (value.test_all) projected.test_all = true;
    if (value.screens?.length) {
      projected.screens = value.screens.map(({ section, back, stay, report_name, address, show_when, quiz_end,
        header, footer, frame_looks, logo, logo_align, counter_number, back_button, background, keep_on_top, background_role, background_media }) => {
        const backgroundUrl = background === "image" ? mediaUrl(background_media) : null;
        return {
          section, ...(back !== undefined && { back }), ...(stay && { stay }),
          ...(report_name !== undefined && { report_name }), ...(address !== undefined && { address }),
          ...(show_when !== undefined && { show_when: projectScreenRule(show_when) }),
          ...(quiz_end && { quiz_end }),
          ...(header && { header }), ...(logo && { logo }), ...(back_button && { back_button }),
          ...(footer && { footer }), ...(frame_looks && { frame_looks }),
          ...(logo_align && { logo_align }), ...(counter_number && { counter_number }),
          ...(background && { background }), ...(background === "role" && { background_role }),
          ...(backgroundUrl && { background_url: backgroundUrl }), ...(keep_on_top && { keep_on_top }),
        };
      });
      const pack = LG_DYN_PACKS[L12_NAV_PACK];
      if (pack && value.screens.some(screen => screen.stay || screen.address !== undefined)) {
        projected.nav_pack = "/lg/runtime/dyn/" + pack.file;
      }
      const progressPack = LG_DYN_PACKS["l6-progress"];
      if (progressPack && value.screens.some(screen => screen.header || screen.logo || screen.logo_align || screen.back_button)) {
        projected.progress_pack = "/lg/runtime/dyn/" + progressPack.file;
      }
      const stickPack = LG_DYN_PACKS["l3-stick"];
      if (stickPack && value.screens.some(screen => screen.background || screen.keep_on_top)) {
        projected.stick_pack = "/lg/runtime/dyn/" + stickPack.file;
      }
    }
    if (value.ab_names?.length) projected.ab_names = value.ab_names.map(({ variant, name }) => ({ variant, name }));
    if (value.prefill?.length) projected.prefill = value.prefill.map(({ param, question }) => ({ param, question }));
    return projected;
  },
};

export function registerL12Area(): void {
  registerDynQuoteArea(flowArea);
}

export async function readL12SettingsRow(db: D1Database, quoteId: number): Promise<{ settings: L12Settings; json: string } | undefined> {
  try {
    const row = await db.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id = ? AND area = ?")
      .bind(quoteId, L12_AREA).first<{ json: string }>();
    if (row) {
      const value: unknown = JSON.parse(row.json);
      if (isL12Settings(value)) return { settings: value, json: row.json };
    }
  } catch {
    // Older databases can lack the table, and a damaged row must leave Flow off.
  }
  return undefined;
}

export async function readL12Settings(db: D1Database, quoteId: number): Promise<L12Settings> {
  return (await readL12SettingsRow(db, quoteId))?.settings ?? { v: 1 };
}
