// LeadGen banner render (contract 07 §20 + §19 step 14). Stage-A building
// block: PURE given its inputs (the caller supplies the surfaced carriers +
// the banner config + the resolved banner design — no I/O). Produces ONE
// `banner_render_id` for the render, the escaped HTML, the per-slot resolved
// data, one `carrier_impression` record per rendered slot, and the list of
// carriers DROPPED with their dedicated `carrier_filtered_reason` (§29 issue
// 31: reasons live in dedicated fields, never in answer_value_normalized).
//
// §20 modes (leadgen_auction_banners.mode + leadgen_auctions.banner_config_json):
//   * automatic — map ONLY the canonical normalized Carrier fields → slots via
//     `field_map_json` (validated by validateBannerFieldMap; unknown fields
//     rejected). resolveBannerSlots reads only the mapped canonical fields.
//   * manual — render the static `banner_config_json`
//     (headline/subheadline/logo/cta/legal) around each carrier's link.
//
// §20 / §10.5 missing click_url: when a carrier has no usable click_url, it is
// resolved from the Offer `banner_url_template` + the 32 canonical macros +
// `{response:<dotted.path>}` (macros.ts + parse.ts getAtPath). A REQUIRED
// response macro whose value is missing/empty ⇒ the carrier is DROPPED
// (`carrier_filtered_reason='missing_required_response_field'`) — never
// silently resolved to empty; an OPTIONAL missing macro resolves to its
// `safe_fallback`. No banner_url_template and no click_url ⇒ dropped
// (`missing_click_url`).
//
// GOVERNED CLICK URL (P11 §19 step 16 / §18.7): the rendered banner `<a href>`
// NEVER carries the raw provider click_url. It points at the first-party
// resolver `/lg/lc/{offer_public_id}?ck=&aiid=&brid=&slot=&faid=` (mirroring
// the listicles governed /lc pattern) — the /lg/lc resolver mints the click_id,
// re-resolves the destination (+ {response:*}) and 302s. The direct resolved
// click_url is still computed (it decides the §10.5 render-time DROP) and kept
// in the server-side `slots[].click_url` for explainability, but it does NOT
// enter the rendered HTML.
//
// SAFETY: every interpolated value is HTML-escaped; the governed href is a
// first-party path carrying only opaque ids (a provider click_url that is not
// http(s) is still treated as absent and falls through to banner_url_template
// for the DROP decision); response/canonical macro values are
// encodeURIComponent-escaped by macros.ts / here before entering a URL. Reuses
// macros.ts / parse.ts / banner-default/styles.ts / registry.ts — no divergent
// re-implementation.

import { getAtPath, type LeadgenParsedCarrier } from "./parse";
import {
  analyzeResponseMacros,
  resolveMacros,
  responseMacroFallback,
  type LeadgenResponseMacroFallbacks,
} from "../../../leadgen/macros";
import {
  bannerChromeCss,
  resolveBannerSlots,
  validateBannerFieldMap,
  type CanonicalCarrierField,
  type LeadgenBannerFieldMap,
} from "../designs/banner-default/styles";
import { decodeHtmlEntities, sanitizeFrameInlineHtml } from "../../../lib/inline-sanitizer";
import type { BannerDesign } from "../designs/registry";
import { carrierIdentity, type SurfacedCarrierSource } from "../../../leadgen/auction-core";
import type { LeadgenBannerMode } from "../../../admin/leadgen/db-types";
import { ulid } from "../../../leadgen/ids";
import { clickoutMetaCardPixel, type ClickoutMetaOffer } from "../../../leadgen/clickout-meta";

// The dedicated §10.5 / §29 carrier drop reasons banner render can emit.
export type LeadgenCarrierFilteredReason =
  | "missing_required_response_field" // a required {response:*} macro had no value (§10.5)
  | "missing_click_url"; // no click_url AND no banner_url_template to resolve

