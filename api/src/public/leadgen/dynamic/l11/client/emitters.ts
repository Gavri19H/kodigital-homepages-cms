import type { LgComponentConfig, LgSectionConfig } from "../../../runtime/state";
import { flattenGridChildren } from "../../../runtime/state";
import { isAnswered } from "../../../runtime/dependencies";
import { formatKindFor } from "../../../runtime/validation";
import type { LgDynEngineApi, LgDynRuntime } from "../../client/hooks";
import type { answerRefNames } from "../../l1/answer-key";
import { hiddenAnswerOptions } from "../../l2/shared/secret-rules";
import type { PublicConnectorsPlan } from "../shared/project";

type Emit = (moment: Parameters<LgDynRuntime["emit"]>[0], props: Record<string, unknown>, index?: number, partId?: string) => void;
type Part = LgComponentConfig & { dyn?: Record<string, unknown> };
declare const window: Window & { __LG_DYN__?: LgDynRuntime & { answerRefNames?: typeof answerRefNames } };

function answerWords(part: Part | undefined, value: unknown): string {
  const selected = Array.isArray(value) ? value : [value];
  const other = part?.props?.other as { choices?: LgComponentConfig["choices"] } | undefined;
  const choices = [...(part?.choices ?? []), ...(other?.choices ?? [])];
  return selected.map(item => choices.find(choice => String(choice.value) === String(item))?.label)
    .filter(label => label !== undefined).join(", ");
}

export function createEmitters(engine: LgDynEngineApi, plan: PublicConnectorsPlan, emit: Emit) {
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

  const namedParts = new Set(plan.m.part_seen?.flatMap(cell => cell.r?.parts ?? []));
  const visits = new Map<number, { entered: number; leave: () => void }>();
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

  function screenEnter(index: number, section: LgSectionConfig, el: HTMLElement) {
    if (visits.has(index)) return;
    if (leftLastQuestion && index > lastQuestion) complete();
    leftLastQuestion = false;
    const entered = Date.now();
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
    window.addEventListener("scroll", scroll, { passive: true });

    let observer: IntersectionObserver | undefined;
    const targets = new Map<Element, string>();
    if (namedParts.size && typeof IntersectionObserver !== "undefined") {
      observer = new IntersectionObserver(entries => {
        for (const entry of entries) {
          const name = targets.get(entry.target);
          if (!name || !entry.isIntersecting || entry.intersectionRatio < 0.3) continue;
          targets.delete(entry.target);
          observer?.unobserve(entry.target);
          emit("part_seen", { part_name: name }, index);
        }
      }, { threshold: 0.3 });
      // Question wrappers and their controls can carry the same id. Observe
      // the outermost match once, using the ids supplied to the part picker.
      const remaining = new Set(namedParts);
      el.querySelectorAll("[data-lg-dyn-id],[data-question-id],[data-question-key]").forEach(node => {
        const name = ["data-lg-dyn-id", "data-question-id", "data-question-key"]
          .map(attr => node.getAttribute(attr)).find(id => id && remaining.has(id));
        if (!name) return;
        remaining.delete(name);
        targets.set(node, name);
        observer!.observe(node);
      });
    }

    // The engine's answer hook also runs for intermediate keystrokes. The
    // native change event is the commit for an email input (blur or Enter).
    function commitEmail(event: Event) {
      const input = event.target as HTMLInputElement | null;
      const node = input?.closest?.("[data-lg-question]");
      const key = node?.getAttribute("data-question-key") || node?.getAttribute("data-lg-field");
      const question = key && questionAt(key, index);
      if (!input || !key || secretKeys.has(key) || !question || formatKindFor(question.part) !== "email") return;
      const email = input.value.trim();
      if (/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) emit("email_given", { email }, index, question.part.question_id);
    }
    el.addEventListener("change", commitEmail);
    visits.set(index, { entered, leave() {
      window.removeEventListener("scroll", scroll);
      el.removeEventListener("change", commitEmail);
      observer?.disconnect();
      targets.clear();
    } });
    emit("screen_seen", { screen_id: section.section_public_id, screen_name: section.headline, position: index + 1 }, index);
  }

  function screenLeave(index: number) {
    const visit = visits.get(index);
    if (!visit) return;
    visit.leave();
    visits.delete(index);
    emit("time_on_screen", { seconds: Math.round((Date.now() - visit.entered) / 1000) }, index);
    if (index === lastQuestion) {
      leftLastQuestion = engine.current() === index;
      // Navigation sets current() before hiding the old screen. At terminal
      // completion the auction hides the final page without moving that index.
      if (engine.current() > index || document.getElementById("lg-funnel-root")?.getAttribute("data-lg-auction") === "pending") complete();
    }
  }

  function answer(key: string, value: unknown) {
    const question = questionAt(key, engine.current());
    const index = question?.index ?? engine.current();
    const secret = secretKeys.has(key);
    const first = firstAnswer && (secret || isAnswered(value));
    if (first) firstAnswer = false;
    emit("answer", {
      question_key: key, answer: secret ? "" : value,
      answer_words: secret ? "" : answerWords(question?.part, value),
      position: index + 1, first_answer: first,
    }, index, question?.part.question_id);
  }

  return { start: () => emit("quote_started", {}), screenEnter, screenLeave, answer, secretKeys, pickedQuestion };
}
