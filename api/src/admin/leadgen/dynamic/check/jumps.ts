import { matchShowWhen } from "../../../../public/leadgen/dynamic/l1/cond";
import type { L12ScreenCondition } from "../../../../public/leadgen/dynamic/l12/area";
import { OPENED_WITH_BACK } from "../../../../public/leadgen/dynamic/l12/client/back";
import { L4_KEYS } from "../../../../public/leadgen/dynamic/l4/shared/types";
import { dedupeSharedFirstPage, deriveQuoteCheckpointPages, loadQuoteRoutingRules, loadSharedPages, loadVariantPages } from "../../../../public/leadgen/resolver";
import { answerSets, fieldsIn, routeWith, showsWith, valuesOf, type Answers, type Question } from "./answers";
import { screenRules } from "./screens";
import { afterAnswerOf, isRecord, numberedPages, walkNodes, type CheckFinding, type CheckModel, type CheckRule } from "./traps";

/** A part that takes the visitor to a named screen. `answer` is the picked answer that does it ("*" = every other one). */
type Jump = { section: string; name: string; part: string; qid?: string; to: string; question?: Question; answer?: string; shownBy: readonly unknown[] };

function read(model: CheckModel): { jumps: Jump[]; questions: Question[] } {
  const jumps: Jump[] = [];
  const questions: Question[] = [];
  const rules = screenRules(model);
  for (const [section, screen] of new Map(model.screens.map(screen => [screen.section, screen]))) {
    let ordinal = 0;
    // One node at a time, so a part also carries the rules of the groups around it.
    const visit = (nodes: readonly unknown[], outer: readonly unknown[]): void => {
      for (const raw of nodes) {
        if (!isRecord(raw)) continue;
        const shownBy = raw.conditional ? [...outer, raw.conditional] : outer;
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
          const goTo = after?.then === "go_to" && isRecord(after.go_to) ? after.go_to : null;
          const question = node.internal_field ? { section, part: at.part, field: node.internal_field, goTo,
            values: valuesOf(node as typeof node & Record<string, unknown>, screen.continueMode === "auto_advance") } : undefined;
          if (question) questions.push(question);
          for (const [answer, to] of Object.entries(goTo ?? {})) if (typeof to === "string" && to) jumps.push({ ...at, to, question, answer });
        });
        if (Array.isArray(raw.children)) visit(raw.children, shownBy);
      }
    };
    visit(screen.nodes, rules.has(section) ? [rules.get(section)] : []);
  }
  return { jumps, questions };
}

// l2/shared/after-answer-plan.ts: "*" is only for an answer without its own target.
const leadsOn = (question: Question, value: unknown): string | undefined =>
  !question.goTo || !question.values || value === undefined ? undefined : Object.hasOwn(question.goTo, String(value)) ? String(value) : "*";

/** Does a visitor who uses this jump meet the fault? `fault` answers undefined when it can't know. */
function meets(jump: Jump, { jumps, questions }: ReturnType<typeof read>, pages: readonly ReadonlySet<string>[],
  sorted: ReadonlySet<string>, fields: Iterable<string>, fault: (answers: Answers) => boolean | undefined): boolean {
  const near = new Set([jump.section, ...pages.filter(page => page.has(jump.section)).flatMap(page => [...page])]);
  const reads = fieldsIn(jump.shownBy, new Set(fields));
  if (jump.question) reads.add(jump.question.field);
  const leaving = questions.filter(question => near.has(question.section) && question.goTo && question.values);
  for (const { field } of leaving) reads.add(field);
  const sets = answerSets(reads, questions, near)?.filter(answers => jump.shownBy.every(rule => showsWith(rule, answers)) &&
    (!jump.question?.values || leadsOn(jump.question, answers[jump.question.field]) === jump.answer) &&
    // Another question's answer has already left this page.
    leaving.every(question => question === jump.question || !question.goTo![leadsOn(question, answers[question.field]) ?? ""]));
  if (!sets?.length) return false;
  // An earlier jump or routing rule can have sent some answers elsewhere, and nothing says who opens a pop-up. Then the
  // fault is sure only when every answer meets it.
  const elsewhere = new Set(sorted);
  for (const other of jumps) {
    if (near.has(other.section)) continue;
    if (other.question) elsewhere.add(other.question.field);
    fieldsIn(other.shownBy, elsewhere);
  }
  const asked = new Set(questions.filter(question => near.has(question.section)).map(question => question.field));
  const unsure = !pages.some(page => page.has(jump.section)) || [...reads].some(field => elsewhere.has(field) && !asked.has(field));
  return unsure ? sets.every(answers => fault(answers) === true) : sets.some(answers => fault(answers) === true);
}

