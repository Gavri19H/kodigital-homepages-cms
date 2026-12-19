import { projectHeaderArea, validateHeaderArea, type HeaderArea } from "./header-area/model";
import { registerDynQuoteArea } from "./registry";

export function register(): void {
  registerDynQuoteArea({
    lane: "header-area", area: "header", packs: [],
    validate: validateHeaderArea,
    project: projectHeaderArea,
    sections(projected: HeaderArea | undefined) {
      return projected ? [projected.section] : [];
    },
  });
}
