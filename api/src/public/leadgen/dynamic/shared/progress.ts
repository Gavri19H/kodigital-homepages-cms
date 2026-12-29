import type { LgComponentConfig, LgSectionConfig } from "../../runtime/state";

export type ProgressFlow = {
  v: 1;
  remember?: { days: number };
  links?: ReadonlyArray<{ id: string; section: string; who: "returning" | "anyone" }>;
};

export function stripSecretAnswers(config: { sections: Pick<LgSectionConfig, "components">[] }, snapshot: { answers: Record<string, unknown> }): void {
  const visit = ({ internal_field, dyn, children }: LgComponentConfig & { dyn?: Record<string, unknown> }): void => {
    if (internal_field && dyn && ("hidden_typing" in dyn || dyn.secret === true)) {
      delete snapshot.answers[internal_field];
    }
    children?.forEach(visit);
  };
  for (const section of config.sections) section.components.forEach(visit);
}
