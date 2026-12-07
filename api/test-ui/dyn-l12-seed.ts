import { randomUUID } from "node:crypto";
import type { APIRequestContext } from "@playwright/test";
import { activateQuoteOnSite } from "./leadgen-e-seed";
import { createSection, json, LG_API, type Created } from "./leadgen-rework-acceptance-helpers";
import { seedSharedFirstPage } from "./leadgen-shared-page-seed";
import { retryingRequest, seedActiveSite } from "./listicles-p6-seed";

export function flowPath(quotePublicId: string) {
  return `${LG_API}/dyn/l12/flow?quote_id=${encodeURIComponent(quotePublicId)}`;
}

export async function putFlow(request: APIRequestContext, quotePublicId: string, settings: object) {
  await json(await request.put(flowPath(quotePublicId), { data: settings }), "save quote flow settings");
}

function answerGroup(key: string, labels: string[]) {
  return {
    type: "ButtonAnswerGroup",
    question_id: `q_${key}`,
    question_key: key,
    internal_field: key,
    answer_type: "enum",
    required: true,
    choices: labels.map(label => ({
      label, value: label, analytics_id: `${key}_${label.toLowerCase().replaceAll(" ", "_")}`,
    })),
  };
}

export async function seedL12Quote(rawRequest: APIRequestContext, flow?: object) {
  const slug = "dyn-l12";
  const name = `${slug}-${randomUUID()}`;
  const host = `${name}.e2e.test`;
  const siteId = await seedActiveSite(rawRequest, host, name);
  const request = retryingRequest(rawRequest);

  const sectionA = await createSection(request, `${name} A`, [answerGroup("goal", ["Walk more", "Lose weight"])], {
    headline_text: "Your goal", continue_mode: "auto_advance",
  });
  const sectionB = await createSection(request, `${name} B`, [answerGroup("pace", ["Easy", "Hard"])], {
    headline_text: "Your pace", continue_mode: "auto_advance",
  });
  const sectionCName = `${name} C`;
  const sectionC = await createSection(request, sectionCName, [
    { type: "TextBlock", question_id: "paywall_text", props: { role: "body", text: "Paywall screen" } },
  ], { headline_text: "Your result" });

  const quote = await json<Created & {
    funnels: Array<{ public_id: string; variants: Array<{ public_id: string }> }>;
  }>(await request.post(`${LG_API}/quotes`, {
    data: { quote_name: name, activity: "quote_funnel", verticals: ["life"] },
  }), "create flow quote");
  const funnel = quote.funnels[0]!;
  const variantPublicId = funnel.variants[0]!.public_id;
  await json(await request.put(`${LG_API}/variants/${variantPublicId}`, {
    data: { sections: [{ section_id: sectionB.id, position: 0 }, { section_id: sectionC.id, position: 1 }] },
  }), "place pace and paywall on successive pages");
  await seedSharedFirstPage(request, quote.public_id, [sectionA.id]);
  // The centered frame supplies the visitor's Back button on the pace screen.
  await json(await request.put(`${LG_API}/funnels/${funnel.public_id}/frame`, {
    data: { frame_config_json: { version: 1, template: "centered" } },
  }), "set the quote frame");
  await activateQuoteOnSite(request, quote.public_id, siteId, slug);
  if (flow !== undefined) await putFlow(request, quote.public_id, flow);

  return {
    siteId, host, slug, quoteId: quote.id, quotePublicId: quote.public_id, funnelPublicId: funnel.public_id,
    variantPublicId, sectionA, sectionB, sectionC: { ...sectionC, name: sectionCName },
  };
}

export type L12Quote = Awaited<ReturnType<typeof seedL12Quote>>;
