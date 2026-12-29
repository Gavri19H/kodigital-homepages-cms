// These few labels must also work if the checkout UI pack fails to load.
export const hostTextDefaults = {
  retry: "Try again",
  load_failed: "Secure payment could not load. Please try again.",
  open_failed: "We couldn't open secure checkout. Please try again.",
  choose_bank_plan: "Choose the plan from your bank check to finish this payment.",
  choose_paypro_plan: "Choose the plan from your PayPro checkout to finish this payment.",
};

// Said before any checkout is open: a buyer came back from the bank to a browser that remembers nothing.
export const returnTextDefaults = {
  bank_declined: "Your bank did not approve this payment. Please try again.",
  finalize_gone: "This subscription can no longer be finalized.",
  finalize_failed: "Your card may have been charged. Retry to confirm your payment.",
  paypro_already_active: "You already have an active membership.",
};

// L9 may pass any subset as PaymentRequest.texts. Templates are plain text.
export const paymentTextDefaults = /* @__PURE__ */ Object.assign({}, hostTextDefaults, {
  pay: "Pay",
  pay_amount: "Pay {amount}",
  start_trial: "Start free trial · {amount} today",
  processing: "Processing",
  continue: "Continue",
  checkout_progress: "Checkout progress",
  create_account: "Create account",
  add_offer: "Add offer",
  get_the_app: "Get the app",
  payment_success: "Payment successful!",

  wallet_unavailable: "Wallet unavailable. You can pay by card.",
  choice_wallet: "One-click payment",
  choice_card: "Credit card",
  revised_total: "Your total is now {total}. Confirm this amount to pay.",
  declined: "Your payment was declined. Check your details or try another card.",
  technical: "We couldn't complete this payment. Please try again.",
  bank_declined: returnTextDefaults.bank_declined,
  bank_unverified: "We couldn't verify this bank return. Please check your membership before paying again.",
  session_unavailable: "We couldn't save this checkout for a bank return. Please try again.",
  email_required: "Please enter your email before checking out.",
  sign_in: "Please sign in before checking out.",
  sign_in_invalid: "We couldn't verify your sign-in. Please sign in again before checking out.",
  account_unavailable: "We couldn't verify your account. Please try again.",
  plan_not_found: "This membership plan is no longer available. Please choose another plan.",
  plan_unavailable: "This membership plan is not available. Please choose another plan.",
  plan_load_failed: "We couldn't load this plan's price, so nothing was charged. Please try again.",
  offer_unavailable: "This membership offer is not available. Please choose another plan.",
  selection_unavailable: "Checkout is unavailable for this selection. Please go back and choose your plan again.",
  origin_forbidden: "Checkout is unavailable here. Please open the original page.",
  prepare_failed: "We couldn't prepare secure payment. Please try again.",
  form_unavailable: "We couldn't load the secure payment form. Please try again.",
  already_active: "You already have an active membership. Open Account to manage your plan instead of checking out again.",
  in_progress: "A membership checkout is already in progress. Please wait a moment and try again.",
  paypro_wait: "Your PayPro checkout is awaiting confirmation. Please wait before trying another payment.",
  purchase_status_unavailable: "We couldn't confirm your purchase status. Please try again in a moment.",
  rate_limited: "Too many payment attempts. Please wait a minute and try again.",
  try_later: "Please try again in a moment.",
  lock_failed: "Could not start membership checkout. Please try again.",
  customer_check_failed: "We couldn't check your membership account. Please try again.",
  customer_create_failed: "We couldn't prepare your membership account. Please try again.",
  status_failed: "We couldn't check your membership status. Please try again.",
  replace_failed: "We couldn't replace your previous checkout. Please try again.",
  discount_failed: "We couldn't apply your introductory discount. Please try again.",
  subscription_failed: "We couldn't start your membership. Please try again.",
  resume_failed: "We couldn't resume secure payment. Please try again.",
  amount_invalid: "We couldn't confirm today's total for this plan. Please choose another plan.",
  invoice_invalid: "We couldn't confirm today's total. Please try again.",
  attempt_replaced: "This checkout attempt was replaced. Please try again.",
  finalize_pending: "The subscription is not active yet. Please try again.",
  finalize_gone: returnTextDefaults.finalize_gone,
  finalize_failed: returnTextDefaults.finalize_failed,
  secure_checkout: "Secure checkout",
  not_showing: "Checkout not showing?",
  check_again: "Check again",
  paypro_declined: "Your payment was declined. You can try again.",
  paypro_unconfirmed: "We can't confirm your PayPro payment yet. Please check again in a moment.",
  paypro_pending: "Your PayPro checkout is awaiting confirmation.",
  paypro_hold: "Your PayPro order is awaiting payment confirmation.",
  paypro_hold_order: "Your PayPro order is awaiting payment confirmation. Order {order}.",
  checkout_open: "Another checkout is still open. Please check again in a moment.",
  paypro_already_active: returnTextDefaults.paypro_already_active,
  addon_owned: "You already own this add-on.",
  addon_sign_in: "Sign in to your account to add this item.",
  addon_declined: "Your payment was declined. Please try again.",
  addon_no_card: "We couldn't charge this add-on because no card is saved. No purchase was made. Please continue with the skip button.",
  addon_failed: "We couldn't confirm this add-on. Please try again.",
  addon_unconfirmed: "We couldn't confirm this add-on. Check your account for the purchase.",
  addon_bank_unverified: "We couldn't verify the bank result. Check your account for the purchase.",
  addon_revised_total: "Your total is now {total}. Choose the offer again to confirm this amount.",
  paypro_addon_revised_total: "Your total is now {total}. Refresh the offer and select the add-on again.",
  saved_method_unavailable: "This saved payment method is unavailable for this purchase.",
});

