import { randomUUID } from "node:crypto";
import type { APIRequestContext, Page } from "@playwright/test";
import { activateQuoteOnSite } from "./leadgen-e-seed";
import { createSection, json, LG_API, type Created } from "./leadgen-rework-acceptance-helpers";
import { openStudioEdit } from "./leadgen-rework-acceptance-helpers-b";
import { seedSharedFirstPage } from "./leadgen-shared-page-seed";
import { retryingRequest, seedActiveSite } from "./listicles-p6-seed";

type Request = APIRequestContext;
type Motion = {
  enter: "theme" | "fade" | "slide" | "pop" | "none";
  start: "show" | "delay" | "after_prev" | "scroll";
  delay_s?: number;
  loop?: "pulse" | "shine" | "float";
};
export type PartSetting = { id: string; motion: Motion };

const palette = {
  brand_primary: "#315D69", accent: "#B75C32", page_bg: "#FFFFFF", card: "#FFFFFF",
  text: "#172B36", success: "#35744A", error: "#A23B42",
};

async function localSite(raw: Request, row: string) {
  const name = `dyn-l5-${row}-${randomUUID()}`;
  const host = `${name}.e2e.test`;
  const siteId = await seedActiveSite(raw, host, name);
  return { request: retryingRequest(raw), name, host, siteId };
}
type Site = Awaited<ReturnType<typeof localSite>>;

async function theme(site: Site, label: string, dyn?: Record<string, unknown>, brand = palette.brand_primary) {
  const { item } = await json<{ item: { id: string; roles: typeof palette } }>(
    await site.request.post(`${LG_API}/themes`, { data: {
      name: `${site.name} ${label}`, roles: { ...palette, brand_primary: brand },
      typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
      controls: { field_height: "medium", button_size: "m", corners: "rounded" }, ...(dyn && { dyn }),
    } }), "create L5 theme",
  );
  return item;
}

function section(site: Site, title: string, parts: unknown[]) {
  return createSection(site.request, `${site.name} ${title}`, parts, {
    headline_text: title, continue_mode: "button",
  });
}

function text(id: string, copy: string, dyn?: Record<string, unknown>) {
  return { type: "TextBlock", question_id: id, props: { role: "body", text: copy, ...(dyn && { dyn }) } };
}

function button(id: string, label: string, motion?: Motion) {
  return { type: "ContinueButton", question_id: id, props: { label, ...(motion && { dyn: { motion } }) } };
}

function entrance(site: Site) {
  return section(site, "Your walking plan", [button("open_plan", "See my plan")]);
}

// Explicit pages keep each screen change observable. The same section can be placed
// on two isolated quotes when a case compares themes.
async function quote(site: Site, tag: string, first: Created, pages: Created[], themeId?: string) {
  const slug = `${site.name}-${tag}`;
  const result = await json<{ public_id: string; funnels: { public_id: string; variants: { public_id: string }[] }[] }>(
    await site.request.post(`${LG_API}/quotes`, {
      data: { quote_name: slug, activity: "quote_funnel", verticals: ["life"] },
    }), "create L5 quote",
  );
  const funnel = result.funnels[0]!;
  await json(await site.request.put(`${LG_API}/variants/${funnel.variants[0]!.public_id}`, {
    data: { pages: pages.map((page, index) => ({
      name: `Screen ${index + 2}`, slots: [{ kind: "fixed", section_id: page.public_id }],
    })) },
  }), "place L5 screens");
  await seedSharedFirstPage(site.request, result.public_id, [first.id]);
  if (themeId) {
    await json(await site.request.put(`${LG_API}/funnels/${funnel.public_id}/theme`, {
      data: { theme_json: { theme_id: themeId } },
    }), "assign L5 theme");
  }
  await activateQuoteOnSite(site.request, result.public_id, site.siteId, slug);
  return { host: site.host, slug, quoteId: result.public_id, first: first.public_id };
}
export type VisitorQuote = Awaited<ReturnType<typeof quote>>;

// A follow-theme entry needs an authored option: the projection omits a
// motion group consisting entirely of defaults.
const followTheme: Motion = { enter: "theme", start: "delay", delay_s: 0.2 };

