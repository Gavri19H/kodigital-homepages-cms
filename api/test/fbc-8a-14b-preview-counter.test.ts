import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { tsImport } from "tsx/esm/api";
import { afterAll, beforeAll, describe, expect, it, onTestFinished, vi } from "vitest";
import admin from "../src/admin/router";
import type { Env } from "../src/env";
import { mintPublicId } from "../src/leadgen/ids";
import { progressArea } from "../src/public/leadgen/dynamic/l6/progress-area";
import { DYN_DIMMED_BUTTON_CSS } from "../src/public/leadgen/serve";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { parseHtml } from "./helpers/mini-dom";
import { createDb, env as sqliteEnv, type SqliteDb } from "./helpers/x06-a2-sqlite";

const quoteId = 17;
const funnel = mintPublicId("funnel");
const variant = mintPublicId("funnel_variant");
const sections = ["Welcome", "Coverage", "Contact"].map(headline => ({ id: mintPublicId("section"), headline }));
const content = { components: [{ type: "QuestionHeadline", question_id: "heading", bind: "section_headline" }] };
const frame = { version: 1, template: "centered", progress: { style: "dyn_counter", show_label: false } };
const headerCounter = ".lg-frame-header .lg-frame-header-counter";
const numericCounter = { hide_on: [], place: "header", format: "number", side: "right" };

// The same in-memory SQLite/D1 and admin POSTs as leadgen-preview-modes and
// leadgen-section-preview-frame. Distinct owner IDs catch a variant/funnel ID used as a quote ID.
function fixture(beforeSettingsTable = false) {
  const db = createDb(beforeSettingsTable ? "0053" : undefined);
  onTestFinished(() => db.close());
  db.prepare(`INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json)
    VALUES (?, ?, 'Preview quote', 'quote_funnel', '["life"]')`).run(quoteId, mintPublicId("quote"));
  db.prepare(`INSERT INTO leadgen_funnels (id, public_id, quote_id, funnel_name, frame_config_json)
    VALUES (23, ?, ?, 'Preview funnel', ?)`).run(funnel, quoteId, JSON.stringify(frame));
  db.prepare("INSERT INTO leadgen_funnel_variants (id, public_id, funnel_id) VALUES (31, ?, 23)").run(variant);
  for (const [i, section] of sections.entries()) {
    db.prepare(`INSERT INTO leadgen_sections (id, public_id, section_name, activity, vertical, headline_text, content_json)
      VALUES (?, ?, ?, 'quote_funnel', 'life', ?, ?)`).run(i + 1, section.id, section.headline, section.headline, JSON.stringify(content));
    db.prepare("INSERT INTO leadgen_funnel_variant_sections (variant_id, section_id, position) VALUES (31, ?, ?)").run(i + 1, i);
  }
  return { db, env: sqliteEnv(db) };
}

function saveProgress(db: SqliteDb, value: unknown) {
  db.prepare(`INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (?, 'progress', ?)
    ON CONFLICT (quote_id, area) DO UPDATE SET json = excluded.json`).run(quoteId, JSON.stringify(value));
}

type Surface = "variant" | "section";
const requests = {
  variant: { path: `variants/${variant}/preview`, body: { mode: "section" } },
  section: { path: "sections/preview", body: {
    content_json: content, headline: sections[0]!.headline, section_public_id: sections[0]!.id, viewport: "desktop",
    frame_context: { funnel_public_id: funnel, variant_public_id: variant },
  } },
};

async function preview(router: typeof admin, env: Env, surface: Surface, extra: Record<string, unknown> = {}) {
  const { path, body } = requests[surface];
  const response = await router.request("/api/admin/leadgen/" + path, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...body, ...extra }),
  }, env);
  const bytes = await response.text();
  expect(response.status, response.ok ? undefined : bytes).toBe(200);
  return bytes;
}

// Run the original routers against the very same requests and rows for full response-byte comparisons.
let scratch: string;
let originalAdmin: typeof admin;
beforeAll(async () => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  scratch = mkdtempSync(join(tmpdir(), "preview-counter-a1019481-"));
  const archive = execFileSync("git", ["archive", "--format=tar.gz", "a1019481", "api/src", "api/package.json"], {
    cwd: new URL("../../", import.meta.url), maxBuffer: 32 * 1024 * 1024,
  });
  execFileSync("tar", ["-xzf", "-", "-C", scratch], { input: archive });
  symlinkSync(fileURLToPath(new URL("../node_modules", import.meta.url)), join(scratch, "api/node_modules"), "dir");
  originalAdmin = (await tsImport(join(scratch, "api/src/admin/router.ts"), import.meta.url)).default;
});
afterAll(() => {
  if (scratch) rmSync(scratch, { recursive: true, force: true });
  __resetDynamicRegistryForTests();
  vi.unstubAllGlobals();
});