const jumpsToAScreen: CheckRule = async (model, { db }) => {
  const all = read(model);
  const screens = screenRules(model);
  if (!all.jumps.length) return [];
  const pages = [...numberedPages(model)].map(({ page }) => new Set(page.map(screen => screen.section)));
  const rules = (await loadQuoteRoutingRules(db, model.quote.id)).filter(rule => !rule.entry_only && rule.target_funnel_id !== null);
  const routing: { funnel: number; sections: Set<string> }[] = [];
  if (rules.length) {
    const [shared, { results: variants }] = await Promise.all([
      loadSharedPages(db, model.quote.id),
      db.prepare(`SELECT v.id, f.id AS funnel FROM leadgen_funnel_variants v JOIN leadgen_funnels f ON f.id = v.funnel_id
        WHERE f.quote_id = ? AND f.status = 'active' AND v.status = 'active' ORDER BY v.id`)
        .bind(model.quote.id).all<{ id: number; funnel: number }>(),
    ]);
    await Promise.all(variants.map(async ({ id, funnel }) => {
      const route = dedupeSharedFirstPage([...shared, ...await loadVariantPages(db, id)], shared.length);
      // A rule that leads to this same funnel changes nothing for its visitors.
      const sections = deriveQuoteCheckpointPages(route, rules.filter(rule => rule.target_funnel_id !== funnel))
        .flatMap(index => route[index]?.slots ?? []).flatMap(slot => slot.candidates.map(({ section }) => section.public_id));
      routing.push({ funnel, sections: new Set(sections) });
    }));
  }
  const names = new Map(model.screens.map(screen => [screen.section, screen.sectionName]));
  const findings = new Map<string, CheckFinding>();
  for (const jump of all.jumps) {
    const { section, name, part, qid, to } = jump;
    const here = new Set(all.questions.filter(question => question.section === section).map(question => question.field));
    const fieldsOfRule = (rule: (typeof rules)[number]): string[] => (rule.conditions.groups ?? []).map(group => group.field);
    const sorted = new Set(rules.map(fieldsOfRule).filter(fields => !fields.some(field => here.has(field))).flat());
    const add = (rule: string, key: string, message: string): void => {
      findings.set(key, { rule, key, level: "warning", section, qid, tab: "action", message });
    };

    // R7-281. A jump leaves the page without asking /lg/ck (runtime/engine.ts handleContinue returns before maybeSwitch
    // when a pack answered beforeNext), so a routing rule decided on that page never moves these visitors.
    if (routing.some(({ funnel, sections }) => sections.has(section) && meets(jump, all, pages, sorted, rules.flatMap(fieldsOfRule), answers => {
      const rule = routeWith(rules, answers);
      return rule === undefined ? undefined : rule !== null && rule.target_funnel_id !== funnel;
    }))) {
      add("jump_past_routing", `jump_past_routing.${section}.${part}`,
        `“${name}”: this part goes straight to a screen, but a routing rule is decided on this page. Visitors who use it ` +
        "are never moved to the other funnel. Use “Continue” here, or put the jump on a later page.");
    }

    // R8-057. A jump to a screen its own "Show this screen only when" hides stays put and says "That screen is
    // unavailable." (l4/client/nav.ts beforeNext, l2/client/after-answer.ts).
    const rule = screens.get(to);
    const guards = fieldsIn(screens.get(section), fieldsIn(jump.shownBy));
    const met = (condition: L12ScreenCondition): boolean => {
      if (condition.when === OPENED_WITH_BACK) return matchShowWhen(condition, () => "no");
      if (jump.answer !== undefined && jump.answer !== "*" && condition.when === jump.question?.field) return matchShowWhen(condition, () => jump.answer);
      return guards.has(condition.when);
    };
    if (rule && names.has(to) && !(rule.match === "any" ? rule.conditions.some(met) : rule.conditions.every(met))) {
      add("jump_to_skipped", `jump_to_skipped.${section}.${part}.${to}`,
        `“${name}”: this part goes to “${names.get(to)}”, but that screen's own “Show this screen only when” can skip it. ` +
        "Those visitors stay where they are and read “That screen is unavailable.”");
    }
  }
  return [...findings.values()];
};

export const RULES: readonly CheckRule[] = [jumpsToAScreen];
