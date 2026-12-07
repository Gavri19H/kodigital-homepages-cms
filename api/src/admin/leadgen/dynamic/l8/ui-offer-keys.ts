import { escapeHtml } from "../../../templates/layout";
import { vaultList } from "../../../../leadgen/dyn-vault";
import { PRODUCT_OFFER_KEY_SLOTS, productOfferKeyName, type OfferDoc } from "../../../../public/leadgen/dynamic/l8/model";
import type { OfferControls } from "./ui-offers";

export async function renderOfferKeys(db: D1Database, { id, provider, mode }: OfferDoc, ui: OfferControls): Promise<string> {
  const heading = '<h2 class="card-title">Keys</h2>';
  if (!id) return `<section class="card" data-l8-keys>${heading}<p>Save the offer first to add its keys.</p></section>`;

  const keys = await vaultList(db, { kind: "product_offer", id });
  const rows = PRODUCT_OFFER_KEY_SLOTS[provider].map(({ slot, label }) => {
    const name = productOfferKeyName(provider, slot);
    const info = keys.find(entry => entry.name === name);
    const status = info?.last4 ? `Set · ends in ${info.last4} · updated ${info.updated_at}` : info ? "Set" : "Not set";
    return `<div class="l8-entry" data-l8-key="${name}">
      <label class="form-group"><span class="form-label">${escapeHtml(label)} (${mode})</span>
        <input class="form-input" type="password" autocomplete="off" spellcheck="false"></label>
      <p data-l8-key-status role="status">${escapeHtml(status)}</p>
      <div class="l8-actions">${ui.button("Save key", "save-key")}${ui.button("Remove key", "remove-key")}</div>
    </div>`;
  }).join("");
  return `<section class="card" data-l8-keys data-provider="${provider}" data-mode="${mode}">
    ${heading}
    <p data-l8-key-pending hidden>Save to show the keys for the new provider or mode.</p>
    <div data-l8-key-rows>${rows}</div>
  </section>`;
}
