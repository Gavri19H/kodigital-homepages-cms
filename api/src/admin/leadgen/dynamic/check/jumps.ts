import { L4_KEYS } from "../../../../public/leadgen/dynamic/l4/shared/types";
import { dedupeSharedFirstPage, deriveQuoteCheckpointPages, loadQuoteRoutingRules, loadSharedPages, loadVariantPages } from "../../../../public/leadgen/resolver";
import { answerSets, fieldsIn, filledBy, movesWith, showsWith, valuesOf, type Answers, type Question } from "./answers";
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
          const auto = screen.continueMode === "auto_advance", whole = node as typeof node & Record<string, unknown>;
          const question = node.internal_field ? { section, part: at.part, field: node.internal_field, goTo,
            values: valuesOf(whole, auto), filled: filledBy(whole, auto) } : undefined;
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

/** What is known about the answers where the jump stands: asked on its page, and decided by an earlier jump or routing rule. */
type Place = { asked: ReadonlySet<string>; elsewhere: ReadonlySet<string> };

/** Does a visitor who uses this jump meet the fault? `fault` answers undefined when some visitors meet it but it can't know which
 *  (a typed answer), and null when it can't know at all. A jump that itself waits for an unknown answer stays silent. */
function meets(jump: Jump, { jumps, questions }: ReturnType<typeof read>, pages: readonly ReadonlySet<string>[],
  sorted: ReadonlySet<string>, fields: Iterable<string>, fault: (answers: Answers, place: Place) => boolean | undefined | null): boolean {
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
  const placed = pages.some(page => page.has(jump.section));
  const unsure = !placed || [...reads].some(field => elsewhere.has(field) && !asked.has(field));
  // An unknown answer that makes a jump of its own on this page, or this one, has already sorted the visitors.
  const tied = questions.some(question => near.has(question.section) && question.goTo && !question.values);
  const meetsIt = (answers: Answers): boolean => {
    const found = fault(answers, { asked, elsewhere });
    return found === true || (found === undefined && placed && !tied);
  };
  return unsure ? sets.every(meetsIt) : sets.some(meetsIt);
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
  const typed = new Set(all.questions.map(question => question.field));
  const filled = new Set([...typed].filter(field => all.questions.every(question => question.field !== field || question.filled)));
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
    if (routing.some(({ funnel, sections }) => sections.has(section) && meets(jump, all, pages, sorted, rules.flatMap(fieldsOfRule),
      (answers, { asked }) => movesWith(rules, funnel, answers, asked)))) {
      add("jump_past_routing", `jump_past_routing.${section}.${part}`,
        `“${name}”: this part goes straight to a screen, but a routing rule is decided on this page. Visitors who use it ` +
        "are never moved to the other funnel. Use “Continue” here, or put the jump on a later page.");
    }

    // R8-057. A jump to a screen its own "Show this screen only when" hides stays put and says "That screen is
    // unavailable." (l4/client/nav.ts beforeNext, l2/client/after-answer.ts).
    const rule = screens.get(to);
    if (rule && names.has(to) && meets(jump, all, pages, sorted, fieldsIn(rule), (answers, { asked, elsewhere }) => {
      const shown = showsWith(rule, answers, filled);
      if (shown !== undefined) return !shown;
      // Facts about the visitor stay silent, and so does an answer that an earlier jump or routing rule has already read.
      return [...fieldsIn(rule)].every(field => Object.hasOwn(answers, field) || (typed.has(field) && (asked.has(field) || !elsewhere.has(field))))
        ? undefined : null;
    })) {
      add("jump_to_skipped", `jump_to_skipped.${section}.${part}.${to}`,
        `“${name}”: this part goes to “${names.get(to)}”, but that screen's own “Show this screen only when” can skip it. ` +
        "Those visitors stay where they are and read “That screen is unavailable.”");
    }
  }
  return [...findings.values()];
};

export const RULES: readonly CheckRule[] = ([jumpsToAScreen] as CheckRule[]).map((rule): CheckRule => async (model, ctx) => (await rule(model, ctx)).map(found => ({ ...found, message: found.message.replace(/“[^”]*”|\([^)]*\)/g, "it") })));
