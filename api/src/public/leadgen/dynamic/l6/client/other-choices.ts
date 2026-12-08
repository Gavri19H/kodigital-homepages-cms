import { flattenGridChildren, type LgChoice, type LgPublicConfig } from "../../../runtime/state";

const cache = new WeakMap<LgPublicConfig, LgPublicConfig | undefined>();

// Both choice lists belong to the same answer. L1's word formatter reads
// component.choices, so give it the complete list in its own read-only view.
export function withOtherChoices(config?: LgPublicConfig): LgPublicConfig | undefined {
  if (!config?.sections) return;
  if (cache.has(config)) return cache.get(config);
  let found = false;
  const sections = config.sections.map(section => ({
    ...section,
    components: flattenGridChildren(section.components ?? []).map(component => {
      const other = component.props?.other as { enabled?: boolean; choices?: LgChoice[] } | undefined;
      if (other?.enabled !== true || !Array.isArray(other.choices)) return component;
      // A restored answer can retain its original type. The native Other
      // select sends its option value as a string on a new visit.
      const choices = other.choices.flatMap(choice => {
        if (!choice || typeof choice.label !== "string") return [];
        return typeof choice.value === "string" ? [choice] : [choice, { ...choice, value: String(choice.value) }];
      });
      if (!choices.length) return component;
      found = true;
      // Read the question's own list on each use: choice units swap it when the visitor answers.
      return { ...component, get choices() { return [...(component.choices ?? []), ...choices]; } };
    }),
  }));
  const result = found ? { ...config, sections } : undefined;
  cache.set(config, result);
  return result;
}
