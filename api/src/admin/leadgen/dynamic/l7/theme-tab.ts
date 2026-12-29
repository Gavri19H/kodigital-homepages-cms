import type { DynThemeTab } from "../slots";
import { escapeHtml } from "../../../templates/layout";
import { getFunnelDesign } from "../../../../public/leadgen/designs/registry";
import { resolveTokens, type ThemeRecord } from "../../../../public/leadgen/designs/theme";
import type { ThemeRecordDyn } from "../../../../public/leadgen/designs/theme-dyn";
import { popupThemeValues } from "../../../../public/leadgen/dynamic/l7/theme-popups";

function radioGroup(label: string, name: string, selected: string, options: Record<string, string>): string {
  return `<fieldset><legend>${label}</legend><div data-l7-popup-choices>${Object.entries(options).map(([value, text]) =>
    `<label><input type="radio" name="${name}" value="${value}"${value === selected ? " checked" : ""}> ${text}</label>`,
  ).join("")}</div></fieldset>`;
}

const styles = `<style>
  [data-l7-popup-settings] { display:grid; gap:.85rem; margin-block:1rem; }
  [data-l7-popup-settings] fieldset { border:0; padding:0; margin:0; min-width:0; }
  [data-l7-popup-settings] legend { font-weight:600; padding:0; margin-bottom:.25rem; }
  [data-l7-popup-choices] { display:flex; flex-wrap:wrap; column-gap:1rem; row-gap:.25rem; }
  [data-l7-popup-settings] input[type="range"] { display:block; width:min(100%, 16rem); }
  [data-l7-popup-settings] input[type="number"] { display:block; width:5rem; }
  [data-l7-popup-settings] figure { margin:0; }
  [data-l7-popup-preview] { position:relative; display:grid; place-items:center; overflow:hidden; height:8rem;
    max-width:16rem; background:var(--l7-preview-page); border:1px solid var(--l7-preview-border); }
  [data-l7-popup-preview]:not([data-shape="toast"])::before { content:""; position:absolute; inset:0;
    background:color-mix(in srgb, var(--lg-dyn-role-text_primary, black) var(--l7-preview-backdrop), transparent); }
  [data-l7-popup-preview] > div { position:relative; box-sizing:border-box; width:65%; height:60%;
    background:var(--l7-preview-card); border:1px solid var(--l7-preview-border);
    border-radius:var(--l7-preview-corner, 0); }
  [data-l7-popup-preview][data-shape="sheet"] > div, [data-l7-popup-preview][data-shape="sheet_card"] > div { align-self:end; width:100%;
    border-radius:var(--l7-preview-corner, 0) var(--l7-preview-corner, 0) 0 0; }
  [data-l7-popup-preview][data-shape="side_drawer"] > div { justify-self:end; height:100%; width:65%; }
  [data-l7-popup-preview][data-shape="toast"] > div { align-self:end; height:24%; margin-bottom:.5rem; }
  [data-l7-popup-preview][data-corner="small"] > div { --l7-preview-corner:var(--l7-preview-radius-sm); }
  [data-l7-popup-preview][data-corner="medium"] > div { --l7-preview-corner:var(--l7-preview-radius-md); }
  [data-l7-popup-preview][data-corner="large"] > div { --l7-preview-corner:var(--l7-preview-radius-xl); }
  [data-l7-popup-preview][data-shadow="soft"] > div { box-shadow:var(--l7-preview-shadow-sm); }
  [data-l7-popup-preview][data-shadow="strong"] > div { box-shadow:var(--l7-preview-shadow-lg); }
</style>`;

