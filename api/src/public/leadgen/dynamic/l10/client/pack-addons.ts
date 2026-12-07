import { renderStripeAddons } from "./addons";
import { runtime, type StripeHost } from "./common";

(runtime.payment as StripeHost).mountAddons = renderStripeAddons;
