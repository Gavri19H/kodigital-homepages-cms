import { runtime, type StripeHost } from "./common";
import { mountStripe } from "./stripe";

const host = runtime.payment as StripeHost;
host.mountStripe = mountStripe;
