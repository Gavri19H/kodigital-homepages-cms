import type { ThemeRecord } from "../../../../public/leadgen/designs/theme";
import type { ThemeRecordDyn } from "../../../../public/leadgen/designs/theme-dyn";
import { CHECKOUT_THEME_FIELDS, checkoutThemeValue } from "../../../../public/leadgen/dynamic/l9/theme";
import { escapeHtml } from "../../../templates/layout";
import type { DynThemeTab } from "../slots";

export const checkoutThemeTab: DynThemeTab = {
  lane: "l9",
  key: "checkout",
  label: "Checkout",
  render(theme: ThemeRecord & ThemeRecordDyn) {
    const saved = theme.dyn?.checkout;
    const selects = CHECKOUT_THEME_FIELDS.map(field => {
      const id = "tm-checkout-" + field.key;
      const selected = checkoutThemeValue(field, saved?.[field.key]);
      const options = Object.entries(field.options).map(([value, label]) =>
        `<option value="${escapeHtml(value)}"${value === selected ? " selected" : ""}>${escapeHtml(label)}</option>`
      ).join("");
      return `<div class="form-group">
        <label class="form-label" for="${id}" style="font-size:12px;font-weight:600;color:var(--c-muted);margin-bottom:5px">${escapeHtml(field.label)}</label>
        <div class="tm-font-select-wrap" style="position:relative;display:flex;align-items:center;justify-content:space-between;padding:9px 12px;border:1px solid var(--c-border);border-radius:8px">
          <select id="${id}" name="${field.key}" style="appearance:none;-webkit-appearance:none;border:0;background:transparent;font-family:inherit;font-size:14px;color:var(--c-text);min-width:0;width:100%;cursor:pointer">${options}</select>
          <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none" style="pointer-events:none;flex:0 0 auto;color:var(--c-muted)"><path d="M6 9l6 6 6-6" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>
        </div>
      </div>`;
    });
    return "<p>Every Checkout part uses these unless the part chooses its own look.</p>" + selects.join("");
  },
};
