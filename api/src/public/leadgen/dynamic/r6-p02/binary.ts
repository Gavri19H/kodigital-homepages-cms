import { funnelColourCss, isFunnelColour } from "../../designs/colour";
import { registerDynOptionGroup, type DynIssue } from "../registry";
import { binaryCss } from "./binary-css";

const fills = ["filled", "outline", "soft", "link"];
const choices: Readonly<Record<string, readonly string[]>> = {
  yes_fill: fills, no_fill: fills, picked: ["outline"],
  tick_size: ["s", "m", "l"], text_size: ["s", "m"],
  media_kind: ["none", "emoji", "icon", "picture"],
};

function validate(value: unknown): DynIssue[] {
  const issue = (path: string, message: string) => ({ code: "invalid_binary_look", path, message });
  if (!value || typeof value !== "object" || Array.isArray(value)) return [issue("", "Choose a Yes / No or tick box setting.")];
  return Object.entries(value).flatMap(([key, val]) => {
    const valid = key === "tick_role" || key === "link_role" ? isFunnelColour(val)
      : Object.hasOwn(choices, key) && typeof val === "string" && choices[key]!.includes(val);
    return valid ? [] : [issue(key, "Choose one of the listed settings.")];
  });
}

export function registerBinary(): void {
  registerDynOptionGroup({
    lane: "r6-p02", key: "binary_look", forTypes: ["TwoButtonYesNo"],
    validate,
    project: value => !validate(value).length && Object.keys(value as object).length ? value : undefined,
    packs: [],
    valuePacks: value => value && typeof value === "object" && Object.keys(value).length && !validate(value).length
      ? ["r6-p02-binary"] : [],
    serverAttrs(value, node) {
      if (validate(value).length) return {};
      const attrs: Record<string, string> = {};
      const roles: string[] = [];
      for (const [field, setting] of Object.entries(value as Record<string, string>)) {
        attrs["data-binary-" + field] = setting;
        if ((field === "tick_role" || field === "link_role") && isFunnelColour(setting)) {
          const colour = funnelColourCss(setting, `var(--lg-role-${setting})`);
          roles.push(`--lg-binary-${field === "tick_role" ? "tick" : "link"}:${colour}`);
        }
      }
      if (attrs["data-binary-picked"] === "outline") {
        const props = node.props as Record<string, { selected_marker?: unknown } | undefined> | undefined;
        for (const answer of ["yes", "no"]) {
          const marker = props?.[answer + "Style"]?.selected_marker;
          if (marker === "mark" || marker === "wash") attrs["data-binary-" + answer + "-marker"] = marker;
        }
      }
      if (roles.length) attrs.style = roles.join(";");
      return attrs;
    },
    // Studio's canvas document disallows scripts. The visitor/play receive this sheet through the pack.
    previewMarkup(value, _node, html) {
      return !validate(value).length && Object.keys(value as object).length ? html + "<style>" + binaryCss + "</style>" : html;
    },
  });
}
