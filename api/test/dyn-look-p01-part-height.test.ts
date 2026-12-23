// M-2 / m-1 · A part height competes with a stored partner, never with the
// card's built-in size. Read the tagged rules on the actual visitor grid.
import { expect, it, onTestFinished } from "vitest";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { LEADGEN_THEMES_KV_KEY } from "../src/public/leadgen/designs/theme-store";
import { LOOK_SCOPE, lookCss } from "../src/public/leadgen/look/css";
import type { Looks, LookValues } from "../src/public/leadgen/look/shape";
import { leadgenPublicRouter } from "../src/public/leadgen/runtime-routes";
import { makePart } from "./helpers/dyn-look-check7-inputs";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { FUNNEL, SEC, seed } from "./helpers/dyn-look-s6-apply";
import { ctxCapture, makeKvStub } from "./helpers/leadgen-analytics-harness";
import { parseHtml } from "./helpers/mini-dom";
import { addSite, env } from "./helpers/x06-a2-sqlite";

const bp = getFunnelDesign().breakpoints;
const widths = ["", "@phone", "@desktop"] as const;
type Width = typeof widths[number];
const grid = ".lg-card-grid";
const choice = " > .lg-card[data-lg-choice]";

async function visitor(part: string, values: LookValues, saved?: Looks, funnel?: Looks,
  oldButton?: "theme" | "funnel") {
  const db = seed();
  onTestFinished(() => db.close());
  addSite(db, "visitor", "Example", "finance");
  db.prepare("INSERT INTO domains (site_id, hostname, status) VALUES ('visitor', 'visitor.example', 'active')").run();
  db.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled) VALUES ('visitor', 61, 1)").run();
  const button = part === "part-button";
  const look = { [button ? "button" : "answer_card"]: values };
  const node = { ...makePart(part, 1), look };
  db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?")
    .run(JSON.stringify({ components: [node] }), SEC.a);
  db.prepare("UPDATE leadgen_funnels SET theme_json = ? WHERE public_id = ?")
    .run(JSON.stringify({ theme_id: saved || oldButton === "theme" ? "sample" : undefined, looks: funnel,
      button_defaults: oldButton === "funnel" ? { min_height: "l" } : undefined }), FUNNEL);
  await markNewerEngine(db, FUNNEL);
  const { kv, store } = makeKvStub();
  if (saved || oldButton === "theme") store.set(LEADGEN_THEMES_KV_KEY, JSON.stringify({ sample: {
    id: "sample", name: "Sample", looks: saved,
    roles: { brand_primary: "#357", accent: "#568", page_bg: "#fff", card: "#eee", text: "#222", success: "#070", error: "#900" },
    typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
    controls: { field_height: "medium", button_size: oldButton === "theme" ? "l" : "m", corners: "rounded" },
  } }));
  const { ctx, promises } = ctxCapture();
  const response = await leadgenPublicRouter.request("https://visitor.example/lg", { headers: { Cookie: "ko_sid=test" } },
    { ...env(db), CACHE: kv, EDGE_INNER: "1" }, ctx);
  await Promise.all(promises);
  expect(response.status).toBe(200);
  const page = parseHtml(await response.text());
  if (oldButton) {
    const styles = page.querySelectorAll("style").map(el => el.textContent).join("\n");
    expect(styles.match(/\.lg-btn\{[^{}]*\}/)?.[0]).toContain("min-height:60px");
  }
  const root = button ? ".lg-btn.lg-continue" : grid;
  const target = button ? "" : choice;
  const element = page.querySelector(button ? root : ".lg-card-grid .lg-card[data-lg-choice]")!;
  if (!button) expect(element.classList.contains("lg-card-multi")).toBe(part === "part-multi-select");
  const id = element.closest("[data-lg-look]")!.getAttribute("data-lg-look");
  const tag = `[data-lg-look="${id}"]`;
  const css = page.querySelector("#lg-dyn-theme")!.textContent;
  const selector = root + tag + target;
  // Read each container independently, including repeated blocks for page and part.
  // Several part types share this grid selector. Read each distinct declaration once.
  const rules = { "": new Set<string>(), "@phone": new Set<string>(), "@desktop": new Set<string>() };
  const shared: Record<Width, string[]> = { "": [], "@phone": [], "@desktop": [] };
  function read(block: string, width: Width) {
    for (const [, selectors, body] of block.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      if (selectors!.includes(selector)) for (const decl of body!.split(";")) rules[width].add(decl);
      if (selectors!.includes(LOOK_SCOPE + " " + root + target) && !selectors!.includes(tag)) {
        shared[width].push(...body!.split(";"));
      }
    }
  }
  const base = css.replace(/@container lg-page \((max|min)-width: ([^)]+)\)\{((?:[^{}]+\{[^{}]*\})+)\}/g,
    (_, bound, size, block) => {
      if (bound === "max" && size === bp.mobileMax) read(block, "@phone");
      if (bound === "min" && size === bp.desktopMin) read(block, "@desktop");
      return "";
    });
  read(base, "");
  return { rules, shared, css, tag, look };
}

