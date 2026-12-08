import type { LgComponentConfig, LgSectionConfig } from "../../../runtime/state";
import { flattenGridChildren } from "../../../runtime/state";
import type { LgDynEngineApi } from "../../client/hooks";
import type { PublicConnectorsPlan } from "../shared/project";

// Part seen. Shipped by the pixel pack (always loaded with l11): the main pack
// has no bytes left within its budget. A cell watches the parts it picks, or every
// part on its screens when its Parts filter is empty. Live sends the paywall
// section's name (scout controller.ts:1808-1828), so the moment carries the part's
// name as the Parts picker shows it (label, name, title or text; else its id).
export type PartWatcher = (
  engine: LgDynEngineApi, plan: PublicConnectorsPlan, section: LgSectionConfig, el: HTMLElement,
  seen: (id: string, name: string) => void,
) => () => void;

type Part = LgComponentConfig & { dyn_id?: string };
const ATTRS = ["data-lg-dyn-id", "data-question-id", "data-question-key"];

export const watchParts: PartWatcher = (engine, plan, section, el, seen) => {
  const cells = plan.m.part_seen ?? [];
  const names = new Map<string, string>();
  const onScreen: string[] = [];
  for (const screen of engine.config.sections) {
    for (const part of flattenGridChildren(screen.components) as Part[]) {
      const id = part.dyn_id || part.question_id || part.question_key;
      if (!id) continue;
      if (screen === section) onScreen.push(id);
      const label = [part.props?.label, part.props?.name, part.props?.title, part.props?.text]
        .find((text): text is string => typeof text === "string" && text.trim() !== "");
      for (const key of [id, part.question_key]) if (key && !names.has(key)) names.set(key, label?.trim() ?? id);
    }
  }
  const remaining = new Set<string>();
  for (const cell of cells) {
    const parts = cell.r?.parts;
    const screens = cell.r?.screens;
    if (parts?.length) parts.forEach(id => remaining.add(id));
    else if (!screens?.length || screens.includes(section.section_public_id)) onScreen.forEach(id => remaining.add(id));
  }
  if (!remaining.size || typeof IntersectionObserver === "undefined") return () => {};
  const targets = new Map<Element, string>();
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      const id = targets.get(entry.target);
      if (!id || !entry.isIntersecting || entry.intersectionRatio < 0.3) continue;
      targets.delete(entry.target);
      observer.unobserve(entry.target);
      seen(id, names.get(id) ?? id);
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
