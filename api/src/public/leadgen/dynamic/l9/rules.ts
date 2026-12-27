import { flattenComponents, type DynamicComponentNode, type LeadgenComponentNode } from "../../components/content-schema";
import { dynPartId } from "../../config-dto";
import type { OfferDoc } from "../l8/model";
import type { DynReadyVariable, DynRuleFieldProvider, DynServerRuleEvaluator } from "../registry";
import { projectCheckout, type CheckoutProps } from "./model";

export const HAS_PURCHASED_FIELD = "dyn:l9:has_purchased";
export const OFFER_AVAILABLE_FIELD = "dyn:l9:offer_available";
export const BACK_FROM_PAYMENT_FIELD = "dyn:l9:back_from_payment";
// Page memory: an extra price list (exit pop-up) was applied / the offer applied a code from the link.
export const EXIT_CLAIMED_FIELD = "dyn:l9:exit_claimed";
export const COUPON_APPLIED_FIELD = "dyn:l9:coupon_applied";

/** Read the saved Checkout props, before the visitor projection omits an unpaired list. */
export function checkoutTimedListWarning(
  { timed_list }: Pick<CheckoutProps, "timed_list">, timerIds: readonly string[],
): "Pick a timer" | undefined {
  if (timed_list?.list && (!timed_list.timer || !timerIds.includes(timed_list.timer))) return "Pick a timer";
}

export async function quoteHasCheckout(db: D1Database, quoteId: number): Promise<boolean> {
  const row = await db.prepare(`
    SELECT 1 FROM leadgen_funnel_variant_sections p
    JOIN leadgen_sections s ON s.id = p.section_id
    WHERE (p.quote_id = ? OR p.variant_id IN (
      SELECT v.id FROM leadgen_funnel_variants v
      JOIN leadgen_funnels f ON f.id = v.funnel_id WHERE f.quote_id = ?
    )) AND EXISTS (
      SELECT 1 FROM json_tree(CASE WHEN json_valid(s.content_json) THEN s.content_json END, '$.components') node
      WHERE node.key = 'type' AND node.value = 'Checkout'
    )
    LIMIT 1
  `).bind(quoteId, quoteId).first();
  return row !== null;
}

export interface CheckoutAccountEmailInput {
  /** One variant in journey order, including its shared first page. Nodes are saved content_json.components. */
  screens: readonly {
    section: string;
    page?: "shared" | "funnel" | "popup";
    displayMode?: "screen" | "popup" | null;
    nodes: readonly unknown[];
  }[];
  /** Keyed by offer public ID. Missing identity has the offer model's email default. */
  offers: Readonly<Record<string, Pick<OfferDoc, "status" | "payment_settings">>>;
  /** An active auction's public ID maps to its member offer public IDs. */
  auctionMembers: Readonly<Record<string, readonly string[]>>;
}

// Walk origin/main:src/client/runtime.ts:525-528 registers the email before payment.
// src/client/controller.ts:1572-1579 gates the paywall and :1623-1629 retries at email_capture.
export function checkoutAccountEmailIssue({ screens, offers, auctionMembers }: CheckoutAccountEmailInput) {
  const issues: { code: "ACCOUNT_EMAIL_MISSING"; section: string; part: string }[] = [];
  for (const screen of screens) {
    if (screen.page === "popup" || screen.displayMode === "popup") continue;
    const parts: DynamicComponentNode[] = flattenComponents(screen.nodes as readonly LeadgenComponentNode[]);
    for (const [index, part] of parts.entries()) {
      if (part?.type !== "Checkout") continue;
      const { source } = projectCheckout(part).props;
      // contract B9, L9a-15: a follow-payment add-on reuses the paid checkout's offer; that checkout carries the email check
      if (!source || source.follow_payment) continue;
      const candidates = source.offer !== undefined ? [source.offer]
        : auctionMembers[source.auction]?.filter(id => offers[id]?.status !== "archived");
      if (candidates?.some(id => offers[id]?.payment_settings?.identity === "app_account")) {
        issues.push({ code: "ACCOUNT_EMAIL_MISSING", section: screen.section, part: dynPartId(part, index) });
      }
    }
    // An email on this screen can satisfy only the checkouts on subsequent screens.
    if (parts.some(part => part?.type === "EmailInputQuestion")) break;
  }
  return issues;
}

const choices = [{ value: "yes", label: "Yes" }, { value: "no", label: "No" }];

