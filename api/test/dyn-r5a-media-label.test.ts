// R5-A: two defects from the live hand build of the Walk funnel (B2-1 gaps).
// 1. Screen 07 "Stress symptoms": answer emoji saved under answer_media.items
//    were drawn only by the visitor pack, so the script-free Studio canvas and
//    preview pane showed none.
// 2. Screen 04 "Age group": Question label = Hide did not hide the caption on
//    picture tiles, because the tile <style> sits between the label and the grid.
// The two parts below are the stored shapes read back from the live sections.
import { describe, expect, it } from "vitest";
import admin from "../src/admin/router";
import type { Env } from "../src/env";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { choiceLookCss } from "../src/public/leadgen/dynamic/l2/shared/choice-look-css";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { parseHtml } from "./helpers/mini-dom";

const API = "/api/admin/leadgen";

// lgs_01M99F1BAJV6G0JVQTJ3KRFER3 "Walk 07 stress_symptoms" (live read-back 2026-12-10).
const stress = {
  internal_field: "stressSymptoms", answer_type: "array", type: "MultiChoiceCardGroup", question_id: "q_mxdxjicx_k7om",
  choices: [
    { label: "Stubborn belly fat", value: "belly_fat", analytics_id: "belly_fat" },
    { label: "Night cravings", value: "night_cravings", analytics_id: "night_cravings" },
    { label: "Chronic stress", value: "chronic_stress", analytics_id: "chronic_stress" },
    { label: "Constant fatigue", value: "fatigue", analytics_id: "fatigue" },
    { label: "Mood swings", value: "mood_swings", analytics_id: "mood_swings" },
  ],
  props: {
    label: "Stress symptoms", min: 1,
    dyn: {
      answer_media: {
        place: "left", size: "m",
        items: {
          belly_fat: { kind: "emoji", emoji: "🫃" }, night_cravings: { kind: "emoji", emoji: "🌙" },
          chronic_stress: { kind: "emoji", emoji: "😤" }, fatigue: { kind: "emoji", emoji: "😴" },
          mood_swings: { kind: "emoji", emoji: "🎢" },
        },
      },
      choice_look: { label: "hidden" },
    },
  },
  required: true, design_overrides: { columns: 1 },
};
const emoji: Record<string, string> = {
  belly_fat: "🫃", night_cravings: "🌙", chronic_stress: "😤", fatigue: "😴", mood_swings: "🎢",
};

// lgs_01M99E5Y84CB1G8T114X6MBKRE "Walk 04 age" (live read-back 2026-12-10).
const age = {
  internal_field: "ageGroup", required: true, answer_type: "enum", type: "ImageCardAnswerGrid", question_id: "q_mxdwzz9f_khjl",
  choices: ["30-39", "40-49", "50-59", "60+"].map((value, i) => ({
    label: value.replace("-", "–"), value, analytics_id: value,
    imageMediaId: `2026/12/07/age-${i}.png`, image_alt: `Age ${value}`,
  })),
  props: {
    label: "Age group",
    dyn: {
      after_answer: { then: "message_move", delay_ms: 1700, messages: { "30-39": { text: "Prime time to build habits." } } },
      choice_look: { label: "hidden", phone_cols: 2 },
      answer_media: { tile_size: "fill_row" },
    },
  },
  design_overrides: { columns: 2 },
};

function stubEnv(): Env {
  return {
    DB: {} as D1Database, CACHE: {} as KVNamespace, MEDIA: {} as R2Bucket, APP_ENV: "test",
    ADMIN_HOST: "cms.kodigital.app", ADMIN_BASE_URL: "https://cms.kodigital.app", ADMIN_BASE_PATH: "/admin",
    DEV_BYPASS_AUTH: "true", LEADGEN_CONFIG_SIGNING_KEY: "test-only-signing-key",
  } as unknown as Env;
}

async function preview(components: unknown[], runtime = false) {
  const res = await admin.request(`${API}/sections/preview`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({
      content_json: JSON.stringify({ components }), viewport: "mobile", headline: "", subheadline: "",
      ...(runtime ? { runtime: true } : { sim: { state: "default", answers: {} } }),
    }),
  }, stubEnv());
  expect(res.status, await res.clone().text()).toBe(200);
  return ((await res.json()) as { preview: { css: string; html: string; events_html?: string } }).preview;
}

function buttons(html: string) {
  return parseHtml(html).querySelector('[data-question-id="q_mxdxjicx_k7om"]')!.querySelectorAll("[data-lg-choice]");
}

