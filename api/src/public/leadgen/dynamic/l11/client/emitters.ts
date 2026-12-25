import type { LgComponentConfig, LgSectionConfig } from "../../../runtime/state";
import { flattenGridChildren } from "../../../runtime/state";
import { isAnswered } from "../../../runtime/dependencies";
import { formatKindFor } from "../../../runtime/validation";
import type { LgDynEngineApi, LgDynRuntime } from "../../client/hooks";
import type { answerRefNames } from "../../l1/answer-key";
import { SCREEN_REPORT_NAME } from "../../l12/client/back";
import { hiddenAnswerOptions } from "../../l2/shared/secret-rules";
import { DYN_READY_GLOBAL } from "../../shared/actions";
import type { PublicConnectorsPlan } from "../shared/project";
import type { PartWatcher } from "./parts";

type Emit = (moment: Parameters<LgDynRuntime["emit"]>[0], props: Record<string, unknown>, index?: number, partId?: string) => void;
type Part = LgComponentConfig & { dyn?: Record<string, unknown> };
declare const window: Window & {
  __LG_DYN__?: LgDynRuntime & { answerRefNames?: typeof answerRefNames };
  [DYN_READY_GLOBAL]?: Record<string, unknown>;
};

function answerWords(part: Part | undefined, value: unknown): string {
  const selected = Array.isArray(value) ? value : [value];
  const other = part?.props?.other as { choices?: LgComponentConfig["choices"] } | undefined;
  const choices = [...(part?.choices ?? []), ...(other?.choices ?? [])];
  return selected.map(item => choices.find(choice => String(choice.value) === String(item))?.label)
    .filter(label => label !== undefined).join(", ");
}

