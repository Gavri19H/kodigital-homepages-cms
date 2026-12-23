import { describe, expect, it, onTestFinished } from "vitest";
import { LEADGEN_THEMES_KV_KEY } from "../src/public/leadgen/designs/theme-store";
import { lookSaveRequests, planLookSave } from "../src/public/leadgen/look/index";
import { MAP_ROWS } from "../src/public/leadgen/look/map/index";
import { saveLooks } from "../src/public/leadgen/look/save";
import { partReadBack } from "../src/public/leadgen/look/write-through";
import { leadgenPublicRouter } from "../src/public/leadgen/runtime-routes";
import { makePart } from "./helpers/dyn-look-check7-inputs";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { ADMIN, FUNNEL, SEC, routerFetch, seed } from "./helpers/dyn-look-s6-apply";
import { ctxCapture, makeKvStub } from "./helpers/leadgen-analytics-harness";
import { addSite, call, env } from "./helpers/x06-a2-sqlite";

const theme = {
  id: "sample", name: "Sample",
  roles: { brand_primary: "#357", accent: "#568", page_bg: "#fff", card: "#eee", text: "#222", success: "#070", error: "#900" },
  typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
  controls: { field_height: "medium", button_size: "m", corners: "rounded" },
};
const phoneInset = "@media (max-width: 480px){#lg-funnel-root .lg-frame-slot--bare{padding-inline:1rem}}";

// B2b · Imported themes can contain empty objects that the normal save would prune.
async function noneCard() {
  const db = seed();
  onTestFinished(() => db.close());
  await markNewerEngine(db, FUNNEL);
  const frame = {
    version: 1, template: "centered", section_slot: { card: "bare", max_width_px: 430 },
    background: { role: "surface_wash", style: "flat" },
  };
  const saved = await call(db, "PUT", "/api/admin/leadgen/funnels/" + FUNNEL + "/frame", { frame_config_json: frame });
  expect(saved.status).toBe(200);
  expect(saved.json.frame_config).toMatchObject(frame);
  expect(saved.json.frame_config).not.toHaveProperty("mobile.side_margin_px");
  return db;
}

async function visitor(source: "funnel" | "saved") {
  const db = await noneCard();
  addSite(db, "visitor", "Example", "finance");
  db.prepare("INSERT INTO domains (site_id, hostname, status) VALUES ('visitor', 'visitor.example', 'active')").run();
  db.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled) VALUES ('visitor', 61, 1)").run();

  // Use a cold page cache for both reads of the same funnel.
  return async (looks?: object) => {
    const { kv, store } = makeKvStub();
    const own = source === "saved" ? { theme_id: theme.id } : { looks };
    db.prepare("UPDATE leadgen_funnels SET theme_json = ? WHERE public_id = ?").run(JSON.stringify(own), FUNNEL);
    await markNewerEngine(db, FUNNEL);
    if (source === "saved") store.set(LEADGEN_THEMES_KV_KEY, JSON.stringify({ [theme.id]: { ...theme, looks } }));
    const { ctx, promises } = ctxCapture();
    const response = await leadgenPublicRouter.request("https://visitor.example/lg", { headers: { Cookie: "ko_sid=test" } },
      { ...env(db), CACHE: kv, EDGE_INNER: "1" }, ctx);
    await Promise.all(promises);
    expect(response.status).toBe(200);
    const page = Buffer.from(await response.arrayBuffer());
    expect(page.includes("lg-frame-slot--bare")).toBe(true);
    return page;
  };
}

for (const source of ["funnel", "saved"] as const) {
  it.each([{}, { headline: {} }])(`B2b · ${source} theme with looks %j leaves the None visitor page byte-identical`, async looks => {
    const read = await visitor(source);
    const absent = await read();
    const empty = await read(looks);
    expect.soft(empty.includes(phoneInset), "Empty looks must leave the phone inset unset").toBe(false);
    expect(empty.equals(absent), "Empty looks must preserve all visitor bytes").toBe(true);
  });

  it(`B2b · one real ${source} theme setting gives None its phone padding`, async () => {
    const read = await visitor(source);
    expect((await read()).includes(phoneInset)).toBe(false);
    expect((await read({ headline: { "text.weight": 600 } })).includes(phoneInset)).toBe(true);
  });

  it(`m-4 · custom styling alone on the ${source} theme gives None its phone padding`, async () => {
    const read = await visitor(source);
    expect((await read()).includes(phoneInset)).toBe(false);
    expect((await read({ custom_styling: ".lg-headline{letter-spacing:1px}" })).includes(phoneInset)).toBe(true);
  });
}

