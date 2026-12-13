import { isTextSizePx, TEXT_WEIGHTS } from "../../components/typography";
import { funnelColourCss, isFunnelColour, type FunnelColour } from "../../designs/colour";
import { extendDynOptionGroupTypes, registerDynOptionGroup, type DynIssue, type DynOptionGroupDef } from "../registry";
import { L3_CONTAINER_TYPES } from "../l3/options";

// C-20: "When the slides finish" lives in the section's l4 continue_timing, never here.
type Details = { title_size_px?: number; title_weight?: keyof typeof TEXT_WEIGHTS; title_size?: "small" | "medium" | "large"; line_colour?: FunnelColour };

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function read(value: unknown, node: Record<string, unknown>, issues?: DynIssue[]): Details | undefined {
  function reject(path: string, message: string) { issues?.push({ path, code: "invalid_container_display", message }); }
  if (!isRecord(value)) {
    reject("", "Choose display settings for this container.");
    return;
  }
  const dyn = isRecord(node.props) && isRecord(node.props.dyn) ? node.props.dyn : {};
  const show = isRecord(dyn.show_as) ? dyn.show_as : {};
  const result: Details = {};
  for (const [key, picked] of Object.entries(value)) {
    if (key === "title_size") {
      if (show.mode === "collapsible" && (picked === "small" || picked === "medium" || picked === "large")) result.title_size = picked;
      else reject(key, "Choose Small, Medium or Large for the fold-out title.");
    } else if (key === "title_size_px") {
      if (show.mode === "collapsible" && isTextSizePx(picked)) result.title_size_px = picked;
      else reject(key, "Choose a title size from 8 to 144 pixels.");
    } else if (key === "title_weight") {
      if (show.mode === "collapsible" && typeof picked === "string" && Object.hasOwn(TEXT_WEIGHTS, picked)) {
        result.title_weight = picked as keyof typeof TEXT_WEIGHTS;
      } else reject(key, "Choose a title weight.");
    } else if (key === "line_colour") {
      if (show.mode === "collapsible" && isFunnelColour(picked)) result.line_colour = picked;
      else reject(key, "Pick a theme colour for the fold-out line.");
    } else reject(key, "Unknown container display setting.");
  }
  return Object.keys(result).length ? result : undefined;
}

const displayDetails: DynOptionGroupDef = {
  lane: "r6-p07", key: "display_details", forTypes: ["Stack"], packs: ["r6-p07"],
  validate(value, node) {
    const issues: DynIssue[] = [];
    read(value, node, issues);
    return issues;
  },
  project: read,
  serverAttrs(value, node) {
    const details = read(value, node);
    const attrs: Record<string, string> = {};
    if (details?.title_size) attrs["data-lg-fold-size"] = details.title_size;
    if (details?.line_colour) {
      attrs["data-lg-fold-line"] = details.line_colour;
      attrs.style = "--lg-fold-line:" + funnelColourCss(details.line_colour);
    }
    const css = attrs.style ? [attrs.style] : [];
    if (details?.title_size_px) {
      attrs["data-lg-fold-size"] = "exact";
      css.push("--lg-fold-title-size:" + details.title_size_px + "px");
    }
    if (details?.title_weight) {
      attrs["data-lg-fold-weight"] = details.title_weight;
      css.push("--lg-fold-title-weight:" + TEXT_WEIGHTS[details.title_weight]);
    }
    if (css.length) attrs.style = css.join(";");
    return attrs;
  },
};

export function register(): void {
  registerDynOptionGroup(displayDetails);
  extendDynOptionGroupTypes("r6-p07", displayDetails.key, L3_CONTAINER_TYPES.filter(type => type !== "Stack"));
}
