import { expect, it, onTestFinished, vi } from "vitest";
import admin from "../src/admin/router";
import { leadgenPublicRouter } from "../src/public/leadgen/runtime-routes";
import { getThemeRecord } from "../src/public/leadgen/designs/theme-store";
import { snapshotToSql } from "../scripts/dyn-guard/seed-sql";
import { PROD_CONFIG_DIR } from "./helpers/prod-config-fixture";
import { createDb, env } from "./helpers/x06-a2-sqlite";
import { ctxCapture, makeKvStub } from "./helpers/leadgen-analytics-harness";
import { parseHtml } from "./helpers/mini-dom";
import themes from "./fixtures/prod-config-fixture/kv/lg-funnel-themes.json";

it("R7 K5 · saves the walk-fit header and reads it through Studio, Play and the visitor route", async () => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  vi.stubGlobal("fetch", () => { throw new Error("No external requests"); });
  const db = createDb();
  onTestFinished(() => { db.close(); vi.unstubAllGlobals(); });
  (db.exec as (sql: string) => void)(snapshotToSql(PROD_CONFIG_DIR));
  const environment = env(db);
  const { kv, store } = makeKvStub();
  environment.CACHE = Object.assign(kv, {
    async getWithMetadata(key: string) { return { value: store.get(key) ?? null, metadata: null }; },
  });
  const { site_id, hostname, funnel_public_id, variant_public_id } = db.prepare(`
    SELECT sq.site_id, d.hostname, f.public_id AS funnel_public_id, v.public_id AS variant_public_id
    FROM leadgen_site_quotes sq JOIN domains d ON sq.site_id = d.site_id
    JOIN leadgen_funnels f ON f.quote_id = sq.quote_id JOIN leadgen_funnel_variants v ON v.funnel_id = f.id
    WHERE sq.quote_id = 17 AND sq.slug = 'walkfit' AND d.status = 'active' AND v.status = 'active'
  `).get() as Record<string, string>;
  async function request(method: string, path: string, data?: unknown) {
    const { ctx, promises } = ctxCapture();
    Object.assign(ctx, { exports: { PublicPage: { purgeTags: async () => ({ success: true }) } } });
    const response = await admin.request("/api/admin/leadgen" + path, {
      method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(data),
    }, environment, ctx);
    await Promise.all(promises);
    const text = await response.text();
    expect(response.status, path + (response.ok ? "" : text.slice(0, 400))).toBe(200);
    return JSON.parse(text);
  }
  const framePath = "/funnels/" + funnel_public_id + "/frame";
  const progressPath = "/dyn/l6/progress?quote=17";
  const flowPath = "/dyn/l12/flow?quote_id=17";
  const frame = (await request("GET", framePath)).frame_config;
  const flow = (await request("GET", flowPath)).settings;
  const originalFrame = structuredClone(frame);
  const originalFlow = structuredClone(flow);
  const [first, second] = flow.screens;
  Object.assign(first, { logo_align: "left", back_button: "hide" });
  Object.assign(second, { logo_align: "center", counter_number: 5 });
  const counter = { place: "header", side: "right", format: "number", total: 52, start_offset: 2, hide_on: [first.section] };
  // The configuration fixture excludes site_settings. Select a sample Media key in the frame.
  Object.assign(frame.header, { logo_source: "manual", logo_media_id: "header-test.png", logo_size: "s",
    brand_name: "", brand_name_mode: "none", row_height_px: 48 });
  Object.assign(frame.back, { style: "arrow_only", position: "in_header", label: "" });
  frame.progress.position = "under_header";
  await request("PUT", framePath, { frame_config_json: frame });
  await request("PUT", progressPath, { counter });
  await request("PUT", flowPath, flow);
  expect((await request("GET", framePath)).frame_config).toEqual(frame);
  expect((await request("GET", progressPath)).settings).toMatchObject({ counter });
  expect((await request("GET", flowPath)).settings).toEqual(flow);

  function check(html: string, alignment: string, step: number) {
    const doc = parseHtml(html);
    expect(doc.querySelector(".lg-frame-header")?.getAttribute("data-lg-logo-align")).toBe(alignment);
    expect(doc.querySelector(".lg-frame-brand-name")).toBeNull();
    expect(doc.querySelector(".lg-frame-header .lg-logo-img")).not.toBeNull();
    expect(doc.querySelector("[data-lg-back] svg")).not.toBeNull();
    expect(doc.querySelector("[data-lg-back]")?.getAttribute("aria-label")).toBe("Back");
    expect(doc.querySelector("[data-lg-back]")?.textContent).not.toContain("Back");
    expect(doc.querySelector(".lg-frame-header-counter")?.getAttribute("aria-valuetext")).toBe("Step " + step + " of 52");
    expect(html.includes("min-height:48px")).toBe(true);
  }

  const context = { site_id, funnel_public_id, variant_public_id };
  for (const screen of [first, second]) {
    const { content_json, headline_text } = db.prepare("SELECT content_json, headline_text FROM leadgen_sections WHERE public_id = ?")
      .get(screen.section) as { content_json: string; headline_text: string };
    for (const viewport of ["mobile", "desktop"]) {
      const { preview } = await request("POST", "/sections/preview", {
        viewport, match_live: true, section_public_id: screen.section, frame_context: context,
        headline: headline_text, content_json: JSON.parse(content_json),
      });
      check(preview.html, screen.logo_align, screen === first ? 3 : 5);
      expect(preview.html.includes("#lg-funnel-root .lg-frame-back{display:none}")).toBe(screen === first);
      if (screen === second) expect(preview.html.includes("width:" + (5 / 52 * 100) + "%")).toBe(true);
    }
  }
  const play = await request("POST", "/variants/" + variant_public_id + "/preview", { site_id, mode: "frame", play_header: true });
  expect(play.play_header.progress.counter).toEqual(counter);
  expect(play.play_header.flow.screens[1]).toMatchObject({ logo_align: "center", counter_number: 5 });
  check(play.preview.html, "left", 3);
  const visitor = await leadgenPublicRouter.request("https://" + hostname + "/lg/walkfit", {}, environment);
  expect(visitor.status).toBe(200);
  check(await visitor.text(), "left", 3);

  // X2: only a theme Track and Thin bar, with no other custom header settings to enable Play.
  const theme = structuredClone(themes);
  const fit = theme["thm_new-theme-3"];
  Object.assign(fit.dyn, { visuals: { track: "#e5e8e9" } });
  originalFrame.progress.style = "bar";
  await request("PUT", framePath, { frame_config_json: originalFrame });
  await request("PUT", progressPath, {});
  await request("PUT", flowPath, originalFlow);
  store.set("lg-funnel-themes", JSON.stringify(theme));
  expect(await getThemeRecord(kv, fit.id)).toMatchObject({ dyn: { visuals: { track: "#e5e8e9" } } });
  expect(JSON.parse((db.prepare("SELECT theme_json FROM leadgen_funnels WHERE quote_id = 17").get() as { theme_json: string }).theme_json))
    .toMatchObject({ theme_id: fit.id });
  const track = ".lg-frame-progress--bar .lg-progress-track{background-color:#e5e8e9}";
  const bar = await request("POST", "/variants/" + variant_public_id + "/preview", { site_id, mode: "frame", play_header: true });
  expect(parseHtml(bar.preview.html).querySelector(".lg-frame-progress--bar .lg-progress-track")).not.toBeNull();
  expect(bar.preview.html.includes(track)).toBe(true);
  expect(bar.play_header).toBeDefined();
  const { content_json } = db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id = ?")
    .get(first.section) as { content_json: string };
  for (const viewport of ["mobile", "desktop"]) {
    const { preview } = await request("POST", "/sections/preview", {
      viewport, section_public_id: first.section, frame_context: context, match_live: true, content_json: JSON.parse(content_json),
    });
    expect(preview.html.includes(track), viewport).toBe(true);
  }
  const thin = await leadgenPublicRouter.request("https://" + hostname + "/lg/walkfit", {}, environment);
  expect(thin.status).toBe(200);
  expect((await thin.text()).includes(track)).toBe(true);
});
