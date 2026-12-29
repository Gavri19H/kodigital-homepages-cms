import { defaultDate, LEADGEN_ADDRESS_FIELD_KINDS, LEADGEN_PHONE_FORMAT_PRESETS, type LeadgenPhoneFormatPreset } from "../../components/content-schema";
import { hiddenAnswerOptions } from "../l2/shared/secret-rules";
import type { DynIssue, DynOptionGroupDef } from "../registry";
import { parseVarRef } from "../shared/variables";
import { findUnknownCodes } from "./codes";
import { FORMAT_DEFS, type ValueSpan } from "./formats";
import { varsOption } from "./vars-option";

const typedParts = [
  "DropdownQuestion", "SearchableDropdownQuestion", "NumberInputQuestion", "DateQuestion",
  "EmailInputQuestion", "PhoneInputQuestion", "NameFieldsGroup", "AddressAutocompleteQuestion",
  "ZIPInputQuestion", "FreeTextQuestion", "CurrencyInputQuestion",
] as const;

type BoxLayout = "street_then_city_state" | "one_under_another" | "one_box_only";
type InputLook = {
  name_full?: boolean;
  name_layout?: "side_by_side" | "stacked";
  layout_boxes?: BoxLayout;
  clear_button_box?: boolean;
  format?: "thousands";
  text_box?: "centre";
  box_size?: "several_lines";
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasSingleAddressBox(node: Record<string, unknown>): boolean {
  // presets.ts:4554 falls back to FOUR boxes for absent or malformed fields.
  const fields = isRecord(node.props) ? node.props.fields : undefined;
  return Array.isArray(fields) && fields.length === 1 && isRecord(fields[0]) &&
    LEADGEN_ADDRESS_FIELD_KINDS.some(kind => kind === fields[0].field);
}

function hasNameAnswerPair(node: Record<string, unknown>): boolean {
  // engine.ts:1801–1821 gives a scalar internal_field precedence over the name slots.
  if (node.internal_field) return false;
  const fields = isRecord(node.props) ? node.props.fields : undefined;
  if (!Array.isArray(fields) || fields.length === 0) return true; // Default first/last.
  return fields.length === 2 && fields.every(field => typeof field === "string" && field.trim() !== "") &&
    fields[0] !== fields[1];
}

function readMessages(raw: unknown, issues: DynIssue[]): { if_not_answered: string } | undefined {
  const invalid = (path: string, message: string) => issues.push({ path, code: "invalid_messages", message });
  if (raw === undefined) return undefined;
  if (!isRecord(raw)) {
    invalid("", "Choose message settings for this question, or clear them.");
    return undefined;
  }
  for (const key of Object.keys(raw)) {
    if (key !== "if_not_answered") invalid(key, "This message setting is unavailable.");
  }
  const text = raw.if_not_answered;
  if (text === undefined) return undefined;
  if (typeof text !== "string" || [...text].length > 120) {
    invalid("if_not_answered", "Enter a message of up to 120 characters.");
    return undefined;
  }
  return text.trim() ? { if_not_answered: text } : undefined;
}

function readInputLook(raw: unknown, node: Record<string, unknown>, issues: DynIssue[]): InputLook | undefined {
  const invalid = (path: string, message: string) => issues.push({ path, code: "invalid_input_look", message });
  if (raw === undefined) return undefined;
  if (!isRecord(raw)) {
    invalid("", "Choose settings for this input, or clear them.");
    return undefined;
  }
  for (const key of Object.keys(raw)) {
    if (!["name_full", "name_layout", "layout_boxes", "clear_button_box", "format", "text_box", "box_size"].includes(key)) {
      invalid(key, "This setting is unavailable for this input.");
    }
  }
  const look: InputLook = {};
  const { layout_boxes: layout, clear_button_box: clear, format, text_box: align, box_size: size } = raw;
  if (raw.name_full !== undefined) {
    if (node.type !== "NameFieldsGroup" || typeof raw.name_full !== "boolean") {
      invalid("name_full", "Choose Full name in one box on a Name part.");
    } else if (raw.name_full) {
      if (hasNameAnswerPair(node)) look.name_full = true;
      else invalid("name_full", "Full name in one box needs separate first and last answer keys.");
    }
  }
  if (raw.name_layout !== undefined) {
    if (node.type === "NameFieldsGroup" && (raw.name_layout === "side_by_side" || raw.name_layout === "stacked")) {
      look.name_layout = raw.name_layout;
    } else {
      invalid("name_layout", "Choose Side by side or Stacked on a Name part.");
    }
  }
  if (align === "centre") look.text_box = align;
  else if (align !== undefined && align !== "left") invalid("text_box", "Choose Left or Centre for the text in the box.");
  if (size !== undefined) {
    if (node.type !== "FreeTextQuestion") {
      invalid("box_size", "Box size is for Free text parts only.");
    } else if (size === "several_lines" && isRecord(node.props) && hiddenAnswerOptions(node.props.dyn)) {
      // The password decorator captures the original input (l2/client/secret.ts:142).
      invalid("box_size", "Choose One line for a password box.");
    } else if (size === "several_lines") {
      look.box_size = size;
    } else if (size !== "one_line") {
      invalid("box_size", "Choose One line or Several lines.");
    }
  }
  if (layout !== undefined) {
    if (node.type !== "AddressAutocompleteQuestion") {
      invalid("layout_boxes", "Layout of the boxes is for Address parts only.");
    } else if (layout !== "street_then_city_state" && layout !== "one_under_another" && layout !== "one_box_only") {
      invalid("layout_boxes", "Choose Street, then city · state · ZIP, One under another, or One box only.");
    } else if (layout === "one_box_only" && !hasSingleAddressBox(node)) {
      invalid("layout_boxes", "One box only needs a single address box. Use Plain text address, or pick another layout.");
    } else {
      look.layout_boxes = layout;
    }
  }
  if (clear !== undefined) {
    if (node.type !== "DateQuestion") {
      invalid("clear_button_box", "Clear (×) button in the box is for Date parts only.");
    } else if (typeof clear !== "boolean") {
      invalid("clear_button_box", "Turn the Clear (×) button on or off.");
    } else if (clear) {
      look.clear_button_box = true;
    }
  }
  if (format !== undefined) {
    if (node.type !== "CurrencyInputQuestion") {
      invalid("format", "Thousands separators while typing are for Amount parts only.");
    } else if (format !== "thousands") {
      invalid("format", "Choose Yes or No for thousands separators while typing.");
    } else {
      look.format = format;
    }
  }
  return Object.keys(look).length ? look : undefined;
}

export const inputLook: DynOptionGroupDef = {
  lane: "l1",
  key: "input_look",
  forTypes: typedParts,
  // Name looks draw in l1-text; every other input look draws in l1-inputs (L5b-INT4-1).
  packs: [],
  valuePacks(value) {
    const keys = isRecord(value) ? Object.keys(value) : [];
    const text = keys.filter(key => key === "name_full" || key === "name_layout").length;
    return [...(text < keys.length || !keys.length ? ["l1-inputs"] : []), ...(text ? ["l1-text"] : [])];
  },
  validate(value, node) {
    const issues: DynIssue[] = [];
    readInputLook(value, node, issues);
    return issues;
  },
  project: (value, node) => readInputLook(value, node, []),
  serverAttrs(value, node): Record<string, string> {
    const look = readInputLook(value, node, []);
    const attrs: Record<string, string> = {};
    if (look?.name_layout && !look.name_full) attrs["data-l1-name-layout"] = look.name_layout;
    if (look?.layout_boxes) attrs["data-l1-layout-boxes"] = look.layout_boxes;
    if (look?.text_box === "centre") attrs["data-l1-align"] = "centre";
    return attrs;
  },
};

const messages: DynOptionGroupDef = {
  lane: "l1",
  key: "messages",
  forTypes: [
    ...typedParts, "ButtonAnswerGroup", "TwoButtonYesNo", "IconCardAnswerGrid", "ImageCardAnswerGrid",
    "MultiChoiceCardGroup", "NumberRangeQuestion", "QuestionGrid",
  ],
  packs: ["l1-inputs"],
  validate(value) {
    const issues: DynIssue[] = [];
    readMessages(value, issues);
    return issues;
  },
  project: value => readMessages(value, []),
};

const dateLooks = new Set(["day_month_year_boxes", "scroll_wheels", "calendar_on_page", "year_only"]);
function readDateLook(raw: unknown, issues: DynIssue[]) {
  const invalid = (path: string, message: string) => issues.push({ path, code: "invalid_date_look", message });
  if (raw === undefined) return undefined;
  if (!isRecord(raw)) {
    invalid("", "Choose a Date look or clear the setting.");
    return undefined;
  }
  const settings: {
    look?: string;
    date_order?: "day_month_year" | "month_day_year" | "by_country";
    add_no_specific?: boolean;
    no_date_label?: string;
    default_weeks?: number;
    default_months?: number;
  } = {};
  for (const [key, value] of Object.entries(raw)) {
    if (key === "default_weeks" || key === "default_months") {
      if (typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 9999) settings[key] = value;
      else invalid(key, `Enter a whole number from 0 to 9999 ${key === "default_months" ? "months" : "weeks"}, or leave the default date blank.`);
    } else if (key === "add_no_specific") {
      if (typeof value !== "boolean") invalid(key, "Turn the No specific date answer on or off.");
      else if (value) settings.add_no_specific = true;
    } else if (key === "no_date_label") {
      if (typeof value !== "string" || [...value].length > 60) invalid(key, "Enter a label of up to 60 characters.");
      else if (raw.add_no_specific === true && value.trim()) settings.no_date_label = value;
    } else if (key === "date_order") {
      if (value === "day_month_year" || value === "month_day_year" || value === "by_country") settings.date_order = value;
      else invalid(key, "Choose Day / Month / Year, Month / Day / Year, or By the visitor’s country.");
    } else if (key === "look" && typeof value === "string" && dateLooks.has(value)) {
      settings.look = value;
    } else {
      invalid(key, "Choose a Date look or clear the setting.");
    }
  }
  return Object.keys(settings).length ? settings : undefined;
}

const dateLook: DynOptionGroupDef = {
  lane: "l1", key: "date_look", forTypes: ["DateQuestion"], packs: ["l1-inputs"],
  valuePacks: value => isRecord(value) && value.date_order === "by_country" ? ["l1"] : [],
  validate(value) {
    const issues: DynIssue[] = [];
    readDateLook(value, issues);
    return issues;
  },
  project: value => readDateLook(value, []),
  previewMarkup(value, node, html) {
    if (!isRecord(value) || (value.default_weeks === undefined && value.default_months === undefined) || !isRecord(node.props)) return html;
    const initial = defaultDate(node.props, new Date().toISOString().slice(0, 10));
    return initial ? html.replace(/<input\b[^<>]*type="date"[^<>]*>/, tag => tag.slice(0, -1) + ' value="' + initial + '">') : html;
  },
};

type LiveLineUnder = {
  title?: string;
  line?: string;
  spans: Record<string, ValueSpan>;
  shows?: string;
  band?: string;
  shows_when?: "as_soon_as_the_answer_is_valid" | "after_continue";
};

function readLiveLine(raw: unknown, node: Record<string, unknown>, issues: DynIssue[]) {
  const invalid = (path: string, message: string) => issues.push({ path, code: "invalid_live_line", message });
  if (raw === undefined) return;
  if (!isRecord(raw)) {
    invalid("", "Choose a live line or clear the setting.");
    return;
  }
  for (const key of Object.keys(raw)) {
    if (!["live_line_under", "live_line_look", "live_line_appears"].includes(key)) {
      invalid(key, "This live line setting is unavailable.");
    }
  }
  const { live_line_look: look, live_line_appears: appears } = raw;
  if (look !== undefined && (node.type !== "NumberInputQuestion" ||
      (look !== "banner" && look !== "card" && look !== "plain_text"))) {
    invalid("live_line_look", "Choose Banner, Card or Plain text on a Number part.");
  }
  if (appears !== undefined && appears !== "none" && appears !== "fade_up" && appears !== "slide_down" &&
      !(appears === "count_up" && node.type === "NumberInputQuestion")) {
    invalid("live_line_appears", "Choose an appearance animation available for this part.");
  }
  const under = raw.live_line_under;
  if (under === undefined) return;
  if (!isRecord(under)) {
    invalid("live_line_under", "Enter the live line with values from Funnel › Values.");
    return;
  }
  for (const key of Object.keys(under)) {
    if (!["title", "line", "spans", "shows", "band", "shows_when"].includes(key)) {
      invalid("live_line_under." + key, "This live line setting is unavailable.");
    }
  }

  // The ordinary Values chip validator and projector own formats, rounding and fallbacks.
  const vars = { spans: under.spans === undefined ? {} : under.spans };
  const picked = varsOption.project(vars, node) as Pick<LiveLineUnder, "spans"> | undefined;
  if (!picked) {
    for (const issue of varsOption.validate(vars, node)) issues.push({ ...issue, path: "live_line_under." + issue.path });
  }
  const result: LiveLineUnder = { spans: picked?.spans ?? Object.create(null) };
  for (const [field, chip] of [["shows", "value"], ["band", "band"]] as const) {
    const ref = under[field];
    if (ref === undefined) continue;
    if (typeof ref !== "string" || parseVarRef(ref)?.kind !== "calc") {
      invalid("live_line_under." + field, "Pick a calculation from Funnel › Values.");
    } else if (result.spans[chip] && result.spans[chip].var !== ref) {
      invalid("live_line_under.spans." + chip, "Use the same calculation as the live line picker.");
    } else {
      result[field] = ref;
      result.spans[chip] ??= { var: ref };
    }
  }
  for (const field of ["title", "line"] as const) {
    const text = under[field];
    if (text === undefined) continue;
    if (typeof text !== "string" || findUnknownCodes(text, key => Object.hasOwn(result.spans, key)).length) {
      invalid("live_line_under." + field, "Enter text and insert its value chips from Funnel › Values.");
    } else if (text.trim()) result[field] = text;
  }
  const when = under.shows_when;
  if (when === "as_soon_as_the_answer_is_valid" || (when === "after_continue" && node.type === "NumberInputQuestion")) {
    result.shows_when = when;
  } else if (when !== undefined) {
    invalid("live_line_under.shows_when", "Choose when the live line shows for this part.");
  }
  if (!issues.length && (result.title || result.line)) {
    return {
      live_line_under: result,
      ...(look !== undefined && { live_line_look: look }),
      ...(appears !== undefined && { live_line_appears: appears }),
    };
  }
}

const liveLine: DynOptionGroupDef = {
  lane: "l1", key: "live_line", forTypes: ["NumberInputQuestion", "DateQuestion"], packs: ["l1-stepper"],
  valuePacks(value) {
    const under = (value as { live_line_under?: LiveLineUnder })?.live_line_under;
    const calculation = under?.shows || under?.band ||
      Object.values(under?.spans ?? {}).some(span => parseVarRef(span.var)?.kind === "calc");
    const packs = calculation ? ["l1", "l1-calc"] : ["l1"];
    if (under?.shows_when === "after_continue") packs.push("r6-p03");
    return packs;
  },
  validate(value, node) {
    const issues: DynIssue[] = [];
    readLiveLine(value, node, issues);
    return issues;
  },
  project: (value, node) => readLiveLine(value, node, []),
};

const questionLooks = ["label_left_right", "label_above", "two_per_row"];
const contactLooks = ["label_above", "labels_inside", "underline"];

function readGroupLook(raw: unknown, node: Record<string, unknown>, issues: DynIssue[]) {
  const invalid = (path: string, message: string) => issues.push({ path, code: "invalid_group_look", message });
  if (raw === undefined) return undefined;
  if (!isRecord(raw)) {
    invalid("", "Choose settings for this group, or clear them.");
    return undefined;
  }
  const settings: { look?: string; line_between_questions?: boolean } = {};
  const looks = node.type === "QuestionGrid" ? questionLooks : node.type === "Stack" ? contactLooks : [];
  for (const [key, value] of Object.entries(raw)) {
    if (key === "look") {
      if (typeof value === "string" && looks.includes(value)) settings.look = value;
      else invalid(key, "Choose a Look available for this group.");
    } else if (key === "line_between_questions") {
      if (node.type !== "QuestionGrid") invalid(key, "Line between questions is for Questions on one screen only.");
      else if (typeof value !== "boolean") invalid(key, "Turn Line between questions on or off.");
      else settings.line_between_questions = value;
    } else {
      invalid(key, "This setting is unavailable for this group.");
    }
  }
  return Object.keys(settings).length ? settings : undefined;
}

const groupLook: DynOptionGroupDef = {
  lane: "l1", key: "group_look", forTypes: ["QuestionGrid", "Stack"], packs: ["l1-inputs"],
  validate(value, node) {
    const issues: DynIssue[] = [];
    readGroupLook(value, node, issues);
    return issues;
  },
  project: (value, node) => readGroupLook(value, node, []),
};

function readSliderLook(raw: unknown, issues: DynIssue[]) {
  const invalid = (path: string, message: string) => issues.push({ path, code: "invalid_slider_look", message });
  if (raw === undefined) return undefined;
  if (!isRecord(raw)) {
    invalid("", "Choose settings for this Slider, or clear them.");
    return undefined;
  }
  const settings: {
    number_format?: string;
    look?: "ruler";
    while_dragging?: "number_counts" | "handle_grows";
    value_shown?: "bubble_over_handle" | "hidden";
    track_thickness?: "thin" | "thick";
  } = {};
  for (const [key, value] of Object.entries(raw)) {
    if (key === "number_format") {
      if (typeof value === "string" && FORMAT_DEFS.some(def => def.id === value && def.for.includes("number"))) {
        settings.number_format = value;
      } else invalid(key, "Choose a number format from Funnel › Values.");
    } else if (key === "look") {
      if (value === "ruler") settings.look = value;
      else invalid(key, "Choose Ruler, or clear the look.");
    } else if (key === "while_dragging") {
      if (value === "number_counts" || value === "handle_grows") settings.while_dragging = value;
      else if (value !== "none") invalid(key, "Choose None, Number counts or Handle grows.");
    } else if (key === "value_shown") {
      if (value === "bubble_over_handle" || value === "hidden") settings.value_shown = value;
      else if (value !== "big_above") invalid(key, "Choose Big above, Bubble over the handle or Hidden.");
    } else if (key === "track_thickness") {
      if (value === "thin" || value === "thick") settings.track_thickness = value;
      else if (value !== "medium") invalid(key, "Choose Thin, Medium or Thick.");
    } else {
      invalid(key, "This setting is unavailable for a Slider.");
    }
  }
  return Object.keys(settings).length ? settings : undefined;
}

const sliderLook: DynOptionGroupDef = {
  lane: "l1", key: "slider_look", forTypes: ["NumberRangeQuestion"], packs: ["l1-slider"],
  validate(value) {
    const issues: DynIssue[] = [];
    readSliderLook(value, issues);
    return issues;
  },
  project: value => readSliderLook(value, []),
};

const zipTown: DynOptionGroupDef = {
  lane: "l1", key: "zip_town", forTypes: ["ZIPInputQuestion"], packs: ["l1-inputs"],
  validate(value) {
    if (value === undefined) return [];
    const issue = (path: string) => ({ path, code: "invalid_zip_town", message: "Turn Show the town under the box on or off." });
    if (!isRecord(value)) return [issue("")];
    return Object.keys(value).filter(key => key !== "show_town_under" || typeof value[key] !== "boolean").map(issue);
  },
  project: value => isRecord(value) && value.show_town_under === true ? { show_town_under: true } : undefined,
};

// Same dotted hostname and label bounds as admin/sites-handlers.ts:128–130.
const domainShape = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/;

function readEmailCheck(raw: unknown, issues: DynIssue[]) {
  const invalid = (path: string, message: string) => issues.push({ path, code: "invalid_email_check", message });
  if (raw === undefined) return undefined;
  if (!isRecord(raw)) {
    invalid("", "Choose email settings or clear them.");
    return undefined;
  }
  for (const key of Object.keys(raw)) {
    if (key !== "blocked_domains" && key !== "suggest_fix_common") invalid(key, "This email setting is unavailable.");
  }
  const suggest = raw.suggest_fix_common;
  if (suggest !== undefined && typeof suggest !== "boolean") {
    invalid("suggest_fix_common", "Turn the common typo suggestion on or off.");
  }
  const suggestion = suggest === true ? { suggest_fix_common: true } : undefined;
  const entries = raw.blocked_domains;
  if (entries === undefined) return issues.length ? undefined : suggestion;
  if (!Array.isArray(entries) || entries.length < 1 || entries.length > 50) {
    invalid("blocked_domains", "Enter between 1 and 50 email endings.");
    return undefined;
  }
  const domains = new Set<string>();
  for (const [index, entry] of entries.entries()) {
    const domain = typeof entry === "string" ? entry.replace(/^@/, "").toLowerCase() : "";
    if (domain.length > 253 || !domainShape.test(domain)) {
      invalid(`blocked_domains[${index}]`, "Enter a domain up to 253 characters long, such as @example.com.");
    } else {
      domains.add(domain);
    }
  }
  return issues.length ? undefined : { ...suggestion, blocked_domains: [...domains] };
}

const emailCheck: DynOptionGroupDef = {
  lane: "l1", key: "email_check", forTypes: ["EmailInputQuestion"], packs: ["l1-inputs"],
  validate(value) {
    const issues: DynIssue[] = [];
    readEmailCheck(value, issues);
    return issues;
  },
  project: value => readEmailCheck(value, []),
};

export type PhoneCountrySettings = {
  country: {
    picker: "flag_and_code";
    starts_in?: "united_states" | "visitors_country";
    countries_offered: { iso: string; pattern: LeadgenPhoneFormatPreset | "seven_digits" | "custom" }[];
  };
};

function readPhoneCountry(raw: unknown, node: Record<string, unknown>, issues: DynIssue[]): PhoneCountrySettings | undefined {
  const invalid = (path: string, message: string) => issues.push({ path, code: "invalid_phone_country", message });
  if (raw === undefined) return;
  if (!isRecord(raw)) {
    invalid("", "Choose country picker settings for this Phone part.");
    return;
  }
  for (const key of Object.keys(raw)) {
    if (key !== "country") invalid(key, "This phone setting is unavailable.");
  }
  const country = raw.country;
  if (country === undefined) return;
  if (!isRecord(country)) {
    invalid("country", "Choose country picker settings for this Phone part.");
    return;
  }
  for (const key of Object.keys(country)) {
    if (!["picker", "starts_in", "countries_offered"].includes(key)) invalid("country." + key, "This country setting is unavailable.");
  }
  const { picker, starts_in, countries_offered } = country;
  if (picker !== undefined && picker !== "hidden" && picker !== "flag_and_code") {
    invalid("country.picker", "Choose Hidden or Flag and code.");
  }
  if (starts_in !== undefined && starts_in !== "united_states" && starts_in !== "visitors_country") {
    invalid("country.starts_in", "Choose United States or The visitor’s country.");
    return;
  }
  if (countries_offered === undefined && picker !== "flag_and_code") return;
  if (!Array.isArray(countries_offered) || (picker === "flag_and_code" && !countries_offered.length)) {
    invalid("country.countries_offered", "Offer at least one country with a typing pattern.");
    return;
  }

  const offers: PhoneCountrySettings["country"]["countries_offered"] = [];
  const seen = new Set<string>();
  const format = isRecord(node.props) ? node.props.phone_format : undefined;
  for (const [index, entry] of countries_offered.entries()) {
    const path = `country.countries_offered[${index}]`;
    if (!isRecord(entry) || Object.keys(entry).some(key => key !== "iso" && key !== "pattern")) {
      invalid(path, "Choose a country and its typing pattern.");
      continue;
    }
    const iso = entry.iso;
    if (typeof iso !== "string" || !/^[A-Z]{2}$/.test(iso) || seen.has(iso)) {
      invalid(path + ".iso", "Use a distinct two-letter country code in capitals.");
      continue;
    }
    seen.add(iso);
    const pattern = entry.pattern === "seven_digits" || entry.pattern === "custom" ? entry.pattern :
      LEADGEN_PHONE_FORMAT_PRESETS.find(preset => preset === entry.pattern);
    if (pattern === undefined) {
      invalid(path + ".pattern", "Choose one of the Phone part’s typing patterns.");
    } else if (pattern === "custom" && !(isRecord(format) && (isRecord(format.mask) || isRecord(format.custom)))) {
      invalid(path + ".pattern", "Set the Phone part’s custom pattern first.");
    } else {
      offers.push({ iso, pattern });
    }
  }
  if (!issues.length && picker === "flag_and_code") {
    return { country: { picker, ...(starts_in !== undefined && { starts_in }), countries_offered: offers } };
  }
}

const phoneCountry: DynOptionGroupDef = {
  lane: "l1", key: "phone_country", forTypes: ["PhoneInputQuestion"], packs: ["l1-phone"],
  valuePacks: value => isRecord(value) && isRecord(value.country) && value.country.starts_in !== "united_states" ? ["l1"] : [],
  validate(value, node) {
    const issues: DynIssue[] = [];
    readPhoneCountry(value, node, issues);
    return issues;
  },
  project: (value, node) => readPhoneCountry(value, node, []),
};

export const L1_INPUT_GROUPS: DynOptionGroupDef[] = [inputLook, messages, dateLook, liveLine, groupLook, sliderLook, zipTown, emailCheck, phoneCountry];
