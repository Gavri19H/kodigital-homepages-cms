import { LEADGEN_ICON_NAMES, leadgenIconSvg } from "../../components/icons.generated";
import { funnelColourCss, isFunnelColour } from "../../designs/colour";
import { registerDynOptionGroup, type DynIssue, type DynOptionGroupDef } from "../registry";
import { fieldCss, fieldTypes, type FieldAppearance, type ProjectedAppearance as FieldProjection } from "./appearance";
import { fieldAppearanceGroup, readNumberStyle, type NumberStyle, type FieldAppearancePart } from "../shared/field-appearance";
import { fieldAppearanceP03 } from "../r6-p03";

type ProjectedAppearance = FieldProjection & NumberStyle;
const fieldQuestionTypes = new Set(["NameFieldsGroup", "ZIPInputQuestion", "AddressAutocompleteQuestion"]);
const dropdowns = new Set(["DropdownQuestion", "SearchableDropdownQuestion"]);
const icons: ReadonlySet<string> = new Set(LEADGEN_ICON_NAMES);
function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function readField(value: unknown, node: Record<string, unknown>, errors: DynIssue[]): ProjectedAppearance | undefined {
  const invalid = (path: string) => errors.push({ path, code: "invalid_field_appearance", message: "Choose a setting available on this question." });
  if (!record(value)) { invalid(""); return; }
  const type = String(node.type);
  const car = record(node.props) && node.props.choice_source === "vehicle";
  const result: ProjectedAppearance = {};
  for (const [key, val] of Object.entries(value)) {
    const digits = type === "CurrencyInputQuestion" && readNumberStyle(key, val);
    if (digits) Object.assign(result, digits);
    else if (key === "look" && (fieldQuestionTypes.has(type) && ["above", "inside", "box", "underline"].includes(String(val))
        || type === "CurrencyInputQuestion" && (val === "above" || val === "sign")
        || dropdowns.has(type) && !car && (val === "closed" || val === "arrow")) && typeof val === "string") {
      result.look = val as FieldAppearance["look"];
    } else if (key === "box_fill" && dropdowns.has(type) && !car && isFunnelColour(val)) {
      result.box_fill = val;
    } else if (key === "text_size" && dropdowns.has(type) && !car && typeof val === "number" && Number.isInteger(val) && val >= 16 && val <= 64) {
      result.text_size = val;
    } else if (key === "text_weight" && dropdowns.has(type) && !car && (val === 400 || val === 500 || val === 700)) {
      result.text_weight = val;
    } else if (key === "icon" && type === "CurrencyInputQuestion" && typeof val === "string" && icons.has(val)) {
      result.icon = val;
      if (val !== "none") result.icon_svg = leadgenIconSvg(val, 20);
    } else if (key === "icon_colour" && (car || type === "ZIPInputQuestion" || type === "CurrencyInputQuestion" || dropdowns.has(type))
        && isFunnelColour(val)) {
      result.icon_colour = val;
    } else if (key === "text_colour" && car && dropdowns.has(type) && isFunnelColour(val)) {
      result.text_colour = val;
    } else if (key === "label" && type === "NameFieldsGroup" && (val === "hide" || val === "show")) result.label = val;
    else if (key === "boxes" && type === "NameFieldsGroup" && val === "first") result.boxes = val;
    else if (key === "marker" && car && (val === "outline" || val === "filled" || val === "tick")) result.marker = val;
    else if (key === "subtitles" && car && typeof val === "boolean") result.subtitles = val;
    else invalid(key);
  }
  return errors.length || !Object.keys(result).length ? undefined : result;
}

