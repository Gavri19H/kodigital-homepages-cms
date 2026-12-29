import type { PaymentText } from "../shared/texts";

export interface PaymentLook {
  card_brand_logos?: boolean;
  card_fields?: "funnel_default" | "boxed" | "filled";
  legal_line_above?: string;
  messages_show?: "under_pay_button" | "box_above_form";
  pay_button?: "funnel_default" | "full_width_large";
  while_paying?: "spinner_button" | "dim_form";
  payment_method_picked?: "none" | "wallet" | "card" | "paypal";
  wallet_buttons?: "above_card" | "below_card";
}

// The site name is the page's own tab title (serve.ts funnelTabTitle: the site's name, else its host),
// the same source the Stripe card form uses for its merchant text. It is never typed by the operator.
function legalLine(form: HTMLElement, line: string) {
  const legal = append(form, "div", "legal");
  legal.style.cssText = "min-width:0;overflow-wrap:anywhere;font-size:.875em;" +
    "color:var(--lg-dyn-ink-checkout-secondary," + role("text_muted") + ")";
  legal.textContent = line.replace(/\{site[ _]name\}/gi, () => document.title?.trim() ?? "");
}

const role = (name: string) => "var(--lg-role-" + name + ",var(--lg-dyn-role-" + name + "))";

export function stylePaymentButton(node: HTMLButtonElement) {
  node.className += " lg-btn lg-continue";
  node.style.cssText = `color:${role("button_primary_text")};background:${role("button_primary_bg")};` +
    "box-sizing:border-box;max-inline-size:100%;white-space:normal;overflow-wrap:anywhere";
}

function append<K extends keyof HTMLElementTagNameMap>(parent: HTMLElement, tag: K, name: string) {
  const node = document.createElement(tag);
  node.className = "lg-dyn-pay-" + name;
  return parent.appendChild(node);
}

// Walk controller.ts:271-282,2927-2929. The theme frames the four brand marks.
function cardMountWithLogos(parent: HTMLElement) {
  const row = append(parent, "div", "card-logos");
  row.style.cssText = "display:flex;flex-wrap:wrap;gap:var(--lg-space-sm,8px);margin-block-end:var(--lg-space-md,16px)";
  function badge(name: string, background: string) {
    const tile = append(row, "div", "card-brand");
    tile.setAttribute("role", "img");
    tile.setAttribute("aria-label", name);
    tile.style.cssText = "width:48px;height:32px;box-sizing:border-box;display:flex;align-items:center;justify-content:center;" +
      `border-radius:var(--lg-radius-sm,4px);border:1px solid ${role("border")};background-color:${background}`;
    return tile;
  }
  function wordmark(name: string, label: string, background: string, style: string) {
    const mark = badge(name, background).appendChild(document.createElement("span"));
    mark.textContent = label;
    mark.style.cssText = style;
  }
  wordmark("Visa", "VISA", "#fff", "font-size:11px;font-weight:700;color:#1a1f71;font-style:italic");
  const master = badge("Mastercard", "#fff");
  master.style.gap = "1px";
  master.style.direction = "ltr";
  const circle = "width:14px;height:14px;border-radius:50%;opacity:.9;";
  master.appendChild(document.createElement("div")).style.cssText = circle + "background-color:#eb001b";
  master.appendChild(document.createElement("div")).style.cssText = circle + "background-color:#f79e1b;margin-left:-5px";
  wordmark("American Express", "AMEX", "#006fcf", "font-size:8px;font-weight:800;color:#fff;letter-spacing:.3px");
  wordmark("Discover", "DISCOVER", "#fff", "font-size:7px;font-weight:700;color:#ff6600");
  return append(parent, "div", "card-element");
}

// A look only: the same submit, lock and events run while it shows. Pay stays disabled with "Processing"
// in the status line (walk controller.ts:2937 disables Pay and shows "Processing").
function whilePaying(look: NonNullable<PaymentLook["while_paying"]>, form: HTMLElement, pay: HTMLElement, on: boolean) {
  if (look === "dim_form") {
    form.style.opacity = on ? ".6" : "";
    form.style.pointerEvents = on ? "none" : "";
    return;
  }
  const old = pay.querySelector(".lg-dyn-pay-spinner");
  if (!on || old) {
    if (!on) old?.parentNode?.removeChild(old);
    return;
  }
  appendSpinner(pay);
}

export function appendSpinner(parent: HTMLElement) {
  const spinner = append(parent, "span", "spinner");
  spinner.setAttribute("aria-hidden", "true");
  spinner.style.cssText = "display:inline-block;box-sizing:border-box;inline-size:1em;block-size:1em;vertical-align:-.15em;" +
    "margin-inline-start:var(--lg-space-xs);border:2px solid currentColor;border-inline-end-color:transparent;border-radius:50%";
  if (!(typeof matchMedia == "function" && matchMedia("(prefers-reduced-motion: reduce)").matches)) {
    spinner.animate?.([{ transform: "rotate(0turn)" }, { transform: "rotate(1turn)" }], { duration: 800, iterations: Infinity });
  }
}

