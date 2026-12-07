import type { PaymentText } from "../shared/texts";

const role = (name: string) => "var(--lg-role-" + name + ",var(--lg-dyn-role-" + name + "))";

export function stylePaymentButton(node: HTMLButtonElement) {
  node.style.cssText = `font:inherit;color:${role("button_primary_text")};background:${role("button_primary_bg")};` +
    "border-radius:var(--lg-dyn-checkout-radius,var(--lg-radius-md));" +
    "padding:var(--lg-dyn-checkout-padding,var(--lg-space-sm)) var(--lg-dyn-checkout-padding-x,var(--lg-space-md))";
}

function append<K extends keyof HTMLElementTagNameMap>(parent: HTMLElement, tag: K, name: string) {
  const node = document.createElement(tag);
  node.className = "lg-dyn-pay-" + name;
  return parent.appendChild(node);
}

function button(parent: HTMLElement, name: string, label: string): HTMLButtonElement {
  const node = append(parent, "button", name);
  node.type = "button";
  node.textContent = label;
  stylePaymentButton(node);
  return node;
}

export function feedback(parent: HTMLElement, retryLabel: string) {
  const alert = append(parent, "div", "error");
  alert.setAttribute("role", "alert");
  alert.style.color = "var(--lg-dyn-checkout-error,var(--lg-role-error,currentColor))";
  const again = button(parent, "retry", retryLabel);
  let retry: (() => void) | undefined;
  again.addEventListener("click", () => {
    const action = retry;
    clearError();
    action?.();
  });
  function clearError() {
    retry = undefined;
    alert.textContent = "";
    alert.hidden = again.hidden = true;
  }
  clearError();
  return {
    clearError,
    showError(message: string, action?: () => void) {
      retry = action;
      alert.textContent = message;
      alert.hidden = false;
      again.hidden = !action;
    },
  };
}

export function createPayUI(el: HTMLElement, text: PaymentText) {
  el.textContent = "";
  const form = append(el, "div", "form");
  form.style.cssText = "display:grid;min-width:0;padding-block-start:var(--lg-space-md);gap:var(--lg-space-md)";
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
