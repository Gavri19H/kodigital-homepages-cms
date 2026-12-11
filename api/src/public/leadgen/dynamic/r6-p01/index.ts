import { registerDynOptionGroup } from "../registry";
import { answerStyleGroup } from "./answer-style";
import { recipeGroup } from "./recipe";

// Dynamic lane "r6-p01" (full-editor slice P01): the matching-set recipe and the answer looks of Choice and Picture answers.
export function register(): void {
  registerDynOptionGroup(recipeGroup);
  registerDynOptionGroup(answerStyleGroup);
}