function attrs(look: ProjectedAppearance): Record<string, string> {
  const out: Record<string, string> = {};
  if (look.look) out["data-lg-field-look"] = look.look;
  if (look.label) out["data-lg-name-label"] = look.label;
  if (look.boxes) out["data-lg-name-boxes"] = look.boxes;
  if (look.marker) out["data-lg-car-marker"] = look.marker;
  if (look.subtitles !== undefined) out["data-lg-car-subtitles"] = look.subtitles ? "show" : "hide";
  if (look.icon_colour) {
    out["data-lg-field-ink"] = look.icon_colour;
    out.style = "--lg-p04-ink:" + funnelColourCss(look.icon_colour, `var(--lg-role-${look.icon_colour},currentColor)`);
  }
  if (look.box_fill || look.text_size || look.text_weight) {
    out["data-lg-box"] = "";
    const vars = [out.style];
    if (look.box_fill) {
      out["data-lg-box-fill"] = "";
      vars.push("--lg-box-fill:" + funnelColourCss(look.box_fill, `var(--lg-role-${look.box_fill})`));
    }
    if (look.text_size) {
      out["data-lg-box-size"] = "";
      vars.push(`--lg-box-text:${look.text_size}px`);
    }
    if (look.text_weight) {
      out["data-lg-box-weight"] = "";
      vars.push(`--lg-box-weight:${look.text_weight}`);
    }
    out.style = vars.filter(Boolean).join(";");
  }
  if (look.text_colour) {
    out["data-lg-car-text"] = look.text_colour;
    out.style = [out.style, "--lg-p04-text:" + funnelColourCss(look.text_colour, "currentColor")].filter(Boolean).join(";");
  }
  return out;
}

const fieldPart: FieldAppearancePart = {
  lane: "r6-p04", types: fieldTypes, packs: ["r6-p04"],
  validate(value, node) { const errors: DynIssue[] = []; readField(value, node, errors); return errors; },
  project: (value, node) => readField(value, node, []),
  serverAttrs(value, node) {
    const look = readField(value, node, []);
    const out = attrs(look ?? {});
    const corners = record(node.design_overrides) && node.design_overrides.corners;
    if (look?.box_fill && (corners === "sharp" || corners === "pill")) out["data-lg-box-corners"] = corners;
    return out;
  },
  previewMarkup(value, node, html) {
    const look = readField(value, node, []);
    if (!look) return html;
    if (look.icon_svg) html = html.replace(/(<span class="lg-currency-prefix"[^>]*>)/, '$1<span class="lg-amount-icon">' + look.icon_svg + '</span>');
    // ZIP's icon and input are siblings. The hydrated input can't pass its colour variable up to the icon.
    if (look.icon_colour && node.type === "ZIPInputQuestion") {
      const colour = attrs(look).style;
      html = html.replace(/(class="lg-field-icon"[^>]*style=")/, '$1' + colour + ';color:var(--lg-p04-ink);');
    }
    return html + "<style>" + fieldCss + "</style>";
  },
};

const button: DynOptionGroupDef = {
  lane: "r6-p04", key: "button_style", forTypes: ["ContinueButton"], packs: [],
  validate(value) {
    if (!record(value)) return [{ path: "", code: "invalid_button_style", message: "Choose button alignment or shadow." }];
    return Object.entries(value).flatMap(([key, val]) =>
      (key === "align" && (val === "left" || val === "center" || val === "right") ||
       key === "shadow" && (val === "soft" || val === "none")) ? [] :
      [{ path: key, code: "invalid_button_style", message: "Choose a listed button alignment or shadow." }]);
  },
  project(value, node) { return record(value) && Object.keys(value).length && !button.validate(value, node).length ? value : undefined; },
  serverAttrs(value, node): Record<string, string> {
    if (!record(value) || button.validate(value, node).length) return {};
    const declarations = [];
    if (value.align) {
      declarations.push("display:flex", "justify-content:center", "margin-inline-start:" + (value.align === "left" ? "0" : "auto"),
        "margin-inline-end:" + (value.align === "right" ? "0" : "auto"));
    }
    if (value.shadow && !Object.keys(record(node.look) && record(node.look.button) ? node.look.button : {}).some(k => k.startsWith("box.shadow."))) declarations.push("box-shadow:" + (value.shadow === "soft" ? "0 3px 12px rgb(0 0 0 / 18%)" : "none") + "!important");
    return declarations.length ? { style: declarations.join(";") } : {};
  },
};

export function register(): void {
  // ONE props.dyn.field_appearance group: P04's field questions + P03's typed questions, each drawn by its own slice.
  registerDynOptionGroup(fieldAppearanceGroup("r6-p04", [fieldAppearanceP03, fieldPart]));
  registerDynOptionGroup(button);
}
