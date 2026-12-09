import { flattenComponents, type LeadgenSectionContent } from "../../../../../public/leadgen/components/content-schema";
import { COMPONENT_CATALOG } from "../../../../../public/leadgen/components/registry";
import type { EntrySpecPart } from "./shared";

export const part: EntrySpecPart = {
  entry: "part-popup",
  bindings: {},
  pendingReasons: {},
  typeMap: {},
};

export function popupQuestionOf(content: LeadgenSectionContent): { qid: string; type: string } | null {
  const question = flattenComponents(content.components).find(
    part => part && COMPONENT_CATALOG[part.type]?.category === "question",
  );
  return question ? { qid: question.question_id, type: question.type } : null;
}
