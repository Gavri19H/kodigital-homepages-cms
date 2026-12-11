// Helpers shared by the parts-offers entries (moved verbatim from spec/parts-offers.ts by S0). Integrator-only:
// a slice overrides a helper's output in its own spec/offer-parts/<entry>.ts instead of editing this file.
import { KEYS_9A } from "../../../../../public/leadgen/dynamic/keys/9a";
import { checkoutMessageGroups } from "../../../dynamic/l9/inspector";
import type { ScalarBinding } from "../../types";

export const planCards = "part-plan-cards";
export const checkout = "part-checkout";
export const exitOffer = "part-exit-offer";
export const addon = "part-addon-offer";
export const account = "part-create-account";
export const getApp = "part-get-app";

export const content = planCards + "/content/";

export function checkoutField(key: string, options: Partial<Pick<ScalarBinding, "absentOption" | "colour" | "seed" | "valueMap">> = {}): ScalarBinding {
  const field = KEYS_9A.find(field => field.id === key && field.record === "part-type:Checkout")!;
  return { kind: "scalar", owner: "part", forTypes: ["Checkout"], key, path: field.path, ...options };
}

export function checkoutChoice(key: string, choices: Record<string, string>, absentOption?: string): ScalarBinding {
  return checkoutField(key, {
    seed: "drawn", absentOption, valueMap: Object.entries(choices).map(([option, stored]) => ({ option, stored })),
  });
}

export const checkoutContent = checkout + "/content/";
export const methods = checkoutContent + "payment-methods/";
export const summary = checkoutContent + "order-summary/";
export const legal = checkoutContent + "guarantee-and-legal/";
export const checkoutStyle = checkout + "/style/";
export const checkoutAction = checkout + "/action/";
export const productOffers = "/admin/leadgen/dyn/l8/offers";
export const checkoutMessageTables = [
  "buttons-and-labels-9/buttons-and-labels", "card-and-bank-problems-7/card-and-bank-problems",
  "loading-problems-9/loading-problems", "account-problems-8/account-problems",
  "plan-and-price-problems-9/plan-and-price-problems", "busy-please-wait-10/busy-please-wait", "paypro-9/paypro",
].map(suffix => checkoutContent + suffix);
export const addonMessageTable = addon + "/content/add-on-messages-10/add-on-messages";

export function messagePaths(oneTap: boolean): string[] {
  return checkoutMessageGroups.filter(group => (group.mode === "one_tap") === oneTap)
    .flatMap(group => group.fields.map(field => "props.texts." + field.key));
}

export const addonContent = addon + "/content/";

export const accountExisting = account + "/action/email-already-has-an-account";
export const accountExistingPath = "plan[].cells[op=register].rules.on_existing";

export const exitAction = exitOffer + "/action/";
export const onScreens = exitAction + "on-screens";
export const opensWhen = exitAction + "opens-when";
export const onlyWhen = exitAction + "only-when";