export async function seedThemeMotion(request: Request) {
  const site = await localSite(request, "th01");
  const first = await entrance(site);
  const part = "walk_intro";
  const screen = await section(site, "Start walking", [text(part, "Your first walk is ready.", { motion: followTheme })]);
  const calm = await theme(site, "Calm", { motion: { speed: "calm" } });
  const edited = await theme(site, "Motion settings", { motion: { speed: "normal", reduce: false } });
  return {
    screen, part, themeId: edited.id,
    calm: await quote(site, "calm", first, [screen], calm.id),
    edited: await quote(site, "quick", first, [screen], edited.id),
  };
}

function choiceGroup(type: "ButtonAnswerGroup" | "ImageCardAnswerGrid", image?: string) {
  return {
    type, question_id: "walk_choice", question_key: "walking_place", internal_field: "walking_place",
    required: true, answer_type: "enum", props: { dyn: { motion: followTheme } },
    choices: ["Park", "Beach"].map(label => ({
      label, value: label.toLowerCase(), analytics_id: `walk_${label.toLowerCase()}`,
      ...(image && { imageMediaId: image, image_alt: `${label} walking route` }),
    })),
  };
}

export async function seedSelectedAnswer(request: Request) {
  const site = await localSite(request, "th05");
  const options = choiceGroup("ButtonAnswerGroup");
  const screen = await section(site, "Where will you walk?", [options, button("confirm_walk", "Confirm")]);
  const first = await entrance(site);
  const preset = await theme(site, "Answer styles");
  return { screen, options, themeId: preset.id, visitor: await quote(site, "answers", first, [screen], preset.id) };
}

export async function seedCardLook(request: Request) {
  const site = await localSite(request, "th07");
  // A rectangular trail image makes the 1:1 crop measurable. All card and
  // label styling comes from the visitor renderer.
  const trail = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAGAAAAA8BAMAAABr+qKHAAAAMFBMVEWZyt/84a1wnaZEfHc0alTTtH1PglsAAAAAAAAA" +
    "AAAAAAAAAAAAAAAAAAAAAAAAAABFZAK1AAAByUlEQVR42u2VT2rjMBjFf5IMTQtlLLIfPD5Bqa8wZ5nbBnKC4AsMFl11Fom6" +
    "kGRLshxrFoUuakjAyXvve98/Cb6fT3jEPkRjzfImayRj1X1C6z+1BJEZlzUB4hDyf6v0BQlqD/DvAGBKEboiwc5fOUFuuD" +
    "NJgIUgO/qtELY0fD1wG+urJGtLpmZDAD9MbYQu4d1rkcxSj/7p+k1LkfBsSnagpzVeAfyKquYZTmPFUC9y9tEWkmqz7g8v" +
    "KC+mH8XhfTHVAwgtHh/iug1AAx2iBRCtCSF6d1qAODImeBRS64P372LoqQeEdj8+hRjq1YGGZG5mA2LZ4r+jS7fUnSCLjg" +
    "6WYxfhafJjbkrlAY7tefGRWFJXYELfm6VmSN9P9+HrCRsygWVqfBLiz1rkFOF/jmEmNpJ2DTrl+CVuUzQ6cD0Dvd/ZWT4" +
    "l3OJ81HB948IK7wlh+6PFsG/iObcDIH4Xq2INGrieU/kCIYzqxEZDCpt+uYygYd62204E58wa0CFtllOxXFZuEzBFG30Jn" +
    "DJBtCSXc8RpqvGe0xSv/g182ZLbHlN9x2XbtkvweFtLCPqmkrDnJyfMeFtHqNBPCBHe1BAivK2JUOUH+AAMz1sWjChPbgAA" +
    "AABJRU5ErkJggg==", "base64",
  );
  const media = await json<{ item: { storage_key: string } }>(await site.request.post("/api/admin/media/upload", {
    multipart: { file: { name: `${site.name}.png`, mimeType: "image/png", buffer: trail } },
  }), "upload the walking route image");
  const grid = choiceGroup("ImageCardAnswerGrid", media.item.storage_key);
  const screen = await section(site, "Choose a route", [grid, button("confirm_route", "Confirm")]);
  const first = await entrance(site);
  const baseline = await theme(site, "No card look");
  const edited = await theme(site, "Walk tiles");
  return {
    screen, grid, themeId: edited.id,
    baseline: await quote(site, "original", first, [screen], baseline.id),
    edited: await quote(site, "tiles", first, [screen], edited.id),
  };
}

// Real authored copy puts the result below both viewports, including before
// its entry animation. No test-side style or spacer changes the timeline.
const itinerary = Array.from({ length: 42 }, (_, index) =>
  `Day ${index + 1}. Start with an easy lap of the park. Follow the lakeside path, then finish at your own pace.`,
).join(" ");