for (const [guard, place] of [["C4", "board"], ["C5", "Studio"]] as const) {
  it(`${guard} · ${place} preview adds None's phone padding only for nonempty looks`, async () => {
    const db = await noneCard();
    async function inset(looks?: object) {
      db.prepare("UPDATE leadgen_funnels SET theme_json = ? WHERE public_id = ?").run(JSON.stringify({ looks }), FUNNEL);
      await markNewerEngine(db, FUNNEL);
      const response = place === "board"
        ? await call(db, "POST", "/api/admin/leadgen/variants/61/preview", { mode: "frame" })
        : await call(db, "POST", "/api/admin/leadgen/sections/preview", {
          frame_context: { funnel_public_id: FUNNEL }, section_public_id: SEC.a, viewport: "mobile",
          match_live: true, studio_preview: true, content_json: { components: [makePart("part-headline", 1)] },
        });
      expect(response.status, JSON.stringify(response.json.problems)).toBe(200);
      const { html, css } = response.json.preview as { html: string; css: string };
      expect(html.includes("lg-frame-slot--bare")).toBe(true);
      return css.includes(phoneInset);
    }
    expect(await inset()).toBe(false);
    expect(await inset({ headline: { "text.weight": 600 } })).toBe(true);
    expect(await inset({}), "empty looks").toBe(false);
    expect(await inset({ headline: {} }), "empty role").toBe(false);
  });
}

// B1e · Small means 44px minimum and 11px on BOTH sides. Missing bottom padding
// leaves the chip unpicked. Mixing Small's minimum with Medium's top is custom.
function heightView(top: number) {
  const input = { "size.min_height": 44, "box.pad.top": top };
  const part = { ...makePart("part-free-text", 1), look: { input } };
  const view = partReadBack({ components: [part] }) as { components: [{ unmatched_presets?: string[] }] };
  return view.components[0];
}

const height = "part-free-text/style/box-height";
it("B1e · a subset of Small is compatible without selecting the height chip", () => {
  const view = heightView(11);
  expect(view).not.toHaveProperty("design_overrides.size.height");
  expect(view.unmatched_presets ?? []).not.toContain(height);
});

it("B1e · no single height option explains a Small minimum and Medium top padding", () => {
  expect(heightView(15).unmatched_presets).toContain(height);
});

// B6 · A valid list style for an absent footer block fails only after reading the
// frame. An out-of-range text size fails earlier, during key validation.
it.each([
  { key: "text.list_style", value: { items: { 2: "check" } }, reason: /list item is missing/i },
  { key: "text.size", value: 999, reason: /text size/i },
])("B6 · a batch saves both good footer settings and refuses only $key", async ({ key, value, reason }) => {
  const db = seed();
  onTestFinished(() => db.close());
  await markNewerEngine(db, FUNNEL);
  const changes = { "text.weight": 600, [key]: value, "text.colour": "#7A2E9B" };
  const result = await saveLooks([{ scope: "funnel", targetId: FUNNEL, role: "footer_row", changes }],
    { scope: "funnel", admin: ADMIN, fetch: routerFetch(db) });

  expect(result.refused).toMatchObject([{ role: "footer_row", key, reason: expect.stringMatching(reason) }]);
  expect(result.ok).toBe(true);
  const row = db.prepare("SELECT theme_json FROM leadgen_funnels WHERE public_id = ?").get(FUNNEL) as { theme_json: string };
  expect(JSON.parse(row.theme_json).looks.footer_row).toEqual({ "text.weight": 600, "text.colour": "#7A2E9B" });
});

describe("B7-5 · Part defaults / Buttons / Background (2213.1)", () => {
  function save(other: { padding_px?: number }) {
    const plan = planLookSave({
      scope: "funnel", targetId: "sample", rows: MAP_ROWS,
      current: { theme: { theme_id: "thm_x", button_defaults: { background_role: "accent", ...other } } },
      control: { id: "part-defaults/buttons/background", value: "accent" },
    });
    const requests = lookSaveRequests(plan);
    expect(requests.map(r => [r.method, r.url])).toEqual([["PUT", "/api/admin/leadgen/funnels/sample/theme"]]);
    return requests[0]!.body;
  }

  const looks = { button: { "box.fill.colour": "accent" } };
  it("sends button_defaults: null when the background was its last value", () => {
    expect(save({})).toStrictEqual({ theme_json: { theme_id: "thm_x", button_defaults: null, looks } });
  });

  it("keeps the group's remaining padding", () => {
    expect(save({ padding_px: 12 })).toStrictEqual({
      theme_json: { theme_id: "thm_x", button_defaults: { padding_px: 12 }, looks },
    });
  });
});
