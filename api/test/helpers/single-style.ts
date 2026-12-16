import type { Field } from "../../src/public/leadgen/dynamic/exact-style/fields";
import type { StyleRow } from "../../src/admin/leadgen/inspector/style-matrix/model";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildSync } from "esbuild";
import { production } from "./live-shell";

type Published = Pick<typeof import("../../src/public/leadgen/serve"),
    "serveFunnelShell" | "renderVariantSectionsHtml" | "dynamicPageCss"> & {
  admin: typeof import("../../src/admin/router").default;
  getFunnelDesign: typeof import("../../src/public/leadgen/designs/registry").getFunnelDesign;
  renderQuoteFrame: typeof import("../../src/public/leadgen/designs/frame").renderQuoteFrame;
  funnelChromeCss: typeof import("../../src/public/leadgen/designs/default-funnel/styles").funnelChromeCss;
};
let published: Published | undefined;

// A chip can mean "inherit", a responsive preset, or a theme token. Take
// its actual computed values from the published renderer and preview route.
// Neither side of this comparison ever hand-writes a stored style record.
export function publishedStyles(): Published {
  if (published) return published;
  const api = join(import.meta.dirname, "../..");
  const root = mkdtempSync(join(tmpdir(), "r7-presets-"));
  try {
    const archive = execFileSync("git", ["archive", production + ":api", "src", "test/cloudflare-workers-shim.ts"],
      { cwd: join(api,".."), maxBuffer: 128 << 20 });
    execFileSync("tar", ["-xf", "-", "-C", root], { input: archive });
    const outfile = join(root, "published.cjs");
    buildSync({
      absWorkingDir: api, outfile, bundle: true, format: "cjs", platform: "node",
      nodePaths: [join(api, "node_modules")], alias: { "cloudflare:workers": join(root, "test/cloudflare-workers-shim.ts") },
      stdin: { resolveDir: root, contents: `
        export { default as admin } from "./src/admin/router";
        export { serveFunnelShell, renderVariantSectionsHtml, dynamicPageCss } from "./src/public/leadgen/serve";
        export { getFunnelDesign } from "./src/public/leadgen/designs/registry";
        export { renderQuoteFrame } from "./src/public/leadgen/designs/frame";
        export { funnelChromeCss } from "./src/public/leadgen/designs/default-funnel/styles";` },
    });
    return published = createRequire(import.meta.url)(outfile) as Published;
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

// Compare CSS longhands, including implicit sides set by a shorthand.
// Use this same decomposition to find intersecting editor controls and
// to check every affected side in the browser.
export function longhands(property: string): string[] {
  const sides = ["top", "right", "bottom", "left"];
  const stroke = ["color", "width", "style"];
  if (property === "border-radius") return ["top-left", "top-right", "bottom-right", "bottom-left"].map(c => "border-" + c + "-radius");
  if (property === "gap") return ["row-gap", "column-gap"];
  if (property === "border") return sides.flatMap(side => stroke.map(key => "border-" + side + "-" + key));
  if (stroke.some(key => property === "border-" + key)) return sides.map(side => "border-" + side + property.slice(6));
  if (sides.some(side => property === "border-" + side)) return stroke.map(key => property + "-" + key);
  for (const name of ["margin", "padding", "inset"]) {
    const edge = (side: string) => name === "inset" ? side : name + "-" + side;
    if (property === name) return sides.map(edge);
    if (property === name + "-block") return ["top", "bottom"].map(edge);
    if (property === name + "-inline") return ["left", "right"].map(edge);
  }
  return [property];
}

// Expected declarations are independent of the CSS compiler. Require the
// property and its value together, including zero, reset choices and media
// units. A matching number in a selector or unrelated rule cannot pass.
type Probe = { value: unknown; declaration: string };
const names: Record<string, string> = {
  above: "margin-top", below: "margin-bottom", offset: "inset-block-start", corners: "border-radius",
  size: "font-size", weight: "font-weight", spacing: "letter-spacing", ratio: "aspect-ratio",
  duration: "animation-duration", delay: "animation-delay", distance: "--lg-travel",
};
export function* probes(field: Field, row: StyleRow): Generator<Probe> {
  const { key } = field;
  const svg = ["progress", "line", "rect", "point", "area"].includes(row.surface);
  const property = names[key] ?? key.replace(/Desktop$/, "").replace(/[A-Z]/g, m => "-" + m.toLowerCase());
  const probe = (value: unknown, name: string, css: unknown = value) => ({ value, declaration: name + ":" + css + "!important" });
  switch (field.input) {
    case "length":
      for (const length of ["37.5px", "63%"]) yield row.surface === "point"
        ? probe(length, "r", "calc(" + length + " / 2)") : probe(length, property);
      return;
    case "number":
      for (const n of new Set([37, field.min === undefined || field.min < 0 ? -3 : field.min])) {
        if (key === "opacity") yield probe(n, "opacity", n / 100);
        else if (key === "borderWidth" && svg) yield probe(n, "stroke-width", n + "px");
        else if (key === "corners" && row.surface === "rect") yield probe(n, "rx", n + "px");
        else yield probe(n, property, String(n) + (field.unit ?? ""));
      }
      return;
    case "colour": {
      const name = key === "background" ? (svg ? "fill" : "background-color")
        : key === "border" ? (svg ? "stroke" : "border-color") : row.surface === "glyph" ? "fill" : "color";
      yield probe({ hex: "#145acc", alpha: 100 }, name, "#145acc");
      yield probe({ hex: "#145acc", alpha: 35 }, name, "rgb(20 90 204 / 35%)");
      return;
    }
    case "shadow":
      yield probe("none", "box-shadow");
      yield probe({ hex: "#145acc", alpha: 100, x: 2, y: 7, blur: 8, spread: 1, inset: false },
        "box-shadow", "2px 7px 8px 1px #145acc");
      return;
    case "place":
      yield probe({ x: 37, y: 61 }, row.target?.backgroundImage ? "background-position" : "object-position", "37% 61%");
      return;
    case "choice":
      for (const item of Object.keys(field.choices!)) {
        switch (key) {
          case "align":
            yield row.surface === "glyph" ? probe(item, "text-anchor", item === "right" ? "end" : item === "center" ? "middle" : "start")
              : probe(item, "text-align", item === "stretch" ? "justify" : item);
            break;
          case "vertical": yield probe(item, "align-self"); break;
          case "position": yield probe(item, "position", item === "flow" ? "static" : item.startsWith("sticky") ? "sticky" : "fixed"); break;
          case "capitals": yield probe(item, "text-transform"); break;
          case "motion": yield probe(item, "animation-name", item === "none" ? item : "lg-exact-" + item); break;
          case "easing": yield probe(item, "animation-timing-function"); break;
          case "fit":
            if (!row.target?.backgroundImage) yield probe(item, "object-fit");
            else {
              const sizes: Record<string, string> = { none: "auto", fill: "100% 100%", contain: "contain", cover: "cover", "scale-down": "auto" };
              yield probe(item, "background-size", sizes[item]);
            }
            break;
          case "borderStyle":
            if (!svg) yield probe(item, "border-style");
            else if (item === "none") yield probe(item, "stroke");
            else yield probe(item, row.surface === "progress" ? "--lg-progress-pattern" : "stroke-dasharray",
              item === "dashed" ? "6 4" : item === "dotted" ? "1 3" : "none");
            break;
          default: throw Error("Unprobed choice " + key);
        }
      }
  }
}
