import { decodeHtmlEntities, sanitizeFrameInlineHtml } from "../../../../lib/inline-sanitizer";
import {
  primitiveViewOfNode, rewriteRetiredNodeToPrimitive, type LeadgenComponentNode,
} from "../../../../public/leadgen/components/content-schema";
import { funnelTokenRoleLabel } from "../../../../public/leadgen/designs/theme";
import { isPendingMediaRef } from "../../../../public/view-models/media-url";
import { allControlsOf } from "../engine";
import type { Binding, ControlId, SpecFile } from "../types";

const entries = [
  "part-divider",
  "part-card",
  "part-group",
  "part-columns",
  "part-grid",
  "part-slides",
  "part-foldout",
  "part-sticky",
] as const;

const bindings: Record<ControlId, Binding> = {
  "part-card/style/look-for-the-whole-funnel": { kind: "action", action: "look-funnel-default" },
  "part-group/style/direction": {
    kind: "scalar",
    owner: "part",
    path: "props.direction",
    key: "existing:props.direction", // content-schema.ts:1997
    forTypes: ["Stack"],
    absentOption: "Top to bottom", // renderStack defaults to vertical (presets.ts:5388).
    valueMap: [
      { option: "Top to bottom", stored: "vertical" },
      { option: "Side by side", stored: "horizontal" },
    ],
  },
  "part-columns/style/split": {
    kind: "scalar",
    owner: "part",
    path: "props.ratio",
    key: "existing:props.ratio", // content-schema.ts:2006 (LEADGEN_COLUMN_RATIOS)
    forTypes: ["Columns"],
    absentOption: "50 / 50", // renderColumns falls back to 50/50 (presets.ts:5442).
    valueMap: [
      { option: "50 / 50", stored: "50/50" },
      { option: "60 / 40", stored: "60/40" },
      { option: "40 / 60", stored: "40/60" },
      { option: "70 / 30", stored: "70/30" },
    ],
  },
  "part-grid/style/columns-on-phones": {
    kind: "scalar",
    owner: "part",
    path: "props.columnsMobile",
    key: "existing:props.columnsMobile", // content-schema.ts:2007, renderer default at presets.ts:5421
    forTypes: ["GridContainer"],
    absentOption: "1",
    valueMap: [
      { option: "1", stored: 1 },
      { option: "2", stored: 2 },
      { option: "3", stored: 3 },
    ],
  },
};
const claimed = new Set(Object.entries(bindings).flatMap(([id, binding]) =>
  binding.kind === "widget" ? [id, ...binding.covers] : [id]));

export const spec: SpecFile = {
  lane: "4",
  entries,
  bindings,
  pending: allControlsOf(entries).filter(id => !claimed.has(id)),
};

export const typeMap: Readonly<Record<string, string>> = {
  CardPanel: "part-card",
  Stack: "part-group",
  Columns: "part-columns",
  GridContainer: "part-grid",
  HeaderBar: "part-older",
  FooterBar: "part-older",
  StepIndicator: "part-older",
  ProgressBar: "part-older",
  HeaderLogo: "part-older",
  BackButton: "part-older",
  DisclosureLink: "part-older",
  BackgroundPanel: "part-older",
  AutoAdvanceButton: "part-older",
  SuccessState: "part-older",
  ReassuranceBadge: "part-older",
  SecureFormBadge: "part-older",
  ValidationError: "part-older",
};

function plainCopy(html: unknown): string {
  if (typeof html !== "string") return "";
  const spaced = html.replace(/<\/?(?:p|div|li|h[1-6])\b/gi, " $&");
  const text = sanitizeFrameInlineHtml(spaced).replace(/<br>/g, " ").replace(/<[^>]*>/g, "");
  return decodeHtmlEntities(text).replace(/\s+/g, " ").trim();
}

