import type { PaymentText } from "../shared/texts";

export interface PaymentLook {
  card_brand_logos?: boolean;
  card_fields?: "funnel_default" | "boxed" | "filled";
}

const role = (name: string) => "var(--lg-role-" + name + ",var(--lg-dyn-role-" + name + "))";

export function stylePaymentButton(node: HTMLButtonElement) {
  node.style.cssText = `font:inherit;color:${role("button_primary_text")};background:${role("button_primary_bg")};` +
    "border:0;border-radius:var(--lg-dyn-checkout-radius,var(--lg-radius-md));" +
    "box-sizing:border-box;max-inline-size:100%;white-space:normal;overflow-wrap:anywhere;" +
    "padding:var(--lg-dyn-checkout-padding,var(--lg-space-sm)) var(--lg-dyn-checkout-padding-x,var(--lg-space-md))";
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

function button(parent: HTMLElement, name: string, label: string): HTMLButtonElement {
  const node = append(parent, "button", name);
  node.type = "button";
  node.textContent = label;
  stylePaymentButton(node);
  return node;
}

export function feedback(parent: HTMLElement, retryLabel: string) {
  const group = append(parent, "div", "feedback");
  group.style.cssText = "min-width:0;padding-block-start:var(--lg-space-md);overflow-wrap:anywhere";
  const alert = append(group, "div", "error");
  alert.setAttribute("role", "alert");
  alert.style.color = "var(--lg-dyn-checkout-error,var(--lg-role-error,currentColor))";
  const again = button(group, "retry", retryLabel);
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
    showError(message: string, action?: () => void) {
      retry = action;
      group.hidden = alert.hidden = false;
      alert.textContent = message;
      again.hidden = !action;
    },
  };
}

export function createPayUI(el: HTMLElement, text: PaymentText, look?: PaymentLook) {
  el.textContent = "";
  const form = append(el, "div", "form");
  form.style.cssText = "display:grid;grid-template-columns:minmax(0,1fr);min-width:0;overflow-wrap:anywhere;" +
    "padding-block-start:var(--lg-space-md);gap:var(--lg-space-md)";
  const express = append(form, "div", "express");
  const payment = append(form, "div", "card");
  const total = append(form, "div", "total");
  total.setAttribute("role", "status");
  total.setAttribute("aria-live", "polite");
  total.hidden = true;
  const notice = append(form, "div", "status");
  notice.setAttribute("role", "status");
  notice.hidden = true;
  const pay = button(form, "submit", text("pay"));
  pay.setAttribute("data-lg-pay-confirm", "true");
  return {
    express, payment, pay, ...feedback(form, text("retry")),
    // Only the Stripe card form mounts a field. PayPro, add-ons and receipt recovery have none.
    createCardMount: look?.card_brand_logos === true ? () => cardMountWithLogos(payment) : undefined,
    status(message: string) {
      notice.textContent = message;
      notice.hidden = !message;
    },
    showTotal(message: string) {
      total.textContent = message;
      total.hidden = false;
    },
    busy(on: boolean) {
      pay.disabled = on;
      pay.setAttribute("aria-busy", String(on));
    },
  };
}
