import { escapeHtml } from "../../../../editor/sanitize";
import { isFunnelColour } from "../../designs/colour";
import { THEME_BUTTON_STYLES } from "../../designs/theme";
import type { DynIssue, DynOptionGroupDef } from "../registry";
import { parseVarRef, SPAN_TOKEN_RE } from "../shared/variables";
import { buttonIconSvg } from "./icons";
import { BUTTON_DOS, isButtonPartId, L4_KEYS, type ButtonAction, type ButtonDo, type ButtonLook } from "./shared/types";

const ID = /^[A-Za-z0-9_-]{1,64}$/;
const PART_TAP_TYPES: readonly string[] = ["ImageBlock", "Rating"];
const FIELDS: Record<ButtonDo, readonly (keyof ButtonAction)[]> = {
  continue: [],
  go_to: ["screen"],
  skip: [],
  link: ["links", "new_tab", "then_screen"],
  copy: ["copy", "copied_label", "hide_when_empty", "then_screen"],
  popup_open: ["popup"],
  popup_close: ["then_screen"],
  price_list: ["list", "close_popup", "then_screen", "then_popup"],
  scroll: ["part"],
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function issue(path: string, message: string): DynIssue {
  return { path, code: "invalid_button_action", message };
}

function unexpectedFields(obj: Record<string, unknown>, allowed: readonly string[], parent = ""): DynIssue[] {
  return Object.keys(obj).filter(key => !allowed.includes(key)).map(key =>
    issue(parent ? `${parent}.${key}` : key, "This setting does not apply to this button action."));
}

function isLink(value: unknown): boolean {
  if (typeof value !== "string" || /[\\\u0000-\u001f\u007f]/.test(value)) return false;
  if (value.startsWith("/")) return !value.startsWith("//");
  if (!/^https:\/\/[^/]/i.test(value)) return false;
  try {
    return new URL(value).hostname !== "";
  } catch {
    return false;
  }
}

function validateLinks(links: unknown): DynIssue[] {
  if (!isRecord(links)) return [issue("links.other", "Enter the link to open on other devices.")];
  const issues = unexpectedFields(links, ["other", "ios", "android"], "links");
  for (const key of ["other", "ios", "android"] as const) {
    if ((key === "other" || key in links) && !isLink(links[key])) {
      issues.push(issue(`links.${key}`, "Enter an HTTPS address or a site path starting with a single slash."));
    }
  }
  return issues;
}

function validateCopy(copy: unknown): DynIssue[] {
  if (!isRecord(copy)) return [issue("copy.text", "Enter text or choose a variable to copy.")];
  const issues = unexpectedFields(copy, ["text", "spans"], "copy");
  const { text, spans = {} } = copy;
  if (typeof text !== "string" || text.length < 1 || text.length > 500) {
    issues.push(issue("copy.text", "Enter 1 to 500 characters to copy."));
  }
  if (!isRecord(spans)) return [...issues, issue("copy.spans", "Use the variable picker to add variables.")];
  for (const [key, span] of Object.entries(spans)) {
    const path = `copy.spans.${key}`;
    if (!/^[a-z0-9_]{1,32}$/.test(key)) {
      issues.push(issue(path, "Use 1 to 32 lowercase letters, digits or underscores for a span key."));
    }
    if (!isRecord(span) || !parseVarRef(span.var)) {
      issues.push(issue(`${path}.var`, "Choose a variable for this part of the text."));
      continue;
    }
    issues.push(...unexpectedFields(span, ["var", "format"], path));
    if (span.format !== undefined && typeof span.format !== "string") {
      issues.push(issue(`${path}.format`, "The variable format must be text."));
    }
  }
  if (typeof text === "string" && text.length <= 500) {
    for (const match of text.matchAll(SPAN_TOKEN_RE)) {
      const key = match[1]!;
      if (!Object.hasOwn(spans, key)) {
        issues.push(issue(`copy.spans.${key}`, "Choose a variable for this part of the text."));
      }
    }
  }
  return issues;
}

export function copiesSecret(node: Record<string, unknown> | undefined): boolean {
  const props = node?.props;
  return isRecord(props) && isRecord(props.dyn) && props.dyn[L4_KEYS.secret] !== undefined;
}

function hasPartTap(node?: Record<string, unknown>): boolean {
  return typeof node?.type === "string" && PART_TAP_TYPES.includes(node.type);
}

function validate(value: unknown, node?: Record<string, unknown>): DynIssue[] {
  if (!isRecord(value)) return [issue("", "Choose a button action.")];
  const hasSecret = copiesSecret(node);
  const action = BUTTON_DOS.find(name => name === value.do);
  const isGetApp = node?.type === "GetApp";
  if (isGetApp && action !== "link") return [issue("do", "The Get the app part can only open a link.")];
  if (!action) return [issue("do", "Choose a supported button action.")];
  const partTap = hasPartTap(node);
  if (partTap && action !== "link" && action !== "popup_open") {
    if (node?.type === "Rating") return [issue("do", "Choose Open a pop-up or Open a link.")];
    if (action !== "continue") return [issue("do", "Choose Open a link, Open a pop-up or Go to the next screen.")];
  }
  const fields: readonly (keyof ButtonAction)[] = isGetApp ? ["links", "new_tab"] : FIELDS[action];
  const allowIcon = !isGetApp && !partTap;
  const issues = unexpectedFields(value, allowIcon ? ["do", "icon", ...fields] : ["do", ...fields]);
  for (const key of fields) {
    const entry = value[key];
    switch (key) {
      case "screen":
      case "popup":
      case "list":
        if (typeof entry !== "string" || !ID.test(entry)) {
          const label = { screen: "screen", popup: "pop-up", list: "price list" }[key];
          issues.push(issue(key, `Choose a ${label} for this button.`));
        }
        break;
      case "then_screen":
        // Optional. A link that replaces this page cannot be followed by a screen.
        if (entry === undefined) break;
        if (typeof entry !== "string" || !ID.test(entry)) issues.push(issue(key, "Choose a screen to go to next."));
        else if (action === "link" && value.new_tab !== true) {
          issues.push(issue(key, "Open the link in a new tab to also go to a screen."));
        }
        break;
      case "then_popup":
        // Optional. The picked pop-up opens after the price list applies.
        if (entry === undefined) break;
        if (typeof entry !== "string" || !ID.test(entry)) issues.push(issue(key, "Choose a pop-up to open next."));
        else if (value.then_screen !== undefined) issues.push(issue(key, "Choose either a screen to go to or a pop-up to open next."));
        break;
      case "part":
        // A part's id (question_id) on the button's own screen, picked in the studio.
        if (!isButtonPartId(entry)) {
          issues.push(issue(key, "Choose a part of this screen to scroll to."));
        }
        break;
      case "links":
        issues.push(...validateLinks(entry));
        break;
      case "copy":
        // A hidden answer (L4_KEYS.secret) is copied from page memory; it needs no text.
        if (entry !== undefined || !hasSecret) issues.push(...validateCopy(entry));
        break;
      case "copied_label":
        if (entry !== undefined && (typeof entry !== "string" || entry.length > 40)) {
          issues.push(issue(key, "Use up to 40 characters for the label shown after copying."));
        }
        break;
      case "new_tab":
      case "close_popup":
      case "hide_when_empty":
        if (entry !== undefined && typeof entry !== "boolean") {
          issues.push(issue(key, "Choose whether to turn this option on or off."));
        }
        break;
    }
  }
  if (allowIcon && value.icon !== undefined) {
    const { icon } = value;
    if (!isRecord(icon)) return [...issues, issue("icon", "Choose an icon and its position.")];
    issues.push(...unexpectedFields(icon, ["name", "place"], "icon"));
    if (!buttonIconSvg(icon.name)) issues.push(issue("icon.name", "Choose an icon from the list."));
    if (icon.place !== "left" && icon.place !== "right") {
      issues.push(issue("icon.place", "Place the icon to the left or right of the label."));
    }
  }
  return issues;
}

export const group: DynOptionGroupDef = {
  lane: "l4",
  key: L4_KEYS.action,
  forTypes: ["ContinueButton", "GetApp", ...PART_TAP_TYPES],
  packs: ["l4"],
  validate,
  markup(value, node, html, classicStudio) {
    if (classicStudio || node.type !== "ContinueButton" || !isRecord(value) || !value.icon || validate(value, node).length) return html;
    const icon = (value as unknown as ButtonAction).icon!;
    const glyph = `<span class="lg-l4-icon" aria-hidden="true">${buttonIconSvg(icon.name)}</span>`;
    return html.replace(/<span class="lg-btn-label">[^<]*<\/span>/, label =>
      icon.place === "left" ? glyph + label : label + glyph);
  },
  project(value, node) {
    if (validate(value, node).length > 0) return undefined;
    const { icon, ...action } = value as ButtonAction;
    if (icon) return { ...action, icon_svg: buttonIconSvg(icon.name), icon_place: icon.place };
    return action.do === "continue" && !hasPartTap(node) ? undefined : action;
  },
};

const buttonLooks = [...THEME_BUTTON_STYLES, "text_link"] as const;
export const buttonPixelLimits = {
  inset_px: [0, 160], bottom_px: [0, 160], max_width_px: [44, 1600], label_px: [8, 96],
} as const;

function readButtonLook(value: unknown, issues: DynIssue[]): ButtonLook | undefined {
  const invalid = (path: string, message: string) => issues.push({ path, code: "invalid_button_look", message });
  if (value === undefined) return undefined;
  if (!isRecord(value)) {
    invalid("", "Choose a button look or enter a small line.");
    return undefined;
  }
  for (const key of Object.keys(value)) {
    if (!["look", "sub_line", "letters", "width", "label_weight", "fade", "disabled_fill"].includes(key) &&
      !Object.hasOwn(buttonPixelLimits, key)) invalid(key, "This setting is unavailable for the button look.");
  }
  const result: ButtonLook = {};
  for (const key of Object.keys(buttonPixelLimits) as (keyof typeof buttonPixelLimits)[]) {
    const pixels = value[key];
    if (pixels === undefined) continue;
    const [min, max] = buttonPixelLimits[key];
    if (typeof pixels === "number" && Number.isInteger(pixels) && pixels >= min && pixels <= max) result[key] = pixels;
    else invalid(key, `Enter a whole number from ${min} to ${max} px.`);
  }
  if (value.label_weight !== undefined) {
    if (value.label_weight === 400 || value.label_weight === 600 || value.label_weight === 700) result.label_weight = value.label_weight;
    else invalid("label_weight", "Choose a label weight.");
  }
  if (value.disabled_fill !== undefined) {
    if (isFunnelColour(value.disabled_fill)) result.disabled_fill = value.disabled_fill;
    else invalid("disabled_fill", "Choose a theme colour or a custom colour.");
  }
  if (value.fade !== undefined) {
    if (typeof value.fade === "boolean") result.fade = value.fade;
    else invalid("fade", "Turn the white fade on or off.");
  }
  if (value.look !== undefined) {
    const look = buttonLooks.find(choice => choice === value.look);
    if (look) result.look = look;
    else invalid("look", "Choose Filled, Outline, Soft or Text link.");
  }
  if (value.sub_line !== undefined) {
    if (typeof value.sub_line !== "string" || Array.from(value.sub_line).length > 60) {
      invalid("sub_line", "Enter up to 60 characters for the small line under the label.");
    } else if (value.sub_line.trim()) {
      result.sub_line = value.sub_line;
    }
  }
  if (value.letters !== undefined) {
    if (value.letters === "as_typed" || value.letters === "caps_spaced") result.letters = value.letters;
    else invalid("letters", "Choose Aa or CAPITALS, spaced.");
  }
  if (value.width !== undefined) {
    if (value.width === "fit" || value.width === "full") result.width = value.width;
    else invalid("width", "Choose Fits the text or Full width.");
  }
  return issues.length === 0 && Object.keys(result).length > 0 ? result : undefined;
}

export const buttonLookGroup: DynOptionGroupDef = {
  lane: "l4",
  key: L4_KEYS.look,
  forTypes: ["ContinueButton"],
  packs: ["l4"],
  validate(value) {
    const issues: DynIssue[] = [];
    readButtonLook(value, issues);
    return issues;
  },
  project: value => readButtonLook(value, []),
  markup(value, node, html, classicStudio) {
    // The visitor pack defers to an existing small line. Supply it once
    // for styled buttons so the script-free Studio canvas has it too.
    if (classicStudio || !isRecord(node.props) || !isRecord(node.props.dyn) || !node.props.dyn.exact_style) return html;
    const line = readButtonLook(value, [])?.sub_line;
    return line ? html.replace('class="lg-btn lg-continue"', 'class="lg-btn lg-continue lg-l4-with-sub-line"')
      .replace("</button>", () => '<span class="lg-l4-sub-line">' + escapeHtml(line) + '</span></button>') : html;
  },
  serverAttrs(value, _node, classicStudio): Record<string, string> {
    const settings = readButtonLook(value, []);
    if (!settings) return {};
    const attrs: Record<string, string> = {};
    if (settings.look) attrs["data-l4-look"] = settings.look;
    if (classicStudio) return attrs;
    if (settings.width) attrs["data-l4-width"] = settings.width;
    if (settings.letters) attrs["data-l4-letters"] = settings.letters;
    if (settings.fade) attrs["data-lg-pin-fade"] = "";
    const style = [];
    if (settings.inset_px !== undefined) style.push(`--lg-pin-inset:${settings.inset_px}px`);
    if (settings.bottom_px !== undefined) style.push(`--lg-pin-bottom:${settings.bottom_px}px`);
    if (settings.max_width_px) style.push(`--lg-pin-max:${settings.max_width_px}px`);
    if (style.length) attrs["data-lg-pin-sizing"] = settings.inset_px !== undefined ? "inset" : "";
    if (settings.label_px) style.push(`font-size:${settings.label_px}px`);
    if (settings.label_weight) style.push(`font-weight:${settings.label_weight}`);
    if (style.length) attrs.style = style.join(";");
    return attrs;
  },
};
