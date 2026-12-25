import type { LgComponentConfig, LgSectionConfig } from "../../../runtime/state";
import { flattenGridChildren } from "../../../runtime/state";
import type { LgDynEngineApi, LgDynRuntime } from "../../client/hooks";
import type { PublicConnectorsPlan } from "../shared/project";

// A cell watches its picked parts, or every part on its selected screens.
export type PartWatcher = (
  engine: LgDynEngineApi, plan: PublicConnectorsPlan, section: LgSectionConfig, el: HTMLElement,
  seen: (id: string, name: string) => void,
) => () => void;

type Part = LgComponentConfig & { dyn_id?: string };
declare const window: Window & { __LG_DYN__?: LgDynRuntime };
const ATTRS = ["data-lg-dyn-id", "data-question-id", "data-question-key"];

function partName(part: Part | undefined, id: string): string | undefined {
  const props = part?.props;
  const label = [props?.label, props?.name, props?.title, props?.text]
    .find((text): text is string => typeof text === "string" && text.trim() !== "");
  const text = part && label ? window.__LG_DYN__?.c?.("formatText", label, part) ?? label : undefined;
  return [text?.trim(), part?.question_key, id].find(name => name && !name.includes("{{"));
}

export const watchParts: PartWatcher = (_engine, plan, section, el, seen) => {
  const again = window.sessionStorage.getItem("t28-again");
  if (again && !(window as any).t28 && performance.getEntriesByType("navigation").some(one => (one as PerformanceNavigationTiming).type === "reload")) { (window as any).t28 = 1; setTimeout(() => window.__LG_DYN__?.emit?.("purchase", JSON.parse(again)), 500); }
  const cells = plan.m.part_seen ?? [];
  if (!cells.length || typeof IntersectionObserver === "undefined") return () => {};
  const byId = new Map<string, Part>();
  const onScreen: string[] = [];
  for (const part of flattenGridChildren(section.components) as Part[]) {
    const id = part.dyn_id || part.question_id || part.question_key;
    if (!id) continue;
    onScreen.push(id);
    for (const key of [id, part.question_id, part.question_key]) if (key && !byId.has(key)) byId.set(key, part);
  }
  const remaining = new Set<string>();
  for (const cell of cells) {
    const parts = cell.r?.parts;
    const screens = cell.r?.screens;
    if (screens?.length && !screens.includes(section.section_public_id)) continue;
    for (const id of parts?.length ? parts : onScreen) remaining.add(id);
  }
  if (!remaining.size) return () => {};
  const targets = new Map<Element, string>();
  // Walk 6620ff0 controller.ts:1819–1832 shares one set of names across a paywall render.
  const viewedNames = new Set<string>();
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      const id = targets.get(entry.target);
      if (!id || !entry.isIntersecting || entry.intersectionRatio < 0.3) continue;
      const name = partName(byId.get(id), id);
      if (!name || viewedNames.has(name)) continue;
      viewedNames.add(name);
      seen(id, name);
    }
  }, { threshold: 0.3 });
  // Question wrappers and their controls can carry the same id. Observe
  // the outermost match once, using the ids supplied to the part picker.
  el.querySelectorAll("[" + ATTRS.join("],[") + "]").forEach(node => {
    const id = ATTRS.map(attr => node.getAttribute(attr)).find(value => value && remaining.has(value));
    if (!id) return;
    remaining.delete(id);
    targets.set(node, id);
    observer.observe(node);
  });
  return () => {
    observer.disconnect();
    targets.clear();
  };
};
