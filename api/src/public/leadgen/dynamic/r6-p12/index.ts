import { canvasRoute } from "./canvas";
import { addTimerPopupRoute, timerPricesRoute } from "./timer-links";
import { extendDynOptionGroupTypes, registerDynAdminRoute, registerDynOptionGroup, type DynIssue } from "../registry";
import { isObject, timerEnd, timerFace } from "./settings";

export function register(): void {
  registerDynAdminRoute(canvasRoute);
  registerDynAdminRoute(timerPricesRoute);
  registerDynAdminRoute(addTimerPopupRoute);
  extendDynOptionGroupTypes("r6-p12", "pull_up", ["LoadingSteps"]);
  extendDynOptionGroupTypes("r6-p12", "steps", ["InPageProgress"]);
  extendDynOptionGroupTypes("r6-p12", "limit", ["InPageProgress"], value => {
    const fields = isObject(value) ? Object.keys(value) : [];
    return fields.filter(key => key !== "reveal" && key !== "gap_s").map(path => ({
      path, code: "invalid_progress_reveal", message: "Only the step reveal and its gap apply to in-page progress.",
    }));
  });
  for (const [key, read] of [["timer_face", timerFace], ["timer_end", timerEnd]] as const) {
    registerDynOptionGroup({
      lane: "r6-p12", key, forTypes: ["Timer"], packs: [],
      valuePacks(value) { return isObject(value) && Object.keys(value).length ? ["r6-p12"] : []; },
      validate(value) { const issues: DynIssue[] = []; read(value, issues); return issues; },
      project(value) { const result = read(value); return result && Object.keys(result).length ? result : undefined; },
    });
  }
}