const schedule = [
  { id: "walk_welcome", motion: { enter: "fade", start: "show" } },
  { id: "walk_button", motion: { enter: "pop", start: "delay", delay_s: 1, loop: "pulse" } },
  { id: "walk_guide", motion: { enter: "slide", start: "after_prev" } },
  { id: "walk_result", motion: { enter: "fade", start: "scroll" } },
] as const satisfies readonly PartSetting[];

async function motionScreen(request: Request, row: string, configured: boolean) {
  const site = await localSite(request, row);
  const [welcome, cta, guide, result] = schedule;
  const copy = (part: PartSetting, value: string) => text(part.id, value, configured ? { motion: part.motion } : undefined);
  const screen = await section(site, "Six weeks of walking", [
    copy(welcome, "Your walking plan is ready."),
    button(cta.id, "Start my walk", configured ? cta.motion : undefined),
    copy(guide, itinerary),
    copy(result, "You reached your weekly goal."),
  ]);
  const visitor = await quote(site, "schedule", await entrance(site), [screen]);
  return { screen, visitor, schedule };
}

export function seedMotionOptions(request: Request) {
  return motionScreen(request, "mo01", false);
}

export function seedScreenTimeline(request: Request) {
  return motionScreen(request, "mo02", true);
}

export async function seedWalkInventory(request: Request, admin: Page) {
  const site = await localSite(request, "dr09");
  const first = await entrance(site);
  // Registered Studio groups are present in the server-rendered inspector even
  // when the selected part doesn't use them. An installed but broken effect must fail.
  await openStudioEdit(admin, first.public_id);
  const countUp = await admin.locator('[data-dyn-group="count_up"]').count() > 0;
  const reveal = await admin.locator('[data-dyn-group="limit"]').count() > 0;

  const stages = ["Set a daily goal", "Choose your route", "Schedule your walk"];
  const stagedIds = stages.map((_, index) => `walk_step_${index + 1}`);
  const info = await section(site, "Three steps to get started", [
    ...stages.map((copy, i) => text(stagedIds[i]!, copy, { motion: { enter: "fade", start: "after_prev" } })),
    button("to_reward", "See my reward"),
  ]);
  const rewardCopy = "7,500 steps";
  const rewardPart = { id: "walk_reward", motion: { enter: "pop", start: "delay", delay_s: 1 } } as const;
  const pulse = { id: "keep_walking", motion: { enter: "theme", start: "show", loop: "pulse" } } as const;
  const reward = await section(site, "Your reward", [
    text(rewardPart.id, rewardCopy, countUp ? { count_up: { from: 0, seconds: 0.6 } } : undefined),
    button(pulse.id, "See results", pulse.motion),
  ]);
  const resultPart = { id: "weekly_result", motion: { enter: "fade", start: "scroll" } } as const;
  const results = await section(site, "Walking results", [
    text("route_log", itinerary), text(resultPart.id, "You completed your walking plan.", { motion: resultPart.motion }),
    button("to_addon", "See the extra walks"),
  ]);
  const shine = { id: "walk_addon", motion: { enter: "theme", start: "show", loop: "shine" } } as const;
  const extras = ["A morning walk", "An evening walk", "A weekend trail"];
  const addons = await section(site, "Add a walk", [
    { type: "Stack", question_id: "extra_walks",
      props: reveal ? { dyn: { limit: { reveal: "one_by_one", gap_s: 0.4 } } } : {},
      children: extras.map((copy, index) => text(`extra_${index}`, copy)) },
    button("finish_walk", "Continue"), button(shine.id, "Add a walk", shine.motion),
  ]);
  return {
    visitor: await quote(site, "walk", first, [info, reward, results, addons]),
    info, stagedIds, reward, rewardPart, rewardCopy, pulse, results, resultPart, addons, shine, extras, countUp, reveal,
  };
}

export async function seedThemeOwnership(request: Request) {
  const site = await localSite(request, "dr01");
  const first = await entrance(site);
  const options = choiceGroup("ButtonAnswerGroup");
  const screen = await section(site, "Choose the same walk", [options]);
  const coast = await theme(site, "Coast");
  const forest = await theme(site, "Forest", {}, "#765331");
  return { screen, options, themes: [
    { preset: coast, speed: "Quick", visitor: await quote(site, "coast", first, [screen], coast.id) },
    { preset: forest, speed: "Calm", visitor: await quote(site, "forest", first, [screen], forest.id) },
  ] as const };
}
