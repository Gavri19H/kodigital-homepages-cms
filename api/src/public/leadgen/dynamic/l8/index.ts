import { registerDynAdminPage, registerDynOfferKind } from "../../../../admin/leadgen/dynamic/slots";
import { registerDynAdminRoute, registerDynProductOfferReader, registerDynPublicRoute, registerDynVariableSource } from "../registry";
import { priceListVariables } from "./variables";

const handlers = () => import("../../../../admin/leadgen/dynamic/l8/offers-handlers");
const pages = () => import("../../../../admin/leadgen/dynamic/l8/ui-offers");
const auctions = () => import("../../../../admin/leadgen/dynamic/l8/auction-handlers");

export function register(): void {
  registerDynProductOfferReader({ lane: "l8", read: (db, env, id, bought) => import("./payment-offer").then(m => m.readPaymentOffer(db, env, id, bought)) });
  const offers = "l8/offers";
  const offer = "l8/offers/:id";
  registerDynOfferKind({ lane: "l8", key: "product", label: "Product offers", href: "/admin/leadgen/dyn/l8/offers" });
  registerDynAdminPage({ lane: "l8", path: offers, title: "Product offers", render: async c => (await pages()).productOffersPage(c) });
  registerDynAdminPage({ lane: "l8", path: offers + "/new", title: "New product offer", render: async c => (await pages()).productOfferEditorPage(c) });
  registerDynAdminPage({ lane: "l8", path: offer, title: "Edit product offer", render: async c => (await pages()).productOfferEditorPage(c) });
  registerDynAdminRoute({ lane: "l8", method: "GET", path: offers, handler: async c => (await handlers()).listOffersHandler(c) });
  registerDynAdminRoute({ lane: "l8", method: "POST", path: offers, handler: async c => (await handlers()).writeOfferHandler(c) });
  registerDynAdminRoute({ lane: "l8", method: "GET", path: offers + "/ready", handler: async c => (await handlers()).listOfferReadyHandler(c) });
  registerDynAdminRoute({ lane: "l8", method: "GET", path: offer + "/ready", handler: async c => (await handlers()).readOfferReadyHandler(c) });
  registerDynAdminRoute({ lane: "l8", method: "GET", path: offer + "/id-check", handler: async c => (await handlers()).readOfferIdCheckHandler(c) });
  registerDynAdminRoute({ lane: "l8", method: "GET", path: offer + "/id-lists", handler: async c => (await handlers()).readOfferIdListsHandler(c) });
  registerDynAdminRoute({ lane: "l8", method: "GET", path: offer, handler: async c => (await handlers()).readOfferHandler(c) });
  registerDynAdminRoute({ lane: "l8", method: "PUT", path: offer, handler: async c => (await handlers()).writeOfferHandler(c) });
  registerDynAdminRoute({ lane: "l8", method: "DELETE", path: offer, handler: async c => (await handlers()).deleteOfferHandler(c) });
  registerDynAdminRoute({
    lane: "l8", method: "POST", path: offer + "/duplicate", handler: async c => (await handlers()).duplicateOfferHandler(c),
  });
  registerDynAdminRoute({
    lane: "l8", method: "POST", path: "l8/test-link",
    handler: async c => (await import("../../../../admin/leadgen/dynamic/l8/test-link-handler")).testLinkHandler(c),
  });
  registerDynAdminRoute({
    lane: "l8", method: "GET", path: "l8/quotes/:quote_id/test-visits",
    handler: async c => (await import("../../../../admin/leadgen/dynamic/l8/test-link-handler")).testVisitsHandler(c),
  });

  const lane = "l8";
  const auction = "l8/auctions/:id";
  registerDynAdminPage({ lane, path: auction, title: "Product offers in this auction",
    render: async c => (await import("../../../../admin/leadgen/dynamic/l8/ui-auction")).auctionPage(c),
  });
  registerDynAdminRoute({ lane, method: "GET", path: auction + "/members", handler: async c => (await auctions()).getMembers(c) });
  registerDynAdminRoute({ lane, method: "PUT", path: auction + "/members", handler: async c => (await auctions()).putMembers(c) });
  registerDynAdminRoute({ lane, method: "POST", path: auction + "/rules", handler: async c => (await auctions()).addRule(c) });
  registerDynAdminRoute({ lane, method: "DELETE", path: auction + "/rules/:rule_id", handler: async c => (await auctions()).removeRule(c) });
  registerDynAdminRoute({ lane, method: "POST", path: auction + "/try", handler: async c => (await auctions()).tryVisitor(c) });

  registerDynPublicRoute({
    lane, method: "POST", path: "l8/offer", handler: async c => (await import("./public-route")).checkoutOfferHandler(c),
  });
  registerDynAdminRoute({
    lane, method: "GET", path: "l8/checkout-sources",
    handler: async c => (await import("../../../../admin/leadgen/dynamic/l8/sources-handler")).checkoutSourcesHandler(c),
  });
  registerDynAdminRoute({
    lane, method: "GET", path: "l8/quotes/:quote_id/answer-buckets",
    handler: async c => (await import("../../../../admin/leadgen/auction-buckets-handlers")).listQuoteAnswerBucketsHandler(c),
  });
  registerDynAdminRoute({
    lane, method: "GET", path: "l8/split-overview",
    handler: async c => (await import("../../../../admin/leadgen/auction-buckets-handlers")).splitOverviewHandler(c),
  });
  registerDynVariableSource(priceListVariables);
}
