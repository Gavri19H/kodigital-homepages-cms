import { setImmediate as settle } from "node:timers/promises";
import { runInNewContext } from "node:vm";
import { expect, it, vi } from "vitest";
import { QUOTE_EDITOR_SCRIPT } from "../src/admin/leadgen/quotes-tabs/funnel";
import { miniDocument } from "./helpers/mini-dom";

const themeUrl = "/api/admin/leadgen/funnels/funnel/theme";
const presetUrl = "/api/admin/leadgen/themes/thm_saved";
const themeReads = ["GET " + themeUrl, "GET " + presetUrl];

function openFunnel(readPreset: () => Response) {
  const document = miniDocument(`
    <div id="lg-quote-editor" data-funnel-public-id="funnel" data-variant-public-id="arm">
      <select data-theme-key="typography.display_size"><option value="">Inherit</option><option value="xl">Extra large</option></select>
      <button id="lg-variant-save">Save</button><div id="lg-quote-error" hidden></div>
    </div>
    <script type="application/json" id="lg-quote-data">{"theme":{"theme":{"theme_id":"thm_saved"}}}</script>`);
  const requests: string[] = [];
  const putBodies: RequestInit["body"][] = [];
  const confirm = vi.fn((_question: string) => false);
  const fetch = async (url: string, init: RequestInit = {}) => {
    const method = init.method ?? "GET";
    if (method === "GET" && url === "/api/admin/leadgen/frame-template-records") return Response.json({ items: [] });
    requests.push(method + " " + url);
    if (method === "GET" && url === themeUrl) return Response.json({ theme: { theme_id: "thm_saved" } });
    if (method === "GET" && url === presetUrl) return readPreset();
    if (method === "PUT" && url === themeUrl) {
      putBodies.push(init.body);
      return Response.json({});
    }
    throw new Error("Unexpected request " + method + " " + url);
  };
  runInNewContext(QUOTE_EDITOR_SCRIPT, { document, window: { confirm, location: { hash: "" }, addEventListener() {} }, fetch });
  const size = document.querySelector('[data-theme-key="typography.display_size"]')!;
  const button = document.getElementById("lg-variant-save")!;
  return {
    requests, putBodies, confirm, button, size, error: document.getElementById("lg-quote-error")!,
    editSize() { size.value = "xl"; size.fire("change"); },
    async save() { button.click(); await settle(); },
  };
}

it("names the lost base text size and keeps the cancelled edit ready to save again", async () => {
  const ui = openFunnel(() => Response.json({ item: { typography: { base_px: 18 } } }));
  ui.editSize();
  await ui.save();
  expect(ui.confirm.mock.calls).toEqual([["Make a copy of the theme for this funnel without Base text size?"]]);
  expect(ui.requests).toEqual(themeReads);
  expect(ui.button.disabled).toBe(false);
  expect(ui.size.value).toBe("xl");

  ui.confirm.mockReturnValue(true);
  await ui.save();
  expect(ui.confirm).toHaveBeenCalledTimes(2);
  expect(ui.requests).toEqual([...themeReads, ...themeReads, "PUT " + themeUrl]);
  expect(ui.putBodies).toEqual(['{"theme_json":{"typography":{"display_size":"xl"},"version":1}}']);
});

it("sends the same PUT bytes without a question when every saved field fits", async () => {
  const ui = openFunnel(() => Response.json({ item: {
    roles: { accent: "#2468AC", page_bg: "#FFFFFF" },
    typography: { headline_font: "Roboto", display_size: "m" },
    controls: { corners: "rounded", field_look: "filled" },
  } }));
  await ui.save();
  expect(ui.requests).toEqual([]);
  ui.editSize();
  await ui.save();
  expect(ui.confirm).not.toHaveBeenCalled();
  expect(ui.requests).toEqual([...themeReads, "PUT " + themeUrl]);
  // Raw body captured from the same Funnel edit at 3cc5a06b.
  expect(ui.putBodies).toEqual(['{"theme_json":{"palette":{"accent":"#2468AC","page_background":"#FFFFFF"},"typography":{"display_size":"xl","display":"roboto"},"scales":{"radius":"soft"},"field_defaults":{"look":"filled"},"version":1}}']);
});

it("asks once with all the uncarried settings on the record", async () => {
  const ui = openFunnel(() => Response.json({ item: {
    typography: { headline_font: "Newsreader", font_media: "fonts/head.woff2", headline_px: 36, headline_weight: 700 },
    dyn: { shape: { radius_px: 0 }, motion: {} },
    spacing: "cozy",
  } }));
  ui.editSize();
  await ui.save();
  expect(ui.confirm.mock.calls).toEqual([
    ["Make a copy of the theme for this funnel without Headline font, Uploaded font, Headline size, Headline weight, Shapes, Spacing label?"],
  ]);
  expect(ui.requests).toEqual(themeReads);
});

it.each([
  ["a rejected request", () => { throw new Error("offline"); }],
  ["a failed HTTP status", () => Response.json({ item: {} }, { status: 503 })],
  ["unreadable JSON", () => new Response("{")],
  ["a missing item", () => Response.json({})],
] as const)("keeps the existing preset read error and sends no PUT for %s", async (_reason, readPreset) => {
  const ui = openFunnel(readPreset);
  ui.editSize();
  await ui.save();
  expect(ui.requests).toEqual(themeReads);
  expect(ui.confirm).not.toHaveBeenCalled();
  expect(ui.error.textContent).toBe("Couldn’t load the preset — the change was not applied.");
});
