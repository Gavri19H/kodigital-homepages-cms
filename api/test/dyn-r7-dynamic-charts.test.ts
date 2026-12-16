import { existsSync } from "node:fs";
import { chromium } from "playwright";
import { expect, it } from "vitest";
import admin from "../src/admin/router";
import { exactPartMarkup, exactSectionStyles } from "../src/public/leadgen/dynamic/exact-style/css";
import { renderPlanStages } from "../src/public/leadgen/dynamic/plan-stages/render";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { LG_DYN_ENGINE_FILE, LG_DYN_ENGINE_JS } from "../src/public/leadgen/dynamic/client/dyn-engine.generated";
import { defaultVisualProps } from "../src/public/leadgen/dynamic/l6/visual-model";
import { resolveActivatedFunnelByVariant } from "../src/public/leadgen/resolver";
import { loadFunnelShellInputs, serveFunnelShell } from "../src/public/leadgen/serve";
import { openCatalogue } from "./helpers/catalogue-store";

it.skipIf(!existsSync(chromium.executablePath()))("keeps compact tab dimensions and moves active typography with selection", async () => {
  const exact_style = {
    "part-plan-stages": {
      tab: { width: "84px", height: "32px", size: 14, weight: 500, colour: { hex: "#374151", alpha: 100 } },
      selectedTab: { weight: 700, colour: { hex: "#ffffff", alpha: 100 } },
    },
  };
  const { css } = exactSectionStyles([{ props: { dyn: { exact_style } } }], undefined);
  const stages = ["Start", "Finish"].map(tab => ({ tab, title: tab, text: "" }));
  const html = exactPartMarkup(exact_style, '<div data-lg-dyn="PlanStages">' + renderPlanStages({ stages }) + "</div>");
  const browser = await chromium.launch({ args: ["--single-process"] });
  try {
    const page = await browser.newPage();
    await page.setContent("<style>" + css + "</style>" + html);
    const tabs = page.getByRole("tab");
    const read = () => tabs.evaluateAll(nodes => nodes.map(node => {
      const { width, height, fontSize, fontWeight, color } = node.ownerDocument.defaultView!.getComputedStyle(node);
      return [width, height, fontSize, fontWeight, color];
    }));
    const active = ["84px", "32px", "14px", "700", "rgb(255, 255, 255)"];
    const inactive = ["84px", "32px", "14px", "500", "rgb(55, 65, 81)"];
    expect(await read()).toEqual([active, inactive]);
    await tabs.evaluateAll(nodes => nodes.forEach((node, i) => node.setAttribute("aria-selected", String(i === 1))));
    expect(await read()).toEqual([inactive, active]);
  } finally {
    await browser.close();
  }
});

