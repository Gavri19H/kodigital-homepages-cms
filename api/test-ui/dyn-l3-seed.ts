import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, type APIRequestContext } from "@playwright/test";
import { activateQuoteOnSite, fetchSectionDetail, type StudioNode } from "./leadgen-e-seed";
import { createSection, json, LG_API, type Created } from "./leadgen-rework-acceptance-helpers";
import { seedSharedFirstPage } from "./leadgen-shared-page-seed";
import { retryingRequest, seedActiveSite } from "./listicles-p6-seed";

function text(id: string, copy: string): StudioNode {
  return { type: "TextBlock", question_id: id, props: { role: "body", text: copy } };
}

function picture(id: string, key: string): StudioNode {
  return { type: "ImageBlock", question_id: id, props: { source: "media", logoMediaId: key, alt: id } };
}

function container(id: string, children: StudioNode[], type = "Stack"): StudioNode {
  return { type, question_id: id, children };
}

function question(key: string, choices: string[]): StudioNode {
  return {
    type: "ButtonAnswerGroup", question_id: `q_${key}`, question_key: key, internal_field: key,
    required: true, answer_type: "enum",
    choices: choices.map((label, index) => ({ label, value: label, analytics_id: `${key}_${index}` })),
  };
}

function screen(request: APIRequestContext, title: string, parts: StudioNode[] = []): Promise<Created> {
  return createSection(retryingRequest(request), `L3 ${title} ${randomUUID()}`, [
    ...parts, { type: "ContinueButton", question_id: "next", props: { label: "Continue" } },
  ], { headline_text: title, continue_mode: "button" });
}

// A fixed slot on its own page makes each section a distinct visitor screen.
async function publish(raw: APIRequestContext, tag: string, first: Created, later: Created[] = [], themeId?: string) {
  const slug = `dyn-l3-${tag}-${randomUUID()}`;
  const host = `${slug}.e2e.test`;
  const siteId = await seedActiveSite(raw, host, slug);
  const request = retryingRequest(raw);
  const quote = await json<{
    public_id: string;
    funnels: { public_id: string; variants: { public_id: string }[] }[];
  }>(await request.post(`${LG_API}/quotes`, {
    data: { quote_name: slug, activity: "quote_funnel", verticals: ["life"] },
  }), `create ${slug}`);
  const funnel = quote.funnels[0]!;
  const pages = later.length ? later : [await screen(raw, "Finished")];
  await json(await request.put(`${LG_API}/variants/${funnel.variants[0]!.public_id}`, {
    data: { pages: pages.map(section => ({ slots: [{ kind: "fixed", section_id: section.id }] })) },
  }), `place pages on ${slug}`);
  await seedSharedFirstPage(request, quote.public_id, [first.id]);
  if (themeId) {
    await json(await request.put(`${LG_API}/funnels/${funnel.public_id}/theme`, {
      data: { theme_json: { theme_id: themeId } },
    }), `assign theme to ${slug}`);
  }
  await activateQuoteOnSite(request, quote.public_id, siteId, slug);
  return { host, slug };
}

async function upload(request: APIRequestContext, name: string, mimeType: string, buffer: Buffer) {
  const result = await retryingRequest(request).post("/api/admin/media/upload", {
    multipart: { file: { name, mimeType, buffer } },
  });
  const label = mimeType === "video/webm" ? "FF-6 media library video upload" : "media library upload";
  const body = await json<{ item: { storage_key: string }; url: string }>(result, `${label} (${name})`);
  expect(body.item.storage_key, `${label} returned a storage key`).toBeTruthy();
  expect(body.url).toBe(`/media/${body.item.storage_key}`);
  return body.item.storage_key;
}

async function uploadPicture(request: APIRequestContext, file: string) {
  const bytes = await readFile(new URL(`../../docs/leadgen/source-of-truth/images/${file}`, import.meta.url));
  return upload(request, `l3-${randomUUID()}-${file}`, "image/png", bytes);
}

export async function seedCountUp(request: APIRequestContext) {
  const from = 150;
  const to = 300;
  const copy = `${from}–${to} fewer calories`;
  const first = await screen(request, "See the calorie estimate");
  const result = await screen(request, "Your estimate", [text("estimate", copy)]);
  return { quote: await publish(request, "count", first, [result]), first, result, copy, from, to, seconds: 2 };
}

