// FIX-X8 (release blockers). The Chromium drives are in the evidence folder (B/R6/X8/drive/x8.mjs, pics.mjs,
// picsave.mjs); these checks pin the wiring they rely on.
//  1) C-30 "Pictures: Create with AI": every picture row of the new editor shows Upload / Library / Create with AI,
//     each opening the one picker; Picture answers › Pictures binds the answer picked in the Answers table.
//  2) Event plan: a grid/cell edit stays an inspector edit (Save writes it); the two Grid readouts have providers.
//  3) Publish: a row's Save keeps the site switch under its row until the Activation list's own handler has run.
import { describe, expect, it } from "vitest";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/adapter";
import "../src/admin/leadgen/inspector/widgets";
import { renderActivationPanel } from "../src/admin/leadgen/quotes-tabs/activation";
import { PUBLISH_EDITOR_SCRIPT_V2 } from "../src/admin/leadgen/quotes-tabs/funnel";
import { miniDocument } from "./helpers/mini-dom";
import { publishFieldsScript } from "../src/admin/leadgen/inspector/widgets/publish";
import { QUOTE_OFFER_SCREENS_SCRIPT } from "../src/admin/leadgen/inspector/quote-offer-screens";
import { part as eventPlan } from "../src/admin/leadgen/inspector/spec/offer-screens/scr-event-plan";

function widgetScript(id: string): string {
  const def = inspectorWidgets().find(item => item.id === id);
  if (!def || def.source.kind !== "script") throw new Error(id + " has no script");
  return def.source.script;
}

describe("FIX-X8 1: every picture row opens the one picker with Upload / Library / Create with AI", () => {
  const script = widgetScript("ai-pictures");
  it("single-button picture rows get the three buttons (screen background, avatar, plan, logos, binary, media)", () => {
    for (const selector of ["[data-insp-media-choose]", "[data-flow-pick]", "[data-p10-rating-pick-picture]",
      "[data-l9-choose]", "[data-p06-logo-pick]", "[data-binary-pick]", "[data-l6-picture-pick]"]) {
      expect(script, selector).toContain(selector);
    }
    expect(script).toContain("['Upload', '[data-ai-upload]'], ['Library', '[data-picture-library]'], ['Create with AI', '[data-ai-create]']");
    expect(script).toContain("if (dialog) mountPictureRowActions(dialog);");
  });
  it("the review photo rows add Create with AI beside Upload and Library", () => {
    expect(script).toContain("'[data-r6-review-photo-pick]'");
  });
  it("Picture answers › Pictures is per answer: picking an answer row binds it", () => {
    expect(script).toContain("if (id === prefix + 'pictures' && entry) selectAnswerRows(entry, 'part-picture-answers');");
    expect(script).toContain("var index = Array.prototype.indexOf.call(rows, row);");
    expect(script).toContain("inspector.populate(entryId, node, { owner: 'part', row: index, answerDetails: true });");
    expect(script).toContain("entry.addEventListener('click', selectRow);");
  });
});

describe("FIX-X8 2: Event plan edits reach Save; its readouts list the funnel", () => {
  it("a plan-only change of the Connectors area keeps the saved record as the baseline", () => {
    expect(QUOTE_OFFER_SCREENS_SCRIPT).toContain("var planOnly = loadedArea && others(next) === others(seen);");
    expect(QUOTE_OFFER_SCREENS_SCRIPT).toContain("if (planOnly) return;");
  });
  it("each computed Grid readout of Event plan has a provider on the funnel editor", () => {
    const describes = Object.values(eventPlan.bindings)
      .filter(binding => binding.kind === "readonly" && binding.source === "computed" && !binding.path)
      .map(binding => (binding as { describe: string }).describe);
    expect(describes.sort()).toEqual(["question_key", "report_name"]);
    for (const name of describes) expect(QUOTE_OFFER_SCREENS_SCRIPT, name).toContain(`inspector.readonly('${name}',`);
  });
});

describe("FIX-X8 3: Publish row Save", () => {
  it("keeps each site's fields beside the Save that submits them (Launch 4cee1a05b)", () => {
    const sites = ["east", "west"].map((id, i) => ({
      site_id: id, site_name: id, activated: true, enabled: !i, slug: id, domain: null,
      preview_url: "/lg/" + id, settings_overrides_json: { ga4_measurement_id: "G-" + id },
    }));
    const doc = miniDocument(renderActivationPanel({ quote_id: "q", sites }, "", true));
    for (const site of sites) {
      const row = doc.querySelector(`#lg-activation-list details[data-site-id="${site.site_id}"]`)!;
      expect(row.querySelectorAll("[data-save-activation]")).toHaveLength(1);
      expect(row.querySelector("[data-site-enabled]")!.hasAttribute("checked")).toBe(site.enabled);
      expect(row.querySelector("[data-site-slug]")!.getAttribute("value")).toBe(site.slug);
      expect(row.querySelector("[data-site-analytics]")!.getAttribute("value")).toBe("G-" + site.site_id);
    }
    expect(publishFieldsScript).not.toContain("homes.forEach");
    expect(publishFieldsScript).not.toContain("restoreFields");
    const save = PUBLISH_EDITOR_SCRIPT_V2.split("if (el.hasAttribute('data-save-activation')) {")[1]!.split("}).then(function (r)")[0]!;
    for (const field of ["enabled", "slug", "analytics"]) expect(save).toContain(`row.querySelector('[data-site-${field}]')`);
    expect(save).toContain("var payload = { enabled: enabled, slug: slug }");
    expect(save).toContain("payload.settings_overrides =");
    expect(save).toContain("reviewSiteSave(siteId, payload");
    expect(save).toContain("body: JSON.stringify(payload)");
    expect(save).toContain("'/activation/' + encodeURIComponent(siteId)");
    expect(save).toContain("method: 'PUT'");
    expect(save).toContain("body: request.body");
  });
});

describe("FIX-X8 round 2: sizes checked after an upload; a picture choice waits for its picture", () => {
  const pictures = widgetScript("ai-pictures");
  it("Upload on the Picture row uploads that row's picture, then the picker shows its size against the box and its crop", () => {
    expect(widgetScript("media")).toContain("dialog.chooseLibraryFiles(true);");
    expect(pictures).toContain("if (slot.showPictureChecks) slot.showPictureChecks(target);");
    expect(pictures).toContain("document.querySelector('iframe.studio-preview-canvas')");
    expect(pictures).toContain("target.input.closest('[data-insp-entry=\"part-picture\"]')");
  });
  it("Avatar shows › A picture and Background › An image write nothing and refuse nothing until a picture is picked", () => {
    expect(widgetScript("r6-p10-3")).toContain("if (pictureNotChosen(slot)) return;");
    const flow = inspectorWidgets().map(def => def.source.kind === "script" ? def.source.script : "").join("\n");
    expect(flow).not.toContain("invalid(view, 'Pick a background image from the media library.')");
    expect(flow).toContain("Pick a background image from the media library. Nothing changes until you pick one.");
  });
});
