import type { Cell, CellField, CellRules, FieldSource, Transform } from "../../../../public/leadgen/dynamic/l11/shared/model";
import { UNIT_LABEL_FORMAT } from "../../../../public/leadgen/dynamic/l1/formats";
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
  none: "None", words: "As words", unit: "In the visitor's unit", unit_label: UNIT_LABEL_FORMAT.label, sha256: "SHA-256", lower: "Lower case", upper: "Upper case",
  trim: "Trim", e164: "Phone E.164", number: "Number", text: "Text", bool: "True or false",
  iso_date: "Date", unix_s: "Seconds", unix_ms: "Milliseconds", first_word: "First word",
  after_first_word: "After the first word", default: "Default text",
} satisfies Record<Extract<Transform, string> | "none" | "words" | "unit" | "unit_label" | "default", string>;

// Facts of the event itself, picked in Source > Event detail.
export const EVENT_DETAILS = {
  event_id: "Event ID", event_name: "Moment name", ts_ms: "Event time (milliseconds)", ts_s: "Event time (seconds)",
  ts_iso: "Event time (date and time)", page_url: "Page address", referrer: "Came from (referrer)",
  user_agent: "Browser", client_ip: "Visitor IP address", test: "Test event (true or false)",
} satisfies Record<Extract<FieldSource, { event: string }>["event"], string>;

// All option values and labels passed here are static. Quote data is bound through the DOM.
// Each select inside a label repeats its label as aria-label: the label's text also holds the option texts.
function options(labels: Record<string, string>): string {
  return Object.entries(labels).map(([value, label]) => `<option value="${value}">${label}</option>`).join("");
}

export function renderPlanMount(): string {
  return `<button type="button" class="btn btn-secondary" data-l11-open-copy>Copy from a saved funnel</button>
  <div class="lg-lib-filters" role="group" aria-labelledby="l11-grid-show">
    <span id="l11-grid-show">Show</span>
    <button type="button" class="lg-filter-pill active" data-l11-show="all" aria-pressed="true">All moments</button>
    <button type="button" class="lg-filter-pill" data-l11-show="sending" aria-pressed="false">Only moments that send</button>
  </div>
  <p role="status" data-l11-grid-status></p>
  <p role="status" data-l11-answer-warning></p>
  <div class="table-wrapper">
    <table class="table" data-l11-grid aria-describedby="l11-grid-legend"><caption>Event plan</caption>
      <thead><tr><th scope="col">Moment</th></tr></thead>
      <tbody></tbody><tbody data-l11-popup-moments aria-labelledby="l11-popup-moments"></tbody><tbody data-l11-following-moments></tbody>
    </table>
  </div>
  <p class="form-help" id="l11-grid-legend">● sends · ○ off · – not used by this connection · ▣ turns the whole row or column on or off</p>
  <dialog class="card" style="margin:auto;width:min(64rem,94vw);max-height:90vh;overflow:auto" data-l11-copy aria-labelledby="l11-copy-title">
    <h3 class="card-title" id="l11-copy-title">Copy from a saved funnel</h3>
    <label class="form-label">Saved funnel<select class="form-select" name="source_quote" aria-label="Saved funnel"></select></label>
    <div class="table-wrapper">
      <table class="table"><caption>Every cell that will be copied</caption>
        <thead><tr><th scope="col">Moment</th><th scope="col">Connection</th><th scope="col">Event</th><th scope="col">Needs from you</th></tr></thead>
        <tbody data-l11-copy-cells></tbody>
      </table>
    </div>
    <p role="status" data-l11-copy-status></p>
    <div class="table-actions">
      <button type="button" class="btn btn-primary" data-l11-apply-copy disabled>Copy cells</button>
      <button type="button" class="btn btn-outline" data-l11-cancel-copy>Cancel</button>
    </div>
  </dialog>
  <dialog class="card" style="margin:auto;width:min(46rem,94vw);max-height:90vh;overflow:auto" data-l11-cell aria-labelledby="l11-cell-title">
    <div data-l11-cell-body>
      <h3 class="card-title" id="l11-cell-title">Edit cell</h3>
      <label class="form-label" data-l11-event>Event name<input class="form-input" type="text" name="event" maxlength="60"></label>
      <label class="form-label" data-l11-action>Action<select class="form-select" name="action" aria-label="Action">${options(ACCOUNT_ACTIONS)}</select></label>
      <label class="form-label" data-l11-amplitude>Event or user properties<select class="form-select" name="amplitude_op" aria-label="Event or user properties">
        <option value="event">Event</option><option value="identify">User properties</option>
      </select></label>
      <label class="form-label"><input type="checkbox" name="browser_only"> Browser pixel only (no server copy)</label>
      <fieldset><legend>Fields</legend><div data-l11-cell-fields></div>
        <button type="button" class="btn btn-secondary" data-l11-add-field>Add field</button>
      </fieldset>
      <fieldset><legend>Rules</legend>
        ${RULE_FLAGS.map(([key, label]) => `<label class="form-label"><input type="checkbox" name="${key}" data-l11-flag> ${label}</label>`).join("\n")}
        <label class="form-label">How often<select class="form-select" name="how_often" aria-label="How often">
          ${options({ always: "Every time", page: "Once per page", session: "Once per visit" })}
        </select></label>
        <label class="form-label">Only on these screens<select class="form-select" name="screens" multiple aria-label="Only on these screens"></select></label>
        <fieldset data-l11-popups><legend>Only for these pop-ups</legend>
          <div class="lg-lib-filters" data-l11-popup-choices></div>
          <span class="form-help" role="status" data-l11-popup-status></span>
        </fieldset>
        <label class="form-label" data-l11-parts>Parts<select class="form-select" name="parts" multiple aria-label="Parts"></select></label>
        <label class="form-label" data-l11-existing hidden>Existing accounts<select class="form-select" name="existing_accounts" aria-label="Existing accounts">
          ${options({ all: "Send every field", none: "Send nothing", only: "Send only these fields" })}
        </select></label>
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
        <option value="variable">Variable</option><option value="fixed">Fixed value</option><option value="event">Event detail</option>
      </select></label>
      <div data-l11-variable>
        <label class="form-label" for="l11-plan-source" data-l11-source-label>Variable</label>
        <input class="form-input" type="text" id="l11-plan-source" name="variable" readonly data-dyn-pick-only data-dyn-spans="{}">
        ${renderVarPickerButton("l11-plan-source", "")}
      </div>
      <label class="form-label" data-l11-fixed hidden>Fixed value<input class="form-input" type="text" name="fixed"></label>
      <label class="form-label" data-l11-event-detail hidden>Event detail<select class="form-select" name="event_detail" aria-label="Event detail"></select></label>
      <div data-l11-changes>
        <div data-l11-change-step>
          <label class="form-label">Change<select class="form-select" name="change" aria-label="Change">${options(changes)}</select></label>
          <label class="form-label" data-l11-default hidden>Default text<input class="form-input" type="text" name="default_text"></label>
        </div>
      </div>
      <div data-l11-unit-words hidden></div>
      <button type="button" class="btn btn-outline btn-sm" data-l11-add-change>+ another change</button>
      <label class="form-label"><input type="checkbox" name="skip_if_empty"> Skip the event if empty</label>
      <label class="form-label" data-l11-existing-field hidden><input type="checkbox" name="existing_field"> Send for existing accounts</label>
      <label class="form-label" data-l11-group>Group<select class="form-select" name="group" aria-label="Group"></select></label>
      <button type="button" class="btn btn-outline btn-sm" data-l11-remove-field>Remove field</button>
    </div>
  </template>`;
}