export const checkoutRuleFields: DynRuleFieldProvider = {
  lane: "l9",
  async fields({ db, quoteId }) {
    if (!await quoteHasCheckout(db, quoteId)) return [];
    return [
      { internal_field: HAS_PURCHASED_FIELD, label: "Has purchased" },
      { internal_field: OFFER_AVAILABLE_FIELD, label: "Offer available" },
      { internal_field: BACK_FROM_PAYMENT_FIELD, label: "Came back from payment without paying" },
      { internal_field: EXIT_CLAIMED_FIELD, label: "Exit discount claimed" },
      { internal_field: COUPON_APPLIED_FIELD, label: "Coupon applied" },
    ].map(field => ({ ...field, group: "visitor", choices, stored_choices: choices.map(({ value, label }) => ({ label, stored: value })) }));
  },
};

export function offerAvailableValue(status: unknown): "yes" | "no" | undefined {
  if (status === "available") return "yes";
  if (status === "none") return "no";
}

// A server evaluation can use a resolved offer fact. Only the browser has the receipt.
export const checkoutRuleEvaluator: DynServerRuleEvaluator = {
  lane: "l9", prefix: "dyn:l9:",
  value(id, { facts }) {
    if (id !== OFFER_AVAILABLE_FIELD) return;
    const value = facts[id];
    return value === "yes" || value === "no" ? value : offerAvailableValue(facts["ready:offer_status"]);
  },
};

const readyVariables: Array<[name: string, label: string, valueType: DynReadyVariable["valueType"], example?: string]> = [
  ["chosen_plan", "Chosen plan", "text"],
  ["plan_id", "Plan ID", "text"],
  ["plan_key", "Plan key", "text"],
  ["price", "Today's price", "money"],
  ["regular_price", "Regular price", "money"],
  ["plan_days", "Plan length in days", "number"],
  ["discount_pct", "Discount percentage", "number"],
  ["currency", "Currency", "text"],
  ["offer_status", "Offer status", "text"],
  ["has_purchased", "Has purchased", "bool", "No"],
  ["transaction_id", "Transaction ID", "text"],
  ["charged_amount", "Amount charged", "money"],
  ["charged_currency", "Charged currency", "text"],
  ["addon_name", "Add-on name", "text"],
  ["addon_amount", "Add-on amount", "money"],
  ["payment_provider", "Payment provider", "text"],
  ["offer_arm", "Offer selection method", "text"],
  ["link_code", "Link code", "text"],
  ["link_code_kind", "Link code type", "text"],
  ["checkout_coupon_id", "Coupon id (payment provider)", "text"],
  ["plan_type", "Plan type", "text"],
  ["first_purchase", "First or returning purchase", "text"],
  ["payment_method", "Payment method", "text"],
  ["payment_error", "Last payment error", "text"],
  ["card_funding", "Card funding type", "text"],
  ["predicted_value", "Predicted value", "money"],
  // Page facts published by the l9-memory pack (client/pack-memory.ts).
  ["back_from_payment", "Came back from payment without paying", "bool", "No"],
  ["addon_bought", "Bought an add-on on this visit", "bool", "No"],
];

export const checkoutReadyVariables: (DynReadyVariable & { example?: string })[] = readyVariables.map(
  ([name, label, valueType, example]) => ({ lane: "l9", id: "ready:" + name, label, valueType, group: "Checkout", example }),
);

// Only the final add-on decision supplies this value. There is no plan-picker example.
checkoutReadyVariables.push({
  lane: "l9", id: "ready:final_predicted_value", label: "Final predicted value after add-ons", valueType: "money", group: "Checkout",
});