// A surfaced carrier ready to render (07 §19 steps 12-15 output joined with the
// canonical Carrier display fields). `slot`/`source` come from auction-core
// (surfaceCarriers / applyBackfill); `carrier` is the parse.ts canonical shape.
export interface BannerRenderCarrier {
  carrier: LeadgenParsedCarrier;
  offer_public_id: string;
  slot: number;
  source: SurfacedCarrierSource;
  bid: number;
  // §10.5 missing-click_url resolution context (from the carrier's Offer).
  banner_url_template?: string | null;
  response_macro_fallbacks?: LeadgenResponseMacroFallbacks | null;
  // The raw provider data `{response:<path>}` resolves against (the caller
  // supplies it — keeps renderBanners pure/I/O-free).
  response_context?: unknown;
  // fix-contract v2.4 04 §4.7 site 4: the PER-OFFER auction-time canonical
  // macro projection (offer_id/offer_name/placement differ per slot's Offer).
  // Wins over the render-level `auction.canonical_macros` for this entry;
  // {response:*} stays click-time either way.
  canonical_macros?: Readonly<Record<string, string>>;
  // 0058/0064 — the card's Offer's click-event settings (the leadgen_offers
  // row the auction already loaded). When its switch is on with a valid
  // dataset, the card link carries the browser half of the click event as
  // data-lg-px* attributes (pixel id, event name, value = this card's USD
  // `bid` x the Offer's multiplier or its fixed value, currency); the funnel
  // shell's click handler fires it and shares its event id with the server
  // half (clickout-meta.ts). Absent/null ⇒ no attributes (byte-identical card).
  clickout_offer?: Partial<ClickoutMetaOffer> | null;
}

// Runtime render context (07 §19). `canonical_macros` are the request-derived
// macro values a banner_url_template's `{...}` tokens resolve against;
// `banner_design_id` selects the design (the caller resolves it via
// getBannerDesign and passes `design`).
export interface BannerAuctionContext {
  auction_instance_id?: string | null;
  banner_design_id?: string | null;
  canonical_macros?: Readonly<Record<string, string>>;
  // The per-session funnel_attempt_id carried into the governed /lg/lc href
  // (§19 step 16 / §18.7 remove-clicked scoping). Optional: the caller
  // (auction runtime) threads it in Stage B; absent ⇒ the href carries an empty
  // faid= (still a valid governed link).
  funnel_attempt_id?: string | null;
}

// The banner config for the render. `mode` + `field_map_json` come from
// leadgen_auction_banners; `banner_config_json` (manual static content) comes
// from leadgen_auctions (the caller joins them).
export interface BannerRenderConfig {
  mode: LeadgenBannerMode;
  field_map_json?: unknown;
  banner_config_json?: unknown;
}

export interface RenderedBannerSlot {
  slot: number;
  carrier_key: string;
  offer_public_id: string;
  source: SurfacedCarrierSource;
  bid: number;
  click_url: string;
  // Resolved slot data: automatic → { canonicalField: value }; manual → the
  // static banner_config_json fields used. For explainability/tests.
  fields: Record<string, unknown>;
  html: string;
}

// One carrier_impression per rendered slot (07 §19 step 14 / §18.9).
export interface CarrierImpression {
  banner_render_id: string;
  auction_instance_id: string | null;
  carrier_key: string;
  offer_public_id: string;
  slot: number;
  bid: number;
  source: SurfacedCarrierSource;
}

export interface DroppedCarrier {
  carrier_key: string;
  offer_public_id: string;
  slot: number;
  carrier_filtered_reason: LeadgenCarrierFilteredReason;
}

export interface BannerRenderResult {
  banner_render_id: string;
  // The scoped banner chrome CSS (bannerChromeCss(design)) — emit once.
  css: string;
  // The full rendered HTML (all slots) — escaped.
  html: string;
  slots: RenderedBannerSlot[];
  impressions: CarrierImpression[];
  dropped: DroppedCarrier[];
}

// A canonical-field → CSS-class MAP used to live here. renderCard now owns the
// region classes directly, because a region no longer corresponds 1:1 to a
// field: the primary line (`.lg-banner-name`) takes carrier_name OR, when the
// provider sends no brand, the headline (the reference's own
// `offer.name || offer.displayname` fallback). Fields with no visual region
// (bid / bid_currency / tracking_id) still resolve into `fields`.

// The default automatic field map used when field_map_json is absent/invalid —
// surfaces the standard canonical regions so a render never silently blanks.
const DEFAULT_FIELD_MAP: LeadgenBannerFieldMap = {
  carrier_logo: "logo",
  carrier_name: "name",
  headline: "headline",
  subheadline: "subheadline",
  click_url: "cta",
  disclaimer: "disclaimer",
};