export async function seedImageMedia(request: APIRequestContext) {
  // GIF89a, two 16×16 frames with distinct colours and a looping extension.
  const gif = Buffer.from(
    "R0lGODlhEAAQAIEAAB1XhAAAAAAAAAAAACH/C05FVFNDQVBFMi4wAwEAAAAh+QQADwAAACwAAAAAEAAQAAAIHQABCBxIsKDBgwgTKlzIsKHDhxAjSpxIsaLFgQEBACH5BAEPAAEALAAAAAAQABAAgeakUQAAAAAAAAAAAAgdAAEIHEiwoMGDCBMqXMiwocOHECNKnEixosWBAQEAOw==",
    "base64",
  );
  const moving = await upload(request, `l3-${randomUUID()}.gif`, "image/gif", gif);
  const bytes = await readFile(new URL("../../docs/leadgen/r2/evidence/p4/pack/drag-single.webm", import.meta.url));
  const video = await upload(request, `l3-${randomUUID()}.webm`, "video/webm", bytes);
  const poster = await uploadPicture(request, "Image19.png");
  const result = await screen(request, "Ways to move", [picture("moving", poster), picture("movie", poster)]);
  return { quote: await publish(request, "media", result), result, moving, video, poster };
}

export async function seedCompare(request: APIRequestContext) {
  const field = "comparison_pace";
  const answer = "Steady";
  const first = await screen(request, "Choose your starting pace", [question(field, [answer, "Brisk"])]);
  const left = await uploadPicture(request, "Image19.png");
  const right = await uploadPicture(request, "Image20.png");
  const result = await screen(request, "Your comparison", [picture("comparison", left)]);
  const quote = await publish(request, "compare", first, [result]);

  // Compare requires a real right picture. Add ONLY the variable fixture after
  // Studio creates the option, so the API cannot supply a missing UI selection.
  const token = "{{v:s1}}";
  async function addLabelSpan() {
    const api = retryingRequest(request);
    const detail = await fetchSectionDetail(api, result.public_id);
    const image = detail.content_json.components.find(node => node.question_id === "comparison")!;
    const dyn = image.props?.dyn as { compare?: Record<string, unknown> } | undefined;
    expect(dyn?.compare?.right, "right picture saved by Studio").toBe(right);
    Object.assign(dyn!.compare!, { left_label: token, spans: { s1: { var: `answer:${field}` } } });
    await json(await api.patch(`${LG_API}/sections/${result.public_id}`, {
      data: { content_json: detail.content_json },
    }), "seed comparison answer span");
  }
  return {
    quote, first, result, left, right, answer, token, addLabelSpan, start: 40,
    leftPrefix: "Your pace is ", rightLabel: "Goal pace", leftCaption: "Today", rightCaption: "After training",
  };
}

function cards(id: string, labels: string[], type = "Stack") {
  return container(id, labels.map((label, i) => text(`${id}_${i}`, label)), type);
}

export async function seedSlides(request: APIRequestContext) {
  const list = ["Pack your shoes", "Fill your bottle", "Pick a route"];
  const stages = ["Find your pace", "Build endurance", "Reach your distance"];
  const labels = ["Start", "Practice", "Finish"];
  const dots = ["Canal path", "Hill path", "Lakeside path"];
  const arrows = ["Light stretch", "Long stride", "Cool down"];
  const swipe = ["The trailhead", "The clearing", "The summit"];
  const auto = ["Morning walk", "Evening walk"];
  const first = await screen(request, "Before you start", [cards("packing", list)]);
  const tabsScreen = await screen(request, "Your stages", [cards("stages", stages)]);
  const manual = await screen(request, "Explore the route", [
    cards("routes", dots), cards("exercises", arrows), cards("trail", swipe),
  ]);
  const timed = await screen(request, "Walk stories", [cards("stories", auto)]);
  return {
    quote: await publish(request, "slides", first, [tabsScreen, manual, timed]),
    first, tabsScreen, manual, timed, list, stages, labels, dots, arrows, swipe, auto, autoplaySeconds: 1,
  };
}

export async function seedCollapsible(request: APIRequestContext) {
  const entries = [
    ["What should I bring?", "Bring water and comfortable shoes."],
    ["Can I change routes?", "Choose a different route whenever you like."],
    ["When can I begin?", "Start on a day that suits you."],
  ] as const;
  const result = await screen(request, "Frequently asked questions", [
    container("faq", entries.map(([title, body], i) => cards(`faq_${i}`, [title, body])), "CardPanel"),
  ]);
  return { quote: await publish(request, "folds", result), result, entries };
}

