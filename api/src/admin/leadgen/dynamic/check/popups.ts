import { isPublicId } from "../../../../leadgen/ids";
import { L2_KEYS } from "../../../../public/leadgen/dynamic/l2/shared/types";
import { L3_CONTAINER_TYPES } from "../../../../public/leadgen/dynamic/l3/options";
import { L4_KEYS } from "../../../../public/leadgen/dynamic/l4/shared/types";
import type { PopupsSettings } from "../../../../public/leadgen/dynamic/l7/popups-model";
import { afterAnswerOf, isRecord, walkContent, type CheckFinding, type CheckModel, type CheckRule } from "./traps";

export type PopupOpener = { section: string; qid?: string; via: "button" | "link" | "answer" | "scratch" | "other" };

function popupRules(model: CheckModel): PopupsSettings["rules"] | null {
  if (!isRecord(model?.areas)) return null;
  const area = model.areas.popups as PopupsSettings | null | undefined;
  if (area === undefined) return [];
  if (!Array.isArray(area?.rules) ||
      !area.rules.every(rule => typeof rule?.popup === "string" && typeof rule.trigger?.kind === "string")) return null;
  return area.rules;
}

// New packs may keep the destination inside a list or a deeper group. Look only
// at the two destination keys in stored props.dyn. Text elsewhere is never a reference.
function* popupReferences(dyn: Record<string, unknown>) {
  const pending: object[] = [dyn];
  const seen = new Set<object>();
  while (pending.length) {
    const group = pending.pop()!;
    if (seen.has(group)) continue;
    seen.add(group);
    for (const [key, value] of Object.entries(group)) {
      if ((key === "popup" || key === "then_popup") && typeof value === "string") yield value;
      else if (value !== null && typeof value === "object") pending.push(value);
    }
  }
}

const containers: readonly string[] = L3_CONTAINER_TYPES;

function collectOpeners(model: CheckModel, rules: PopupsSettings["rules"] | null) {
  const openers = new Map<string, PopupOpener[]>();
  const destinations = new Map<string, boolean>();
  const screens = Array.isArray(model?.screens) ? model.screens : [];
  for (const screen of screens) {
    if (screen?.section) destinations.set(screen.section, screen.page === "popup" || screen.displayMode === "popup");
  }
  for (const rule of rules ?? []) destinations.set(rule.popup, true);

  let complete = Array.isArray(model?.screens);
  const visited = new Set<string>();
  for (const screen of screens) {
    if (!screen?.section) {
      complete = false;
      continue;
    }
    if (visited.has(screen.section)) continue;
    visited.add(screen.section);
    const readable = walkContent(screen.nodes, node => {
      const dyn = node.props?.dyn;
      if (!isRecord(dyn)) return;
      const named = new Map<string, Set<PopupOpener["via"]>>();
      const add = (id: unknown, via: PopupOpener["via"]) => {
        if (typeof id !== "string" || !id) return;
        const ways = named.get(id) ?? new Set<PopupOpener["via"]>();
        if (ways.has(via) || (via === "other" && ways.size)) return;
        ways.add(via);
        named.set(id, ways);
        const sources = openers.get(id) ?? [];
        sources.push({ section: screen.section, ...(typeof node.question_id === "string" && { qid: node.question_id }), via });
        openers.set(id, sources);
      };

      // l4/client/nav.ts:159-168; l2/client/tick-box.ts:26-33; l2/client/after-answer.ts:152;
      // l3/client/scratch.ts:201-206. All dispatch a section id without a rule id.
      const button = dyn[L4_KEYS.action];
      if (node.type === "ContinueButton" && isRecord(button)) {
        if (button.do === "popup_open") add(button.popup, "button");
        if (button.do === "price_list") add(button.then_popup, "button");
      }
      const words = dyn[L2_KEYS.linkedWords];
      if ((node.type === "TextBlock" || node.type === "TwoButtonYesNo") && isRecord(words) && Array.isArray(words.links)) {
        for (const link of words.links) if (isRecord(link)) add(link.popup, "link");
      }
      const answer = afterAnswerOf(node);
      if (answer?.then === "popup") add(answer.popup, "answer");
      if (containers.includes(node.type) && isRecord(dyn.scratch)) add(dyn.scratch.popup, "scratch");

      for (const id of popupReferences(dyn)) {
        // A library section can be referenced before the loader adds its row to the model.
        if (destinations.get(id) ?? isPublicId("section", id)) add(id, "other");
      }
    });
    if (!readable) complete = false;
  }
  return { openers, complete };
}

export function popupOpeners(model: CheckModel): ReadonlyMap<string, readonly PopupOpener[]> {
  return collectOpeners(model, popupRules(model)).openers;
}

export const popupsNeverOpen: CheckRule = model => {
  const rules = popupRules(model);
  if (!rules) return [];
  const { openers, complete } = collectOpeners(model, rules);
  if (!complete) return [];
  const named = new Set(rules.map(rule => rule.popup));
  // l7/client/popup.ts:167-170 picks the manual rule for a part-opened pop-up.
  const automatic = new Set(rules.filter(rule => rule.trigger.kind !== "manual").map(rule => rule.popup));
  const findings: CheckFinding[] = [];
  const reported = new Set<string>();
  for (const screen of model.screens) {
    const id = screen.section;
    if (screen.displayMode !== "popup" && screen.page !== "popup" && !named.has(id)) continue;
    if (automatic.has(id) || openers.has(id) || reported.has(id)) continue;
    reported.add(id);
    const name = typeof screen.sectionName === "string" ? screen.sectionName.replace(/\s+/g, " ").trim() : "";
    findings.push({ rule: "popup_never_opens", level: "block", message: `Pop-up${name ? ` “${name}”` : ""} never opens: no trigger`,
      section: id, tab: "content", key: `popup_never_opens.${id}` });
  }
  return findings;
};

export const RULES = [popupsNeverOpen];