// Reference funnel card copy (contract 00 R1) — the reference renderer ships
// "VIEW MY RATE" on every offer CTA and "BEST MATCH FOR YOU" on the winner's
// badge. Both are overridable per auction via banner_config_json
// (cta / badge), in either mode.
const DEFAULT_CTA_LABEL = "VIEW MY RATE";
const DEFAULT_BADGE_LABEL = "BEST MATCH FOR YOU";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// Escape the five HTML-significant characters — used for BOTH text content and
// attribute values (double-quoted attributes; `"`/`'` both escaped).
function esc(value: unknown): string {
  const s = typeof value === "string" ? value : value === undefined || value === null ? "" : String(value);
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// A carrier/template value coerced to display text ("" for absent/objects).
function asText(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return "";
}

// OWNER 2026-09-28 — two provider-copy conventions the card printed
// literally ("Renter&#39;s", "Save up to *50%*"):
//   * provider copy arrives HTML-encoded. A PLAIN text region is decoded (to
//     the same fixpoint the rich path's sanitizer uses) and then escaped
//     again, so an encoded `&lt;script&gt;` still prints as text and can never
//     become markup;
//   * `*text*` / `**text**` / `***text***` mark the words to bold. Markers are
//     read on the real characters (never on escaped HTML), and the pieces are
//     escaped around the <strong> this module builds itself — a marker can
//     never produce a tag or reach an attribute. A marker must open a word
//     (start, or after a space / opening bracket or quote) and close one (end,
//     or before a space / punctuation), with the same number of stars on both
//     sides, so footnote stars ("15%*, compare…*!", "*Terms apply"), maths
//     ("2*3*4") and a mismatched "**50% today*" stay literal.
const BOLD_MARKER_RE =
  /(?<=^|[\s(\[{"'\u201C\u2018])(\*{1,3})(?=[^\s*])([^*]*?[^\s*])\1(?=$|[\s.,!?;:)\]}"'\u201D\u2019])/g;

function markedTextHtml(text: string, escape: (s: string) => string): string {
  let out = "";
  let last = 0;
  for (const m of text.matchAll(BOLD_MARKER_RE)) {
    out += `${escape(text.slice(last, m.index))}<strong>${escape(m[2]!)}</strong>`;
    last = m.index + m[0].length;
  }
  return out + escape(text.slice(last));
}

// The sanitizer's output is tags + text escaped for & < > only; its text runs
// are unescaped exactly (one pass), marked, and escaped the same way again.
// Tags pass through untouched.
const SANITIZED_TEXT_ENTITY: Readonly<Record<string, string>> = { amp: "&", lt: "<", gt: ">" };
function escapeTextRun(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
function markedSanitizedHtml(html: string): string {
  return html
    .split(/(<[^>]*>)/)
    .map((segment, i) =>
      i % 2 === 1
        ? segment
        : markedTextHtml(
            segment.replace(/&(amp|lt|gt);/g, (_m, name: string) => SANITIZED_TEXT_ENTITY[name]!),
            escapeTextRun,
          ),
    )
    .join("");
}

function stripBoldMarkers(text: string): string {
  return text.replace(BOLD_MARKER_RE, (_m, _stars: string, inner: string) => inner);
}

// True for an absolute http(s) URL — the only shape accepted directly into a
// banner href (guards against javascript:/data: and relative provider values).
function isHttpUrl(value: unknown): value is string {
  return typeof value === "string" && /^https?:\/\//i.test(value.trim());
}

// A single carrier's click destination (07 §20 / §10.5). Returns the resolved
// URL, or a drop reason when it cannot be resolved.
type ClickUrlResolution = { url: string } | { drop: LeadgenCarrierFilteredReason };

function resolveClickUrl(
  entry: BannerRenderCarrier,
  canonicalMacros: Readonly<Record<string, string>>,
): ClickUrlResolution {
  // A usable provider click_url wins (07 §20 "Missing click_url → resolve …").
  if (isHttpUrl(entry.carrier.click_url)) {
    return { url: entry.carrier.click_url.trim() };
  }

  const template = typeof entry.banner_url_template === "string" ? entry.banner_url_template.trim() : "";
  if (template === "") {
    return { drop: "missing_click_url" };
  }

  const refs = analyzeResponseMacros(template);
  // Required-missing ⇒ drop BEFORE building (never resolve to empty — §10.5).
  for (const ref of refs) {
    if (!ref.required) continue;
    const raw = getAtPath(entry.response_context, ref.path);
    if (raw === undefined || raw === null || asText(raw) === "") {
      return { drop: "missing_required_response_field" };
    }
  }

  // Canonical macros first (resolveMacros escapes them + leaves {response:*}
  // intact), then substitute each response token with its encoded value.
  let url = resolveMacros(template, canonicalMacros);
  for (const ref of refs) {
    const raw = getAtPath(entry.response_context, ref.path);
    const present = raw !== undefined && raw !== null && asText(raw) !== "";
    const value = ref.required
      ? asText(raw)
      : present
        ? asText(raw)
        : responseMacroFallback(entry.response_macro_fallbacks, ref.path);
    url = url.split(ref.token).join(encodeURIComponent(value));
  }
  return { url };
}

// Ticket #11 D2 (decision M-D2, revised): ONE delegated click handler on the
// `.lg-banners` wrapper (only when click_hide is on), so cards carry no script.
// A click on a card link (`a[data-lg-hide-on-click]`) opens the same tracking
// link in a new tab (see below). On the next task it hides every card
// of the same company in the whole `[data-lg-banners]` mount (several wrappers
// can sit in one mount: main, fill, "Fill from offer"), with `hidden` +
// display:none; if no card is then visible it shows the "When nothing else is
// left" cards of other companies; if there are none it stamps the funnel root
// data-lg-auction="unfilled" (all that showCompletionState(root,"unfilled")
// still has to do once results show: the "filled" call already unhid the
// sections, set data-lg-complete and updated the footer). The company comes
// from the escaped data attribute and is CSS.escape'd into a selector, so a
// partner-supplied name never enters the handler text.
// It opens the card's link in a new tab itself and marks the click handled:
// the page's own card-tap script (serve.ts LEADGEN_OFFER_TAP_JS) cancels every
// card click and follows it in the SAME tab, and stands down only for a click
// already marked handled. Meta's click listener runs earlier (capture phase),
// so a.href already carries its eid. window.open, not open: an inline handler
// sees document.open first. Click safety (#283 review 7): Ctrl / Cmd / Shift /
// Alt clicks and non-left buttons pass straight through to today's behaviour;
// window.open runs without 'noopener' so a blocked popup is seen (null), and
// then nothing is marked or hidden, so the tap script makes today's same-tab
// click; an opened tab gets opener = null at once. Every company clicked in
// this visit is remembered on the mount (p.lgHid) and kept out of the
// "When nothing else is left" reveal (#283 review 2).
export const HIDE_ON_CLICK =
  "var a=event.target.closest('a[data-lg-hide-on-click]');" +
  "if(a)if(!(event.button||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)){var w=window.open(a.href,'_blank');" +
  "if(w){w.opener=null;event.preventDefault();var p=this.closest('[data-lg-banners]')," +
  "k='[data-lg-company=\\''+CSS.escape(a.dataset.lgCompany)+'\\']',h=p.lgHid=(p.lgHid||[]).concat(k)," +
  "f=(q,v)=>p.querySelectorAll(q).forEach(c=>c.hidden=c.style.display=v),v=()=>p.querySelector('a:not([hidden])');" +
  "setTimeout(()=>{f(k,'none');v()||f('[data-lg-reserve=empty]'+h.map(s=>':not('+s+')').join(''),'');" +
  "v()||(p.closest('[data-lg-auction]').dataset.lgAuction='unfilled')})}}";

// Render one carrier's banner card. `slotData` is the resolved per-field data
// (automatic: canonical field → value; manual: the static config fields).
// `href` is the GOVERNED /lg/lc URL (never the raw provider click_url).
//
// ANATOMY — 1:1 with the reference funnel's offer card (contract 00 R1; the
// reference renderer builds badge → logo → `.offer-content`{name, description}
// → CTA, styled by `funnel-styles-offers.ts`):
//   badge (winner only) · logo · .lg-banner-content{ name, headline?,
//   subheadline, disclaimer } · CTA
// Two reference behaviours this carries that the previous render did not:
//   * the primary line FALLS BACK the way the reference's does
//     (`offer.name || offer.displayname`, `offer.description || offer.title`) —
//     a provider that sends no brand (QuinStreet's listing shape has no brand
//     field at all: vendorKey/rank/cpc/title/description/clickurl) still gets a
//     named card instead of an anonymous one;
//   * NO text region is printed twice. Mapping two Carrier fields to the same
//     provider value (e.g. carrier_name and headline both → `title`) used to
//     print the same sentence in two stacked rows.
function renderCard(
  entry: BannerRenderCarrier,
  href: string,
  mode: LeadgenBannerMode,
  slotData: Record<string, unknown>,
  ctaLabel: string,
  badgeLabel: string,
  recommended: boolean,
  clickHide = false,
): string {
  const parts: string[] = [];

  if (recommended) {
    const badge = badgeLabel !== "" ? badgeLabel : DEFAULT_BADGE_LABEL;
    parts.push(`<div class="lg-banner-badge">${esc(badge)}</div>`);
  }

  // The four text regions, in render order, de-duplicated by their trimmed
  // text. `rich` regions keep the provider's own inline markup (allowlisted).
  const regions: { klass: string; text: string; rich: boolean }[] = [];
  const seenText = new Set<string>();
  // Plain regions hold DECODED text (escaped again at emit); rich regions keep
  // the raw markup for the sanitizer, which decodes its own text. Duplicates
  // are judged on the decoded text either way.
  const pushRegion = (klass: string, raw: unknown, rich = false): void => {
    const text = rich ? asText(raw).trim() : decodeHtmlEntities(asText(raw)).trim();
    const key = rich ? decodeHtmlEntities(text) : text;
    if (text === "" || seenText.has(key)) return;
    seenText.add(key);
    regions.push({ klass, text, rich });
  };

  let logo: string;
  if (mode === "manual") {
    logo = asText(slotData["logo"]);
    pushRegion("lg-banner-name", slotData["headline"]);
    pushRegion("lg-banner-subheadline", slotData["subheadline"], true);
    pushRegion("lg-banner-disclaimer", slotData["legal"]);
  } else {
    logo = asText(slotData["carrier_logo"]);
    const carrierName = asText(slotData["carrier_name"]).trim();
    const headline = asText(slotData["headline"]).trim();
    // reference `offer.name || offer.displayname` — the brand owns the primary
    // line; with no brand the offer's headline takes it.
    pushRegion("lg-banner-name", carrierName !== "" ? carrierName : headline);
    pushRegion("lg-banner-headline", headline);
    pushRegion("lg-banner-subheadline", slotData["subheadline"], true);
    pushRegion("lg-banner-disclaimer", slotData["disclaimer"]);
  }

  // Only an absolute http(s) logo is ever emitted (the same gate the click URL
  // gets) and, like the reference renderer, a logo that fails to LOAD removes
  // itself instead of leaving the browser's broken-image glyph in the middle of
  // the card. Both are attribute-level; the public runtime bundle is untouched.
  if (isHttpUrl(logo)) {
    const alt = regions.length > 0 ? stripBoldMarkers(regions[0]!.text) : "";
    parts.push(
      `<img class="lg-banner-logo" src="${esc(logo.trim())}" alt="${esc(alt)}"` +
        ` onerror="this.style.display='none'" />`,
    );
  }

  if (regions.length > 0) {
    const inner = regions
      .map((r) => {
        if (!r.rich) return `<div class="${r.klass}">${markedTextHtml(r.text, esc)}</div>`;
        // A buyer's response (or an operator's authored copy) may carry inline
        // markup — a provider description is commonly a <ul> of benefits.
        // Escaping it printed the tags to the visitor as literal text; the
        // frame's allowlist re-serializer renders the safe subset
        // (bold/italic/link/lists) and can never emit a construct it does not
        // itself build. Lists get the reference's left-aligned bullet
        // treatment via data-rich (styles.ts).
        const html = markedSanitizedHtml(sanitizeFrameInlineHtml(r.text));
        if (html === "") return "";
        const rich = /<(?:ul|ol)>/.test(html) ? ` data-rich="1"` : "";
        return `<div class="${r.klass}"${rich}>${html}</div>`;
      })
      .join("");
    if (inner !== "") parts.push(`<div class="lg-banner-content">${inner}</div>`);
  }

  const cta = ctaLabel !== "" ? ctaLabel : DEFAULT_CTA_LABEL;
  parts.push(`<span class="lg-banner-cta">${esc(cta)}</span>`);

  // Ticket #11 D1/D2: with the flag on, a click opens the card in a new tab and
  // hides that company. The company only ever reaches the handler through
  // this.dataset (an escaped attribute), never inside the handler text.
  let hide = "";
  if (clickHide) {
    // Best effort: if the company can't be read the card renders exactly as before.
    try {
      hide =
        ` target="_blank" rel="noopener" data-lg-hide-on-click="1"` +
        ` data-lg-company="${esc(carrierIdentity(entry.carrier.carrier_name, entry.carrier.carrier_key))}"`;
    } catch {
      hide = "";
    }
  }
  return (
    `<a class="lg-banner" href="${esc(href)}"${hide}` +
    ` data-recommended="${recommended ? "true" : "false"}"` +
    ` data-slot="${entry.slot}" data-carrier-key="${esc(entry.carrier.carrier_key)}"` +
    ` data-offer="${esc(entry.offer_public_id)}"${cardPixelAttrs(entry)}>${parts.join("")}</a>`
  );
}

// F11 — the brand name and logo a rendered card SHOWS, for the redirect
// screen's "{brand}" and "Logo on a bar" (redirect/types.ts). Read the same way
// renderCard reads them: an automatic card's brand line is its carrier_name
// (decoded, bold markers dropped); a card with no brand shows its headline
// there instead, so it has no brand name → null ("your offer"). A manual card's
// copy is the Auction's own, not a brand → null. The logo counts only when the
// card would show it (an absolute http(s) URL).
export function renderedCardBrandAndLogo(
  slot: Pick<RenderedBannerSlot, "fields">,
  mode: LeadgenBannerMode,
): { brand: string | null; logo_url: string | null } {
  const logoRaw = asText(mode === "manual" ? slot.fields["logo"] : slot.fields["carrier_logo"]);
  const logo_url = isHttpUrl(logoRaw) ? logoRaw.trim() : null;
  if (mode === "manual") return { brand: null, logo_url };
  const brand = stripBoldMarkers(decodeHtmlEntities(asText(slot.fields["carrier_name"])).trim()).trim();
  return { brand: brand !== "" ? brand : null, logo_url };
}

// The browser half of the Offer's click event (owner R2, 2026-10-08), or "".
// Only rendered for an Offer whose switch is on, so no other card ever carries
// its bid. Values are digits / a fixed event-name list / a number — escaped
// anyway.
export function cardPixelAttrs(entry: Pick<BannerRenderCarrier, "clickout_offer" | "bid">): string {
  const px = clickoutMetaCardPixel(entry.clickout_offer, entry.bid);
  if (px === null) return "";
  return (
    ` data-lg-px="${esc(px.dataset_id)}" data-lg-px-event="${esc(px.event_name)}"` +
    (px.value !== null ? ` data-lg-px-value="${esc(String(px.value))}"` : "") +
    ` data-lg-px-currency="${esc(px.currency)}"`
  );
}

// Build the GOVERNED first-party click URL for a rendered slot (§19 step 16 /
// §18.7). The rendered `<a href>` points here — NOT at the raw provider
// click_url. The /lg/lc resolver (click.ts) re-resolves the destination, mints
// the click_id, increments the cap, writes the remove-clicked row and 302s.
// Mirrors the listicles governed-url builder (URLSearchParams-encoded values).
export function buildLeadgenClickUrl(
  offerPublicId: string,
  params: {
    carrier_key: string;
    auction_instance_id: string | null;
    banner_render_id: string;
    slot: number;
    funnel_attempt_id: string;
  },
): string {
  const q = new URLSearchParams();
  q.set("ck", params.carrier_key); // carrier_key (§18.8)
  q.set("aiid", params.auction_instance_id ?? ""); // auction_instance_id (issue 22)
  q.set("brid", params.banner_render_id); // banner_render_id
  q.set("slot", String(params.slot));
  q.set("faid", params.funnel_attempt_id); // funnel_attempt_id (§18.7 scoping)
  return `/lg/lc/${encodeURIComponent(offerPublicId)}?${q.toString()}`;
}

// Render the banner set for one auction instance (07 §19 step 14). ONE
// `banner_render_id`; one carrier_impression per rendered slot; dropped
// carriers reported with their dedicated reason. `design` is the resolved
// banner design (caller: getBannerDesign(auction.banner_design_id)).
export function renderBanners(
  carriers: readonly BannerRenderCarrier[],
  auction: BannerAuctionContext,
  bannerConfig: BannerRenderConfig,
  design: BannerDesign,
  opts?: { mintId?: () => string; click_hide?: true },
): BannerRenderResult {
  const mintId = opts?.mintId ?? ulid;
  const bannerRenderId = mintId();
  const auctionInstanceId = auction.auction_instance_id ?? null;
  const funnelAttemptId = auction.funnel_attempt_id ?? "";
  const canonicalMacros = auction.canonical_macros ?? {};
  const css = bannerChromeCss(design);

  // Resolve the automatic field map once (validated; unknown fields rejected —
  // §20). An absent/invalid map falls back to the standard canonical regions.
  let fieldMap: LeadgenBannerFieldMap = DEFAULT_FIELD_MAP;
  if (bannerConfig.mode === "automatic" && bannerConfig.field_map_json !== undefined) {
    const validation = validateBannerFieldMap(bannerConfig.field_map_json);
    if (validation.valid && validation.field_map !== null) fieldMap = validation.field_map;
  }

  const manualConfig = isRecord(bannerConfig.banner_config_json) ? bannerConfig.banner_config_json : {};
  // Card copy that applies in BOTH modes (an automatic auction still authors
  // its own CTA + winner badge wording).
  const configuredCta = asText(manualConfig["cta"]);
  const configuredBadge = asText(manualConfig["badge"]);

  const slots: RenderedBannerSlot[] = [];
  // ONE recommended card: the first rendered carrier of the winning Offer (the
  // reference's `.offer-card:first-child`). Every carrier of the winning Offer
  // is tagged source "winner", so once an Offer yields several carriers
  // (OWNER 2026-09-28: NextInsure's 6 listings) each card used to get the
  // "BEST MATCH FOR YOU" badge and the recommended styling.
  let recommendedGiven = false;
  const impressions: CarrierImpression[] = [];
  const dropped: DroppedCarrier[] = [];

  for (const entry of carriers) {
    // 04 §4.7 site 4: the entry's per-Offer auction-time macros win over the
    // render-level set (offer identity/placement macros differ per slot).
    const resolution = resolveClickUrl(entry, entry.canonical_macros ?? canonicalMacros);
    if ("drop" in resolution) {
      dropped.push({
        carrier_key: entry.carrier.carrier_key,
        offer_public_id: entry.offer_public_id,
        slot: entry.slot,
        carrier_filtered_reason: resolution.drop,
      });
      continue;
    }
    const clickUrl = resolution.url;

    // Per-slot resolved data.
    let slotData: Record<string, unknown>;
    let ctaLabel: string;
    if (bannerConfig.mode === "manual") {
      slotData = {
        headline: manualConfig["headline"],
        subheadline: manualConfig["subheadline"],
        logo: manualConfig["logo"],
        legal: manualConfig["legal"],
      };
      ctaLabel = configuredCta;
    } else {
      // resolveBannerSlots reads ONLY the mapped canonical fields, but keyed by
      // slot id; for rendering we also want the field→value map. Build both:
      // fieldData keyed by canonical field, slotIds recorded for downstream.
      const fieldData: Record<string, unknown> = {};
      for (const field of Object.keys(fieldMap) as CanonicalCarrierField[]) {
        fieldData[field] = entry.carrier[field];
      }
      slotData = fieldData;
      ctaLabel = configuredCta; // an automatic auction may still set a CTA label
    }

    // Governed href (§19 step 16): the rendered anchor points at /lg/lc, NOT the
    // raw provider click_url. `clickUrl` (resolved direct) stays server-side in
    // slots[].click_url for explainability and drove the §10.5 drop decision above.
    const governedHref = buildLeadgenClickUrl(entry.offer_public_id, {
      carrier_key: entry.carrier.carrier_key,
      auction_instance_id: auctionInstanceId,
      banner_render_id: bannerRenderId,
      slot: entry.slot,
      funnel_attempt_id: funnelAttemptId,
    });
    const recommended = entry.source === "winner" && !recommendedGiven;
    if (recommended) recommendedGiven = true;
    const html = renderCard(entry, governedHref, bannerConfig.mode, slotData, ctaLabel, configuredBadge, recommended, opts?.click_hide === true);
    slots.push({
      slot: entry.slot,
      carrier_key: entry.carrier.carrier_key,
      offer_public_id: entry.offer_public_id,
      source: entry.source,
      bid: entry.bid,
      click_url: clickUrl,
      fields: slotData,
      html,
    });
    impressions.push({
      banner_render_id: bannerRenderId,
      auction_instance_id: auctionInstanceId,
      carrier_key: entry.carrier.carrier_key,
      offer_public_id: entry.offer_public_id,
      slot: entry.slot,
      bid: entry.bid,
      source: entry.source,
    });
  }

  const wrapperHandler = opts?.click_hide === true ? ` onclick="${HIDE_ON_CLICK}"` : "";
  const html = `<div class="lg-banners" data-banner-render-id="${esc(bannerRenderId)}"${wrapperHandler}>${slots
    .map((s) => s.html)
    .join("")}</div>`;

  return { banner_render_id: bannerRenderId, css, html, slots, impressions, dropped };
}

// ---------------------------------------------------------------------------
// Send-only Offers (plan "Send-only Offers", migration 0068) — the "lead sent"
// banner.
// ---------------------------------------------------------------------------
//
// Shown ONLY when an auction rendered no card at all and a send-only Offer's
// Provider accepted the lead: ONE banner, for the accepted Offer with the
// highest fixed bid (engine.ts picks it), built from that Offer's authored
// creative (0060 static_logo_url / static_headline / static_subheadline).
//
// It is NOT a card and must never act like one:
//   * a <div role="note">, never an <a>, and never class `lg-banner` — so the
//     card hover/cursor rules, the /lg/lc click route and the page's
//     `a.lg-banner` AddToCart trigger (serve.ts) can never apply to it;
//   * no CTA, no badge, no href, no data-slot / data-carrier-key (impression
//     tracking keys on data-slot), no click-event pixel attributes;
//   * a link authored into the subheadline is unwrapped to its text.
// The inner regions reuse the card's own classes (`lg-banner-logo`,
// `lg-banner-content`, `lg-banner-name`, `lg-banner-subheadline`), which the
// funnel sheet styles on their own, so the logo, fonts and colours match a
// card; the frame is `.lg-lead-sent` (default-funnel/styles.ts: the card's
// border, corners, padding and background, a normal cursor, no hover).
// Every value is escaped exactly as renderCard escapes it.
export interface LeadSentBannerInput {
  // The container's data-banner-render-id (the reply's banner_render_id).
  banner_render_id: string;
  // Already resolved against the page origin; only an absolute http(s) URL is
  // emitted (a Media-library path is made absolute by the caller).
  logo_url: string | null;
  headline: string | null;
  subheadline: string | null;
}

export function renderLeadSentBanner(input: LeadSentBannerInput): string {
  const parts: string[] = [];
  const headline = decodeHtmlEntities(asText(input.headline)).trim();
  const logo = asText(input.logo_url).trim();
  if (isHttpUrl(logo)) {
    parts.push(
      `<img class="lg-banner-logo" src="${esc(logo)}" alt="${esc(stripBoldMarkers(headline))}"` +
        ` onerror="this.style.display='none'" />`,
    );
  }
  const regions: string[] = [];
  if (headline !== "") regions.push(`<div class="lg-banner-name">${markedTextHtml(headline, esc)}</div>`);
  const subRaw = asText(input.subheadline).trim();
  if (subRaw !== "" && decodeHtmlEntities(subRaw).trim() !== headline) {
    // The card's rich-subheadline treatment (allowlisted inline markup), with
    // any link unwrapped: the banner is not clickable, so no part of it may be.
    const html = markedSanitizedHtml(sanitizeFrameInlineHtml(subRaw)).replace(/<\/?a\b[^>]*>/gi, "");
    if (html.trim() !== "") {
      const rich = /<(?:ul|ol)>/.test(html) ? ` data-rich="1"` : "";
      regions.push(`<div class="lg-banner-subheadline"${rich}>${html}</div>`);
    }
  }
  if (regions.length > 0) parts.push(`<div class="lg-banner-content">${regions.join("")}</div>`);
  return (
    `<div class="lg-banners" data-banner-render-id="${esc(input.banner_render_id)}">` +
    `<div class="lg-lead-sent" role="note">${parts.join("")}</div></div>`
  );
}

// Expose the default field map + the default card copy for downstream/tests.
export { DEFAULT_FIELD_MAP, DEFAULT_CTA_LABEL, DEFAULT_BADGE_LABEL };
