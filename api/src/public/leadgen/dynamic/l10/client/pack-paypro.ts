import { runtime, type StripeHost } from "./common";
import { mountPayPro } from "./paypro";

(runtime.payment as StripeHost).mountPayPro = mountPayPro;
