import { randomUUID } from "node:crypto";
import type { APIRequestContext } from "@playwright/test";
import { activateQuoteOnSite } from "./leadgen-e-seed";
import { createSection, json, LG_API, type Created } from "./leadgen-rework-acceptance-helpers";
import { seedSharedFirstPage } from "./leadgen-shared-page-seed";
import { retryingRequest, seedActiveSite } from "./listicles-p6-seed";

export interface SeededDynQuote {
  siteId: string;
  host: string;
  slug: string;
  quotePublicId: string;
  funnelPublicId: string;
  variantPublicId: string;
  sectionA: Created;
  sectionB: Created;
}

async function seedQuote(
  rawRequest: APIRequestContext,
  slug: "dyn-f-slice" | "dyn-f-plain",
): Promise<SeededDynQuote> {
  // Each local tenant can serve the same stable slug on successive runs.
  const name = `${slug}-${randomUUID()}`;
  const host = `${name}.e2e.test`;
  const siteId = await seedActiveSite(rawRequest, host, name);
  const request = retryingRequest(rawRequest);

  const sectionA = await createSection(request, `${name} A`, [
    {
      type: "ButtonAnswerGroup",
      question_id: "pick_question",
      question_key: "dyn_pick",
      internal_field: "picked_choice",
      answer_type: "enum",
      required: true,
      choices: [
        { label: "Alpha", value: "Alpha", analytics_id: "pick_alpha" },
        { label: "Beta", value: "Beta", analytics_id: "pick_beta" },
      ],
    },
  ], { headline_text: "Pick an answer", continue_mode: "auto_advance" });

  const textProps = slug === "dyn-f-slice"
    ? { text: "You picked {{v:s1}}", dyn: { vars: { spans: { s1: { var: "answer:dyn_pick" } } } } }
    : { text: "Thanks" };
  const sectionB = await createSection(request, `${name} B`, [
    { type: "TextBlock", question_id: "result_text", props: { role: "body", ...textProps } },
    { type: "ContinueButton", question_id: "result_continue", props: { label: "Continue" } },
  ], { headline_text: "Your answer" });

  // Creating the quote also creates its default funnel and active variant.
  const quote = await json<{
    public_id: string;
    funnels: Array<{ public_id: string; variants: Array<{ public_id: string }> }>;
  }>(
    await request.post(`${LG_API}/quotes`, {
      data: { quote_name: name, activity: "quote_funnel", verticals: ["life"] },
    }),
    `create quote ${name}`,
  );
  const funnel = quote.funnels[0]!;
  const variantPublicId = funnel.variants[0]!.public_id;
  await json(
    await request.put(`${LG_API}/variants/${variantPublicId}`, {
      data: { sections: [{ section_id: sectionB.id, position: 0 }] },
    }),
    `place section B on variant ${variantPublicId}`,
  );
  await seedSharedFirstPage(request, quote.public_id, [sectionA.id]);
  await activateQuoteOnSite(request, quote.public_id, siteId, slug);

  return {
    siteId, host, slug, quotePublicId: quote.public_id, funnelPublicId: funnel.public_id,
    variantPublicId, sectionA, sectionB,
  };
}

export function seedDynSliceQuote(request: APIRequestContext): Promise<SeededDynQuote> {
  return seedQuote(request, "dyn-f-slice");
}

export function seedPlainQuote(request: APIRequestContext): Promise<SeededDynQuote> {
  return seedQuote(request, "dyn-f-plain");
}
