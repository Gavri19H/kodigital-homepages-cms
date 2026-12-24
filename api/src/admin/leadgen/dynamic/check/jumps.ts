import { matchShowWhen } from "../../../../public/leadgen/dynamic/l1/cond";
import type { L12ScreenCondition } from "../../../../public/leadgen/dynamic/l12/area";
import { OPENED_WITH_BACK } from "../../../../public/leadgen/dynamic/l12/client/back";
import { L4_KEYS } from "../../../../public/leadgen/dynamic/l4/shared/types";
import {
  dedupeSharedFirstPage, deriveQuoteCheckpointPages, loadQuoteRoutingRules, loadSharedPages, loadVariantPages,
} from "../../../../public/leadgen/resolver";
import { screenRules } from "./screens";
import { afterAnswerOf, isRecord, walkNodes, type CheckFinding, type CheckModel, type CheckRule } from "./traps";

/** A part that takes the visitor to a named screen. `answer` is the picked answer that does it; absent = any answer or a tap. */
type Jump = { section: string; name: string; part: string; qid?: string; to: string; field?: string; answer?: string; shownBy: ReadonlySet<string> };

// Every field a stored "show when" reads, in either shape.
function fieldsRead(rule: unknown, into = new Set<string>()): Set<string> {
  if (Array.isArray(rule)) for (const entry of rule) fieldsRead(entry, into);
  else if (isRecord(rule)) {
    if (typeof rule.when === "string") into.add(rule.when);
    fieldsRead(rule.conditions, into);
  }
  return into;
}

function jumpsOf(model: CheckModel): Jump[] {
  const jumps: Jump[] = [];
  for (const [section, screen] of new Map(model.screens.map(screen => [screen.section, screen]))) {
    let ordinal = 0;
    // One node at a time, so a part also carries the rules of the groups around it.
    const visit = (nodes: readonly unknown[], outer: ReadonlySet<string>): void => {
      for (const raw of nodes) {
        if (!isRecord(raw)) continue;
        const shownBy = fieldsRead(raw.conditional, new Set(outer));
        walkNodes([{ ...raw, children: undefined }], node => {
          ordinal++;
          const at = { section, name: screen.sectionName, part: node.question_id || `#${ordinal}`, qid: node.question_id, shownBy };
          // l4/client/nav.ts perform(): the action itself, or the screen that follows it.
          const action = isRecord(node.props?.dyn) ? node.props.dyn[L4_KEYS.action] : undefined;
          if (isRecord(action)) {
            const to = action.do === "go_to" ? action.screen : action.then_screen;
            if (typeof to === "string" && to) jumps.push({ ...at, to });
          }
          const after = afterAnswerOf(node);
          if (after?.then === "go_to" && isRecord(after.go_to)) {
            for (const [answer, to] of Object.entries(after.go_to)) {
              if (typeof to === "string" && to) jumps.push({ ...at, to, ...(answer !== "*" && { field: node.internal_field, answer }) });
            }
          }
        });
        if (Array.isArray(raw.children)) visit(raw.children, shownBy);
      }
    };
    visit(screen.nodes, new Set());
  }
  return jumps;
}

// R7-281. A jump leaves the page without asking /lg/ck (runtime/engine.ts handleContinue returns before maybeSwitch when a
// pack answered beforeNext), so a routing rule decided on that page never moves these visitors.
export const jumpPastRouting: CheckRule = async (model, { db }) => {
  const jumps = jumpsOf(model);
  if (!jumps.length) return [];
  const rules = (await loadQuoteRoutingRules(db, model.quote.id)).filter(rule => !rule.entry_only && rule.target_funnel_id !== null);
  if (!rules.length) return [];
  const [shared, { results: variants }] = await Promise.all([
    loadSharedPages(db, model.quote.id),
    db.prepare(`SELECT v.id, f.id AS funnel FROM leadgen_funnel_variants v JOIN leadgen_funnels f ON f.id = v.funnel_id
      WHERE f.quote_id = ? AND f.status = 'active' AND v.status = 'active' ORDER BY v.id`)
      .bind(model.quote.id).all<{ id: number; funnel: number }>(),
  ]);
  const routing = new Set<string>();
  await Promise.all(variants.map(async variant => {
    const pages = dedupeSharedFirstPage([...shared, ...await loadVariantPages(db, variant.id)], shared.length);
    // A rule that leads to this same funnel changes nothing for its visitors.
    for (const index of deriveQuoteCheckpointPages(pages, rules.filter(rule => rule.target_funnel_id !== variant.funnel))) {
      for (const slot of pages[index]?.slots ?? []) for (const { section } of slot.candidates) routing.add(section.public_id);
    }
  }));
  const findings = new Map<string, CheckFinding>();
  for (const { section, name, part, qid } of jumps) {
    if (!routing.has(section)) continue;
    const key = `jump_past_routing.${section}.${part}`;
    findings.set(key, { rule: "jump_past_routing", key, level: "warning", section, qid, tab: "action",
      message: `“${name}”: this part goes straight to a screen, but a routing rule is decided on this page. Visitors who use it ` +
        "are never moved to the other funnel. Use “Continue” here, or put the jump on a later page." });
  }
  return [...findings.values()];
};

// R8-057. A jump to a screen its own "Show this screen only when" hides stays put and says "That screen is unavailable."
// (l4/client/nav.ts beforeNext, l2/client/after-answer.ts). The answer that starts the jump is known. A button that shows
// only by the same answer, or stands on a screen that does, is taken as the author's own guard.
export const jumpToSkipped: CheckRule = model => {
  const rules = screenRules(model);
  if (!rules.size) return [];
  const findings = new Map<string, CheckFinding>();
  const names = new Map(model.screens.map(screen => [screen.section, screen.sectionName]));
  for (const jump of jumpsOf(model)) {
    const rule = rules.get(jump.to);
    if (!rule || !names.has(jump.to)) continue;
    const guards = fieldsRead(rules.get(jump.section), new Set(jump.shownBy));
    const met = (condition: L12ScreenCondition): boolean => {
      if (condition.when === OPENED_WITH_BACK) return matchShowWhen(condition, () => "no");
      if (jump.answer !== undefined && condition.when === jump.field) return matchShowWhen(condition, () => jump.answer);
      return guards.has(condition.when);
    };
    if (rule.match === "any" ? rule.conditions.some(met) : rule.conditions.every(met)) continue;
    const key = `jump_to_skipped.${jump.section}.${jump.part}.${jump.to}`;
    findings.set(key, { rule: "jump_to_skipped", key, level: "warning", section: jump.section, qid: jump.qid, tab: "action",
      message: `“${jump.name}”: this part goes to “${names.get(jump.to)}”, but that screen's own “Show this screen only when” can skip it. ` +
        "Those visitors stay where they are and read “That screen is unavailable.”" });
  }
  return [...findings.values()];
};

export const RULES: readonly CheckRule[] = [jumpPastRouting, jumpToSkipped];
