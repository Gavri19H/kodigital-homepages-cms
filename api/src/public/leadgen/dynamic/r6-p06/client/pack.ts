import type { LgComponentConfig } from "../../../runtime/state";
import type { LgDynRuntime, LgDynSection } from "../../client/hooks";
import type { PublicTitleAppearance } from "../title-types";

declare const window: Window & { __LG_DYN__: LgDynRuntime };
type Title = LgComponentConfig & { dyn?: { title_appearance?: PublicTitleAppearance } };

/** Map server-created strong elements back to the authored words, even after an answer or a count-up has replaced their text. */
function boldOccurrences(text: string, settings: PublicTitleAppearance): string[] {
  const bold = new Set(settings.words);
  const phrases = [...bold, ...(settings.struck ?? [])].filter(Boolean).sort((a, b) => b.length - a.length);
  const matches = [];
  for (let offset = 0; offset < text.length;) {
    const word = phrases.find(phrase => text.startsWith(phrase, offset));
    if (word && bold.has(word)) matches.push(word);
    offset += word?.length || 1;
  }
  return matches;
}

const sections = new WeakMap<HTMLElement, LgDynSection>();
window.__LG_DYN__.register("r6-p06", {
  decorateSection(current, root) { sections.set(root, current); },
  decorateComponent(part: Title, root) {
    const settings = part.dyn?.title_appearance;
    if (!settings?.word_styles?.length) return;
    const styles = new Map(settings.word_styles.map(item => [item.words, item.how]));
    const host = root.closest<HTMLElement>("[data-lg-section]");
    const section = host ? sections.get(host) : undefined;
    const text = typeof part.props.text === "string" ? part.props.text
      : part.type === "QuestionHeadline" ? section?.headline : section?.subheadline;
    const labels = boldOccurrences(text ?? "", settings);
    root.querySelectorAll<HTMLElement>("strong.lg-text-hl").forEach((element, index) => {
      const how = styles.get(labels[index] ?? element.textContent ?? "");
      if (!how) return;
      element.style.color = "inherit";
      if (how === "underlined") {
        element.style.fontWeight = "inherit";
        element.style.textDecoration = "underline";
      }
    });
  },
});