export function paymentLabel(node: HTMLButtonElement, text: string) {
  const label = node.querySelector(".lg-btn-label") ?? node.appendChild(document.createElement("span"));
  label.className = "lg-btn-label";
  label.textContent = text;
}

function button(parent: HTMLElement, name: string, label: string): HTMLButtonElement {
  const node = append(parent, "button", name);
  node.type = "button";
  paymentLabel(node, label);
  stylePaymentButton(node);
  return node;
}

export function feedback(parent: HTMLElement, retryLabel: string, dimmed = false) {
  const group = append(parent, "div", "feedback");
  group.style.cssText = "min-width:0;padding-block:var(--lg-space-md) 8px;overflow-wrap:anywhere";
  const alert = append(group, "div", "error");
  alert.setAttribute("role", "alert");
  alert.style.color = "var(--lg-dyn-checkout-error,var(--lg-role-error,currentColor))";
  const again = button(group, "retry", retryLabel);
  if (dimmed) again.style.pointerEvents = "auto";
  again.style.marginBlockStart = "var(--lg-space-sm)";
  let retry: (() => void) | undefined;
  again.addEventListener("click", () => {
    const action = retry;
    clearError();
    action?.();
  });
  function clearError() {
    retry = undefined;
    alert.textContent = "";
    group.hidden = alert.hidden = again.hidden = true;
  }
  clearError();
  return {
    clearError,
    showError(message: string, action?: () => void, positive = false) {
      alert.dir = "auto";
      alert.setAttribute("role", positive ? "status" : "alert");
      alert.style.color = positive ? "inherit" : "var(--lg-dyn-checkout-error,var(--lg-role-error,#C0392B))";
      retry = action;
      group.hidden = alert.hidden = false;
      alert.textContent = message;
      again.hidden = !action;
    },
  };
}

export function createPayUI(el: HTMLElement, text: PaymentText, look?: PaymentLook) {
  el.textContent = "";
  // "In a box above the form": the messages sit before the whole form, so the method-choice layout never moves them.
  const above = look?.messages_show === "box_above_form" ? feedback(el, text("retry")) : undefined;
  if (above) {
    (el.firstChild as HTMLElement).style.cssText += ";margin-block-start:var(--lg-space-md);padding:var(--lg-space-sm) var(--lg-space-md);" +
      "border:1px solid " + role("error") + ";border-radius:var(--lg-dyn-checkout-radius,var(--lg-radius-md))";
  }
  const form = append(el, "div", "form");
  form.style.cssText = "display:grid;grid-template-columns:minmax(0,1fr);min-width:0;overflow-wrap:anywhere;" +
    "padding-block-start:var(--lg-space-md);gap:var(--lg-space-md)";
  // Read by the "As a choice" layout (choice.ts) to pick the first method.
  if (look?.payment_method_picked) form.setAttribute("data-lg-pay-picked", look.payment_method_picked);
  // Wallets sit above the card (walk controller.ts:2930); "Below the card" moves the same block after it.
  const below = look?.wallet_buttons === "below_card";
  const cardFirst = below ? append(form, "div", "card") : undefined;
  const express = append(form, "div", "express");
  const card = cardFirst ?? append(form, "div", "card");
  const total = append(form, "div", "total");
  total.setAttribute("role", "status");
  total.setAttribute("aria-live", "polite");
  total.hidden = true;
  const notice = append(form, "div", "status");
  notice.setAttribute("role", "status");
  notice.hidden = true;
  if (look?.legal_line_above) legalLine(form, look.legal_line_above);
  const pay = button(form, "submit", text("pay"));
  pay.setAttribute("data-lg-pay-confirm", "true");
  // Walk controller.ts:2937 draws Pay full width and about 49px tall; here in theme sizes.
  if (look?.pay_button === "full_width_large") pay.style.cssText += ";inline-size:100%;min-block-size:var(--lg-space-xxl);font-size:1.125em";
  let charge: HTMLElement | undefined;
  const messages = above ?? feedback(form, text("retry"), look?.while_paying === "dim_form");
  return {
    express, payment: card, pay, ...messages,
    // Only the Stripe card form mounts a field. PayPro, add-ons and receipt recovery have none.
    createCardMount: look?.card_brand_logos === true ? () => cardMountWithLogos(card) : undefined,
    status(message: string) {
      notice.textContent = message;
      notice.hidden = !message;
    },
    showTotal(message: string) {
      total.textContent = message;
      total.hidden = false;
    },
    /** The amount and currency really charged, directly above Pay. Only a page in another currency needs it. */
    showCharge(amount: string) {
      if (!charge) {
        if (!amount) return;
        const after = Array.from(form.childNodes);
        charge = append(form, "div", "charge");
        // Pay and what stands below it follow the amount.
        for (const node of after.slice(after.indexOf(pay))) form.appendChild(node);
      }
      charge.textContent = amount;
      charge.hidden = !amount;
    },
    busy(on: boolean) {
      pay.disabled = on;
      pay.style.opacity = on ? "0.65" : "";
      pay.style.cursor = on ? "progress" : "";
      pay.setAttribute("aria-busy", String(on));
      if (look?.while_paying) whilePaying(look.while_paying, form, pay, on);
    },
  };
}
