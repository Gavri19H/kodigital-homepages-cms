import type { Page } from "playwright";

// T229 moved questions to the CMS. Scope the answer to the named question.
export async function answerStudioQuestion(page: Page, name: string | RegExp, answer: "Use" | "Delete") {
  const question = page.getByRole("dialog", { name, exact: true });
  await question.getByRole("button", { name: answer, exact: true }).click();
}

// T305 names the rule in both the list and the editing window.
export async function confirmRuleDelete(page: Page, name: string) {
  await answerStudioQuestion(page, `Delete “${name}”?`, "Delete");
}
