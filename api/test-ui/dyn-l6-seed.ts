import { randomUUID } from "node:crypto";
import type { APIRequestContext } from "@playwright/test";
import { activateQuoteOnSite, type StudioNode } from "./leadgen-e-seed";
import { createSection, json, LG_API, type Created } from "./leadgen-rework-acceptance-helpers";
import { seedSharedFirstPage } from "./leadgen-shared-page-seed";
import { retryingRequest, seedActiveSite } from "./listicles-p6-seed";

export interface Screen {
  name: string;
  parts?: StudioNode[];
  display_mode?: "screen" | "popup";
  continueLabel?: string;
}

export interface SeededQuote {
  slug: string;
  host: string;
  quoteId: string;
  funnelId: string;
  variantId: string;
  screens: (Screen & Created)[];
}

// The first section owns the shared page. Each subsequent section owns one
// variant page, so the authored order is also the visitor's screen order.
export async function seedQuote(
  rawRequest: APIRequestContext, specs: Screen[], options: { auction?: true } = {},
): Promise<SeededQuote> {
  if (specs.length < 2) throw new Error("A quote needs a shared first screen and a variant screen.");
  const slug = `l6-${randomUUID()}`;
  const host = `${slug}.e2e.test`;
  const siteId = await seedActiveSite(rawRequest, host, slug);
  const request = retryingRequest(rawRequest);
  const screens: SeededQuote["screens"] = [];
  for (const spec of specs) {
    const row = await createSection(request, `${slug} ${spec.name}`, [
      ...(spec.parts ?? []),
      { type: "ContinueButton", question_id: "next", props: { label: spec.continueLabel ?? "Continue" } },
    ], {
      headline_text: spec.name, continue_mode: "button",
      ...(spec.display_mode && { display_mode: spec.display_mode }),
    });
    screens.push({ ...spec, id: row.id, public_id: row.public_id });
  }

  const quote = await json<{
    id: number;
    public_id: string;
    funnels: Array<{ public_id: string; variants: Array<{ public_id: string }> }>;
  }>(await request.post(`${LG_API}/quotes`, {
    data: { quote_name: slug, activity: "quote_funnel", verticals: ["life"] },
  }), "create visual quote");
  const funnel = quote.funnels[0]!;
  const variantId = funnel.variants[0]!.public_id;
  // The submit case runs a real static auction with no provider placements.
  const auction = options.auction && await json<{ id: number }>(await request.post(`${LG_API}/auctions`, {
    data: { auction_name: slug, quote_id: quote.id, auction_type: "static", status: "active" },
  }), "create the local submit auction");
  await json(await request.put(`${LG_API}/variants/${variantId}`, {
    data: {
      sections: screens.slice(1).map((s, position) => ({ section_id: s.id, position })),
      ...(auction && { auction_id: auction.id }),
    },
  }), "place variant screens");
  await seedSharedFirstPage(request, quote.public_id, [screens[0]!.id]);
  await activateQuoteOnSite(request, quote.public_id, siteId, slug);
  return { slug, host, quoteId: quote.public_id, funnelId: funnel.public_id, variantId, screens };
}

export const currentWeight = { key: "weight_now", field: "current_kg", label: "Current weight", value: 80 };
export const goalWeight = { key: "weight_goal", field: "target_kg", label: "Goal weight", value: 65 };

export function weightScreen(weight: typeof currentWeight): Screen {
  return { name: weight.label, parts: [{
    type: "NumberInputQuestion", question_id: `q_${weight.key}`, question_key: weight.key,
    internal_field: weight.field, answer_type: "number", required: true, props: { label: weight.label },
  }] };
}

export const activityQuestion = {
  type: "ButtonAnswerGroup", question_id: "q_routine", question_key: "routine", internal_field: "daily_activity",
  answer_type: "enum", required: true, props: { label: "Choose an activity" },
  choices: [
    { label: "Walk", value: "walk", analytics_id: "pick_walk" },
    { label: "Stretch", value: "stretch", analytics_id: "pick_stretch" },
  ],
};

export const lineProps = {
  kind: "line", start: { num: 94 }, end: { num: 72 },
  line: { shape: "ease_out", points: 4, labels: "ends", area: false, gradient: false },
} as const;

export function visual(id: string, props: { kind: string } & Record<string, unknown>, overrides?: { featureColor: string }): StudioNode {
  return {
    type: "Visual", question_id: id,
    props: { fill: { mode: "value", seconds: 0.3, show: "none" }, ...props },
    ...(overrides && { design_overrides: overrides }),
  };
}

const roles = {
  brand_primary: "#284c70", accent: "#bc4a18", page_bg: "#f5f6f8", card: "#ffffff",
  text: "#18283a", success: "#168053", error: "#b93447",
};

export async function seedTheme(request: APIRequestContext, line: string) {
  const name = `L6 ${randomUUID()}`;
  const { item } = await json<{ item: { id: string } }>(await request.post(`${LG_API}/themes`, {
    data: {
      name, roles,
      typography: { headline_font: "Newsreader", body_font: "Inter", base_px: 16 },
      controls: { field_height: "medium", button_size: "m", corners: "rounded" },
    },
  }), "create visual theme");
  const visuals = {
    line, fill: "primary-wash", good: "success", mid: "accent", bad: "error",
    labels: "#263345", track: "#ced8e1", highlight: "#9236b1",
  };
  await json(await request.patch(`${LG_API}/themes/${item.id}`, {
    data: { dyn: { visuals } },
  }), "save the Visuals theme group");
  return { id: item.id, roles, visuals };
}

// A funnel without a frame keeps the legacy shell over the base design (no
// theme roles). Themed funnels use a frame, so assigning a theme adds one.
export async function useTheme(request: APIRequestContext, quote: SeededQuote, themeId: string) {
  await json(await request.put(`${LG_API}/funnels/${quote.funnelId}/frame`, {
    data: { frame_config_json: { version: 1, template: "centered" } },
  }), "give the themed funnel a frame");
  await json(await request.put(`${LG_API}/variants/${quote.variantId}`, {
    data: { frame_overrides_json: { theme_id: themeId } },
  }), "assign the variant theme");
}

export async function setProgress(
  request: APIRequestContext, quote: SeededQuote, style: "dyn_counter" | "dyn_sections",
  sections: { segments: { label: string; screens: string[] }[]; hide_on: string[]; hide_unmapped: boolean },
) {
  await json(await request.put(`${LG_API}/funnels/${quote.funnelId}/frame`, {
    data: { frame_config_json: { version: 1, template: "centered", progress: { style } } },
  }), "save the frame progress style");
  await json(await request.put(`${LG_API}/dyn/l6/progress?quote=${quote.quoteId}`, {
    data: { sections, counter: { hide_on: [] } },
  }), "save the quote's screen mapping");
}
