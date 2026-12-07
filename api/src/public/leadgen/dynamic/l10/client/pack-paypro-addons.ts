import { runtime, type StripeHost } from "./common";
import { payProAddon } from "./paypro";

const host = runtime.payment as StripeHost;
host.mountAddons = (el, req, ctx, prepared) => {
  if (!host.mountPayPro) return ctx.fail("technical");
  return host.mountPayPro(el, req, ctx, prepared, payProAddon);
};
