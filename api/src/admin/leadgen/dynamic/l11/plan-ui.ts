import type { Cell, CellField, CellRules, Transform } from "../../../../public/leadgen/dynamic/l11/shared/model";
import { renderVarPickerButton } from "../var-picker";

export const ACCOUNT_ACTIONS = {
  register: "Create the account", profile: "Save the answers",
  checkout_opened: "Log checkout opened", set_password: "Set the password",
} satisfies Record<Exclude<NonNullable<Cell["op"]>, "event" | "identify">, string>;

export const GROUP_LABELS = {
  event: "Event field", user: "User property", user_data: "User data", custom: "Custom data",
  contact: "Contact field", set: "Set", set_once: "Set once", unset: "Unset",
} satisfies Record<NonNullable<CellField["group"]>, string>;

export const RULE_FLAGS = [
  ["first_purchase_only", "First purchase only", "First only"],
  ["plans_only", "Plan purchases only", "Plans only"],
  ["new_accounts_only", "Only new accounts", "New accounts only"],
  ["only_if_browser_fired", "Only when the browser pixel fired", "Browser pixel fired"],
] satisfies Array<[keyof CellRules, string, string]>;

const changes = {
  none: "None", words: "As words", sha256: "SHA-256", lower: "Lower case", upper: "Upper case",
  trim: "Trim", e164: "Phone E.164", number: "Number", text: "Text", bool: "True or false",
  iso_date: "Date", unix_s: "Seconds", unix_ms: "Milliseconds", default: "Default text",
} satisfies Record<Extract<Transform, string> | "none" | "words" | "default", string>;

// All option values and labels passed here are static. Quote data is bound through the DOM.
// Each select inside a label repeats its label as aria-label: the label's text also holds the option texts.
function options(labels: Record<string, string>): string {
  return Object.entries(labels).map(([value, label]) => `<option value="${value}">${label}</option>`).join("");
}

export function renderPlanMount(): string {
  return `<div class="table-wrapper">
    <table class="table" data-l11-grid><caption>Event plan</caption>
      <thead><tr><th scope="col">Moment</th></tr></thead><tbody></tbody>
    </table>
  </div>
  <dialog class="card" style="margin:auto;width:min(46rem,94vw);max-height:90vh;overflow:auto" data-l11-cell aria-labelledby="l11-cell-title">
    <div data-l11-cell-body>
      <h3 class="card-title" id="l11-cell-title">Edit cell</h3>
      <label class="form-label" data-l11-event>Event name<input class="form-input" type="text" name="event" maxlength="60"></label>
      <label class="form-label" data-l11-action>Action<select class="form-select" name="action" aria-label="Action">${options(ACCOUNT_ACTIONS)}</select></label>
      <label class="form-label" data-l11-amplitude>Event or user properties<select class="form-select" name="amplitude_op" aria-label="Event or user properties">
        <option value="event">Event</option><option value="identify">User properties</option>
      </select></label>
      <label class="form-label"><input type="checkbox" name="browser_only"> Browser pixel only (no server copy)</label>
      <button type="button" class="btn btn-secondary" data-l11-walk>Use the same as the live walk funnel</button>
      <p class="form-help" data-l11-walk-note hidden></p>
      <fieldset data-l11-walk-screens hidden><legend>Match walk screens to this quote</legend></fieldset>
      <fieldset><legend>Fields</legend><div data-l11-cell-fields></div>
        <button type="button" class="btn btn-secondary" data-l11-add-field>Add field</button>
      </fieldset>
      <fieldset><legend>Rules</legend>
        ${RULE_FLAGS.map(([key, label]) => `<label class="form-label"><input type="checkbox" name="${key}" data-l11-flag> ${label}</label>`).join("\n")}
        <label class="form-label">How often<select class="form-select" name="how_often" aria-label="How often">
          ${options({ always: "Every time", page: "Once per page", session: "Once per visit" })}
        </select></label>
        <label class="form-label">Only on these screens<select class="form-select" name="screens" multiple aria-label="Only on these screens"></select></label>
        <label class="form-label" data-l11-parts>Parts<select class="form-select" name="parts" multiple aria-label="Parts"></select></label>
      </fieldset>
      <p role="status" data-l11-cell-status></p>
      <div class="table-actions">
        <button type="button" class="btn btn-primary" data-l11-apply-cell>Save cell</button>
        <button type="button" class="btn btn-outline" data-l11-remove-cell>Remove cell</button>
        <button type="button" class="btn btn-outline" data-l11-cancel-cell>Cancel</button>
      </div>
    </div>
  </dialog>
  <template data-l11-field-template>
    <div class="card" data-l11-cell-field>
      <label class="form-label">Field<input class="form-input" type="text" name="field_name" maxlength="60"></label>
      <label class="form-label">Source<select class="form-select" name="source_kind" aria-label="Source">
        <option value="variable">Variable</option><option value="fixed">Fixed value</option>
      </select></label>
      <div data-l11-variable>
        <label class="form-label" for="l11-plan-source" data-l11-source-label>Variable</label>
        <input class="form-input" type="text" id="l11-plan-source" name="variable" readonly data-dyn-pick-only data-dyn-spans="{}">
        ${renderVarPickerButton("l11-plan-source", "")}
      </div>
      <label class="form-label" data-l11-fixed hidden>Fixed value<input class="form-input" type="text" name="fixed"></label>
      <label class="form-label">Change<select class="form-select" name="change" aria-label="Change">${options(changes)}</select></label>
      <label class="form-label" data-l11-default hidden>Default text<input class="form-input" type="text" name="default_text"></label>
      <label class="form-label" data-l11-group>Group<select class="form-select" name="group" aria-label="Group"></select></label>
      <button type="button" class="btn btn-outline btn-sm" data-l11-remove-field>Remove field</button>
    </div>
  </template>`;
}