const choices = [
  ["size.height", "auto", "height:auto", "size.min_height", 96, "min-height:96px", "min-height:0"],
  ["size.height", "40px", "height:40px", "size.min_height", 96, "min-height:96px", "min-height:0"],
  ["size.min_height", 20, "min-height:20px", "size.height", "64px", "height:64px", "height:auto"],
  ["size.min_height", 120, "min-height:120px", "size.height", "64px", "height:64px", "height:auto"],
] as const;

for (const part of ["part-picture-answers", "part-multi-select"]) {
  for (const [key, value, declaration, partner, farValue, farDeclaration, reset] of choices) {
    const label = `${part} · ${declaration}`;
    const own = declaration + "!important";
    for (const width of widths) {
      it(`${label}${width} alone preserves the card's other height property`, async () => {
        const { rules, css, tag, look } = await visitor(part, { [key + width]: value });
        expect.soft([...rules[width]]).toEqual([own]);
        // The single-key writer has no overlay resets. Compare the entire part
        // sheet, including every selector and any responsive container.
        const single = lookCss(LOOK_SCOPE, look, bp, { partScope: tag });
        expect(single).toContain(own);
        expect(css.endsWith(single), "visitor must end with exactly the single-key rules").toBe(true);
      });

      it(`${label} at all widths resets only at ${width || "base"}`, async () => {
        const values = Object.fromEntries(widths.map(pass => [key + pass, value]));
        const saved = { answer_card: { [partner + width]: farValue } };
        const { rules, shared } = await visitor(part, values, saved);
        expect(shared[width]).toContain(farDeclaration + "!important");
        for (const pass of widths) {
          expect(rules[pass], pass || "base").toEqual(new Set(pass === width ? [own, reset + "!important"] : [own]));
        }
      });

      for (const level of ["theme", "funnel"] as const) {
        it(`${label} resets only the ${level} partner at ${width || "base"}`, async () => {
          const farther = { answer_card: { [partner + width]: farValue } };
          const { rules, shared } = await visitor(part, { [key + width]: value },
            level === "theme" ? farther : undefined, level === "funnel" ? farther : undefined);
          expect(shared[width]).toContain(farDeclaration + "!important");
          for (const pass of widths) {
            expect(rules[pass], pass || "base").toEqual(new Set(pass === width ? [own, reset + "!important"] : []));
          }
        });
      }
    }

    it(`${label} ignores a partner on another role`, async () => {
      const { rules, css } = await visitor(part, { [key]: value }, { button: { [partner]: farValue } });
      expect(css.includes(".lg-btn.lg-continue{" + farDeclaration + "!important}")).toBe(true);
      expect([...rules[""]]).toEqual([own]);
    });

    it(`${label} ignores the theme partner replaced by the funnel and the surviving phone partner`, async () => {
      const saved = { answer_card: { [partner]: farValue, [partner + "@phone"]: farValue } };
      const funnel = { answer_card: { [key]: key === "size.height" ? "80px" : 80 } };
      const { rules, shared } = await visitor(part, { [key]: value }, saved, funnel);
      expect(shared[""]).not.toContain(farDeclaration + "!important");
      expect(shared["@phone"]).toContain(farDeclaration + "!important");
      expect([...rules[""]]).toEqual([own]);
      expect(rules["@phone"].size + rules["@desktop"].size).toBe(0);
    });
  }
}

for (const width of widths) {
  // Both old Large presets give Continue a 60px minimum. A 40px height
  // cannot shrink the button unless the tagged rule clears that minimum.
  for (const old of ["theme", "funnel", undefined] as const) {
    const source = old === "theme" ? "controls.button_size" : old === "funnel" ? "button_defaults.min_height" : "no old minimum";
    it(`Continue at ${width || "base"} · 40px with ${source}`, async () => {
      const { rules } = await visitor("part-button", { ["size.height" + width]: "40px" }, undefined, undefined, old);
      const expected = ["height:40px!important"];
      if (old) expected.push("min-height:0!important");
      for (const pass of widths) {
        expect(rules[pass], pass || "base").toEqual(new Set(pass === width ? expected : []));
      }
    });
  }

  it(`Picture answers · Height Auto at ${width || "base"} leaves the built-in 140px minimum intact`, async () => {
    const { rules, shared } = await visitor("part-picture-answers", { ["size.height" + width]: "auto" });
    for (const pass of widths) {
      const heights = [...shared[pass], ...rules[pass]].filter(decl => /^(min-)?height:/.test(decl));
      expect(heights, pass || "base").toEqual(pass === width ? ["height:auto!important"] : []);
    }
  });
}