describe.each(["variant", "section"] as const)("%s preview", surface => {
  it("shows the saved number on the right, then the saved step wording on the left", async () => {
    const { db, env } = fixture();
    for (const counter of [numericCounter, { ...numericCounter, format: "step_words", side: "left" }]) {
      expect(progressArea.validate({ counter })).toEqual([]);
      saveProgress(db, { counter });
      const { preview: result } = JSON.parse(await preview(admin, env, surface));
      if (surface === "variant") expect(result.section_count).toBe(sections.length);
      else expect(result.mobile).toBe(result.html);
      const doc = parseHtml(result.html);
      expect(doc.querySelectorAll(headerCounter)).toHaveLength(1);
      const element = doc.querySelector(`.lg-frame-header--counter-${counter.side} .lg-frame-header-counter`)!;
      expect(element.getAttribute("aria-valuetext")).toBe(`Step 1 of ${sections.length}`);
      if (counter.format === "number") {
        // The live renderer draws the numeric text with ::before from these two attributes.
        expect(result.html).toContain('.lg-frame-header--counter-right>.lg-frame-header-counter::before{content:attr(data-lg-progress-current) " / " attr(data-lg-progress-total)}');
        expect(element.querySelector("[data-lg-progress-label]")?.hidden).toBe(true);
        expect([element.getAttribute("data-lg-progress-current"), element.getAttribute("data-lg-progress-total")].join(" / ")).toBe("1 / 3");
      } else {
        expect(element.textContent).toBe("Step 1 of 3");
      }
    }
  });

  it.each([
    "missing table", "missing row", "legacy hide_on", "invalid placement", "invalid sibling setting", "progress label enabled",
  ])("matches the entire a1019481 response with %s", async scenario => {
    const { db, env } = fixture(scenario === "missing table");
    if (scenario === "missing row") {
      // Neither another quote's progress nor a different area in this quote can supply the counter.
      const json = JSON.stringify({ counter: numericCounter });
      db.prepare(`INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json)
        VALUES (23, 'progress', ?), (?, 'other', ?)`).run(json, quoteId, json);
    } else if (scenario === "legacy hide_on") {
      saveProgress(db, { counter: { hide_on: [sections[1]!.id] } });
    } else if (scenario === "invalid placement" || scenario === "invalid sibling setting") {
      const invalid = scenario === "invalid placement" ? { counter: { ...numericCounter, place: "footer" } }
        : { counter: numericCounter, fill: { fills: "unknown" } };
      expect(progressArea.validate(invalid)).not.toHaveLength(0);
      saveProgress(db, invalid);
    } else if (scenario === "progress label enabled") {
      db.prepare("UPDATE leadgen_funnels SET frame_config_json = ? WHERE id = 23").run(
        JSON.stringify({ ...frame, progress: { style: "bar", show_label: true } }),
      );
      saveProgress(db, { counter: numericCounter });
    }
    const bytes = await preview(admin, env, surface);
    expect(parseHtml(JSON.parse(bytes).preview.html).querySelector(headerCounter)).toBeNull();
    // C-10 (R6-INT3): every scenario here is a dyn page (dyn_counter frame or a saved quote counter), and since W2-D
    // the live dyn page wraps the answer hover rules in @media (hover:hover); the previews follow the live page.
    // The pin stays a1019481's full response; the one allowed difference is that wrap on preview.css
    // (fbc-8a-14b-preview-counter.repin.md shows the diff).
    const original = await preview(originalAdmin, env, surface);
    const was = JSON.parse(original) as { preview: { css: string } };
    const now = JSON.parse(bytes) as { preview: { css: string } };
    const touchSafe = /@media \(hover:hover\)\{(\[data-funnel-design="[^"]+"\] \.(?:lg-btn\.lg-btn-answer|lg-card):hover\{[^{}]*\})\}/g;
    // P15 A1 (FULL-FB): the section canvas also draws the live dyn page's #lg-dyn-theme sheet (serve.ts
    // dynamicPageCss) after the chrome css, so the editor shows the saved theme's dyn styles a visitor gets. It is the
    // second allowed difference (the repin note's "A1" section has the measured diff). B5 (S0, 24 Dec, REQUESTS 3179): the
    // version preview draws it too, so it shows what the visitor gets (the note's "B5" section).
    const dynStart = now.preview.css.indexOf(":root{--lg-dyn-");
    expect(was.preview.css).not.toContain(":root{--lg-dyn-");
    expect(dynStart).toBeGreaterThan(0);
    expect(now.preview.css.endsWith(DYN_DIMMED_BUTTON_CSS)).toBe(true);
    const chrome = dynStart < 0 ? now.preview.css : now.preview.css.slice(0, dynStart);
    expect(chrome.match(touchSafe)).toHaveLength(2);
    expect(was.preview.css).not.toMatch(touchSafe);
    expect(chrome.replace(touchSafe, "$1")).toBe(was.preview.css);
    expect(JSON.stringify({ ...now, preview: { ...now.preview, css: was.preview.css } })).toBe(original);
  });
});

it("reads progress once for all variant pages and the section canvas, and skips it for the default frame", async () => {
  const { db, env } = fixture();
  saveProgress(db, { counter: numericCounter });
  const prepare = vi.spyOn(env.DB, "prepare");
  const progressReads = () => prepare.mock.calls.filter(([sql]) => /\bFROM leadgen_dyn_quote_settings\b/i.test(sql));
  const all = JSON.parse(await preview(admin, env, "variant", { mode: "all" }));
  expect(all.preview.pages).toHaveLength(sections.length);
  expect(progressReads()).toHaveLength(1);
  prepare.mockClear();
  await preview(admin, env, "section");
  expect(progressReads()).toHaveLength(1);
  prepare.mockClear();
  const defaultFrame = { frame_context: { default: true } };
  const bytes = await preview(admin, env, "section", defaultFrame);
  expect(progressReads()).toHaveLength(0);
  expect(parseHtml(JSON.parse(bytes).preview.html).querySelector(headerCounter)).toBeNull();
  expect(bytes).toBe(await preview(originalAdmin, env, "section", defaultFrame));
});
