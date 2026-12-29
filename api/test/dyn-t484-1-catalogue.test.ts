import { mkdirSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium, type Browser, type Page } from "playwright";
import { afterAll, beforeAll, describe, it } from "vitest";
import { generateCatalogue } from "../scripts/inspector/spec-gen";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { SPEC_FILES } from "../src/admin/leadgen/inspector/spec/index";
import { browserArgs } from "./helpers/browser-args";
import { comparePanel, controls } from "./helpers/dyn-t484-catalogue";

const plan = process.env.FCP ?? join(homedir(), "a2z-workspaces/funnel-cms-plan");
const specs = process.env.LEADGEN_CATALOGUE_SPECS ?? join(plan, "lanes/FINAL/catalogue/specs");
const catalogue = pathToFileURL(join(specs, "../index.html")).href;

for (const [piece, width] of [[2, 390], [3, 1280]] as const) {
  describe("piece " + piece, () => {
    let browser: Browser, editor: Page, original: Page;
    const dir = join(process.env.T484_PROOF ?? join(tmpdir(), "T484"), String(width));
    const { entries } = generateCatalogue(specs);
    const mismatches: string[] = [];
    const prefix = "T484.1-4 P10:R7-457";
    beforeAll(async () => {
      mkdirSync(dir, { recursive: true });
      browser = await chromium.launch({ args: browserArgs });
      const context = await browser.newContext({ viewport: { width, height: 900 } });
      await context.route(/^https?:/, route => route.abort());
      original = await context.newPage();
      editor = await context.newPage();
      await original.goto(catalogue);
      await editor.setContent('<meta name="viewport" content="width=device-width">' +
        renderInspectorV2({ sectionPublicId: null, quoteId: null, live: false }, { entries: entries.map(e => e.id) }));
      await editor.addScriptTag({ content: inspectorClientScript() });
    });
    afterAll(async () => {
      await browser?.close();
      writeFileSync(join(dir, "mismatches.txt"), mismatches.join("\n"));
    });

    it(`${prefix} numbered catalogue and pending controls ${width}`, () => {
      const list = entries.flatMap(entry => controls(entry.controls).map(row => [entry.id, row.tab, ...row.groupPath, row.label].join(" / ")));
      writeFileSync(join(dir, "features.txt"), list.map((name, i) => (i + 1) + ". " + name).join("\n"));
      const count = new Set(entries.map(e => e.id)).size;
      const pending = SPEC_FILES.flatMap(spec => spec.pending);
      if (count !== 101 || entries.length !== 101 || pending.length)
        throw new Error(`Read catalogue: ${count} pages and ${pending.length} pending (${pending[0] ?? "none"}), expected 101 and zero`);
    });
    for (const entry of entries) {
      it(`${prefix} ${entry.id} ${width}`, async () => {
        try {
          await original.evaluate(id => { location.hash = id; }, entry.id);
          await original.waitForFunction(name => document.querySelector("#ins .ptitle")?.textContent?.endsWith(name), entry.name, { timeout: 2000 });
          const differences = await comparePanel(editor, entry);
          await Promise.all([original, editor].map((page, i) => page.screenshot({
            path: join(dir, entry.id + (i ? "-editor.png" : "-catalogue.png")), fullPage: true,
          })));
          if (differences.length) throw new Error(`${differences.length} differences, expected zero. ${differences[0]}`);
        } catch (error) {
          const result = `Opened ${entry.id} at ${width}, ${String(error)}`.replace(/\s+/g, " ");
          mismatches.push(result);
          throw new Error(result);
        }
      });
    }
  });
}
