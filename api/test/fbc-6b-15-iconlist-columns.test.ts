import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { buildSync } from "esbuild";
import { parse } from "postcss";
import { beforeAll, expect, it, vi } from "vitest";
import { parseDom, specIfMatches } from "./helpers/leadgen-visible-paint";
import { miniDocument } from "./helpers/mini-dom";

const phoneMedia = {
  type: "atrule", name: "media", params: expect.stringMatching(/^\(max-width:\s*480px\)$/),
};
let installedSheets: string[];

beforeAll(() => {
  const document = miniDocument("<html><head></head><body></body></html>");
  const globals = { document, window: { __LG_DYN__: { register: vi.fn() } } };
  const entry = new URL("../src/public/leadgen/dynamic/iconlist/client/pack.ts", import.meta.url);
  const pack = buildSync({
    entryPoints: [fileURLToPath(entry)], bundle: true, format: "iife", platform: "browser",
    target: "es2019", write: false,
  }).outputFiles[0]!.text;
  runInNewContext(pack, globals);
  runInNewContext(pack, globals);
  installedSheets = document.head!.querySelectorAll("style").map(sheet => sheet.textContent);
});

function listLayout(columns: number, hidden = false) {
  const tree = parseDom(`<p role="list" data-l3-icons data-l3-icon-columns-phones="${columns}"${hidden ? " hidden" : ""}></p>`);
  const declarations = new Map<string, string>();
  parse(installedSheets[0]!).walkRules(rule => {
    if (!rule.selectors.some(selector => specIfMatches(selector, tree[0]!, tree) !== null)) return;
    expect(rule.parent).toMatchObject(phoneMedia);
    rule.walkDecls(decl => { declarations.set(decl.prop, decl.value); });
  });
  return declarations;
}

it.each([1, 2])("uses shrinkable grid tracks for a stored phone column count of %i", columns => {
  const declarations = listLayout(columns);
  expect(declarations.get("display")).toBe("grid");
  const tracks = declarations.get("grid-template-columns")?.replace(/\s/g, "");
  const repeated = `repeat(${columns},minmax(0,1fr))`;
  expect(columns === 1 ? ["minmax(0,1fr)", repeated] : [repeated]).toContain(tracks);
});

it("preserves conditional visibility for both phone column counts", () => {
  for (const columns of [1, 2]) {
    expect([undefined, "none"]).toContain(listLayout(columns, true).get("display"));
  }
});

it("installs the exported stylesheet once and gates phone layout on both list attributes", async () => {
  const { iconListCss } = await import("../src/public/leadgen/dynamic/iconlist/client/css");
  const css = iconListCss();
  expect(installedSheets).toEqual([css]);
  parse(css).walkRules(rule => {
    const setsColumns = rule.some(node => node.type === "decl" && node.prop === "grid-template-columns");
    const parent = rule.parent;
    const widthQuery = parent?.type === "atrule" && parent.name === "media" && parent.params.includes("max-width");
    for (const selector of rule.selectors) {
      expect(selector).toMatch(/^\[data-l3-icons\]/);
      if (widthQuery || setsColumns || selector.includes("data-l3-icon-columns-phones")) {
        expect(selector).toMatch(/^\[data-l3-icons\]\[data-l3-icon-columns-phones="[12]"\]/);
        expect(parent).toMatchObject(phoneMedia);
      }
    }
  });
});