export type PaymentTextKey = keyof typeof paymentTextDefaults;
export type PaymentTexts = Partial<Record<PaymentTextKey, string>>;
export type PaymentText = (key: PaymentTextKey, values?: Partial<Record<"amount" | "total" | "order", string>>) => string;

export function paymentText(texts?: PaymentTexts): PaymentText {
  return (key, values) => {
    const template = typeof texts?.[key] === "string" ? texts[key]! : paymentTextDefaults[key];
    if (!values) return template;
    const rendered = template.replace(/\{(amount|total|order)\}/g,
      (match, name: keyof typeof values) => values[name] ?? match);
    // A revised price must remain visible even if the operator omits its placeholder.
    return values.total && !template.includes("{total}") ? rendered + " " + values.total : rendered;
  };
}

const errorKeys: Record<string, PaymentTextKey> = {
  PACK_LOAD: "load_failed", EMAIL_REQUIRED: "email_required", SESSION_UNAVAILABLE: "session_unavailable",
  ACCOUNT_MISSING: "sign_in", ACCOUNT_INVALID: "sign_in_invalid", ACCOUNT_UNAVAILABLE: "account_unavailable",
  PLAN_NOT_FOUND: "plan_not_found", PLAN_TYPE_UNSUPPORTED: "plan_unavailable", PLANS_UPSTREAM: "plan_load_failed",
  FLOW_INTRO_PRICE_REQUIRED: "offer_unavailable", OFFER_KEYS_MISSING: "prepare_failed",
  PAYMENT_FORM_UNAVAILABLE: "form_unavailable", FINALIZE_KEY_UNAVAILABLE: "prepare_failed",
  PURCHASE_ALREADY_ACTIVE: "already_active", PURCHASE_IN_PROGRESS: "in_progress", PURCHASE_LOCK_FAILED: "lock_failed",
  CUSTOMER_SEARCH_FAILED: "customer_check_failed", CUSTOMER_CREATE_FAILED: "customer_create_failed",
  SUBSCRIPTION_LIST_FAILED: "status_failed", RETRYABLE_CANCEL_FAILED: "replace_failed",
  COUPON_CREATE_FAILED: "discount_failed", COUPON_CREATE_INVALID: "discount_failed",
  SUBSCRIPTION_CREATE_FAILED: "subscription_failed", SUBSCRIPTION_CREATE_INVALID: "subscription_failed",
  SUBSCRIPTION_INTERNAL: "subscription_failed", SUBSCRIPTION_RETRIEVE_FAILED: "resume_failed",
  SUBSCRIPTION_AMOUNT_INVALID: "amount_invalid", SUBSCRIPTION_INVOICE_INVALID: "invoice_invalid",
  SUBSCRIPTION_SECRET_MISSING: "prepare_failed", ATTEMPT_SUPERSEDED: "attempt_replaced",
  ORIGIN_FORBIDDEN: "origin_forbidden",
  FINALIZE_GONE: "finalize_gone", FINALIZE_NOT_ACTIVE: "finalize_pending",
  PAYPRO_PENDING: "paypro_wait", STATUS_UNAVAILABLE: "purchase_status_unavailable",
  RATE_LIMIT_EXCEEDED: "rate_limited", RATE_LIMIT_UNAVAILABLE: "try_later",
  UPSELL_ALREADY_OWNED: "addon_owned", ONE_TAP_NOT_ALLOWED: "saved_method_unavailable",
  OFFER_TICKET_INVALID: "selection_unavailable", PRICE_LIST_NOT_ALLOWED: "selection_unavailable",
  PRODUCT_NOT_FOUND: "selection_unavailable", OFFER_NOT_FOUND: "selection_unavailable", QUOTE_NOT_FOUND: "selection_unavailable",
  FALLBACK_NOT_ALLOWED: "selection_unavailable", ATTEMPT_NOT_OWNER: "selection_unavailable",
  declined: "declined", card_declined: "declined",
};

export function paymentErrorKey(code: string | undefined, fallback: PaymentTextKey): PaymentTextKey {
  if (code?.startsWith("VALIDATION_")) return "selection_unavailable";
  return code && Object.prototype.hasOwnProperty.call(errorKeys, code) ? errorKeys[code]! : fallback;
}
