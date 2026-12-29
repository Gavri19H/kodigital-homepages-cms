import type { LgDynEngineApi, LgDynRuntime } from "./hooks";

declare const window: Window & { __LG_DYN__: LgDynRuntime };

export function emailAnswer(engine: LgDynEngineApi): string | undefined {
  const answers = engine.answers();
  // The engine flattens grid children at boot. The operator picks the question
  // and its internal field, so never assume an answer is named "email".
  for (const section of engine.config.sections) {
    for (const part of section.components) {
      if (part.type !== "EmailInputQuestion") continue;
      const value = (part.internal_field && answers[part.internal_field]) ??
        (part.question_key && window.__LG_DYN__.vars("answer:" + part.question_key));
      if (typeof value === "string" && value.trim()) return value.trim();
    }
  }
}
