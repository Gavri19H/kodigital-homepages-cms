import { registerInspectorWidget } from "../adapter";
import type { LegacyUse } from "../types";

// Activation is rendered and populated by the quote editor. Its delegated Save and
// Deactivate handlers live on #lg-activation-list (quotes-tabs/funnel.ts:4903).
// The inspector has no record to collect for these controls.
function existing(selector: string): LegacyUse {
  return { roots: [selector], populate: "", collect: "", direct: true };
}

registerInspectorWidget({
  id: "publish", lane: "10", owns: [],
  source: {
    kind: "legacy-dom", selector: "#lg-activation-list", populate: "", collect: "",
    uses: {
      sites: {
        ...existing("#lg-activation-list [data-empty-activation]"),
        populate: "populatePublishSites", fill: ["slot"],
      },
      address: existing("[data-publish-address]"),
      visitors: existing("#lg-activation-list [data-preview-url]"),
      actions: existing("#lg-activation-list"),
      analytics: existing("[data-publish-analytics]"),
      branding: existing("[data-publish-branding]"),
      "site-settings": existing("[data-publish-settings-link]"),
      then: { ...existing("#lg-publish-confirm"), populate: "populatePublishQuestion", fill: ["slot"] },
      check: existing("#lg-publish-check"),
      status: existing("#lg-publish-status"),
    },
  },
});

export const publishFieldsScript = `
  function populatePublishSites(slot) {
    var list = document.getElementById('lg-activation-list');
    if (!list || list.inspectorPublishReady) return;
    list.inspectorPublishReady = true;
    // The rows stand in the list itself; this place only holds "No sites available."
    var control = slot.closest('[data-insp-control]');
    control.querySelector('.form-label').hidden = true;
    control.hidden = !!list.querySelector('[data-site-id]');
    // The existing Publish tab starts the read-only branding loader on activation.
    var panel = document.querySelector('[data-panel="activation"]');
    var publish = document.getElementById('lg-publish-goto');
    if (publish && panel && !panel.classList.contains('active')) publish.click();
  }
  // Live funnel holds the question before publishing. The style hides this line while the question stands.
  function populatePublishQuestion(slot) {
    if (slot.inspectorPublishEmpty) return;
    var control = slot.closest('[data-insp-control]');
    var label = control && control.querySelector('.form-label');
    if (label) label.hidden = true;
    var line = slot.inspectorPublishEmpty = document.createElement('p');
    line.setAttribute('data-publish-empty', '');
    line.textContent = 'Save a site to publish.';
    slot.appendChild(line);
  }
`;
