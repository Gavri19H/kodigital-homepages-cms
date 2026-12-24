import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { studioCanvasFrameSrcdoc } from "../src/admin/leadgen/ui-section-studio";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import type { LookCssContext } from "../src/public/leadgen/look/css";
import { leadgenPublicRouter } from "../src/public/leadgen/runtime-routes";
import { FUNNEL, SEC, seed } from "./helpers/dyn-look-s6-apply";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { addSite, call, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

// Row 115 = RQ-P04-32: a look writer knows where it draws (page, canvas, play, preview) and whether the theme respects a
// phone that asks for less movement. The real writer runs; the test only listens to what it is given.
const given = vi.hoisted(() => [] as LookCssContext[]);
vi.mock("../src/public/leadgen/look/css-v2/motion", async original => {
  const real = await original<typeof import("../src/public/leadgen/look/css-v2/motion")>();
  return { ...real, write: (c: LookCssContext, phase: string) => { given.push(c); return real.write(c, phase); } };
});

const site = "place";
const part = { type: "QuestionHeadline", question_id: "title", props: { text: "Title" }, look: { headline: { "motion.in.type": "fade" } } };
const content = { components: [part] };
let db: SqliteDb;

beforeEach(() => {
  db = seed();
  addSite(db, site, "Example", "home");
  db.prepare("INSERT INTO domains (site_id, hostname, status) VALUES (?, ?, 'active')").run(site, site + ".example");
  db.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled) VALUES (?, 61, 1)").run(site);
  db.prepare("UPDATE leadgen_sections SET content_json = ?").run(JSON.stringify(content));
});
afterEach(() => db.close());

/** What the writers of one drawing were told. The part tag probe has no design and draws nothing. */
async function told(draw: () => unknown) {
  given.length = 0;
  await draw();
  const drawn = given.filter(c => c.design);
  // The theme's look and the part's own look both reach the writer.
  expect(new Set(drawn.map(c => c.role))).toEqual(new Set(["headline", "button"]));
  return [...new Set(drawn.map(c => `${c.place} ${c.reduce ? "respects" : "always moves"}`))];
}
async function post(path: string, body: object) {
  const reply = await call(db, "POST", "/api/admin/leadgen" + path, body);
  expect(reply.status, JSON.stringify(reply.json).slice(0, 300)).toBe(200);
}
const section = (more: object) => post("/sections/preview",
  { section_public_id: SEC.a, content_json: content, viewport: "mobile", ...more });
const theme_from = { funnel_public_id: FUNNEL };
const variant = () => (db.prepare("SELECT public_id FROM leadgen_funnel_variants").get() as { public_id: string }).public_id;

const places: [string, string, () => unknown][] = [
  ["the visitor page", "page", async () => {
    const reply = await leadgenPublicRouter.request(`https://${site}.example/lg`, { headers: { Cookie: "ko_sid=test" } },
      { ...env(db), CACHE: makeKvStub().kv, EDGE_INNER: "1" });
    expect(reply.status).toBe(200);
  }],
  ["the canvas in its frame", "canvas", () => section({ picture_editor: true, picture_quote: 61, frame_context: theme_from })],
  ["the canvas without a frame", "canvas", () => section({ picture_editor: true, picture_quote: 0, theme_from })],
  ["Play", "play", () => section({ runtime: true, studio_play: true, play_screen: true, theme_from })],
  ["Play's frame", "play", () => post(`/variants/${variant()}/preview`, { mode: "frame", play_header: true })],
  ["the Preview pane in its frame", "preview", () => section({ picture_editor: true, frame_context: theme_from, match_live: true })],
  ["the funnel's preview", "preview", () => post(`/variants/${variant()}/preview`, { mode: "frame" })],
];
for (const [name, place, draw] of places) {
  it.each([[undefined, "respects"], [true, "respects"], [false, "always moves"]])(
    `${name}, Reduce motion stored as %s`, async (reduce, answer) => {
      db.prepare("UPDATE leadgen_funnels SET theme_json = ?").run(JSON.stringify({
        engine: "dyn", looks: { button: { "motion.in.type": "pop" } }, ...(reduce !== undefined && { dyn: { motion: { reduce } } }),
      }));
      expect(await told(draw)).toEqual([`${place} ${answer}`]);
    });
}

it("the canvas's first paint", async () => {
  const paint = (motion?: object) => told(() => studioCanvasFrameSrcdoc(content as never, getFunnelDesign(), undefined,
    { looks: { button: { "motion.in.type": "pop" } }, engine: { framePacks: 0, marker: true, themeDyn: motion && { motion } } }));
  expect(await paint()).toEqual(["canvas respects"]);
  expect(await paint({ reduce: false })).toEqual(["canvas always moves"]);
});
