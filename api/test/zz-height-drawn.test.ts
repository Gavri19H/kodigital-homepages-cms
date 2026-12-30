import { existsSync } from "node:fs";
import { chromium, type Browser } from "playwright";
import { it, vi } from "vitest";
import { load, VIEWPORTS, WIDTHS, type Width } from "../scripts/dyn-look/check7";
import { studioCanvasFrameSrcdoc } from "../src/admin/leadgen/ui-section-studio";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { leadgenPublicRouter } from "../src/public/leadgen/runtime-routes";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { FUNNEL, SEC, seed } from "./helpers/dyn-look-s6-apply";
import { ctxCapture, makeKvStub } from "./helpers/leadgen-analytics-harness";
import { addSite, call, env } from "./helpers/x06-a2-sqlite";

// setup-dyn-lanes normally enables these only for files named dyn-*.test.ts.
vi.hoisted(() => { globalThis.__LG_DYN_LANES_OFF__ = false; });

const cases = [["a", undefined, undefined], ["b", 140, undefined], ["c", undefined, 140], ["d", 120, 140]] as const;
const answers = '[data-component-type="ButtonAnswerGroup"][data-question-id="q_pick"] > button[data-lg-choice]';

// As in dyn-look-p01-part-height and dyn-look-p01-layout-look, use the public router
// and the framed Studio preview over one SQLite store. Let this checkout do the save.
async function documents(old: number | undefined, look: number | undefined) {
  const db = seed();
  try {
    addSite(db, "visitor", "Example", "finance");
    db.prepare("INSERT INTO domains (site_id, hostname, status) VALUES ('visitor', 'visitor.example', 'active')").run();
    db.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled) VALUES ('visitor', 61, 1)").run();
    db.prepare("UPDATE leadgen_funnels SET frame_config_json=?").run(JSON.stringify({ version: 1, template: "centered" }));
    await markNewerEngine(db, FUNNEL);
    const choice = {
      type: "ButtonAnswerGroup", question_id: "q_pick", question_key: "pick", internal_field: "pick",
      choices: ["One", "Two", "Three"].map(label => ({ label, value: label.toLowerCase(), analytics_id: label.toLowerCase() })),
      props: { label: "Pick one", ...(old && { dyn: { choice_look: { min_height: old } } }) },
      ...(look && { look: { answer_card: { "size.min_height": look } } }),
    };
    const saved = await call(db, "PATCH", "/api/admin/leadgen/sections/" + SEC.a,
      { content_json: { components: [choice] }, continue_mode: "button" });
    if (saved.status !== 200) throw Error("Section save failed " + JSON.stringify(saved.json));
    const row = db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id=?").get(SEC.a) as { content_json: string };
    const content = JSON.parse(row.content_json), node = content.components[0];
    if (node.props?.dyn?.choice_look?.min_height !== old || node.look?.answer_card?.["size.min_height"] !== look)
      throw Error("Could not store the requested case " + row.content_json);

    const { ctx, promises } = ctxCapture();
    const response = await leadgenPublicRouter.request("https://visitor.example/lg", { headers: { Cookie: "ko_sid=test" } },
      { ...env(db), CACHE: makeKvStub().kv, EDGE_INNER: "1" }, ctx);
    const visitor = await response.text();
    await Promise.all(promises);
    if (!response.ok) throw Error("Visitor page failed " + response.status);

    const shell = studioCanvasFrameSrcdoc(content, getFunnelDesign());
    const canvas = async (width: Width) => {
      const reply = await call(db, "POST", "/api/admin/leadgen/sections/preview", {
        section_public_id: SEC.a, content_json: row.content_json, studio_canvas: true, match_live: true,
        viewport: width === 390 ? "mobile" : "desktop", sim: { state: "selected", answers: {} },
        frame_context: { funnel_public_id: FUNNEL, variant_public_id: FUNNEL.replace("lgf_", "lgn_"), site_id: "visitor" },
      });
      if (reply.status !== 200) throw Error("Canvas failed " + JSON.stringify(reply.json));
      const { css, html } = reply.json.preview as { css: string; html: string };
      // Same render region replacement as dyn-look-check7-pages.canvasDocument.
      return shell.replace(/(<div class="studio-canvas-render" id="lg-studio-canvas-render">)[\s\S]*(<\/div><\/body><\/html>)$/,
        (_, open, close) => open + "<style>" + css + "</style>" + html + close);
    };
    return { visitor, 390: await canvas(390), 1280: await canvas(1280) };
  } finally { db.close(); }
}

async function measure(browser: Browser, html: string, width: Width) {
  const page = await browser.newPage({ viewport: VIEWPORTS[width] });
  try {
    page.setDefaultTimeout(5000);
    await page.route("**/*", route => /^(fetch|xhr|ping)$/.test(route.request().resourceType())
      ? undefined : route.fulfill({ status: 404, body: "" }));
    await load(page, html, "answer_card");
    const buttons = page.locator(answers);
    await buttons.nth(2).waitFor({ state: "visible" });
    const rows = await buttons.evaluateAll((els: any[]) => els.map(el => {
      const doc = el.ownerDocument, css = doc.defaultView.getComputedStyle(el);
      const rect = el.getBoundingClientRect(), min = css.minHeight;
      // Report only an unambiguous match for the computed value. Never change the page to probe it.
      const matches = new Set<string>();
      for (const sheet of doc.styleSheets) {
        try {
          for (const rule of sheet.cssRules) {
            if (rule.style?.minHeight !== min || !rule.selectorText || !el.matches(rule.selectorText)) continue;
            const selector = rule.selectorText.includes("[data-lg-look=") ? "look.answer_card" :
              rule.selectorText.includes("[data-question-id=") ? "choice_look" : rule.selectorText;
            matches.add(selector + " { min-height: " + min + (rule.style.getPropertyPriority("min-height") ? " !important" : "") + " }");
          }
        } catch { /* External stylesheets may be unreadable. */ }
      }
      return { height: rect.height, visible: rect.width > 0 && rect.height > 0 && css.visibility === "visible",
        min, rule: matches.size === 1 ? [...matches][0] : "unknown" };
    }));
    if (rows.length !== 3 || rows.some(r => !r.visible)) throw Error("Missing visible answers " + JSON.stringify(rows));
    return [rows.map(r => r.height + "px").join(", "), rows.map(r => r.min).join(", "),
      [...new Set(rows.map(r => r.rule))].join(", ")].join(" | ");
  } finally { await page.close(); }
}

it("draws three Choice answers on the visitor page and CMS canvas", async t => {
  const browser = existsSync(chromium.executablePath()) ? await chromium.launch() : undefined;
  const failures: string[] = [];
  try {
    for (const [name, old, look] of cases) {
      const docs = await documents(old, look);
      for (const width of WIDTHS) for (const place of ["visitor", "canvas"] as const) {
        const html = place === "visitor" ? docs.visitor : docs[width];
        const label = [place, width, name].join(" | ");
        try {
          if (!browser) {
            if (!html.includes('data-question-id="q_pick"')) throw Error("Missing Choice markup");
            continue;
          }
          process.stdout.write("DRAWN | " + label + " | " + await measure(browser, html, width) + "\n");
        } catch (error) { failures.push(label + " " + String(error)); }
      }
    }
    if (failures.length) throw Error(failures.join("\n"));
    if (!browser) t.skip("All four cases loaded on both surfaces. Chromium unavailable for measurements.");
  } finally { await browser?.close(); }
}, 180_000);
