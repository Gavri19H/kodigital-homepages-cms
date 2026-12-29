import { escapeHtml } from "../../../templates/layout";
import { vaultList } from "../../../../leadgen/dyn-vault";
import { isOwnKey, OWN_KEY_NOTE, PRODUCT_OFFER_KEY_SLOTS, productOfferKeyName, type OfferDoc } from "../../../../public/leadgen/dynamic/l8/model";
import type { OfferControls } from "./ui-offers";

export async function renderOfferKeys(db: D1Database, { id, provider, mode }: OfferDoc, ui: OfferControls, v2: boolean): Promise<string> {
  const heading = '<h2 class="card-title">Keys</h2>';
  if (!id) return `<section class="card" data-l8-keys>${heading}<p${v2 ? ' class="form-help"' : ""}>Save the offer first to add its keys.</p></section>`;

  const keys = await vaultList(db, { kind: "product_offer", id });
  const rows = PRODUCT_OFFER_KEY_SLOTS[provider].map(({ slot, label }) => {
    const name = productOfferKeyName(provider, slot), own = isOwnKey(slot);
    const info = keys.find(entry => entry.name === name);
    // The newer editor: Keys for says which set, and p17.ts adds the date and the set's own keys.
    const status = v2 ? (info ? `Shared key${info.last4 ? ` · ends in ${info.last4}` : ""}` : "Not set")
      : info?.last4 ? `Set · ends in ${info.last4} · updated ${info.updated_at}` : info ? "Set" : "Not set";
    return `<div class="l8-entry" data-l8-key="${name}">
      <label class="form-group"><span class="form-label">${escapeHtml(label)}${v2 ? "" : ` (${mode})`}</span>
        <input class="form-input" type="password" autocomplete="off" spellcheck="false"${own ? ` aria-describedby="l8-own-${name}"` : ""}></label>${own ? `
      <p class="form-help" id="l8-own-${name}" data-own-key>${OWN_KEY_NOTE}</p>` : ""}
      <p data-l8-key-status role="status">${escapeHtml(status)}</p>
      <div class="l8-actions">${ui.button("Save key", "save-key")}${v2 ? ui.button("Remove key", "remove-key").replace("<button", "<button hidden") : ui.button("Remove key", "remove-key")}</div>
    </div>`;
  }).join("");
  return `<section class="card" data-l8-keys data-provider="${provider}" data-mode="${mode}">
    ${heading}
    <p data-l8-key-pending hidden>Save to show the keys for the new provider or mode.</p>
    <div data-l8-key-rows>${rows}
      <div class="l8-entry">
        <h3 id="l8-id-heading">ID check</h3>
        <div class="table-wrapper"><table class="${v2 ? "one-table" : "table"}" data-l8-id-check aria-labelledby="l8-id-heading">
          <thead><tr><th scope="col">Plan or price list</th><th scope="col">ID</th><th scope="col">Found as</th></tr></thead>
          <tbody></tbody>
        </table></div>
        <div class="l8-actions">${ui.button(v2 ? "Check IDs" : "Check every ID with Stripe, PayPro and the app", "check-ids")}
          <span role="status" data-l8-id-status>Checks the saved IDs.</span></div>
      </div>
    </div>
    <template id="l8-id-lists-template"><div class="l8-actions" data-l8-id-menu>
      ${ui.button("Lists from Stripe, PayPro and the app", "open-id-lists")}
      <span data-l8-list-tools hidden>${ui.button("Refresh the lists", "refresh-id-lists")} ${ui.button(v2 ? "Type ID instead" : "Type an ID instead", "type-id")}</span>
      <span role="status" data-l8-list-status></span>
    </div></template>
  </section>`;
}
