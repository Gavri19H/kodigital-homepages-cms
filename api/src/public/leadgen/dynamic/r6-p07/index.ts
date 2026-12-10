import { isFunnelTokenRole, type FunnelTokenRole } from "../../designs/theme";
import { extendDynOptionGroupTypes, registerDynOptionGroup, type DynIssue, type DynOptionGroupDef } from "../registry";
import { L3_CONTAINER_TYPES } from "../l3/options";

type Details = { title_size?: "small" | "medium" | "large"; line_colour?: FunnelTokenRole; finish?: "next" | "unlock" };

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
    if (key === "finish") {
      if (show.mode === "slides" && show.scroll_s === undefined && (picked === "next" || picked === "unlock")) result.finish = picked;
      else reject(key, "Choose a finish action on slides that move one at a time.");
    } else if (key === "title_size") {
      if (show.mode === "collapsible" && (picked === "small" || picked === "medium" || picked === "large")) result.title_size = picked;
      else reject(key, "Choose Small, Medium or Large for the fold-out title.");
    } else if (key === "line_colour") {
      if (show.mode === "collapsible" && isFunnelTokenRole(picked)) result.line_colour = picked;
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
      attrs.style = `--lg-fold-line:var(--lg-dyn-role-${details.line_colour})`;
    }
    if (details?.finish) attrs["data-lg-deck-finish"] = details.finish;
    return attrs;
  },
};

export function register(): void {
  registerDynOptionGroup(displayDetails);
  extendDynOptionGroupTypes("r6-p07", displayDetails.key, L3_CONTAINER_TYPES.filter(type => type !== "Stack"));
}
