// B5, reader's must-fix on ad7bdb66 (24 December): an edit the save would refuse must not take the drawing down. The canvas draws the
// draft as the editor sent it. By request, no browser.
import { afterAll, beforeAll, expect, it } from "vitest";
import type { SqliteDb } from "./helpers/x06-a2-sqlite";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { FUNNEL, SEC, seed } from "./helpers/dyn-look-s6-apply";
import { call } from "./helpers/x06-a2-sqlite";

const URL_A = "/api/admin/leadgen/sections/" + SEC.a;
let db: SqliteDb;
beforeAll(async () => { db = seed(); await markNewerEngine(db, FUNNEL); });
afterAll(() => { db?.close(); });

const chart = (colour: string, name = "First bar") => ({ type: "Visual", question_id: "q_bars", props: { kind: "bars", fill: { mode: "value", seconds: 1, show: "none", curve: "slows_end" },
  bars: { direction: "up", shares: false, items: [{ label: name, value: { num: 50 }, colour }, { label: "Second bar", value: { num: 30 }, colour: "own_00aa00" }], look: "segments",
    segments: { count: 9, gap_px: 12, corner_px: 10 }, value_position: "inside_bar", icon: "plain", tick: true },
  dyn: { chart: { bar_colour: "per_bar" } } } });
const next = { type: "ContinueButton", question_id: "q_next", props: { label: "Next" } };
const draw = (content: unknown) => call(db, "POST", "/api/admin/leadgen/sections/preview", {
  content_json: JSON.stringify(content), viewport: "mobile", picture_editor: true, section_public_id: SEC.a, look_read_back: true });

it("a bar's colour typed halfway: the chart is still drawn, with the rest of the draft", async () => {
  const saved = await call(db, "PATCH", URL_A, { content_json: { components: [chart("own_cc0000"), next] } });
  expect(saved.status, JSON.stringify(saved.json).slice(0, 600)).toBe(200);
  const got = (await call(db, "GET", URL_A + "?look_view=1")).json as any;
  const draft = typeof got.content_json === "string" ? JSON.parse(got.content_json) : got.content_json;
  const part = draft.components[0];
  expect(part.look?.chart_drawing, "the colours are stored as a look, or this case says nothing").toBeTruthy();
  expect(part.props.bars.items[0].colour, "the panel is given the colour").toBe("own_cc0000");
  expect((await draw(draft)).status).toBe(200);

  part.props.bars.items[0].colour = "own_cc";
  draft.components[1].props.label = "New name";
  const reply = await draw(draft);
  expect(reply.status, JSON.stringify(reply.json).slice(0, 300)).toBe(200);
  const { html } = (reply.json as any).preview;
  expect(html, "the chart's own box; its bars are drawn by the page's script").toContain('data-lg-dyn-id="q_bars"');
  expect(html).toContain("New name");
});