export async function seedLimitReveal(request: APIRequestContext) {
  const field = "route_kind";
  const answer = "Trail";
  const other = "City";
  const items = [
    { route: other, label: "Street crossing" }, { route: answer, label: "Trail map" },
    { route: other, label: "Transit stop" }, { route: other, label: "Market square" },
    { route: answer, label: "Water stop" }, { route: other, label: "Bike lane" },
    { route: answer, label: "Trail marker" },
  ].map((item, index) => ({ ...item, id: `route_item_${index}` }));
  const result = await screen(request, "Pick your route", [
    question(field, [answer, other]),
    container("tips", items.map(({ id, route, label }) => ({
      ...text(id, label), conditional: { when: field, op: "eq", value: route },
    }))),
  ]);
  return { quote: await publish(request, "limits", result), result, answer, items, max: 2, gapSeconds: 0.4 };
}

export async function seedStick(request: APIRequestContext) {
  const header = "Walking journal";
  const notes = Array.from({ length: 30 }, (_, i) => [
    text(`day_${i}`, `Walk ${i + 1}. Follow the marked route, stop at the viewpoint, and log how the walk felt.`),
    { type: "Spacer", question_id: `gap_${i}`, props: { size: "xl" } },
  ]).flat();
  const result = await screen(request, "Your walking journal", [
    cards("journal_header", [header]), ...notes, text("last_note", "End of your walking journal"),
  ]);
  return { quote: await publish(request, "stick", result), result, header, scrollPx: 600 };
}

export async function seedPrefetch(request: APIRequestContext) {
  const field = "walk_time";
  const answer = "Morning";
  const first = await screen(request, "When do you walk?", [question(field, [answer, "Evening"])]);
  const ridge = await uploadPicture(request, "Image19.png");
  const lake = await uploadPicture(request, "Image20.png");
  const forest = await uploadPicture(request, "Image31.png");
  const intro = "Walk time";
  const second = await screen(request, "Along the ridge", [
    { type: "TextBlock", question_id: "time", props: {
      role: "body", text: `${intro}: {{v:s1}}`, dyn: { vars: { spans: { s1: { var: `answer:${field}` } } } },
    } },
    picture("ridge", forest), picture("lake", lake),
  ]);
  const third = await screen(request, "Into the forest", [picture("forest", forest)]);
  return {
    quote: await publish(request, "prefetch", first, [second, third]), first, second, third,
    ridge, secondKeys: [ridge, lake], thirdKeys: [forest], answer, filled: `${intro}: ${answer}`,
  };
}

async function motionTheme(request: APIRequestContext, speed: "quick" | "calm", brand: string) {
  const { item } = await json<{ item: { id: string } }>(await retryingRequest(request).post(`${LG_API}/themes`, {
    data: {
      name: `L3 ${speed} ${randomUUID()}`,
      roles: {
        brand_primary: brand, accent: brand, page_bg: "#f5f7fa", card: "#ffffff",
        text: "#233448", success: "#19704a", error: "#ae3040",
      },
      typography: { headline_font: "Newsreader", body_font: "Inter", base_px: 16 },
      controls: { field_height: "medium", button_size: "m", corners: "rounded" },
      dyn: { motion: { speed } },
    },
  }), `create ${speed} motion theme`);
  return { id: item.id, speed, brand };
}

export async function seedThemeLooks(request: APIRequestContext) {
  const first = await screen(request, "See your walking plan");
  const labels = ["Today", "Tomorrow"];
  const reveal = ["Put on your shoes", "Step outside"];
  const wash = "wash";
  const result = await screen(request, "Your walking plan", [
    cards("plan", ["Today's walk", "Tomorrow's walk"], "CardPanel"),
    cards("preparation", reveal),
    { ...cards("wash_sample", ["Wash sample"], "CardPanel"), props: { background: wash } },
    cards("default_sample", ["Standard card"], "CardPanel"),
  ]);
  const themes = [
    await motionTheme(request, "calm", "#814567"),
    await motionTheme(request, "quick", "#236c79"),
  ];
  const visits = [];
  for (const theme of themes) {
    const quote = await publish(request, theme.speed, first, [result], theme.id);
    visits.push({ theme, quote });
  }
  return { visits, first, result, wash, labels, reveal, gapSeconds: 0.4 };
}
