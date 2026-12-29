import { decodeHtmlEntities, sanitizeFrameInlineHtml } from "../../../../lib/inline-sanitizer";
import { primitiveViewOfNode, rewriteRetiredNodeToPrimitive, type LeadgenComponentNode } from "../../../../public/leadgen/components/content-schema";
import { funnelTokenRoleLabel } from "../../../../public/leadgen/designs/theme";
import { L3_CONTAINER_TYPES } from "../../../../public/leadgen/dynamic/l3/options";
import { isPendingMediaRef } from "../../../../public/view-models/media-url";
import { allControlsOf } from "../engine";
import type { Binding, ControlId, SpecFile } from "../types";
import { displayEntries } from "./layout/shared";
import * as partCard from "./layout/part-card";
import * as partGroup from "./layout/part-group";
import * as partColumns from "./layout/part-columns";
import * as partGrid from "./layout/part-grid";
import * as partSlides from "./layout/part-slides";
import * as partFoldout from "./layout/part-foldout";
import * as partSticky from "./layout/part-sticky";

interface EntrySpecPart {
  entry: string;
  bindings: Readonly<Record<ControlId, Binding>>;
  pendingReasons: Readonly<Record<ControlId, string>>;
}

const entries = [
  "part-card",
  "part-group",
  "part-columns",
  "part-grid",
  ...displayEntries,
] as const;

export const typeMap: Readonly<Record<string, string>> = {
  ...Object.fromEntries(L3_CONTAINER_TYPES.flatMap(type => [
    [type + "?props.dyn.show_as.mode=slides", "part-slides"],
    [type + "?props.dyn.show_as.mode=collapsible", "part-foldout"],
    [type + "?props.dyn.stick", "part-sticky"],
  ])),
  // P07 H1: a saved Columns / Grid "Scratch to reveal" reopens as Columns / Grid. The longer presence path
  // outranks part-scratch's "<type>?props.dyn.scratch" (engine.ts resolveEntry); Stack keeps its Scratch card route.
  "Columns?props.dyn.scratch.cover": "part-columns",
  "GridContainer?props.dyn.scratch.cover": "part-grid",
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

// The same names the Studio uses for BackgroundPanel fills and gradients.
export const panelLooks = new Map([
  ["card", "Card background"], ["wash", "Soft fill"], ["ghost", "Faint fill"],
  ["page", "Page background"], ["primary", "Brand primary"], ["accent", "Accent"],
]);

export function olderPartSummary(node: LeadgenComponentNode): string {
  return describeOlderPart(node, plainCopy, isPendingMediaRef, funnelTokenRoleLabel, panelLooks);
}

// Also embedded in Studio. Only the HTML reader and the label sources differ between hosts.
export function describeOlderPart(node: LeadgenComponentNode, plainCopy: (html: unknown) => string,
  isPendingMediaRef: (value: string) => boolean, funnelTokenRoleLabel: (value: string) => string,
  panelLooks: Map<string, string>): string {
  function isRow(value: unknown): value is Record<string, unknown> {
    return value !== null && typeof value === "object" && !Array.isArray(value);
  }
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

export const PROGRESS_REPLACEMENT = { type: "InPageProgress", props: { look: "bar", dyn: { limit: { reveal: "one_by_one" } } } };

export function frameReplacement(node: LeadgenComponentNode) {
  const props = node.props || {};
  if (node.type === "StepIndicator") {
    const steps = Number(props.steps), current = Number(props.current);
    return { type: "InPageProgress", props: { look: "dots", labels: "hidden",
      ...(Number.isInteger(steps) && steps > 0 && steps <= 8 && { step_names: Array.from({length: steps}, (_, i) => String(i + 1)) }),
      ...(Number.isInteger(current) && current > 0 && current <= 8 && { current, current_step_from: "fixed" }) } };
  }
  if (node.type === "HeaderLogo") {
    const media = typeof props.logoMediaId === "string" && props.logoMediaId.trim();
    return { type: "ImageBlock", props: {
      ...(media && media !== "__pending__" ? { source: "media", logoMediaId: media } : { source: "auto_logo" }),
      ...(typeof props.siteName === "string" && { alt: props.siteName }),
    } };
  }
  return null;
}

export function matchingNewPart(node: LeadgenComponentNode): { type: string; props: Record<string, unknown> } | null {
  if (node.type === "ProgressBar") return structuredClone(PROGRESS_REPLACEMENT);
  if (!primitiveViewOfNode(node)) return frameReplacement(node);
  const { type, props } = rewriteRetiredNodeToPrimitive(node);
  // The rewrite preserves question_id. A new sibling must get its identity from Studio insert.
  return { type, props: props ?? {} };
}

// S0: one file per entry (spec/layout/<entry>.ts), assembled in entry order.
const parts: readonly EntrySpecPart[] = [partCard, partGroup, partColumns, partGrid, partSlides, partFoldout, partSticky];
const bindings: Record<ControlId, Binding> = {};
const pendingReasons: Record<ControlId, string> = {};
for (const [index, part] of parts.entries()) {
  if (part.entry !== entries[index]) throw new Error(`Expected parts-layout entry "${entries[index]}" at index ${index}, got "${part.entry}"`);
  for (const id of [...Object.keys(part.bindings), ...Object.keys(part.pendingReasons)]) {
    if (!id.startsWith(part.entry + "/")) throw new Error(`parts-layout control "${id}" belongs outside "${part.entry}"`);
  }
  Object.assign(bindings, part.bindings);
  Object.assign(pendingReasons, part.pendingReasons);
}

const claimed = new Set(Object.entries(bindings).flatMap(([id, binding]) =>
  binding.kind === "widget" ? [id, ...binding.covers] : [id]));

export const spec: SpecFile = {
  lane: "4",
  entries,
  bindings,
  pending: allControlsOf(entries).filter(id => !claimed.has(id)),
  pendingReasons,
};
