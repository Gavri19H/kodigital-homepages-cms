import type { PaymentText } from "../shared/texts";
import type { createPayUI } from "./ui";

type PayUI = ReturnType<typeof createPayUI>;
const role = (name: string) => "var(--lg-role-" + name + ",var(--lg-dyn-role-" + name + "))";
let groups = 0;

// Offer setting "Payment methods: as a choice". The wallet option comes first and is pre-selected, unless the
// Checkout picks Card first (pay_look.payment_method_picked; PayPal is one of the wallets).
// The card form keeps its own visibility rules: with no wallet on screen it shows exactly as before.
export function methodChoice(ui: PayUI, text: PaymentText): PayUI {
  const { express, payment, pay } = ui;
  const form = express.parentNode as HTMLElement;
  const name = "lg-dyn-pay-method-" + ++groups;
  let picked = form.getAttribute("data-lg-pay-picked") === "card" ? "card" : "wallet";
  const option = (value: string) => {
    const row = document.createElement("label");
    row.className = "lg-dyn-pay-method";
    row.style.cssText = "display:flex;align-items:center;gap:var(--lg-space-sm);cursor:pointer;" +
      "padding:var(--lg-space-sm) var(--lg-space-md);border:1px solid " + role("border") +
      ";border-radius:var(--lg-dyn-checkout-radius,var(--lg-radius-md))";
    const input = row.appendChild(document.createElement("input"));
    input.type = "radio";
    input.name = name;
    input.value = value;
    input.checked = value === picked;
    input.style.accentColor = role("accent");
    input.addEventListener("change", () => {
      if (!input.checked) return;
      picked = value;
      sync();
    });
    row.appendChild(document.createElement("span")).textContent = text(value === "wallet" ? "choice_wallet" : "choice_card");
    return row;
  };
  const walletRow = option("wallet");
  const cardRow = option("card");
  const nodes = Array.from(form.childNodes);
  const rest = nodes.filter(node => node !== express && node !== payment);
  // The rows follow the form's wallet position ("Below the card" puts the card first).
  const wallet = [walletRow, express], cards = [cardRow, payment];
  const order = nodes.indexOf(payment) < nodes.indexOf(express) ? [...cards, ...wallet] : [...wallet, ...cards];
  for (const node of [...order, ...rest]) form.appendChild(node);

  // The Stripe pack sets express.hidden when no wallet is available or an error shows.
  function sync() {
    const wallets = !express.hidden;
    walletRow.hidden = cardRow.hidden = !wallets;
    express.style.display = wallets && picked === "card" ? "none" : "";
    payment.style.display = pay.style.display = wallets && picked === "wallet" ? "none" : "";
  }
  const after = <A extends unknown[]>(run: (...args: A) => void) => (...args: A) => {
    run(...args);
    sync();
  };
  sync();
  return {
    ...ui, busy: after(ui.busy), status: after(ui.status), showError: after(ui.showError), clearError: after(ui.clearError),
  };
}
