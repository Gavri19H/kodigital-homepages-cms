import { Context } from "hono";
import { expect, it, onTestFinished } from "vitest";
import { previewSectionHandler } from "../src/admin/leadgen/sections-handlers";
import { studioCanvasFrameSrcdoc } from "../src/admin/leadgen/ui-section-studio";
import type { Env } from "../src/env";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { motionThemeCss } from "../src/public/leadgen/dynamic/l5/theme-motion";
import { FUNNEL, SEC, seed } from "./helpers/dyn-look-s6-apply";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { env } from "./helpers/x06-a2-sqlite";

it("shows a Fade up Multi-select immediately only in the scriptless canvas", async () => {
  const content = { components: [{
    type: "MultiChoiceCardGroup" as const, question_id: "options", internal_field: "options",
    choices: [
      { label: "One", value: "one", analytics_id: "one" },
      { label: "Two", value: "two", analytics_id: "two" },
    ],
    props: { dyn: { motion: { enter: "fade_up" } } },
  }] };
  const rule = '[data-lg-motion="pending"]{opacity:1!important}';
  const pending = /<[^>]+ data-lg-motion="pending"/;
  const canvas = studioCanvasFrameSrcdoc(content, getFunnelDesign());
  expect(canvas).toMatch(pending);
  expect(studioCanvasFrameSrcdoc(content, getFunnelDesign(), undefined, undefined, true)).not.toContain(rule);
  expect(motionThemeCss({})).not.toContain(rule);

  const db = seed();
  onTestFinished(() => db.close());
  const request = new Request("https://example.test/sections/preview", {
    method: "POST",
    body: JSON.stringify({
      content_json: content, section_public_id: SEC.a, theme_from: { funnel_public_id: FUNNEL },
      runtime: true, studio_play: true, play_screen: true,
    }),
  });
  const response = await previewSectionHandler(new Context<{ Bindings: Env }>(request, {
    env: { ...env(db), CACHE: makeKvStub().kv },
  }));
  expect(response.status).toBe(200);
  const { preview } = await response.json() as { preview: { events_html: string } };
  expect(preview.events_html).toMatch(pending);
  expect(preview.events_html).not.toContain(rule);
  expect(canvas).toContain(rule);
});
