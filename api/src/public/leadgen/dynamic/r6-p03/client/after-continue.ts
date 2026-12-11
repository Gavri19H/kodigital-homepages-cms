import type { LgDynEngineApi, LgDynHooks } from "../../client/hooks";
import { EVENT_DYN_VARS, GLOBAL_TEXT } from "../../shared/actions";
import type { InputPart, LiveLineUnder } from "../../l1/client/inputs";
import type { Spans } from "../../l1/client/fill";

declare const window: Window & { [GLOBAL_TEXT]?: { fill(text: string, spans: Spans): string } };

export function afterContinueHooks(): Partial<LgDynHooks> {
  let engine: LgDynEngineApi;
  let leaving: number | undefined;
  let remove: (() => void) | undefined;
  function collect(parts: InputPart[], picked: InputPart[]) {
    for (const part of parts) {
      const under = part.dyn?.live_line?.live_line_under;
      if (part.type === "NumberInputQuestion" && under?.shows_when === "after_continue" && part.internal_field &&
        engine.answers()[part.internal_field] != null && engine.answers()[part.internal_field] !== "") picked.push(part);
      if (part.children) collect(part.children as InputPart[], picked);
    }
  }
  return {
    boot(api) { engine = api; },
    beforeNext(index) { leaving = index; },
    back() { leaving = undefined; },
    screenLeave() { remove?.(); remove = undefined; },
    screenEnter(index, _section, host) {
      const source = leaving;
      leaving = undefined;
      if (source === undefined || source === index) return;
      const parts: InputPart[] = [];
      collect(engine.config.sections[source]?.components as InputPart[] ?? [], parts);
      if (!parts.length) return;
      const feedback = document.createElement("div");
      feedback.setAttribute("data-p03-after-continue", "");
      feedback.setAttribute("role", "status");
      const lines = parts.flatMap(part => {
        const under = part.dyn!.live_line!.live_line_under as LiveLineUnder;
        return [under.title, under.line].flatMap(text => text ? [{ text, spans: under.spans, node: feedback.appendChild(document.createElement("div")) }] : []);
      });
      function paint() {
        for (const { text, spans, node } of lines) node.textContent = window[GLOBAL_TEXT]?.fill(text, spans) ?? (text.includes("{{v:") ? "" : text);
      }
      paint();
      host.prepend(feedback);
      window.addEventListener(EVENT_DYN_VARS, paint);
      remove = () => { window.removeEventListener(EVENT_DYN_VARS, paint); feedback.remove(); };
    },
  };
}