function isRow(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

// The same names the Studio uses for BackgroundPanel fills and gradients.
const panelLooks = new Map([
  ["card", "Card background"], ["wash", "Soft fill"], ["ghost", "Faint fill"],
  ["page", "Page background"], ["primary", "Brand primary"], ["accent", "Accent"],
]);

export function olderPartSummary(node: LeadgenComponentNode): string {
  const props = node.props;
  if (!props || Object.keys(props).length === 0) return "Nothing stored";
  const details: string[] = [];

  function add(label: string, value: unknown) {
    if (typeof value === "string" && value.trim()) details.push(`${label} “${value.trim()}”`);
    else if (typeof value === "number" && Number.isFinite(value)) details.push(`${label} ${value}`);
    else if (typeof value === "boolean") details.push(`${label} ${value ? "on" : "off"}`);
  }
  function picture(label: string, value: unknown) {
    if (typeof value === "string" && isPendingMediaRef(value)) details.push(`${label} awaiting selection`);
    else add(label, value);
  }
  function link(label: string, value: unknown) {
    if (!isRow(value)) return;
    add(label, value.label);
    add("Phone number", value.tel);
    add("Link address", value.href);
  }
  function steps(current: unknown, total: unknown) {
    if (typeof current === "number" && typeof total === "number") details.push(`Step ${current} of ${total}`);
    else {
      add("Current step", current);
      add("Total steps", total);
    }
  }

  switch (node.type) {
    case "HeaderBar":
      picture("Logo", props.logoMediaId);
      add("Logo description", props.logoAlt);
      add("Back", props.back);
      add("Back label", props.backLabel);
      add("Secure badge", props.secure);
      add("Secure badge text", props.secureText);
      link("Button", props.cta);
      break;
    case "FooterBar":
      add("Legal text", plainCopy(props.legalHtml));
      if (Array.isArray(props.trustMessages)) props.trustMessages.forEach(line => add("Trust line", line));
      if (Array.isArray(props.links)) props.links.forEach(row => link("Link", row));
      break;
    case "StepIndicator":
      steps(props.current, props.steps);
      break;
    case "ProgressBar":
      add("Show progress as", props.mode === "step" ? "Steps" : props.mode === "percent" ? "Percent" : props.mode);
      steps(props.step, props.totalSteps);
      if (typeof props.percent === "number") details.push(`${props.percent}% complete`);
      else add("Percent complete", props.percent);
      add("Label", props.label);
      break;
    case "HeaderLogo":
      picture("Logo picture", props.logoMediaId);
      add("Logo address", props.logoUrl);
      add("Site name", props.siteName);
      add("Accent text", props.accent);
      break;
    case "BackButton":
      add("Label", props.label);
      break;
    case "DisclosureLink":
      add("Link label", props.label);
      add("Pop-up text", plainCopy(props.panelHtml ?? props.html));
      break;
    case "BackgroundPanel":
      if (typeof props.background === "string") add("Background", panelLooks.get(props.background) ?? props.background);
      if (typeof props.gradient === "string") add("Gradient", panelLooks.get(props.gradient) ?? props.gradient);
      picture("Picture", props.imageMediaId);
      break;
    case "AutoAdvanceButton": {
      add("Label", props.label);
      const { buttonBackground, buttonText } = node.design_overrides ?? {};
      if (typeof buttonBackground === "string") add("Button colour", funnelTokenRoleLabel(buttonBackground));
      if (typeof buttonText === "string") add("Text colour", funnelTokenRoleLabel(buttonText));
      break;
    }
    case "SuccessState":
      add("Heading", props.heading);
      add("Message", props.message);
      add("Icon", props.icon);
      break;
    case "ReassuranceBadge":
    case "SecureFormBadge":
      add("Icon", props.icon);
      add("Text", props.text);
      if (node.type === "SecureFormBadge" && Array.isArray(props.items)) {
        const labels = props.items.map(item => {
          if (typeof item === "string") return item.trim();
          if (!isRow(item)) return "";
          return [item.icon, item.text ?? item.label].filter(value => typeof value === "string").join(" ").trim();
        }).filter(Boolean);
        const count = props.items.length;
        const quantity = `${count} ${count === 1 ? "item" : "items"}`;
        details.push(labels.length ? `${quantity} (${labels.join(", ")})` : quantity);
      }
      break;
    case "ValidationError":
      add("Text", props.text);
      break;
  }
  if (details.length) return details.join(", ");
  const hasStoredValue = Object.values(props).some(value => {
    if (typeof value === "string") return value.trim().length > 0;
    if (value && typeof value === "object") return Object.keys(value).length > 0;
    return value != null;
  });
  return hasStoredValue ? "Other stored settings" : "Nothing stored";
}

export function matchingNewPart(node: LeadgenComponentNode): { type: string; props: Record<string, unknown> } | null {
  if (!primitiveViewOfNode(node)) return null;
  const { type, props } = rewriteRetiredNodeToPrimitive(node);
  // The rewrite preserves question_id. A new sibling must get its identity from Studio insert.
  return { type, props: props ?? {} };
}