function render(theme: ThemeRecord & ThemeRecordDyn): string {
  const settings = popupThemeValues(theme.dyn?.popups ?? {});
  // The theme manager's funnel canvas is in an iframe. Resolve the theme
  // tokens here so this outline can use them in the settings panel.
  const { roles, design: { radius, shadow } } = resolveTokens(getFunnelDesign(), null, null, theme);
  const previewColors = `--l7-preview-page:${roles.page_background};--l7-preview-card:${roles.card_background};` +
    `--l7-preview-border:${roles.border};--lg-dyn-role-text_primary:${roles.text_primary}`;
  const previewRadius = `--l7-preview-radius-sm:${radius.sm};--l7-preview-radius-md:${radius.md};--l7-preview-radius-xl:${radius.xl}`;
  const previewShadow = `--l7-preview-shadow-sm:${shadow.sm};--l7-preview-shadow-lg:${shadow.lg}`;

  return `${styles}<div data-l7-popup-settings>
    ${radioGroup("Shape", "shape", settings.shape, {
      sheet: "Bottom sheet", side_drawer: "Side drawer", card: "Centre card", toast: "Small toast", sheet_card: "Sheet on phones, centre card on wider screens",
    })}
    ${radioGroup("Corner", "corner", settings.corner, { none: "Square", small: "Small", medium: "Medium", large: "Large" })}
    ${radioGroup("Shadow", "shadow", settings.shadow, { none: "None", soft: "Soft", strong: "Strong" })}
    <div>
      <label for="l7-popup-backdrop">Backdrop darkness</label>
      <output for="l7-popup-backdrop" data-l7-backdrop-percent>${settings.backdrop}%</output>
      <input id="l7-popup-backdrop" type="range" name="backdrop" min="0" max="90" step="5" value="${settings.backdrop}" aria-valuetext="${settings.backdrop}%">
    </div>
    <div>
      <label for="l7-popup-toast-seconds">Toast duration (seconds)</label>
      <input id="l7-popup-toast-seconds" type="number" name="toast_seconds" min="2" max="10" step="any" value="${settings.toast_seconds}" aria-describedby="l7-popup-toast-hint" required>
      <small id="l7-popup-toast-hint">Small toasts close by themselves after this time</small>
    </div>
    <figure style="${escapeHtml(`${previewColors};${previewRadius};${previewShadow}`)}">
      <figcaption>Pop-up preview</figcaption>
      <div data-l7-popup-preview data-shape="${settings.shape}" data-corner="${settings.corner}" data-shadow="${settings.shadow}" style="--l7-preview-backdrop:${settings.backdrop}%" aria-hidden="true"><div></div></div>
    </figure>
  </div>`;
}

const script = `
(function () {
  var form = document.querySelector('form[data-tm-dyn="popups"]');
  if (!form) { return; }
  var preview = form.querySelector('[data-l7-popup-preview]');
  var percent = form.querySelector('[data-l7-backdrop-percent]');
  var backdrop = form.querySelector('input[name="backdrop"]');
  var radios = form.querySelectorAll('[data-l7-popup-choices] input[type="radio"]');

  function updateChoice() {
    if (this.checked) { preview.setAttribute('data-' + this.getAttribute('name'), this.value); }
  }
  for (var i = 0; i < radios.length; i++) { radios[i].addEventListener('change', updateChoice); }

  function preserveStoredBackdrop() {
    backdrop.removeAttribute('name');
    setTimeout(function () { backdrop.setAttribute('name', 'backdrop'); }, 0);
  }
  // A range rounds stored values outside its five-point steps. Let the theme
  // manager keep the saved value until someone moves the slider.
  if (backdrop.value !== backdrop.getAttribute('value')) {
    form.addEventListener('submit', preserveStoredBackdrop, true);
  }
  backdrop.addEventListener('input', function () {
    form.removeEventListener('submit', preserveStoredBackdrop, true);
    var value = Number(backdrop.value) + '%';
    percent.textContent = value;
    backdrop.setAttribute('aria-valuetext', value);
    preview.setAttribute('style', '--l7-preview-backdrop:' + value);
  });
}());
`;

export const popupsThemeTab: DynThemeTab = { lane: "l7", key: "popups", label: "Pop-ups", render, script };
