import { escapeHtml } from "../../../templates/layout";
import { jsonForScriptTag } from "../../dynamic/l11/connectors-ui";
import { CATALOGUE } from "../catalogue.generated";
import { allControlsOf } from "../engine";
import { createControlRenderer, renderTabStrip } from "../render";
import type { Binding, ControlId, SpecFile } from "../types";

const entries = ["existing-funnels", "fn-check"] as const;
export const EXISTING_SAVE_ACTION = "existing-save";
export const EXISTING_WHAT_YOU_SEE = "existing-funnels:what-you-see";

const existing = "existing-funnels/";
const check = "fn-check/";
export const sourceSwitch = existing + "when-it-opens/show-where-each-setting-comes-from-theme-template-or-the-par";
export const lockedFields = existing + "protected/locked-on-live-sections";
export const unlock = existing + "protected/btns-2";
export const asksFirst = existing + "protected/asks-first";
export const changesWaiting = existing + "when-you-save/changes-waiting-to-save";
export const fixMode = check + "live-funnels/fix-one-click";

export const checkLists = {
  blocks: check + "blocks/publishing-is-blocked-by",
  payments: check + "blocks/payment-checks",
  warnings: check + "warnings/shown-but-publishing-is-allowed",
  timer: check + "warnings/also-warned",
  live: check + "live-funnels/also-shown-before-publishing-a-live-funnel",
} as const;

const bindings: Record<ControlId, Binding> = {
  [existing + "when-you-save/save"]: { kind: "action", action: EXISTING_SAVE_ACTION },
  [existing + "when-it-opens/what-you-see"]: { kind: "readonly", source: "computed", describe: EXISTING_WHAT_YOU_SEE },
  // The engine mounts this operator preference on the native switch and persists genuine changes.
  [sourceSwitch]: { kind: "action", action: "show-setting-sources" },
  [lockedFields]: { kind: "widget", widget: "r6-p15", owner: "section", covers: [lockedFields], owns: [] },
  [unlock]: { kind: "action", action: "unlock-selected-field" },
  [asksFirst]: { kind: "readonly", source: "usage", describe: asksFirst },
  [changesWaiting]: { kind: "readonly", source: "computed", describe: changesWaiting },
  [fixMode]: {
    kind: "scalar", key: "KR6-P15-02", path: "fix_mode", owner: "quote-area:check_preferences",
    absentOption: "Only when I click", valueMap: [{ option: "Only when I click", stored: "click" }, { option: "Never automatic", stored: "manual" }],
  },
};
for (const id of Object.values(checkLists)) bindings[id] = { kind: "readonly", source: "check", describe: id };

export const spec: SpecFile = {
  lane: "1", entries, bindings,
  pending: allControlsOf(entries).filter(id => !Object.hasOwn(bindings, id)),
};

// The quote's V2 Templates host already owns the page's inspector and Save button.
// Install the catalogue panels there before the engine indexes the DOM. Their widgets
// mount existing editor blocks on the client; a standalone saved theme has no quote host.
export function quoteScreensScript(): string {
  const render = createControlRenderer();
  // FIX-X4 (B3): the rest of the "Funnel tools" group (Pop-ups, Visits and links, Analytics) join their siblings here:
  // their widgets mount this page's own Pop-ups / Flow blocks and its Analytics tab. Publish is drawn by the page's
  // host with the Activation tab as its home (quote-offer-screens.ts).
  const screens = ["fn-board", "fn-ab", "fn-values", "fn-check", "fn-popups", "fn-visits", "fn-analytics"].map(id => {
    const source = CATALOGUE.find(item => item.id === id)!;
    // Keep catalogue IDs stable for saved bindings. Use the shorter names on the quote page.
    const entry = id === "fn-popups" ? {
      ...source, tabs: ["Opens", "When", "Where"],
      controls: source.controls.map(c => ({ ...c, tab: c.tab === "Where and how often" ? "Where" : c.tab,
        label: c.label === "Pop-ups in this funnel" ? "Pop-up rules" : c.label })),
    } : id === "fn-values" ? {
      ...source, controls: source.controls.map(c => c.id === "fn-values/timer/at-zero-set-where-it-lives-today-read-only-here"
        ? { ...c, label: "Used at zero" } : c),
    } : source;
    const tabs = entry.tabs.map((tab, i) => {
      const controls = entry.controls.filter(control => control.tab === tab).map(render).join("");
      return `<section data-insp-tab="${escapeHtml(tab)}"${i ? " hidden" : ""}>${controls}</section>`;
    });
    return { id, name: entry.name, html: renderTabStrip(entry, false) + tabs.join("") };
  });
  return `(function () {
    var host = document.querySelector('[data-insp-templates-host]');
    if (!host) return;
    var root = host.querySelector('[data-insp-root]'), nav = host.querySelector('[data-insp-screens]');
    // These native blocks own their Save actions. The quote host's record is a screen,
    // while the standalone widget can also mount from a part or from another editor.
    var boot = document.getElementById('lg-inspector-bootstrap'), data = JSON.parse(boot.textContent);
    Object.keys(data.bindings).forEach(function (id) {
      var binding = data.bindings[id];
      if ((id.indexOf('fn-board/') === 0 || id.indexOf('fn-ab/') === 0) && !binding.owner &&
          (binding.widget === 'funnel-board' || binding.widget === 'funnel-ab')) binding.owner = 'screen';
      // FIX-X4: Publish's rows are this page's Activation block (its own Save / Deactivate), no record of their own.
      if (id.indexOf('fn-publish/') === 0 && !binding.owner && binding.widget === 'publish') binding.owner = 'screen';
    });
    boot.textContent = JSON.stringify(data);
    var style = document.createElement('style');
    style.textContent = '[data-insp-templates-host].active [data-insp-widget-slot] > .lg-qpanel{display:block}';
    host.appendChild(style);
    ${jsonForScriptTag(screens)}.forEach(function (screen) {
      if (root.querySelector('[data-insp-entry="' + screen.id + '"]')) return;
      var button = document.createElement('button');
      button.type = 'button';
      button.className = 'btn btn-secondary btn-sm';
      button.setAttribute('data-insp-screen', screen.id);
      button.setAttribute('aria-pressed', 'false');
      button.textContent = screen.name;
      nav.appendChild(button);
      var panel = document.createElement('div');
      panel.setAttribute('data-insp-entry', screen.id);
      panel.hidden = true;
      panel.innerHTML = screen.html;
      root.appendChild(panel);
    });
  }());`;
}
