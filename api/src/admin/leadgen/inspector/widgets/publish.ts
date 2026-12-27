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
      then: existing("#lg-publish-confirm"),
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
    slot.closest('[data-insp-control]').querySelector('.form-label').hidden = true;

    function namedGroup(node, site, attribute, tag) {
      var group = document.createElement(tag);
      group.setAttribute(attribute, '');
      group.className = 'form-group';
      if (tag === 'div') {
        group.setAttribute('role', 'group');
        group.setAttribute('aria-label', site);
      }
      var caption = document.createElement('span');
      caption.className = 'form-label';
      caption.textContent = site;
      group.appendChild(caption);
      node.parentNode.insertBefore(group, node);
      group.appendChild(node);
      return group;
    }

    Array.prototype.forEach.call(list.querySelectorAll('[data-site-id]'), function (row) {
      var label = row.querySelector('.lg-check');
      var slug = row.querySelector('[data-site-slug]');
      var analytics = row.querySelector('[data-site-analytics]');
      var save = row.querySelector('[data-save-activation]');
      var deactivate = row.querySelector('[data-deactivate]');
      var site = label.textContent.trim();
      slug.setAttribute('aria-label', 'Address for ' + site);
      var fields = [label, namedGroup(slug, site, 'data-publish-address', 'label')];
      if (analytics) {
        var field = analytics.parentNode;
        analytics.setAttribute('aria-label', field.querySelector('label').textContent + ' (' + site + ')');
        field.querySelector('label').textContent = site;
        field.setAttribute('data-publish-analytics', '');
        fields.push(field);
      }
      slot.appendChild(label);
      var heading = document.createElement('span');
      heading.className = 'form-label';
      heading.textContent = site;
      row.insertBefore(heading, save);

      row.addEventListener('click', function (event) {
        var action = event.target;
        if (action !== save && action !== deactivate) return;
        if (save.disabled || deactivate.disabled) { event.stopPropagation(); return; }
        // The delegated handler reads these exact nodes under its own row.
        // Return them to their catalogue slots as soon as this click has bubbled.
        var homes = fields.map(function (field) {
          var home = field.parentNode;
          var marker = home.insertBefore(document.createTextNode(''), field);
          row.appendChild(field);
          return function () { home.insertBefore(field, marker); home.removeChild(marker); };
        });
        // FIX-X8: a real click runs microtasks between listeners, so a microtask restore ran before the list's own
        // handler (reading the site switch under the row: "Cannot read properties of null (reading 'checked')").
        // Restore when the click reaches the window, after that handler; the timer covers a click stopped earlier.
        var restored = false;
        function restoreFields() {
          if (restored) return;
          restored = true;
          window.removeEventListener('click', restoreFields);
          homes.forEach(function (restore) { restore(); });
        }
        window.addEventListener('click', restoreFields);
        setTimeout(restoreFields, 0);
      });
    });

    // The catalogue supplies these captions and notes; keep the original Analytics
    // description available to assistive technology through aria-describedby.
    var help = document.getElementById('lg-site-analytics-help');
    if (help) help.hidden = true;
    var branding = document.querySelector('[data-publish-branding]');
    if (branding) {
      branding.querySelector('h3').hidden = true;
      branding.querySelector('p.form-help').hidden = true;
    }
    Array.prototype.forEach.call(document.querySelectorAll('[data-branding-site]'), function (site) {
      var link = site.querySelector('a');
      if (link) namedGroup(link, site.querySelector('h4').textContent, 'data-publish-settings-link', 'div');
    });
    // The existing Publish tab starts the read-only branding loader on activation.
    var panel = document.querySelector('[data-panel="activation"]');
    var publish = document.getElementById('lg-publish-goto');
    if (publish && panel && !panel.classList.contains('active')) publish.click();
  }
`;