describe("R5-A answer emoji on the script-free canvas", () => {
  it("draws each saved emoji first in its answer card on the Studio canvas", async () => {
    const shown = await preview([stress]);
    const cards = buttons(shown.html);
    expect(cards).toHaveLength(5);
    for (const card of cards) {
      const spans = card.querySelectorAll(".lg-l2-media");
      expect(spans).toHaveLength(1);
      expect(spans[0]!.getAttribute("data-l2-media")).toBe("emoji");
      expect(spans[0]!.textContent).toBe(emoji[card.getAttribute("data-lg-choice")!]);
      expect(card.childNodes[0]).toBe(spans[0]); // Place = Left
    }
    expect(shown.css).toContain("[data-l2-place]");
  });

  it("draws the emoji once in the Play document, which also runs the visitor pack", async () => {
    const shown = await preview([stress], true);
    for (const card of buttons(shown.events_html!)) expect(card.querySelectorAll(".lg-l2-media")).toHaveLength(1);
    // The pack skips an answer that already has its media (client/media.ts).
    expect(LG_DYN_PACKS["l2-media"]!.js).toContain('querySelector(".lg-l2-media")');
  });

  it("puts Place = Right media last and leaves the visitor page markup unchanged", async () => {
    const right = { ...stress, props: { ...stress.props, dyn: { ...stress.props.dyn, answer_media: { ...stress.props.dyn.answer_media, place: "right" } } } };
    for (const card of buttons((await preview([right])).html)) {
      expect(card.childNodes[card.childNodes.length - 1]!.getAttribute("class")).toBe("lg-l2-media");
    }
    // Outside an admin preview the visitor pack draws the media after boot.
    expect(renderComponent(stress as never, getFunnelDesign("default"))).not.toContain("lg-l2-media");
  });
});

describe("R5-A Question label = Hide on picture tiles", () => {
  it("hides the label that sits before the tile style and the grid", async () => {
    const html = renderComponent(age as never, getFunnelDesign("default"));
    // The stored shape renders label, tile <style>, then the marked grid.
    expect(html).toMatch(/^<span class="lg-label">Age group<\/span><style>[^<]*<\/style><div class="lg-card-grid"[^>]* data-l2-label="hidden"/);
    const rule = ".lg-label:has(+style+[data-l2-label=hidden]),.lg-label:has(+[data-l2-label=hidden],";
    expect(choiceLookCss()).toContain(rule);
    // Visitor page and Play: the l2-choice pack installs the same rule.
    expect(LG_DYN_PACKS["l2-choice"]!.js).toMatch(/\.lg-label:has\(\+style\+\$\{\w+\}\),\.lg-label:has\(/);
    // Studio canvas and preview pane carry the rule in their stylesheet.
    expect((await preview([age])).css).toContain(rule);
  });
});

// lgs_01M99F8KAQWAGR4ATZGTB7PNKW "Walk 11 target_zones" (live read-back 2026-12-10), two of five answers.
const zones = {
  internal_field: "targetZones", answer_type: "array", type: "MultiChoiceCardGroup", question_id: "q_mxdxoqnn_j0nb", required: true,
  choices: [{ label: "Legs", value: "legs", analytics_id: "legs" }, { label: "Face & neck", value: "face_neck", analytics_id: "face_neck" }],
  props: {
    label: "Target zones", min: 1,
    dyn: {
      answer_media: {
        place: "left", size: "m",
        items: {
          legs: { kind: "picture", media: "2026/12/08/9d094406-758e-4564-aeb3-99764e1e2f6a.png", alt: "Legs" },
          face_neck: { kind: "picture", media: "2026/12/08/1e6e2b50-aed3-473a-8cfa-dfed2a46053e.png", alt: "Face & neck" },
        },
      },
      choice_look: { label: "hidden" },
    },
  },
};

// lgs_01M99DSX480MJ2BWV9CBWSZZS2 "Walk 17 target_date" (live read-back 2026-12-10).
const targetDate = {
  internal_field: "targetDateChoice", required: true, answer_type: "enum", type: "ButtonAnswerGroup", question_id: "q_mxdwrxrf_38u2",
  choices: [
    { label: "Yes, I have a date in mind", value: "yes", analytics_id: "yes", subtitle: "An event, vacation, or personal milestone" },
    { label: "No specific date", value: "no", analytics_id: "no", subtitle: "I just want to start feeling better" },
  ],
  props: { label: "Target date choice", dyn: { choice_look: { label: "hidden", subtitles: true } } },
};

describe("R5-A multi-select pictures and answer subtitles on the script-free canvas", () => {
  it("draws each saved answer picture on the Studio canvas (Walk 11)", async () => {
    const grid = parseHtml((await preview([zones])).html).querySelector('[data-question-id="q_mxdxoqnn_j0nb"]')!;
    const pictures = grid.querySelectorAll('.lg-l2-media[data-l2-media="picture"] img');
    expect(pictures.map(img => img.getAttribute("src"))).toEqual([
      "/media/2026/12/08/9d094406-758e-4564-aeb3-99764e1e2f6a.png", "/media/2026/12/08/1e6e2b50-aed3-473a-8cfa-dfed2a46053e.png",
    ]);
    expect(pictures.map(img => img.getAttribute("alt"))).toEqual(["Legs", "Face & neck"]);
  });

  it("draws each stored subtitle under Simple answer buttons, once, on canvas and in Play (Walk 17)", async () => {
    for (const html of [(await preview([targetDate])).html, (await preview([targetDate], true)).events_html!]) {
      const group = parseHtml(html).querySelector('[data-question-id="q_mxdwrxrf_38u2"]')!;
      expect(group.hasAttribute("data-l2-subtitles")).toBe(true);
      const lines = group.querySelectorAll(".lg-l2-sub");
      expect(lines.map(line => line.textContent)).toEqual(["An event, vacation, or personal milestone", "I just want to start feeling better"]);
    }
    // The visitor page markup is unchanged; the l2-choice pack appends the line after boot.
    expect(renderComponent(targetDate as never, getFunnelDesign("default"))).not.toContain("lg-l2-sub");
    expect(LG_DYN_PACKS["l2-choice"]!.js).toContain("lg-l2-sub");
  });
});
