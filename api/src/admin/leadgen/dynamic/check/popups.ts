import { fieldsOf } from "../../../../leadgen/answers";
import { isPublicId } from "../../../../leadgen/ids";
import { readVehicleSource } from "../../../../leadgen/vehicles/props";
import { flattenComponents, type LeadgenComponentNode } from "../../../../public/leadgen/components/content-schema";
import { collectAnswerKeyClaims, foreignAnswerKeysIn } from "../../../../public/leadgen/components/presets";
import { L2_KEYS } from "../../../../public/leadgen/dynamic/l2/shared/types";
import { L3_CONTAINER_TYPES } from "../../../../public/leadgen/dynamic/l3/options";
import { L4_KEYS } from "../../../../public/leadgen/dynamic/l4/shared/types";
import { projectPopups, type PopupRule, type PopupsSettings } from "../../../../public/leadgen/dynamic/l7/popups-model";
import { afterAnswerOf, isRecord, pagesOf, walkContent, type CheckFinding, type CheckModel, type CheckRule, type CheckScreen } from "./traps";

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

function answerHookKeys(screen: CheckScreen): Set<string> {
  const nodes = screen.nodes as readonly LeadgenComponentNode[];
  const claims = collectAnswerKeyClaims(nodes);
  const keys = new Set<string>();
  for (const node of flattenComponents(nodes)) {
    // The Pop-ups picker uses the emitted question_key or the recorded field, including
    // multi-field inputs. A vehicle snapshot has no answer event (l7/settings-handlers.ts:76-103,
    // runtime/engine.ts:1507,1857).
    const vehicle = readVehicleSource(node.type, node.props);
    for (const { field } of fieldsOf(node, foreignAnswerKeysIn(claims, node))) {
      if (!vehicle || field === node.internal_field) keys.add(node.question_key || field);
    }
    // A default on a multi-field input can also emit its base field on page entry
    // (config-dto.ts:651-654,673-681 and runtime/engine.ts:2143-2153).
    if (!vehicle && node.internal_field && (node.props?.defaultValue ?? node.props?.default) !== undefined) {
      keys.add(node.question_key || node.internal_field);
    }
  }
  return keys;
}

function missingTimer(variables: unknown, ref: string): boolean {
  if (variables === undefined) return true;
  if (!isRecord(variables) || !Array.isArray(variables.timers)) return false;
  // l7/client/triggers.ts:110-112 reads the full timer:<id> ref (l1/client/pack-calc.ts:122,134).
  return variables.timers.every(timer => typeof timer?.id === "string" && `timer:${timer.id}` !== ref);
}

export const popupRulesNeverFire: CheckRule = model => {
  const { rules } = projectPopups(model?.areas?.popups);
  if (!rules.length || !Array.isArray(model?.screens)) return [];
  const sections = new Map<string, CheckScreen>();
  for (const screen of model.screens) {
    // An unreadable tree can hide an opener for any target.
    if (!screen?.section || !walkContent(screen.nodes, () => {})) return [];
    sections.set(screen.section, screen);
  }

  const pages = pagesOf(model);
  const questions = new Map<string, Set<string>>();
  function asks(screen: CheckScreen, question?: string): boolean {
    let keys = questions.get(screen.section);
    if (!keys) {
      keys = answerHookKeys(screen);
      questions.set(screen.section, keys);
    }
    // l7/client/triggers.ts:165-171 accepts any emitted key for an omitted question,
    // otherwise it compares the event key exactly.
    return question === undefined ? keys.size > 0 : keys.has(question);
  }

  function triggerFailure({ where, trigger }: PopupRule): string | undefined {
    // l7/client/triggers.ts:58-63: empty where allows every non-popup screen.
    // The current section gates the trigger, but another slot on its page can emit the answer.
    const eligible = pages.filter(page => !where.length || page.some(screen => where.includes(screen.section)));
    if (!eligible.length) return "its screens are not in any funnel";
    if (trigger.kind === "after_answer" && !eligible.some(page => page.some(screen => asks(screen, trigger.question)))) {
      return "it waits for a question no screen asks";
    }
    if (trigger.kind === "timer_end" && missingTimer(model.areas.variables, trigger.timer)) {
      return "it waits for a timer that does not exist";
    }
  }

  const reachable = new Set(popupOpeners(model).keys());
  const failures = new Map<string, CheckFinding>();
  for (const rule of rules) {
    if (reachable.has(rule.popup)) continue;
    const target = sections.get(rule.popup);
    // popupsNeverOpen owns the no-trigger row for a present target with only manual rules.
    if (target && rule.trigger.kind === "manual") continue;
    const stored = target ? undefined : model.missingPopups?.get(rule.popup);
    const reason = target?.page === "popup" || target?.displayMode === "popup" ? triggerFailure(rule)
      : stored?.archived ? "it is archived" : target || stored?.gone === false ? "it is no longer a pop-up" : "the pop-up section is missing";
    if (!reason) {
      reachable.add(rule.popup);
      failures.delete(rule.popup);
    } else if (!failures.has(rule.popup)) {
      const name = target?.sectionName?.replace(/\s+/g, " ").trim() || stored?.label || rule.popup;
      failures.set(rule.popup, { rule: "popup_never_opens", level: "block",
        message: `${stored?.gone ? stored.label : `Pop-up “${name}”`} never opens: ${reason}`, section: rule.popup, tab: "action", key: `popup_never_opens.${rule.id}` });
    }
  }
  return [...failures.values()];
};

export const RULES = [popupsNeverOpen, popupRulesNeverFire];
