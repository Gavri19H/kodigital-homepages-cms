// INT-F9b: L6b-31 (e23e97f6) renamed the media dialog's Library button from #lg-media-library-btn to
// [data-picture-library]. The Plan cards picture row (dynamic/l9/inspector-plans.ts) must still open
// the dialog's Library tab and press its Library button, like Upload does.
import { studioEvents } from "./helpers/mini-dom";
import { runInNewContext } from "node:vm";
import { afterAll, expect, it, vi } from "vitest";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { renderSectionStudio } from "../src/admin/leadgen/ui-section-studio";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { CHECKOUT_DEFAULTS, projectCheckout } from "../src/public/leadgen/dynamic/l9/model";
import { mediaUrl } from "../src/public/view-models/media-url";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });

const entry = "part-plan-cards";
const offer = "lgpo_01ARZ3NDEKTSV4RRFFQ69G5FAV";

function plans() {
  const normalized = projectCheckout({ props: { source: { offer },
    show: { ...CHECKOUT_DEFAULTS.show, payment: false }, products: ["four_week", "one_week"], picked_first: "four_week",
    items: { four_week: { name: "Four weeks", media: "2026/12/walk.webp", media_alt: "A walk" } } } });
  return { type: "Checkout", question_id: "walk_checkout", ...normalized };
}

// The real Studio media dialog (as fbc-4-14-picture-beforeafter-bindings.test.ts extracts it).
function studioDialog(): MiniNode {
  const ctx = { sectionPublicId: "plans", quoteId: null, live: true };
  const studio = renderSectionStudio({
    public_id: "plans", section_name: "Plans", status: "active", activity: "", vertical: "",
    headline_text: "", subheadline_text: null, continue_mode: "button", address_validation_enabled: false,
    content: { components: [] },
  }, { status: "ok", publishable: true, required_missing_total: 0, required_mapped_total: 0, required_fields_total: 0 },
  "", false, 0, true, [], ctx);
  const start = studio.lastIndexOf("<div ", studio.indexOf('id="lg-media-picker"'));
  const end = studio.lastIndexOf("<div ", studio.indexOf('id="lg-new-shared-value-modal"'));
  return miniDocument(studio.slice(start, end)).getElementById("lg-media-picker")!;
}

it("presses the dialog's Library (and Upload) from a plan's picture row", async () => {
  ensureDynamicRegistered();
  const part = plans();
  const html = renderInspectorV2({ quoteId: null, sectionPublicId: null, live: true }, { entries: [entry] });
  const document = miniDocument("<html><head></head><body>" + html + "</body></html>");
  const dialog = studioDialog();
  document.body!.appendChild(dialog);
  const window = { addEventListener() {}, location: new URL("https://studio.example/admin/leadgen/sections/edit?inspector=2"),
    __LG_INSPECTOR__: undefined as unknown as { select(part: object): void; studio?: object },
    __LG_STUDIO_DYN__: { _groups: {} as Record<string, unknown>, group(id: string, impl: unknown) { this._groups[id] = impl; } } };
  const fetch = vi.fn(async () => Response.json({ auctions: [], offers: [{ id: offer, name: "Walking plans", products: [
    { key: "one_week", name: "One week", addon: false }, { key: "four_week", name: "Four weeks", addon: false },
  ], price_lists: [] }] }));
  const openMediaPicker = vi.fn();
  const state = { content: { components: [part] }, public_id: null, answer_maps: [] };
  const scope = { window, document, location: window.location, URLSearchParams, Event, console, fetch, mediaSrc: mediaUrl, state, openMediaPicker };
  runInNewContext(dynInspectorGroups().find(group => group.key === "checkout")!.script, scope);
  runInNewContext(inspectorClientScript(), scope);
  const client = window.__LG_INSPECTOR__;
  client.studio = { ...studioEvents, selected: () => part, state: () => state, afterModelChange: vi.fn() };
  client.select(part);
  await new Promise(resolve => setImmediate(resolve));
  client.select(part); // as fbc-9a-36: the second select draws the selected plan's detail rows
  const panel = document.querySelector('[data-insp-entry="' + entry + '"]')!;
  const picture = panel.querySelector('[data-insp-control="' + entry + '/content/one-plan-more-settings-4-week/picture"]')!;
  const buttons = picture.querySelectorAll("button");
  expect(buttons.map(button => button.textContent)).toEqual(["Upload", "Library", "Create with AI", "Remove"]);

  const library = dialog.querySelector("[data-picture-library]")!;
  const upload = dialog.querySelector("[data-ai-upload]")!;
  const tab = document.getElementById(library.closest('[role="tabpanel"]')!.getAttribute("aria-labelledby")!)!;
  const pressed = { library: vi.fn(), upload: vi.fn(), tab: vi.fn() };
  library.addEventListener("click", pressed.library);
  upload.addEventListener("click", pressed.upload);
  tab.addEventListener("click", pressed.tab);
  buttons.find(button => button.textContent === "Library")!.click();
  expect(openMediaPicker).toHaveBeenCalledOnce();
  expect(pressed.tab).toHaveBeenCalledOnce();
  expect(pressed.library).toHaveBeenCalledOnce();
  buttons.find(button => button.textContent === "Upload")!.click();
  expect(pressed.upload).toHaveBeenCalledOnce();
});
