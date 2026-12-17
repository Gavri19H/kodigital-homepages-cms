import type { DynMoment } from "../../shared/moments";
import type { CellField, PixelCall, PixelPresetKey } from "./model";

// The seven ad platforms are saved settings of the one Pixel connection: data only, no code path per platform.
export interface PixelPreset {
  label: string;
  help: string;
  /** May hold "{id}", replaced by the encoded pixel id. */
  script_url: string;
  call: PixelCall;
  cells: Partial<Record<DynMoment, Array<{ event: string; fields?: CellField[] }>>>;
}

function picked(name: string, variable: string): CellField {
  return { name, source: { template: "{{v:x}}", spans: { x: { var: "ready:" + variable } } } };
}
// The same checkout and purchase variables the Meta, Google Ads and AppLovin presets use (presets.ts).
const checkoutValue = (name: string) => picked(name, "m_price");
const purchaseValue = (name: string) => picked(name, "m_amount");
const currency = picked("currency", "m_currency");

export const PIXEL_PRESETS: Record<PixelPresetKey, PixelPreset> = {
  // TikTok. Base code (address events.js?sdkid=<id>&lib=<global>, global ttq, window.TiktokAnalyticsObject, ttq.load / ttq.track):
  //   https://business-api.tiktok.com/portal/docs/pixel-cookie-consent-mode/v1.3
  // Events and value/currency: https://ads.tiktok.com/help/article/standard-events-parameters?lang=en
  //   https://ads.tiktok.com/help/article/how-to-adopt-tiktoks-updated-standard-events?lang=en ("SubmitForm" → "Lead", "CompletePayment" → "Purchase")
  //   https://business-api.tiktok.com/portal/docs/parameters/v1.3 (value = order total, price = per item)
  // ttq.load is a real function in the base code, never a queued call; the runner does its work (id record + script with sdkid),
  // so no init verb is queued. UNVERIFIED (no official page): whether events.js needs the _i/_t/_o id record when the address carries the id.
  tiktok: {
    label: "TikTok",
    help: "Paste your TikTok pixel ID from Events Manager.",
    script_url: "https://analytics.tiktok.com/i18n/pixel/events.js?sdkid={id}&lib=ttq",
    call: { global: "ttq", style: "method", track: "track", name_var: "TiktokAnalyticsObject" },
    cells: {
      email_given: [{ event: "Lead" }],
      checkout_opened: [{ event: "InitiateCheckout", fields: [checkoutValue("value"), currency] }],
      purchase: [{ event: "Purchase", fields: [purchaseValue("value"), currency] }],
    },
  },
  // Snapchat. Base code (address scevent.min.js, global snaptr, queue "queue", dispatch "handleRequest", snaptr('init'|'track', …)):
  //   https://developers.snap.com/marketing-api/Ads-API/snap-pixel
  // Events (SIGN_UP, START_CHECKOUT, PURCHASE; no LEAD) and price/currency/transaction_id:
  //   https://businesshelp.snapchat.com/s/article/pixel-direct-implementation?language=en_US
  snapchat: {
    label: "Snapchat",
    help: "Paste your Snap Pixel ID from Events Manager.",
    script_url: "https://sc-static.net/scevent.min.js",
    call: { global: "snaptr", style: "fn", init: "init", track: "track", queue: "queue", dispatch: "handleRequest" },
    cells: {
      email_given: [{ event: "SIGN_UP" }],
      checkout_opened: [{ event: "START_CHECKOUT", fields: [checkoutValue("price"), currency] }],
      purchase: [{ event: "PURCHASE", fields: [purchaseValue("price"), currency, picked("transaction_id", "m_transaction_id")] }],
    },
  },
  // Pinterest. Base code (address core.js, global pintrk, queue "queue" of real arrays, version "3.0", pintrk('load'|'track', …)):
  //   https://help.pinterest.com/en/business/article/install-the-base-code
  // Events (lead, signup, checkout; initiatecheckout from the page's image-tag example) and value/currency:
  //   https://help.pinterest.com/en/business/article/add-event-codes
  //   https://developers.pinterest.com/docs/api-features/pinterest-tag/
  // The base code has no dispatch check: core.js replaces window.pintrk (how exactly is UNVERIFIED).
  pinterest: {
    label: "Pinterest",
    help: "Paste your Pinterest tag ID from Ads Manager.",
    script_url: "https://s.pinimg.com/ct/core.js",
    call: { global: "pintrk", style: "fn", init: "load", track: "track", queue: "queue", version: "3.0" },
    cells: {
      email_given: [{ event: "lead" }],
      checkout_opened: [{ event: "initiatecheckout", fields: [checkoutValue("value"), currency] }],
      purchase: [{ event: "checkout", fields: [purchaseValue("value"), currency] }],
    },
  },
  // X. Base code (address uwt.js, global twq, queue "queue", dispatch "exe", version "1.1", twq('config'|'event', …)), events and value/currency:
  //   https://help.x.com/en/business-and-advertising/conversion-tracking-for-websites
  // Event ids are made per account in Events Manager ("tw-<pixel>-<event>"), so there are no default cells.
  x: {
    label: "X",
    help: "Paste your X pixel ID. X event IDs are made per account in Events Manager (tw-<pixel>-<event>): add a cell per event with that ID.",
    script_url: "https://static.ads-twitter.com/uwt.js",
    call: { global: "twq", style: "fn", init: "config", track: "event", queue: "queue", dispatch: "exe", version: "1.1" },
    cells: {},
  },
  // Bing (Microsoft Advertising UET). Base code (address bat.bing.com/bat.js, array uetq, on load new UET({ ti: <tag id>, q: uetq })):
  //   https://learn.microsoft.com/en-us/advertising/msa-help/hlp_ba_proc_uetv2addtag
  // uetq.push('event', <action>, { revenue_value, currency }) and the action names (generate_lead, begin_checkout, purchase):
  //   https://learn.microsoft.com/en-us/advertising/msa-help/hlp_ba_conc_uet_setup_master
  //   https://learn.microsoft.com/en-us/advertising/msa-help/hlp_BA_PROC_UET_ExampleEventsEcommerce
  bing: {
    label: "Bing",
    help: "Paste your UET tag ID from Microsoft Advertising.",
    script_url: "https://bat.bing.com/bat.js",
    call: { global: "uetq", style: "push", init: "UET", track: "event", id_key: "ti" },
    cells: {
      email_given: [{ event: "generate_lead" }],
      checkout_opened: [{ event: "begin_checkout", fields: [checkoutValue("revenue_value"), currency] }],
      purchase: [{ event: "purchase", fields: [purchaseValue("revenue_value"), currency] }],
    },
  },
  // Reddit. Base code (address pixel.js?pixel_id=<id>, global rdt, queue "callQueue", dispatch "sendEvent", rdt('init'|'track', …)):
  //   https://business.reddithelp.com/s/article/manual-conversion-events-with-the-reddit-pixel
  // Events (Lead, SignUp, Purchase; no checkout event) and value/currency:
  //   https://business.reddithelp.com/s/article/supported-conversion-events
  //   https://business.reddithelp.com/s/article/link-standard-events-to-conversion-events
  reddit: {
    label: "Reddit",
    help: "Paste your Reddit pixel ID from Events Manager. Reddit has no checkout event; add a Custom cell if you need one.",
    script_url: "https://www.redditstatic.com/ads/pixel.js?pixel_id={id}",
    call: { global: "rdt", style: "fn", init: "init", track: "track", queue: "callQueue", dispatch: "sendEvent" },
    cells: {
      email_given: [{ event: "Lead" }],
      purchase: [{ event: "Purchase", fields: [purchaseValue("value"), currency] }],
    },
  },
  // Quora. Global qp and qp('init'|'track', …): https://quoraadsupport.zendesk.com/hc/en-us/articles/360039502671-Advanced-Match
  //   https://quoraadsupport.zendesk.com/hc/en-us/articles/23065751885069-Conversion-API-Overview
  // Event labels: https://quoraadsupport.zendesk.com/hc/en-us/articles/360029101832-Standard-Events
  // UNVERIFIED: Quora publishes no base code on an official page (https://quoraadsupport.zendesk.com/hc/en-us/articles/115010466208-How-do-I-install-the-Quora-pixel
  // says to copy it from Ads Manager). The address a.quora.com/qevents.js, the queue "queue" / dispatch "qp" stub, the code strings
  // GenerateLead / InitiateCheckout / Purchase and the value field come from third-party guides and the served script, not the docs.
  // No currency field is documented.
  quora: {
    label: "Quora",
    help: "Paste your Quora pixel ID from Ads Manager (Pixels & Events).",
    script_url: "https://a.quora.com/qevents.js",
    call: { global: "qp", style: "fn", init: "init", track: "track", queue: "queue", dispatch: "qp" },
    cells: {
      email_given: [{ event: "GenerateLead" }],
      checkout_opened: [{ event: "InitiateCheckout" }],
      purchase: [{ event: "Purchase", fields: [purchaseValue("value")] }],
    },
  },
};