it.skipIf(!existsSync(chromium.executablePath()))("loads chart hooks only for custom visuals and keeps their plain neighbours unchanged in visitor and Play", async () => {
  const db = await openCatalogue();
  const browser = await chromium.launch({ args: ["--single-process"] });
  try {
    const line = { ...defaultVisualProps("line"), axis_ticks: { weeks: true } };
    const cycle = defaultVisualProps("cycle");
    cycle.cycle!.nodes[0]!.lit = { never: true };
    const bars = defaultVisualProps("bars");
    bars.fill.show = "percent";
    const scale = defaultVisualProps("scale");
    scale.scale!.track = "blocks";
    const plain = { type: "Visual", question_id: "plain", props: line };
    const components = [
      plain,
      { type: "Visual", question_id: "trend", props: { ...line, dyn: { exact_style: { "part-line-chart": {
        plot: { width: "344px", height: "202px", heightDesktop: "260px" }, axis: { size: 11 }, points: { size: 15 },
      } } } } },
      { type: "Visual", question_id: "bars", props: { ...bars, dyn: { exact_style: { "part-bars-chart": {
        name: { size: 13 }, track: { height: "19px" }, value: { size: 12 },
      } } } } },
      { type: "Visual", question_id: "cycle", props: { ...cycle, dyn: { exact_style: { "part-cycle": {
        word: { size: 12 }, lit: { size: 17 },
      } } } } },
      { type: "Visual", question_id: "scale", props: { ...scale, dyn: { exact_style: { "part-scale": {
        zone: { size: 9, weight: 500, colour: { hex: "#b0bec5", alpha: 100 } }, activeBlock: { height: "16px" },
      } } } } },
    ];
    const variant = db.db.prepare(
      "SELECT sq.site_id, v.public_id FROM leadgen_site_quotes sq JOIN leadgen_funnels f ON f.quote_id=sq.quote_id " +
      "JOIN leadgen_funnel_variants v ON v.funnel_id=f.id WHERE sq.enabled=1 AND f.status='active' AND v.status='active' LIMIT 1"
    ).get() as {site_id: string; public_id: string};
    const resolved = (await resolveActivatedFunnelByVariant(db.environment, variant.site_id, variant.public_id))!;
    const first = resolved.sections[0]!;
    async function visitor(nodes: object[]) {
      resolved.sections = [{ ...first, section: { ...first.section, content_json: JSON.stringify({ components: nodes }) } }];
      const shell = await loadFunnelShellInputs(db.environment, resolved);
      const response = await serveFunnelShell({
        env: db.environment, get: () => ({ siteId: variant.site_id, hostname: "visitor.invalid" }), req: { header: () => undefined },
      } as unknown as Parameters<typeof serveFunnelShell>[0], null, { resolved, shell });
      expect(response.status).toBe(200);
      return response.text();
    }
    const pack = LG_DYN_PACKS["l6-exact"]!;
    expect(await visitor([plain])).not.toContain(pack.file);
    const mixed = await visitor(components);
    expect(mixed).toContain(pack.file);
    const play = (await db.request("POST", "/sections/preview", {
      content_json: { components }, runtime: true, studio_play: true, viewport: "mobile",
    })).preview.events_html;
    const scripts = new Map(Object.values(LG_DYN_PACKS).map(p => [p.file, p.js]));
    scripts.set(LG_DYN_ENGINE_FILE, LG_DYN_ENGINE_JS);
    const page = await browser.newPage({ reducedMotion: "reduce" });
    page.setDefaultTimeout(3000);
    await page.route("**/*", route => {
      const path = new URL(route.request().url()).pathname;
      if (path === "/" || path === "/play") return route.fulfill({ contentType: "text/html", body: path === "/" ? mixed : play });
      const js = scripts.get(path.split("/").at(-1)!);
      return js ? route.fulfill({ contentType: "text/javascript", body: js }) : route.abort();
    });
    for (const path of ["/", "/play"]) {
      await page.setViewportSize({ width: 390, height: 900 });
      await page.goto("https://visitor.invalid" + path);
      const read = (selector: string, key = "fontSize") => page.locator(selector).first().evaluate((el: any, k) =>
        el.ownerDocument.defaultView.getComputedStyle(el)[k], key);
      expect(await page.locator('[data-lg-dyn="Visual"]:not([data-lg-exact]) [data-lg-dyn-plot]').count()).toBe(1);
      expect(await page.locator('[data-lg-dyn="Visual"]:not([data-lg-exact]) [data-lg-line-axis]').count()).toBe(0);
      expect(await read("[data-lg-line-frame]", "width")).toBe("344px");
      expect(await read("[data-lg-line-frame]", "height")).toBe("202px");
      expect(await read("[data-lg-line-axis]")).toBe("11px");
      expect(await read("[data-lg-line-value]")).toBe("15px");
      expect(await read("[data-lg-bar-label]")).toBe("13px");
      expect(await read("[data-lg-bar-tip]")).toBe("12px");
      expect(await read("[data-lg-bar-track]", "height")).toBe("19px");
      expect(await read("[data-lg-cycle-word]")).toBe("12px");
      expect(await read("[data-lg-cycle-word][data-lg-lit]")).toBe("17px");
      expect(await read("[data-lg-dyn-scale-zone]")).toBe("9px");
      expect(await read("[data-lg-dyn-scale-zone]", "color")).toBe("rgb(176, 190, 197)");
      expect(await read("[data-lg-dyn-scale-block][data-lg-active]", "height")).toBe("16px");
      await page.setViewportSize({ width: 1280, height: 900 });
      expect(await read("[data-lg-line-frame] > svg", "height")).toBe("260px");
    }
  } finally { await browser.close(); db.close(); }
}, 20000);

it.skipIf(!existsSync(chromium.executablePath()))("hydrates the custom plot in the script-free Studio canvas", async () => {
  const db = await openCatalogue();
  const browser = await chromium.launch({ args: ["--single-process"] });
  try {
    const props = defaultVisualProps("line");
    const exact_style = { "part-line-chart": { plot: { height: "202px" }, axis: { size: 11 } } };
    await db.save("part", { type: "Visual", question_id: "trend",
      props: { ...props, axis_ticks: { weeks: true }, dyn: { exact_style } } }, "");
    const page = await browser.newPage({ reducedMotion: "reduce", viewport: { width: 1440, height: 900 } });
    page.setDefaultTimeout(6000);
    await page.route("**/*", async route => {
      const req = route.request(), url = new URL(req.url());
      if (url.origin !== "https://editor.invalid" || !url.pathname.includes("/admin/leadgen/")) return route.abort();
      const tasks: Promise<unknown>[] = [];
      const res = await admin.request(url.pathname + url.search, {
        method: req.method(), headers: req.headers(), body: req.postData() ?? undefined,
      }, db.environment, {
        waitUntil: p => { tasks.push(p); }, passThroughOnException() {}, props: {},
        exports: { PublicPage: { purgeTags: async () => ({ success: true, errors: [] }) } },
      });
      await Promise.all(tasks);
      return route.fulfill({ status: res.status, contentType: res.headers.get("content-type") ?? "text/plain", body: Buffer.from(await res.arrayBuffer()) });
    });
    await page.goto("https://editor.invalid/admin/leadgen/sections/" + db.section.public_id + "/edit");
    const preview = page.frameLocator(".studio-preview-canvas").locator("[data-lg-line-frame]").first();
    await preview.waitFor({ state: "visible" });
    expect(await preview.evaluate(el => el.getBoundingClientRect().height)).toBe(202);
    for (const selector of ["#lg-studio-canvas-frame", ".studio-preview-canvas"]) {
      const plot = page.frameLocator(selector).locator("[data-lg-line-frame]").first();
      const size = await plot.locator("[data-lg-line-axis]").first().evaluate(el =>
        el.ownerDocument.defaultView!.getComputedStyle(el).fontSize);
      expect(size).toBe("11px");
    }
  } finally { await browser.close(); db.close(); }
}, 20000);