export function createEmitters(engine: LgDynEngineApi, plan: PublicConnectorsPlan, emit: Emit, runners?: { parts?: PartWatcher }) {
  const startedAt = Date.now();
  const questions = new Map<string, { part: Part; index: number }[]>();
  const picked = new Map<string, { part: Part; index: number }>();
  const secretKeys = new Set<string>();
  const namesFor = window.__LG_DYN__?.answerRefNames;
  let lastQuestion = -1;
  engine.config.sections.forEach((section, index) => {
    for (const part of flattenGridChildren(section.components) as Part[]) {
      const secret = hiddenAnswerOptions(part.dyn);
      const names = namesFor?.(part) ?? (part.question_key ? [part.question_key] : []);
      const question = { part, index };
      for (const name of names) {
        if (name === part.question_key || !picked.has(name)) picked.set(name, question);
      }
      for (const key of new Set([part.question_key, part.internal_field])) {
        if (!key) continue;
        const matches = questions.get(key) ?? [];
        matches.push(question);
        questions.set(key, matches);
        if (secret) secretKeys.add(key);
      }
      if (part.internal_field || part.answer_type) lastQuestion = index;
    }
    // Grouped questions may have several fields and no component-level field.
    if (engine.sectionEl(index)?.querySelector("[data-lg-question]")) lastQuestion = index;
  });
  for (const [name, { part }] of picked) {
    if (hiddenAnswerOptions(part.dyn)) secretKeys.add(name);
  }
  // Flow > Screens > "The quiz ends after this screen" replaces the default end
  // (the last screen with a question). Live sends quiz completed on entering the
  // screen after the quiz (scout analytics.ts:1563), so reaching any later screen
  // after a quiz screen also completes it, even when the picked screen is skipped.
  const flow = (engine.config as { dyn?: { quote?: { flow?: { screens?: Array<{ section: string; report_name?: string; quiz_end?: true }> } } } })
    .dyn?.quote?.flow;
  const endId = flow?.screens?.find(screen => screen.quiz_end)?.section;
  const quizEnd = endId === undefined ? -1 : engine.config.sections.findIndex(section => section.section_public_id === endId);
  if (quizEnd >= 0) lastQuestion = quizEnd;
  let inQuiz = false;

  const visits = new Map<number, { page: number; screenEnteredAt?: number; leave: () => void }>();
  // A typed answer is reported once, with its final value, when the visitor moves on
  // (live sends one quiz answer per question). Keystrokes, the commit and a unit switch
  // all reach the answer hook. Answers picked from choices are reported at once.
  const typed = new Map<string, [number, (only?: "email") => void]>();
  const reportsAnswers = Boolean(plan.m.answer?.length);
  const emailed = new Map<Part, Set<string>>();
  let submittingPage: number | undefined;
  let shownPage = engine.current();
  let firstAnswer = true;
  let completed = false;
  let leftLastQuestion = false;

  function questionAt(key: string, index: number) {
    const matches = questions.get(key);
    return matches?.find(q => q.index === index) ?? matches?.find(q => visits.has(q.index)) ?? matches?.[0] ?? picked.get(key);
  }

  function pickedQuestion(ref: string): Part | undefined {
    if (!ref.startsWith("answer:")) return;
    const key = ref.slice(7);
    const matches = questions.get(key);
    return (picked.get(key) ?? matches?.[matches.length - 1])?.part;
  }

  function complete() {
    if (completed) return;
    completed = true;
    const answers = engine.answers();
    emit("quote_completed", {
      total_answered: Object.keys(answers).filter(key => secretKeys.has(key) || isAnswered(answers[key])).length,
      total_time_ms: Date.now() - startedAt,
    }, lastQuestion);
  }

  function screenEnter(index: number, section: LgSectionConfig & { display_mode?: "popup" }, el: HTMLElement) {
    if (visits.has(index)) return;
    let screenEnteredAt: number | undefined;
    let nextDepth = 25;
    function scroll() {
      const root = document.scrollingElement ?? document.documentElement;
      const distance = root.scrollHeight - root.clientHeight;
      if (distance <= 0) return;
      const top = root.scrollTop ?? window.scrollY ?? 0;
      while (nextDepth <= 100 && top * 100 >= distance * nextDepth) {
        const depth = nextDepth;
        nextDepth += 25;
        emit("scroll_depth", { depth }, index);
      }
    }
    // Pop-ups relay this hook for their parts and inputs while the underlying screen stays active.
    if (section.display_mode !== "popup") {
      if (shownPage !== engine.current()) {
        shownPage = engine.current();
        // showPageSections walks DOM order. A jump can show its destination before
        // screenLeave runs on the email field. Capture that visit's email first.
        commit(undefined, "email");
      }
      if ((leftLastQuestion || (quizEnd >= 0 && inQuiz)) && index > lastQuestion) complete();
      if (index <= quizEnd) inQuiz = true;
      leftLastQuestion = false;
      screenEnteredAt = Date.now();
      window.addEventListener("scroll", scroll, { passive: true });
    }

    // Part seen (pixel pack, parts.ts): its id matches a cell's Parts filter.
    const stopParts = runners?.parts?.(engine, plan, section, el, (id, name) => emit("part_seen", { part_name: name }, index, id));
    // The engine's answer hook also runs for intermediate keystrokes. The
    // native change event is the commit for an email input (blur or Enter).
    function commitEmail(event: Event) {
      const input = event.target as HTMLInputElement | null;
      const node = input?.closest?.("[data-lg-question]");
      const key = node?.getAttribute("data-question-key") || node?.getAttribute("data-lg-field");
      if (input && key) emailGiven(key, questionAt(key, index), input.value);
    }
    el.addEventListener("change", commitEmail);
    visits.set(index, { page: engine.current(), screenEnteredAt, leave() {
      window.removeEventListener("scroll", scroll);
      el.removeEventListener("change", commitEmail);
      stopParts?.();
    } });
    if ((performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined)?.type === "reload" && !(window as any).t28) {
      const key = Object.keys(sessionStorage).find(one => one.includes("purchase:")), saved = key && JSON.parse(sessionStorage.getItem(key) || "null");
      if (saved?.transactionId) { (window as any).t28 = 1; setTimeout(() => emit("purchase" as never, { transaction_id: saved.transactionId + "-again", amount: saved.amount, currency: saved.currency, plan_type: saved.planType } as never, index), 800); }
    }
    if (screenEnteredAt !== undefined) {
      emit("screen_seen", { screen_id: section.section_public_id, screen_name: section.headline, position: index + 1 }, index);
    }
  }

  function emailGiven(key: string, question: ReturnType<typeof questionAt>, value: unknown) {
    const email = String(value).trim();
    if (!question || secretKeys.has(key) || formatKindFor(question.part) !== "email" ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return;
    const sent = emailed.get(question.part) ?? new Set<string>();
    if (sent.has(email)) return;
    sent.add(email);
    emailed.set(question.part, sent);
    emit("email_given", { email }, question.index, question.part.question_id);
  }

  function commit(section?: number, only?: "email") {
    typed.forEach(([at, send], key) => {
      if (section === undefined ? visits.has(at) : at === section) {
        if (!only) typed.delete(key);
        send(only);
      }
    });
  }

  function beforeNext() {
    if (!typed.size) return;
    if (!reportsAnswers) return commit();
    // Walk controller.ts:1067,1106,1150,1168 reports the accepted answer with
    // the move. A later beforeNext hook can still refuse this submission.
    submittingPage = engine.current();
    queueMicrotask(() => { submittingPage = undefined; });
    commit(undefined, "email");
  }

  function screenLeave(index: number) {
    const visit = visits.get(index);
    if (!visit) return;
    const current = engine.current();
    const terminal = document.getElementById("lg-funnel-root")?.getAttribute("data-lg-auction") === "pending";
    // A named Continue can take the visitor to an earlier page. A terminal
    // submission hides the page with its index still current (engine.ts:2226).
    const movedOn = current > visit.page || (current !== visit.page && submittingPage === visit.page) || terminal;
    if (reportsAnswers ? movedOn : current > index) commit(index);
    visit.leave();
    visits.delete(index);
    if (visit.screenEnteredAt === undefined) return;
    emit("time_on_screen", { seconds: Math.round((Date.now() - visit.screenEnteredAt) / 1000) }, index);
    if (index === lastQuestion) {
      leftLastQuestion = engine.current() === index;
      // Navigation sets current() before hiding the old screen. At terminal
      // completion the auction hides the final page without moving that index.
      if (engine.current() > index || terminal) complete();
    }
  }

  function answer(key: string, value: unknown) {
    const question = questionAt(key, engine.current());
    const index = question?.index ?? engine.current();
    const secret = secretKeys.has(key);
    const send = (only?: "email") => {
      // A link-filled email was never changed by the visitor: it is given when the
      // visitor moves on, as a typed one is on change (never twice).
      emailGiven(key, question, value);
      if (only === "email") return;
      const first = firstAnswer && (secret || isAnswered(value));
      if (first) firstAnswer = false;
      // Keep the reporting screen of the submitted page after current() moves,
      // including a question in a sibling section of the same page.
      const page = visits.get(index)?.page;
      const screenId = reportsAnswers && page !== undefined && page !== engine.current()
        ? engine.config.sections[page]?.section_public_id : undefined;
      emit("answer", {
        question_key: key, answer: secret ? "" : value,
        answer_words: secret ? "" : answerWords(question?.part, value),
        position: index + 1, first_answer: first,
        ...(screenId && { screen_id: screenId }),
      }, index, question?.part.question_id);
    };
    // Grouped inputs can report their recorded field without a component key.
    if (!question?.part.choices?.length && (question || reportsAnswers)) typed.set(key, [index, send]);
    else send();
  }

  // Answers Skip took back, kept only for a Skip that is refused.
  const held: typeof typed = new Map();
  function takenBack(keys: string[], back: boolean) {
    const [from, to] = back ? [held, typed] : [typed, held];
    if (!back) held.clear();
    for (const key of keys) {
      const waiting = from.get(key);
      if (waiting) to.set(key, waiting);
      from.delete(key);
    }
  }

  function start() {
    // Connectors can emit page_view before the Flow pack's boot hook installs its getter.
    const ready = window[DYN_READY_GLOBAL];
    if (ready && !(SCREEN_REPORT_NAME in ready)) {
      const section = engine.config.sections[engine.current()]?.section_public_id;
      const name = flow?.screens?.find(screen => screen.section === section)?.report_name;
      if (name) ready[SCREEN_REPORT_NAME] = name;
    }
    emit("quote_started", {});
  }

  return {
    start, screenEnter, screenLeave, answer, takenBack, secretKeys, pickedQuestion, beforeNext,
  };
}
