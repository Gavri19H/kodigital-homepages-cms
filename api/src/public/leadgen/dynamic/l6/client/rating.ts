import type { LgComponentConfig } from "../../../runtime/state";
import type { LgDynHooks, LgDynRuntime } from "../../client/hooks";
import { markRuleHost } from "../../shared/part-rule";

type RatingComponent = LgComponentConfig & { props?: { avatar?: { var?: string } } };

const hosts = new Map<HTMLElement, string>();

// The avatar shows the first letter of the picked variable's current value.
function fill(host: HTMLElement, ref: string, runtime: LgDynRuntime): void {
  const avatar = host.querySelector<HTMLElement>("[data-lg-rating-avatar]");
  if (!avatar) return;
  const value = runtime.vars(ref);
  const text = typeof value === "string" || typeof value === "number" ? String(value).trim() : "";
  const first = Array.from(text)[0];
  avatar.textContent = first === undefined ? "" : first.toLocaleUpperCase();
}

export function ratingHooks(runtime: LgDynRuntime): Partial<LgDynHooks> {
  const refill = () => hosts.forEach((ref, host) => fill(host, ref, runtime));
  return {
    renderComponent(comp: RatingComponent, host) {
      if (comp.type !== "Rating") return false;
      markRuleHost(comp, host);
      const ref = comp.props?.avatar?.var;
      if (typeof ref === "string") {
        hosts.set(host, ref);
        fill(host, ref, runtime);
      }
      return true;
    },
    answer: refill,
    screenEnter: refill,
  };
}
