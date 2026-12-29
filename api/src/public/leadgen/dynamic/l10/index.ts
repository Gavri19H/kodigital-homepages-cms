import { registerDynAdminPage } from "../../../../admin/leadgen/dynamic/slots";
import type { Env } from "../../../../env";
import { registerDynAdminRoute, registerDynPublicRoute, registerDynSiteRootFile, type DynPublicRoute } from "../registry";
import { enforcePaymentRateLimit } from "./server/limit";
import { APPLE_PAY_FILE_PATH, serveSiteFile } from "./server/site-file";
import { LG_DYN_PACKS } from "../packs.generated";

const lane = "l10";
const applePayAdmin = () => import("../../../../admin/leadgen/dynamic/l10/apple-pay");

async function paymentRequestGate(env: Env, request: Request, path: string): Promise<Response | undefined> {
  if (request.method !== "POST") return;
  if (path !== "pay/paypro/return") {
    // The public router has already resolved this request to an active tenant host.
    const origin = request.headers.get("Origin");
    if (origin === null || origin === "null" || origin.includes("*") || origin !== new URL(request.url).origin) {
      return Response.json({ error: {
        code: "ORIGIN_FORBIDDEN", message: "Checkout isn't available right now. Please refresh the page and try again in a moment.",
      } }, { status: 403, headers: { "Cache-Control": "no-store" } });
    }
  }
  return enforcePaymentRateLimit(request, env, path);
}

function paymentRoute(method: "GET" | "POST", path: string, handler: DynPublicRoute["handler"]): void {
  registerDynPublicRoute({
    lane, method, path,
    handler: async c => {
      const response = (await paymentRequestGate(c.env, c.req.raw, path)) ?? await handler(c);
      if (path === "pay/prepare") {
        // Error responses also need the editable checkout wording.
        response.headers.set("X-Lg-Checkout-Pack", "/lg/runtime/dyn/" + LG_DYN_PACKS["l10-checkout"]!.file);
      }
      if (path === "pay/prepare" || response.status === 401) {
        response.headers.set("X-Lg-Form-Pack", "/lg/runtime/dyn/" + LG_DYN_PACKS["l10-form"]!.file);
      }
      return response;
    },
  });
}

export function register(): void {
  paymentRoute("POST", "pay/regular-prices", async c => (await import("./server/regular-prices")).regularPrices(c));
  paymentRoute("POST", "pay/prepare", async c => (await import("./server/intent")).prepareHandler(c));
  paymentRoute("POST", "pay/stripe/intent", async c => (await import("./server/intent")).intentHandler(c));
  paymentRoute("POST", "pay/stripe/finalize", async c => (await import("./server/finalize")).finalizeHandler(c));
  paymentRoute("POST", "pay/stripe/one-tap", async c => (await import("./server/one-tap")).oneTapHandler(c));
  paymentRoute("POST", "pay/paypro/mint", async c => (await import("./server/paypro")).mintHandler(c));
  paymentRoute("POST", "pay/paypro/completed", async c => (await import("./server/paypro")).completedHandler(c));
  paymentRoute("GET", "pay/bank.js", async () => new Response(LG_DYN_PACKS["l10-return"]!.js, {
    headers: { "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": "no-store" },
  }));
  // A page without a Checkout doesn't name the payment script. l12 asks for it here when a buyer comes back from the bank.
  paymentRoute("GET", "pay/return.js", async () => new Response(null, {
    status: 302, headers: { Location: "/lg/runtime/dyn/" + LG_DYN_PACKS.l10!.file, "Cache-Control": "no-store" },
  }));
  for (const method of ["POST", "GET"] as const) {
    paymentRoute(method, "pay/paypro/return", async c => (await import("./server/paypro")).returnHandler(c));
  }
  paymentRoute("POST", "pay/paypro/technical-failure", async c => (await import("./server/paypro")).technicalFailureHandler(c));

  registerDynSiteRootFile({
    lane, path: APPLE_PAY_FILE_PATH,
    handler: (c, siteId) => serveSiteFile(c, siteId, APPLE_PAY_FILE_PATH),
  });
  registerDynAdminRoute({
    lane, method: "GET", path: "l10/site-files",
    handler: async c => (await applePayAdmin()).getSiteFiles(c),
  });
  registerDynAdminRoute({
    lane, method: "PUT", path: "l10/site-files",
    handler: async c => (await applePayAdmin()).saveSiteFiles(c),
  });
  registerDynAdminPage({
    lane, path: "l10/apple-pay", title: "Apple Pay domain file",
    render: async c => (await applePayAdmin()).applePayPage(c),
  });
}
