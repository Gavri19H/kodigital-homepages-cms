import type { DynOptionGroupDef } from "../registry";

// X109 PARTS START EMPTY: a part added in the editor stores props.dyn.starts_empty and none of the design's example
// contents. While it has no contents of its own the page leaves it out. The mark stays, so emptying it by hand brings
// no example back. A part stored without the mark is drawn as always.
export const STARTS_EMPTY_KEY = "starts_empty";

export const startsEmptyOption: DynOptionGroupDef = {
  lane: "f",
  key: STARTS_EMPTY_KEY,
  forTypes: "*",
  validate(value) {
    return value === true ? [] : [{ path: "", code: "invalid_starts_empty", message: "Starts empty can only be on." }];
  },
  project: () => undefined,
  packs: [],
};

/** Embedded in the Studio script too, so it uses nothing from outside. "make" takes the examples out of a newly added
 *  part and marks it; "test" answers whether a marked part still has no contents of its own. */
export function emptyPart(node: any, action: "make" | "test"): boolean {
  const props = (node && node.props) || (action === "make" ? {} : undefined);
  if (!props || typeof props !== "object") return false;
  const dyn = props.dyn && typeof props.dyn === "object" ? props.dyn : {};
  if (action === "test" && dyn.starts_empty !== true) return false;
  // Where each kind keeps its contents. "lists" are rows; one of "values" is enough; all of "needs" must be there.
  const kinds: Record<string, { lists?: string[]; values?: string[]; needs?: string[] }> = {
    Reviews: { lists: ["reviews"] },
    PlanStages: { lists: ["stages"] },
    LoadingSteps: { lists: ["steps"] },
    Story: { lists: ["slides"] },
    Rating: { values: ["stars", "score"] },
    BigNumber: { values: ["number"] },
    InPageProgress: { values: ["step_names", "step_texts", "current", "current_step_from"] },
    ImageBlock: { values: ["logoMediaId", "logoUrl", "dyn.media.video", "dyn.compare.right"] },
    "Visual line": { needs: ["start", "end"] },
    "Visual bars": { lists: ["bars.items"] },
    "Visual scale": { needs: ["start"] },
    "Visual ring": { needs: ["end"] },
    "Visual cycle": { lists: ["cycle.nodes"] },
    "Icon list": { lists: ["dyn.icon_list.items"] },
  };
  const kind = node.type === "Visual" ? "Visual " + props.kind : node.type === "TextBlock" && dyn.icon_list ? "Icon list" : node.type;
  const own = Object.prototype.hasOwnProperty.call(kinds, kind) ? kinds[kind] : undefined;
  if (!own || (node.type === "ImageBlock" && props.source === "auto_logo")) return false;
  const holder = (path: string) => path.split(".").slice(0, -1).reduce((at: any, key) => at && at[key], props);
  const last = (path: string) => path.split(".").pop() as string;
  if (action === "make") {
    // A copy: the picker's own examples are shared by every part it adds.
    node.props = JSON.parse(JSON.stringify(props));
    node.props.dyn = Object.assign({}, node.props.dyn, { starts_empty: true });
    if (node.type === "ImageBlock") return true; // it holds no example, only "not picked yet"
    const fresh = (path: string) => path.split(".").slice(0, -1).reduce((at: any, key) => at[key] || (at[key] = {}), node.props);
    (own.lists || []).forEach(path => { fresh(path)[last(path)] = []; });
    (own.values || []).concat(own.needs || []).forEach(path => { delete fresh(path)[last(path)]; });
    if (kind === "Icon list") node.props.text = "";
    if (kind === "Visual scale") node.props.scale.zones.forEach((zone: any) => { zone.label = ""; });
    return true;
  }
  const filled = (path: string) => {
    const at = holder(path);
    const value = at && at[last(path)];
    return value !== undefined && value !== null && value !== "" && value !== "__pending__" && !(Array.isArray(value) &&
      !value.some(row => node.type !== "Reviews" || !row || row.text !== "" || row.name !== ""));
  };
  if (own.needs) return !own.needs.every(filled);
  return !(own.lists || []).concat(own.values || []).some(filled);
}

export function isEmptyPart(node: unknown): boolean {
  return emptyPart(node, "test");
}

/** Saving an empty part is allowed: only the "add at least one" complaint about its own contents goes. */
export function withoutEmptyIssues<T extends { path: string }>(node: unknown, issues: readonly T[]): T[] {
  return isEmptyPart(node)
    ? issues.filter(issue => !/^(props\.)?(reviews|stages|steps|slides|number|items|bars\.items|cycle\.nodes)$/.test(issue.path))
    : [...issues];
}
