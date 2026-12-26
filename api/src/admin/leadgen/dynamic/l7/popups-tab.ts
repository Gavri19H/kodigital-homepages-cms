import { escapeHtml } from "../../../templates/layout";
import { renderRulesBuilderPanel } from "../../ui-rules-builder";
import type { DynQuoteTab } from "../slots";
import { classicPickerScript } from "../var-picker";
import { POPUPS_TAB_SCRIPT, popupsTabScript } from "./popups-tab-script";
import { popupConditionFields } from "./settings-handlers";

export const popupsQuoteTab: DynQuoteTab = {
  lane: "l7",
  key: "popups",
  label: "Pop-ups",
  script: POPUPS_TAB_SCRIPT,
  classicScript: classicPickerScript(popupsTabScript(false)),
  async render({ db, quoteId }) {
    const quote = await db.prepare("SELECT public_id FROM leadgen_quotes WHERE id = ?")
      .bind(quoteId).first<{ public_id: string }>();
    if (!quote) return '<p class="form-error" role="alert">Funnel not found.</p>';
    const fields = await popupConditionFields(db, quoteId);
    const builder = renderRulesBuilderPanel({ rules: [], fields, offers: [], target_input_id: "lg-l7-cond-input" });
    // The mount API takes the typed answer choices and field groups that the SSR panel omits.
    const fieldsJson = JSON.stringify(fields).replace(/</g, "\\u003c");
    return `<div data-l7-quote="${escapeHtml(quote.public_id)}">
      <style>
        [data-l7-fields] { border:0; padding:0; margin:0; min-width:0; }
        [data-l7-fields] td { vertical-align:top; }
        [data-l7-fields] th small, [data-l7-fields] td label { display:block; }
        [data-l7-params] > * { margin-top:.25rem; }
        [data-l7-fields] .table-actions { margin-block:.75rem; }
        [data-l7-caption] { text-align:start; font-weight:600; }
        [data-l7-cell-label] { display:none; }
        @media (max-width:600px) {
          [data-l7-table], [data-l7-rows], [data-l7-parts]:not([hidden]) { display:block; }
          [data-l7-table] thead { position:absolute; width:1px; height:1px; overflow:hidden; clip-path:inset(50%); }
          [data-l7-rule], [data-l7-parts] tr {
            display:grid; grid-template-columns:minmax(0,1fr); gap:.75rem;
            padding:.75rem .25rem; border-bottom:1px solid var(--c-border);
          }
          [data-l7-table] td { display:block; min-width:0; padding:0; border:0; overflow-wrap:anywhere; }
          [data-l7-cell-label] { display:block; }
        }
      </style>
      <div data-l7-warnings aria-live="polite"></div>
      <p data-l7-empty hidden>No pop-up rules yet.</p>
      <fieldset data-l7-fields aria-label="Pop-up rules" disabled>
        <div class="table-wrapper">
          <table class="table" data-l7-table aria-label="Pop-up rules">
            <caption data-l7-caption hidden>Pop-ups in this funnel</caption>
            <thead><tr>
              <th scope="col" data-l7-heading="Pop-up">Open</th><th scope="col" data-l7-heading="Opens when">When</th><th scope="col" data-l7-heading="On screens">Where</th>
              <th scope="col">How often</th>
              <th scope="col" aria-label="Rule actions"></th>
            </tr></thead>
            <tbody data-l7-rows></tbody>
            <tbody data-l7-parts hidden></tbody>
          </table>
        </div>
        <div id="lg-l7-cond" hidden role="group" aria-label="Pop-up condition">
          <input type="hidden" id="lg-l7-cond-input">
          <script type="application/json" data-l7-cond-fields>${fieldsJson}</script>
          <div data-l7-cond-mount>${builder}</div>
          <div class="table-actions">
            <button type="button" class="btn btn-secondary" data-l7-cond-done>Done</button>
            <button type="button" class="btn btn-secondary" data-l7-cond-cancel>Cancel</button>
          </div>
        </div>
        <div class="table-actions">
          <button type="button" class="btn btn-secondary" data-l7-add disabled>Add a pop-up rule</button>
          <button type="button" class="btn btn-primary" data-l7-save disabled>Save</button>
        </div>
      </fieldset>
      <div data-l7-status role="status">Loading pop-up rules...</div>
    </div>`;
  },
};
