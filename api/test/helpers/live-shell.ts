import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "esbuild";
import type { ResolvedActivatedFunnel as Funnel } from "../../src/public/leadgen/resolver";
import { makeResolved } from "./leadgen-analytics-harness";
import type { Data } from "./catalogue-edits";

export const production = "999faf5811a77deb8eaffd9012971d045a72f433";
const api = join(import.meta.dirname, "../..");

export function page(nodes: Data[], dynamic = false, saved = false) {
  const id = "01ARZ3NDEKTSV4RRFFQ69G5FAV";
  const input = makeResolved([{ public_id: "lgs_" + id, content_version: 1 }]);
  input.funnel.public_id = "lgf_" + id;
  input.variant.public_id = "lgn_" + id;
  input.quote.public_id = "lgq_" + id;
  input.site_branding = { site_name: "Sample", logo_url: "/mark.svg", tagline: null, legal_links: [],
    trust_logos: [{ media_id: "first.svg", url: "/first.svg" }, { media_id: "second.svg", url: "/second.svg" }] };
  input.funnel.frame_config_json = JSON.stringify({ version: 1, template: "centered" });
  input.funnel.theme_json = JSON.stringify(saved ? { theme_id: "thm_sample" } : {});
  Object.assign(input.sections[0]!.section, { content_json: JSON.stringify({ components: nodes }),
    continue_mode: "button", headline_text: "Sample", subheadline_text: null });
  if (dynamic) input.dyn = { quote: { part_looks: { "part-text": { "design_overrides.featureColor": "success" } } } };
  return input;
}

type Draw = (input: Funnel, theme?: Data | null) => string;
type Renderer = { draw: Draw; fallback: (components: Data[], overrides?: Data) => string };
type Catalogue = typeof import("./catalogue-edits") & typeof import("./catalogue-widgets") &
  typeof import("./catalogue-forms") & typeof import("./catalogue-panels") &
  typeof import("../../src/admin/leadgen/inspector/catalogue.generated") &
  typeof import("../../src/public/leadgen/designs/frames") &
  typeof import("../../src/public/leadgen/components/content-schema") & {
    themePresetResolveSnippet: () => string;
    validateTheme: typeof import("../../src/public/leadgen/designs/theme").validateTheme;
    COMPONENT_CATALOG: typeof import("../../src/public/leadgen/components/registry").COMPONENT_CATALOG;
    savedThemeSample: Data;
    PICTURE_PX_MAX: number;
    timerFormats: readonly string[];
    quoteAreas: typeof import("../../src/public/leadgen/dynamic/registry").dynQuoteAreas;
    popupShapes: readonly string[];
    popupPanels: readonly string[];
    popup: typeof import("../../src/public/leadgen/dynamic/r6-p09/model");
    themes: typeof import("../../src/public/leadgen/designs/theme");
    client: typeof import("../../src/admin/leadgen/inspector/engine").inspectorClientScript;
    render: typeof import("../../src/admin/leadgen/inspector/engine").renderInspectorV2;
    groups: typeof import("../../src/admin/leadgen/dynamic/slots").dynInspectorGroups;
  };

// Do not normalize assets, substitute dependencies or rewrite HTML. Load the
// original catalogue, writers and presets from the same tree as the old shell.
export async function shells() {
  const temp = mkdtempSync(join(tmpdir(), "r7-shell-"));
  async function bundle<T>(dir: string, name: string, contents: string): Promise<T> {
    const outfile = join(temp, name + ".cjs");
    await build({
      absWorkingDir: api, outfile, bundle: true, format: "cjs", platform: "node",
      nodePaths: [join(api, "node_modules")], alias: { "cloudflare:workers": join(dir, "test/cloudflare-workers-shim.ts") },
      stdin: { resolveDir: dir, contents },
      plugins: [{ name: "expose-shell", setup(builder) {
        builder.onLoad({ filter: /\/public\/leadgen\/serve\.ts$/ }, ({ path }) => ({
          loader: "ts", contents: readFileSync(path, "utf8") + "\nexport { renderFunnelShell };",
        }));
      } }],
    });
    return createRequire(import.meta.url)(outfile);
  }
  try {
    const archive = execFileSync("git", ["archive", production + ":api", "src", "test/helpers", "test/cloudflare-workers-shim.ts"],
      { cwd: join(api, ".."), maxBuffer: 128 << 20 });
    execFileSync("tar", ["-xf", "-", "-C", temp], { input: archive });
    const render = `
      import { renderFunnelShell } from "./src/public/leadgen/serve";
      import { getFunnelDesign } from "./src/public/leadgen/designs/registry";
      import { renderSectionComponents } from "./src/public/leadgen/components/presets";
      export function fallback(nodes, design_overrides) {
        return renderSectionComponents(nodes, getFunnelDesign(null), {
          classic_studio: true, preview: true, headline_text: "Sample", continue_mode: "button", design_overrides,
        });
      }
      export function draw(input, theme = null) {
        return renderFunnelShell(input, getFunnelDesign(input.variant.funnel_design_id), {}, theme);
      }`;
    const live = await bundle<Renderer>(temp, "production", render);
    const current = await bundle<Renderer>(api, "candidate", render);
    const catalogue = await bundle<Catalogue>(temp, "catalogue", `
      export * from "./test/helpers/catalogue-edits";
      export * from "./test/helpers/catalogue-widgets";
      export * from "./test/helpers/catalogue-forms";
      export * from "./test/helpers/catalogue-panels";
      export * from "./src/admin/leadgen/inspector/catalogue.generated";
      export { inspectorClientScript as client, renderInspectorV2 as render } from "./src/admin/leadgen/inspector/engine";
      export { dynInspectorGroups as groups } from "./src/admin/leadgen/dynamic/slots";
      export { PICTURE_PX_MAX } from "./src/public/leadgen/dynamic/r6-p05/picture-size";
      export { dynQuoteAreas as quoteAreas } from "./src/public/leadgen/dynamic/registry";
      export { popupShapes, popupPanels } from "./src/public/leadgen/dynamic/l7/popups-model";
      export * as popup from "./src/public/leadgen/dynamic/r6-p09/model";
      export * as themes from "./src/public/leadgen/designs/theme";
      export { timerFormats } from "./src/public/leadgen/dynamic/r6-p12/types";
      export { savedThemeSample } from "./src/admin/leadgen/inspector/conformance";
      export * from "./src/public/leadgen/components/content-schema";
      export * from "./src/public/leadgen/designs/frames";
      export { themePresetResolveSnippet } from "./src/admin/leadgen/quotes-tabs/theme-preset-resolve";
      export { validateTheme } from "./src/public/leadgen/designs/theme";
      export { COMPONENT_CATALOG } from "./src/public/leadgen/components/registry";`);
    return { live: live.draw, current: current.draw, catalogue,
      oldFallback: live.fallback, fallback: current.fallback };
  } finally { rmSync(temp, { recursive: true, force: true }); }
}

export type ProductionCatalogue = Awaited<ReturnType<typeof shells>>["catalogue"];
