import type { LeadgenComponentNode } from "../../src/public/leadgen/components/content-schema";
import { projectSectionComponents } from "../../src/public/leadgen/config-dto";
import {
  LOOK_SCOPE, mergeThemeLooks, partLookSheet, roleSelectors, themeLookSheet,
  type Looks,
} from "../../src/public/leadgen/look/index";
const BP = { desktopMin: "760px", mobileMax: "490px" };
export function sheets(saved: Looks, funnel: Looks, part: Looks) {
  const looks = { saved, funnel, breakpoints: BP };
  const nodes: LeadgenComponentNode[] = [{ type: "Stack", question_id: "group", children: [
    { type: "QuestionHeadline", question_id: "title", props: { text: "Heading" }, look: part },
  ] }];
  const sections = [{ components: projectSectionComponents(nodes) }];
  const visitor = (screens: typeof sections) => themeLookSheet(LOOK_SCOPE, looks, BP) +
    partLookSheet(LOOK_SCOPE, screens.flatMap(s => s.components), BP);
  return {
    page: visitor(sections),
    canvas: themeLookSheet(LOOK_SCOPE, { saved: mergeThemeLooks(saved, funnel) }, BP) + partLookSheet(LOOK_SCOPE, nodes, BP),
    // A framed preview adds draft parts to the visitor sheet. Play draws both levels from the draft inputs.
    preview: visitor([]) + partLookSheet(LOOK_SCOPE, nodes, looks.breakpoints),
    play: themeLookSheet(LOOK_SCOPE, looks, looks.breakpoints) + partLookSheet(LOOK_SCOPE, nodes, looks.breakpoints),
  };
}

