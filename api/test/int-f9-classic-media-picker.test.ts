// INT-F9b: L6b-31 renamed the media dialog's Library button. ui-section-studio.ts binds
// #lg-media-library-btn -> loadMediaList only in the inspector (V2) Studio, where L6b-31's own
// [data-picture-library] loader replaces it. The classic Studio's picker loads the library on open
// (openMediaPicker -> loadMediaList) with no button, so it is unaffected. This drives that path.
import { runInNewContext } from "node:vm";
import { afterAll, expect, it, vi } from "vitest";
import { renderSectionStudio, SECTION_STUDIO_SCRIPT } from "../src/admin/leadgen/ui-section-studio";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });

function fn(script: string, name: string): string {
  const start = script.indexOf("  function " + name + "(");
  const end = script.indexOf("\n  function ", start + 1);
  if (start < 0 || end < 0) throw new Error("Missing Studio function " + name);
  return script.slice(start, end);
}

it("opens the classic Studio picture picker with the Media library loaded", async () => {
  const page = renderSectionStudio({
    public_id: "classic", section_name: "Pictures", status: "active", activity: "", vertical: "",
    headline_text: "", subheadline_text: null, continue_mode: "button", address_validation_enabled: false,
    content: { components: [{ type: "ImageBlock", question_id: "hero", props: { source: "media", logoMediaId: "a.webp", alt: "A" } }] },
  }, { status: "ok", publishable: true, required_missing_total: 0, required_mapped_total: 0, required_fields_total: 0 },
  "", false, 0, false, []);
  expect(page).not.toContain("openAiPictures");
  // The page script is the live SECTION_STUDIO_SCRIPT binding this render selected (ui-section-studio.ts:3874-3879).
  const script = SECTION_STUDIO_SCRIPT;
  expect(fn(script, "openMediaPicker")).toContain("loadMediaList();");
  const start = page.lastIndexOf("<div ", page.indexOf('id="lg-media-picker"'));
  const end = page.indexOf("</body>");
  const document = miniDocument("<html><body>" + page.slice(start, end) + "</body></html>");
  document.createElement = (tag: string) => new MiniNode(tag);
  const fetch = vi.fn(async () => Response.json({ media: [{ storage_key: "2026/12/walk.webp", filename: "walk.webp" }] }));
  const names = ["clearChildren", "mediaSrc", "mediaPickerStatus", "renderMediaGrid", "loadMediaList", "openMediaPicker"];
  const open: (target: object) => void = runInNewContext(
    ["var mediaPickTarget = null;", ...names.map(name => fn(script, name)), "openMediaPicker"].join("\n"), { document, fetch });
  open({ input: new MiniNode("input") });
  expect(document.getElementById("lg-media-picker")!.className).toBe("lg-media-picker-overlay");
  expect(fetch).toHaveBeenCalledWith("/api/admin/media", expect.objectContaining({ credentials: "same-origin" }));
  await new Promise(resolve => setImmediate(resolve));
  const picks = document.getElementById("lg-media-picker-grid")!.querySelectorAll("[data-media-pick]");
  expect(picks.map(pick => pick.getAttribute("data-media-pick"))).toEqual(["2026/12/walk.webp"]);
});
