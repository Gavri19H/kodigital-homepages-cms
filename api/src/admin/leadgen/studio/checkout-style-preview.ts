import { escapeHtml } from "../../../editor/sanitize";
import { validStyles } from "../../../public/leadgen/dynamic/exact-style/css";
import { record, type Values } from "../../../public/leadgen/dynamic/exact-style/fields";
import { paymentTextDefaults } from "../../../public/leadgen/dynamic/l10/shared/texts";
import { type renderPricedCheckout, renderDetailedCheckout } from "../../../public/leadgen/dynamic/l9/model";

type Pricing = Parameters<typeof renderPricedCheckout>[1];
type Props = Parameters<typeof renderPricedCheckout>[0];
type Roles = Record<string, Values>;

export function checkoutRoles(part: Record<string, unknown>): Roles | undefined {
  const dyn = record(part.props) && part.props.dyn;
  const value = record(dyn) && dyn.exact_style;
  if (!validStyles(value, "part")) return;
  const roles = { ...value["part-plan-cards"], ...value["part-checkout"], ...value["part-addon-offer"] };
  return Object.keys(roles).length ? roles : undefined;
}

function steps() {
  const items = ["Create account", "Add offer", "Get the app"].map((label, i) =>
    '<li style="display:grid;flex:1;text-align:center"' + (i === 1 ? ' aria-current="step"' : "") + '><span>' + label +
    '</span><b>' + (i + 1) + '</b>' + (i < 2 ? '<span aria-hidden="true" style="height:2px;background:currentColor"></span>' : "") + '</li>');
  return '<ol data-l9-steps style="display:flex;list-style:none">' + items.join("") + '</ol>';
}

// No payment SDK or transactions in the editable document. Draw the actual
// labels and the selected method, with transient messages only when styled.
function payment(props: Props, roles: Roles, total: string) {
  const text = props.texts ?? {};
  const look = props.pay_look;
  const method = (label: string, picked: boolean) => '<label class="lg-dyn-pay-method"><input type="radio"' +
    (picked ? " checked" : "") + '>' + escapeHtml(label) + '</label>';
  return '<div data-l9-pay style="display:grid">' +
    method(text.choice_card ?? paymentTextDefaults.choice_card, true) +
    method(text.choice_wallet ?? paymentTextDefaults.choice_wallet, false) +
    (look?.legal_line_above ? '<small class="lg-dyn-pay-legal">' + escapeHtml(look.legal_line_above) + '</small>' : "") +
    '<span class="lg-dyn-pay-total">' + total + '</span>' +
    '<button type="button" class="lg-btn lg-dyn-pay-submit">' + escapeHtml(text.pay ?? paymentTextDefaults.pay) + '</button>' +
    (props.mode !== "one_tap" && look?.secure_line ? '<small data-l9-secure>' + escapeHtml(look.secure_line) + '</small>' : "") +
    (roles.status ? '<span class="lg-dyn-pay-status">' + escapeHtml(text.processing ?? paymentTextDefaults.processing) + '</span>' : "") +
    (roles.error ? '<span class="lg-dyn-pay-error">' + escapeHtml(text.declined ?? paymentTextDefaults.declined) + '</span>' : "") +
    (roles.retry ? '<button type="button" class="lg-dyn-pay-retry">' + escapeHtml(text.payment_retry ?? paymentTextDefaults.retry) + '</button>' : "") +
    '</div>';
}

// The regular plan and summary renderer owns the layout and prices. Supply
// just the extra states the operator wants to see in the editable preview.
export function checkoutStylePreview(props: Props, roles: Roles, prices?: Pricing) {
  const addon = props.mode === "one_tap";
  const pay = props.show.payment && (!addon ||
    ["payment", "total", "method", "selectedMethod", "pay", "terms", "status", "error", "retry"].some(k => roles[k]));
  const total = prices?.products.find(product => product.key === prices.picked)?.total ?? "—";
  return renderDetailedCheckout(props, prices, {
    steps: addon && props.addon_look?.steps_shown === "shown" ? steps() : "",
    payment: pay ? payment(props, roles, escapeHtml(total)) : "",
    oldPrice: !!roles.oldPrice,
    discount: !!roles.discount,
  });
}
