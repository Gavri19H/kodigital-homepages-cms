import { editSection, type Obj } from "./t39-stage";
import { go_on, openStage, type Stage } from "./t41-stage";

export const choices = [
  { part: "Title", label: "Large", value: "large", px: 32 },
  { part: "Title", label: "Medium", value: "medium", px: 24 },
  { part: "Title", label: "Extra large", value: "extra_large", px: 40 },
  { part: "Button", label: "Outline", value: "outline" },
  { part: "Button", label: "Filled", value: "fill" },
  { part: "Button", label: "Soft", value: "soft" },
  { part: "Button", label: "Text link", value: "text_link" },
] as const;
export type Choice = typeof choices[number];
export const control = (c: Choice) => c.part === "Title" ? "part-headline/style/size" : "part-button/style/look";
export const focus = [choices[0], choices[3]];

// Two different screens so the destination keeps its own headline and button words.
export async function screen(s: Stage, c: Choice, slug: string) {
  const entry = control(c).split("/")[0]!, q = c.part === "Title" ? "heading" : "next";
  const title: Obj = { type: "QuestionHeadline", question_id: "heading", bind: "section_headline" };
  const next = go_on("next", "Continue " + slug);
  const made = await s.quote(slug, [{ headline: "Title " + slug, parts: [title, next] },
    { headline: "Finish", parts: [go_on("finish")] }]);
  s.link("one", made.id, slug);
  const id = made.sections[0]!;
  return { entry, q, id, edit: editSection(id, made.id), slug, funnel: made.funnel, variant: made.variant };
}
export const stage = () => openStage({ seedOffers: false, usVisitor: true, runtimeAssets: true, ordinaryBrowser: true });