// The shared dialog owns filtering, keyboard navigation and insertion. Its
// quote-scoped API cannot see an unsaved product selection in the Studio.
// byId: the full editor's window shows short names, so a row is found by its value's id.
const pickerExamples = (byId: boolean) => `(function () {
${byId ? "" : `  var keys = ${JSON.stringify(Object.fromEntries(readyVariables.map(([key, label]) => [label, key])))};
`}  var active;
  function read(path) {
    return fetch('/api/admin/leadgen/dyn/l8/' + path).then(function (response) {
      return response.ok ? response.json() : null;
    });
  }
  function singleOffer(source) {
    if (source.indexOf('offer:') === 0) return Promise.resolve(source.slice(6));
    if (source.indexOf('auction:') !== 0) return Promise.resolve(null);
    return read('auctions/' + encodeURIComponent(source.slice(8)) + '/members').then(function (data) {
      return data && data.members && data.members.length === 1 ? data.members[0].offer : null;
    });
  }
  function examples(doc, key, allowed, addonMode, direct) {
    var values = {};
    if (!doc || doc.status === 'archived' || !Array.isArray(doc.products)) return values;
    var currency = doc.settings.currency.code;
    var money = new Intl.NumberFormat(undefined, { style: 'currency', currency: currency });
    var now = Date.now();
    var sale = doc.price_lists.find(function (list) {
      return list.kind === 'sale' && (!list.starts_at || Date.parse(list.starts_at) <= now)
        && (!list.ends_at || now < Date.parse(list.ends_at));
    });
    function cents(product) {
      var item = sale && sale.items.find(function (entry) { return entry.product === product.key; });
      return item ? item.price_cents : product.first_cents != null ? product.first_cents : product.regular_cents;
    }
    values.currency = currency;
    values.payment_provider = doc.provider;
    values.offer_arm = direct ? 'fixed' : 'only_one';
    values.offer_status = 'available';
    var eligible = doc.products.filter(function (product) {
      return product.addon === addonMode && (!allowed || allowed.indexOf(product.key) !== -1);
    });
    var selected = eligible.find(function (product) { return product.key === key; });
    if (!selected && addonMode && allowed) {
      selected = allowed.map(function (key) { return eligible.find(function (product) { return product.key === key; }); })
        .find(function (product) { return !!product; });
    }
    selected = selected || eligible[0];
    var plan = !addonMode && selected;
    if (plan) {
      var today = cents(plan);
      values.chosen_plan = plan.name;
      values.plan_key = plan.key;
      values.plan_id = plan.id;
      values.price = money.format(today / 100);
      values.regular_price = money.format(plan.regular_cents / 100);
      values.discount_pct = (plan.regular_cents ? Math.floor(100 * Math.max(0, plan.regular_cents - today) / plan.regular_cents) : 0) + '%';
      if (plan.interval.unit !== 'once') values.plan_days = plan.interval.count * (plan.interval.unit === 'week' ? 7 : 30);
    }
    var addons = doc.products.filter(function (product) { return product.addon; });
    var addon = addonMode ? selected : addons.length === 1 && addons[0];
    if (addon) {
      values.addon_name = addon.name;
      values.addon_amount = money.format(cents(addon) / 100);
    }
    var code = doc.codes && doc.codes.from_link && doc.codes.items[0];
    if (code) { values.link_code = code.code; values.link_code_kind = code.kind; }
    return values;
  }
  document.addEventListener('click', function (event) {
    var button = event.target.closest && event.target.closest('[data-dyn-var-target]');
    if (!button) return;
    if (active) active();
    var root = button.closest('[data-dyn-group="checkout"]');
    var dialog = document.getElementById(button.getAttribute('aria-controls'));
    if (!root || !dialog || typeof MutationObserver === 'undefined') return;
    var source = root.querySelector('#l9-source').value;
    var picked = root.querySelector('#l9-picked-first');
    if (!source || !picked) return;
    var node = typeof selectedNode === 'function' && selectedNode();
    var draft = node && node.type === 'Checkout' && node.props || {};
    var key = picked.value || draft.picked_first;
    var options = Array.prototype.slice.call(picked.querySelectorAll('option'));
    var listed = options.map(function (option) { return option.value; }).filter(Boolean);
    var allowed = listed.length ? listed : draft.products;
    var addonMode = root.querySelector('#l9-mode').value === 'one_tap';
    var option = options.find(function (row) { return key && row.value === key; });
    var values = {};
    if (option) {
      values[addonMode ? 'addon_name' : 'chosen_plan'] = option.textContent;
      if (!addonMode) values.plan_key = key;
    }
    var requested = false;
    var list = dialog.querySelector('[data-dyn-var-list]');
    function paint() {
      if (active !== stop) return;
      var section = Array.prototype.find.call(list.querySelectorAll('fieldset'), function (row) {
        return row.querySelector('legend').textContent === 'Checkout';
      });
      if (!section) return;
      section.querySelectorAll('button').forEach(function (entry) {
        var label = entry.textContent.split(' \\u00b7 ')[0];
        var example = values[${byId ? "entry.getAttribute('data-dyn-var-id').replace('ready:', '')" : "keys[label]"}];
        if (example != null) entry.textContent = ${byId ? "entry.title = " : ""}label + ' \\u00b7 ' + example;
      });
      if (requested) return;
      requested = true;
      singleOffer(source).then(function (id) { return id && read('offers/' + encodeURIComponent(id)); })
        .then(function (doc) {
          if (active !== stop) return;
          Object.assign(values, examples(doc, key, allowed, addonMode, source.indexOf('offer:') === 0));
          paint();
        }).catch(function () { /* The known draft choice remains selectable. */ });
    }
    var observer = new MutationObserver(paint);
    function stop() {
      observer.disconnect();
      dialog.removeEventListener('close', stop);
      active = undefined;
    }
    active = stop;
    dialog.addEventListener('close', stop);
    observer.observe(list, { childList: true });
  });
})();`;
export const checkoutPickerExamples = pickerExamples(false);
export const checkoutPickerExamplesById = pickerExamples(true);
