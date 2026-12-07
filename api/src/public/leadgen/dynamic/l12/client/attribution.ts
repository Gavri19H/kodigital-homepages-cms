import { CLICK_ID_PARAMS, type AdIds, type AdTouch, type LinkCodes } from "../../shared/attribution";
import { readEnv, readItem, readJson, writeEnv, writeItem, type PageStorage } from "./store";

const retentionSeconds = 90 * 24 * 60 * 60;
const adKey = "lgd:ad";
const visitorKey = "lg_dyn_vid";
const codesKey = "lg_dyn_link_codes";
const tokenKey = "lgd:test";
const adFields = ["source", "medium", "campaign", "content", "term"];
const utmNames = adFields.map(field => "utm_" + field);
const platforms = new Map([
  ["fbclid", "facebook"], ["gclid", "google"], ["ttclid", "tiktok"], ["aleid", "applovin"], ["alart", "applovin"],
]);

export type AttributionFlow = {
  v: 1;
  ads?: { extra_click_ids?: string[] };
  codes?: true;
  test_all?: true;
};

type CaptureInput = {
  search: string;
  referrer: string;
  // Pass the page origin for its protocol. Bare hosts denote published HTTPS links.
  host: string;
  cookie: string;
  setCookie: (value: string) => void;
  local?: PageStorage;
  session?: PageStorage;
  now: number;
  uuid: () => string;
  flow: AttributionFlow;
};

type ReadyValues = Record<string, unknown> & {
  "ready:ad_ids": AdIds | undefined;
  "ready:link_codes": LinkCodes | undefined;
  "ready:test_token": string | undefined;
};

function referrerSource(referrer: string, pageHost: string): string {
  try {
    const { host } = new URL(referrer);
    if (host && host !== pageHost) return host;
  } catch {
    // An empty or invalid referrer supplies no source.
  }
  return "direct";
}

function pickParams(params: URLSearchParams, names: readonly string[]): Record<string, string> {
  const found: Record<string, string> = Object.create(null);
  for (const name of names) {
    const value = params.get(name);
    if (value) found[name] = value;
  }
  return found;
}

function cookieValue(cookie: string, name: "_fbp" | "_fbc"): string | undefined {
  const raw = new RegExp("(?:^|;\\s*)" + name + "=([^;]*)").exec(cookie)?.[1];
  if (!raw) return undefined;
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

function taggedTouch(touch?: AdTouch): AdTouch | undefined {
  if (touch && (Object.keys(touch.utm ?? {}).length || Object.keys(touch.click_ids ?? {}).length)) return touch;
  return undefined;
}

function captureAds(input: CaptureInput, params: URLSearchParams, extras: string[], exp: number): AdIds {
  const stored = readEnv<AdIds>(input.local, adKey, input.now);
  const page = new URL(input.host.includes("://") ? input.host : "https://" + input.host);
  // Live UTM and platform names are case-insensitive. Operator parameters keep their spelling.
  const standard = new URLSearchParams();
  params.forEach((value, key) => {
    const name = key.toLowerCase();
    if (!standard.has(name)) standard.set(name, value);
  });
  const utm = pickParams(standard, utmNames);
  const clicks = Object.assign(pickParams(standard, CLICK_ID_PARAMS), pickParams(params, extras));
  const clicked = [...CLICK_ID_PARAMS, ...extras].find(name => clicks[name] !== undefined);
  const hasTouch = clicked !== undefined || Object.keys(utm).length > 0;
  const latest = taggedTouch(stored?.latest);
  // Older records may have kept an untagged visit first. Retain the earliest ad still available.
  const first = taggedTouch(stored?.first) ?? latest;
  const ads: AdIds = first ? { first, latest: latest ?? first } : {};
  if (hasTouch) {
    const platform = clicked === undefined ? undefined : platforms.get(clicked) ?? clicked;
    const touch: AdTouch = {
      source: utm.utm_source ?? platform ?? referrerSource(input.referrer, page.host),
      utm, click_ids: clicks, at: new Date(input.now).toISOString(),
    };
    ads.first ??= touch;
    // Keep the last ID from each platform across intervening campaigns.
    ads.latest = { ...touch, click_ids: { ...first?.click_ids, ...latest?.click_ids, ...clicks } };
  }
  const fbp = cookieValue(input.cookie, "_fbp");
  if (fbp) ads.fbp = fbp;
  const cookieFbc = cookieValue(input.cookie, "_fbc");
  const fbclid = clicks.fbclid;
  if (fbclid) {
    ads.fbc = cookieFbc?.endsWith("." + fbclid) ? cookieFbc : `fb.1.${input.now}.${fbclid}`;
    const secure = page.protocol === "https:" ? "; Secure" : "";
    try {
      input.setCookie(`_fbc=${encodeURIComponent(ads.fbc)}; Path=/; Max-Age=${retentionSeconds}; SameSite=Lax${secure}`);
    } catch {
      // The page and its ad envelope still receive the click cookie value.
    }
  } else {
    const fbc = stored?.fbc ?? cookieFbc;
    if (fbc) ads.fbc = fbc;
  }
  if (hasTouch) writeEnv(input.local, adKey, ads, exp);
  return ads;
}

function captureCodes(params: URLSearchParams, session: PageStorage | undefined): LinkCodes {
  const stored = readJson<LinkCodes>(session, codesKey);
  const discount = params.get("promo") || params.get("coupon") || stored?.discount;
  const referral = params.get("ref") || params.get("referralCode") || stored?.referral;
  const codes: LinkCodes = {};
  if (typeof discount === "string" && discount) codes.discount = discount.toUpperCase();
  if (typeof referral === "string" && referral) codes.referral = referral.toUpperCase();
  if (codes.discount || codes.referral) writeItem(session, codesKey, JSON.stringify(codes));
  return codes;
}

export function captureAttribution(input: CaptureInput): ReadyValues {
  const { local, session, flow, now } = input;
  const exp = now + retentionSeconds * 1000;
  const params = new URLSearchParams(input.search);
  const storedVisitor = readEnv<string>(local, visitorKey, now);
  const visitor = typeof storedVisitor === "string" && storedVisitor.startsWith("lgv_")
    ? storedVisitor : "lgv_" + input.uuid();
  writeEnv(local, visitorKey, visitor, exp);

  const urlToken = params.get("lg_test");
  const token = urlToken || readItem(session, tokenKey) || undefined;
  if (urlToken) writeItem(session, tokenKey, urlToken);
  const extras = flow.ads?.extra_click_ids ?? [];
  const ads = flow.ads && captureAds(input, params, extras, exp);
  const codes = flow.codes && captureCodes(params, session);
  const ready: ReadyValues = {
    "ready:ad_ids": ads, "ready:fbp": ads?.fbp, "ready:fbc": ads?.fbc,
    "ready:link_codes": codes, "ready:link_discount_code": codes?.discount, "ready:link_referral_code": codes?.referral,
    "ready:visitor_id": visitor, "ready:test_token": token, "ready:test_visit": flow.test_all === true || Boolean(token),
  };
  for (const stage of ["first", "latest"] as const) {
    const touch = ads?.[stage];
    for (const field of adFields) {
      ready[`ready:ad_${stage}_${field}`] = field === "source" ? touch?.source : touch?.utm?.["utm_" + field];
    }
  }
  for (const name of [...CLICK_ID_PARAMS, ...extras]) {
    const value = ads?.latest?.click_ids?.[name] ?? ads?.first?.click_ids?.[name];
    ready["ready:click_" + name.toLowerCase()] = typeof value === "string" ? value : undefined;
  }
  return ready;
}
