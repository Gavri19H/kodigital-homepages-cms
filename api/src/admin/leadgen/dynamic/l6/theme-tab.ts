import { escapeHtml } from "../../../templates/layout";
import { getFunnelDesign } from "../../../../public/leadgen/designs/registry";
import { resolveTokens, type ThemeRecord } from "../../../../public/leadgen/designs/theme";
import type { ThemeRecordDyn } from "../../../../public/leadgen/designs/theme-dyn";
import { visualColour, VISUAL_PALETTE, VISUAL_TOKENS } from "../../../../public/leadgen/dynamic/l6/theme-visuals";
import type { DynThemeTab } from "../slots";

const labels = {
  line: "Line", fill: "Fill under a line", good: "Good", mid: "Middle",
  bad: "Bad", labels: "Labels", track: "Track", highlight: "Highlight",
} satisfies Record<(typeof VISUAL_TOKENS)[number], string>;

function paletteChoices(theme: ThemeRecord) {
  const { color, page } = resolveTokens(getFunnelDesign(), null, null, theme).design;
  const choices = {
    primary: ["Main colour", color.primary], "primary-dark": ["Main colour dark", color.primaryDark],
    accent: ["Accent", color.accent], card: ["Card", color.card], border: ["Border", color.border],
    success: ["Success", color.success], error: ["Error", color.error],
    "primary-wash": ["Main colour light", color.primaryWash], text: ["Text", page.textColor],
  } satisfies Record<(typeof VISUAL_PALETTE)[number], [string, string]>;
  return VISUAL_PALETTE.map(name => {
    const [label, colour] = choices[name];
    // The base theme accepts #rgb. Native colour inputs need all six digits.
    const hex = colour.replace(/^#([0-9a-f])([0-9a-f])([0-9a-f])$/i, "#$1$1$2$2$3$3");
    return { name, label, hex };
  });
}

export const visualsThemeTab: DynThemeTab = {
  lane: "l6", key: "visuals", label: "Visuals",
  render(theme: ThemeRecord & ThemeRecordDyn) {
    const choices = paletteChoices(theme);
    return VISUAL_TOKENS.map(token => {
      const value = visualColour(token, theme.dyn?.visuals?.[token]);
      const isCustom = value.startsWith("#");
      const hex = escapeHtml(choices.find(choice => choice.name === value)?.hex ?? value);
      const id = `lg-l6-visuals-${token}`;
      const options = choices.map(choice =>
        `<option value="${choice.name}" data-colour="${escapeHtml(choice.hex)}"${choice.name === value ? " selected" : ""}>${choice.label}</option>`,
      ).join("");
      return `<div class="form-group" data-l6-visual-row>
        <label class="form-label" for="${id}">${labels[token]}</label>
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
          <span data-l6-swatch aria-hidden="true" style="width:18px;height:18px;border:1px solid var(--c-border);border-radius:4px;background-color:${hex}"></span>
          <select name="${token}" id="${id}" class="form-select" style="width:auto">
            ${options}<option value="custom">Custom colour…</option>
            ${isCustom ? `<option value="${value}" data-l6-hex selected>${value}</option>` : ""}
          </select>
          <input type="color" aria-label="Custom colour for ${labels[token]}" value="${hex}"${isCustom ? "" : " hidden"}>
        </div>
      </div>`;
    }).join("");
  },
  script: `
(function () {
  function wireRow(row) {
    var select = row.querySelector('select');
    var picker = row.querySelector('input[type="color"]');
    var swatch = row.querySelector('[data-l6-swatch]');
    var hexOption = select.querySelector('[data-l6-hex]');
    var savedChoice = select.value;
    select.addEventListener('change', function () {
      if (select.value === 'custom') {
        // Keep the last choice saveable while the picker is open.
        select.value = savedChoice;
        picker.hidden = false;
        picker.focus();
        return;
      }
      savedChoice = select.value;
      var option = select.querySelector('option[value="' + savedChoice + '"]');
      var hex = option.getAttribute('data-colour') || savedChoice;
      swatch.style.backgroundColor = hex;
      picker.value = hex;
      picker.hidden = savedChoice.charAt(0) !== '#';
    });
    picker.addEventListener('change', function () {
      if (!hexOption) {
        hexOption = document.createElement('option');
        hexOption.setAttribute('data-l6-hex', '');
        select.appendChild(hexOption);
      }
      savedChoice = picker.value;
      hexOption.value = savedChoice;
      hexOption.textContent = savedChoice;
      select.value = savedChoice;
      swatch.style.backgroundColor = savedChoice;
    });
  }
  var rows = document.querySelectorAll('[data-l6-visual-row]');
  for (var i = 0; i < rows.length; i++) { wireRow(rows[i]); }
}());`,
};
