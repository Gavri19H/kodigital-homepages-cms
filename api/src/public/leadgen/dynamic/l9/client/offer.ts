import { DYN_READY_GLOBAL, EVENT_DYN_VARS, GLOBAL_TEST_TOKEN } from "../../shared/actions";
import type { LinkCodes } from "../../shared/attribution";
import type { LgDynEngineApi, LgDynRuntime } from "../../client/hooks";
import { stripSecretAnswers } from "../../l12/client/progress";
import type { CheckoutProps } from "./plans";
import type { CheckoutExtra, OfferAnswer } from "./price";

export type OfferSource = { auction: string } | { offer: string };
export type OfferState = {
  key: string;
  views: Map<HTMLElement, () => void>;
  /** Only an add-on picker owns a native radio group. */
  radioGroup?: string;
  onPick?: (key: string) => void;
  source?: OfferSource;
  request?: Promise<OfferAnswer>;
  // Undefined while loading, null after a failed request.
  answer?: OfferAnswer | null;
  error?: { status: number; code: string };
  autoRetries?: number;
  /** The set price country and currency the current request was made for ("country/currency"). */
  price?: string;
};
declare const window: Window & {
  __LG_DYN__: LgDynRuntime;
  [DYN_READY_GLOBAL]?: Record<string, unknown>;
  [GLOBAL_TEST_TOKEN]?: string;
};

let offers: Record<string, OfferState>;
let quote: string;
let planStorageKey: string;
let choices: Record<string, string>;
let force: string | undefined;
let pageVisitor: string | undefined;
let testVisit: { id: string; sent: boolean } | undefined;
export let appliedExtraKey: string | undefined;
const paymentLocks = new Map<HTMLElement, () => boolean>();

export function setPaymentInFlight(child: HTMLElement, busy: boolean | (() => boolean)): void {
  if (!busy) paymentLocks.delete(child);
  else paymentLocks.set(child, typeof busy === "function" ? busy : () => true);
}

export function paymentInFlight(checkout?: HTMLElement): boolean {
  for (const [child, pending] of paymentLocks) {
    if ((!checkout || child.closest("[data-l9-checkout]") === checkout) && pending()) return true;
  }
  return false;
}

// Source and product keys come from the offer, including ordinary words such
// as "constructor" that also exist on Object.prototype.
export function keyedValues<T>(saved?: Record<string, T>): Record<string, T> {
  return Object.assign(Object.create(null), saved);
}

function stored(key: string, value?: string | null, local = false): string | undefined {
  try {
    if (!value) return (local ? localStorage : sessionStorage).getItem(key) || undefined;
    sessionStorage.setItem(key, value);
  } catch { /* Page state still works. */ }
  return value || undefined;
}

function readJson<T>(key: string, local = false): T | undefined {
  try {
    const raw = stored(key, undefined, local);
    if (raw) return JSON.parse(raw) || undefined;
  } catch { /* Ignore damaged data. */ }
}

const PRICE_COUNTRY = "ready:price_country";
const PRICE_CURRENCY = "ready:price_currency";
const PRICE_PLAN = "ready:price_plan";
let watchingCountry = false;

const readySet = (ref: string): string | undefined => {
  const value = typeof window === "object" ? window[DYN_READY_GLOBAL]?.[ref] : undefined;
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
};
const setCode = (ref: string, pattern: RegExp): string | undefined => {
  const code = readySet(ref)?.toUpperCase();
  return code && pattern.test(code) ? code : undefined;
};

// "When picked, set" (l2/client/answer-sets.ts): a price country or currency shows prices in that currency.
function priceSet(): { country?: string; currency?: string; key: string } {
  const country = setCode(PRICE_COUNTRY, /^[A-Z]{2}$/);
  const currency = setCode(PRICE_CURRENCY, /^[A-Z]{3}$/);
  return { country, currency, key: `${country ?? ""}/${currency ?? ""}` };
}

function refreshForCountry(event: Event): void {
  const ids = (event as CustomEvent<{ ids?: string[] }>).detail?.ids;
  if (!ids || paymentInFlight()) return;
  const priced = ids.includes(PRICE_COUNTRY) || ids.includes(PRICE_CURRENCY);
  const { key } = priceSet();
  for (const state of Object.values(offers)) {
    if (!state.source || !state.request) continue;
    if (priced && state.price !== key) notify(offerState(state.source));
    // A set plan shows as picked until the visitor picks one.
    else if (ids.includes(PRICE_PLAN) && choices[state.key] === undefined) notify(state);
  }
}

type TimedList = NonNullable<CheckoutProps["timed_list"]> & {
  owner?: { section_public_id: string; dyn_id: string };
};
type TimerProps = Pick<CheckoutProps, "mode" | "source" | "timed_list">;
type CheckoutView = { props: TimerProps; current: () => boolean; owner: TimedList["owner"] };
let pageViews: () => CheckoutView[] = () => [];
const sourceKey = (source: OfferSource) => "offer" in source ? "offer:" + source.offer : "auction:" + source.auction;

export function checkoutTimer({ mode, source, timed_list }: TimerProps, answer?: OfferAnswer | null): TimedList | undefined {
  if (timed_list?.timer || mode !== "buy" || !source || answer?.offer.provider !== "stripe") return timed_list;
  let shared: TimedList | undefined;
  for (const { props: other, owner, current } of pageViews()) {
    const timed = other.timed_list;
    if (other.mode !== "buy" || !timed?.timer || !other.source || sourceKey(other.source) !== sourceKey(source) || !current()) continue;
    if (shared && (shared.list !== timed.list || shared.timer !== timed.timer)) return;
    shared ??= { ...timed, owner };
  }
  return shared;
}

export function initOfferPage(quoteId: string, views: () => CheckoutView[] = () => []): void {
  pageViews = views;
  // DOM-free test hosts boot the offer page without a window.
  if (!watchingCountry && typeof window === "object" && typeof window.addEventListener === "function") {
    watchingCountry = true;
    window.addEventListener(EVENT_DYN_VARS, refreshForCountry);
  }
  if (quote === quoteId) return;
  quote = quoteId;
  testVisit = undefined;
  offers = keyedValues();
  paymentLocks.clear();
  planStorageKey = "lg_dyn_l9_plan:" + quote;
  choices = keyedValues(readJson(planStorageKey));
  appliedExtraKey = stored("lg_dyn_l9_list:" + quote);
  force = stored("lg_dyn_offer", new URLSearchParams(location.search).get("lg_offer"));
}

function visitorUuid(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  return Array.from(bytes, (byte, index) => {
    const separator = [4, 6, 8, 10].includes(index) ? "-" : "";
    return separator + byte.toString(16).padStart(2, "0");
  }).join("");
}

export function visitorKey(): string {
  const ready = window[DYN_READY_GLOBAL]?.["ready:visitor_id"];
  if (typeof ready === "string" && ready) return ready;
  const stored = readJson<{ exp: number; v: string }>("lg_dyn_vid", true);
  if (stored && stored.exp > Date.now() && typeof stored.v === "string" && stored.v) return stored.v;
  return pageVisitor ||= "lgv_" + visitorUuid();
}

export function reportReachedOffer(engine: LgDynEngineApi, offer: string): void {
  const test = window[GLOBAL_TEST_TOKEN];
  if (!test || testVisit?.sent) return;
  const visit = testVisit ??= { id: visitorUuid(), sent: false };
  const snapshot = { id: visit.id, variant_id: engine.config.funnel_variant_id, answers: { ...engine.answers() } };
  stripSecretAnswers(engine.config, snapshot);
  visit.sent = true;
  void fetch("/lg/dyn/l8/offer?reached=1", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      quote, source: { offer }, visitor: visitorKey(), test,
      visit: snapshot,
    }),
  }).then(response => { visit.sent = response.ok; }, () => { visit.sent = false; });
}

const notify = (state: OfferState): void => state.views.forEach(render => render());

export const chosenPlan = (state: OfferState): string | undefined => choices[state.key] ?? readySet(PRICE_PLAN);

export function choosePlan(state: OfferState, product: string): void {
  if (paymentInFlight()) return;
  if (choices[state.key] !== product) {
    choices[state.key] = product;
    stored(planStorageKey, JSON.stringify(choices));
    notify(state);
  }
  state.onPick?.(product);
}

export function applyExtraList(key: string): boolean {
  if (paymentInFlight() || appliedExtraKey === key) return false;
  appliedExtraKey = key;
  stored("lg_dyn_l9_list:" + quote, key);
  Object.values(offers).forEach(notify);
  return true;
}

// "Discount while a timer runs": the list applies while the picked quote timer has seconds left
// (L1 reads a timer that has not started as its full length, and a removed timer as nothing).
// A list the visitor applied (exit price, pop-up button) wins over it.
export function extraFor({ timed_list: timed }: { timed_list?: { list: string; timer: string } }): string | undefined {
  return appliedExtraKey ?? (timed && (window.__LG_DYN__.c("ruleValue", "timer:" + timed.timer) as number) > 0 ? timed.list : undefined);
}

export function checkoutExtra(props: TimerProps, answer?: OfferAnswer | null, timed = checkoutTimer(props, answer)): CheckoutExtra | undefined {
  if (appliedExtraKey !== undefined || !timed || props.mode !== "buy" || answer?.offer.provider !== "stripe") {
    return extraFor(props);
  }
  const seconds = window.__LG_DYN__.c("ruleValue", "timer:" + timed.timer) as number;
  if (seconds === 0) return { expired: timed.list, timer: timed.timer };
  return seconds > 0 ? timed.list : undefined;
}

class OfferError extends Error {
  // Explicit assignments keep the ES2019 class-field helper out of the pack.
  declare readonly status: number;
  declare readonly code: string;

  constructor(status: number, code: string) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

export function offerUnavailable(state?: OfferState): boolean {
  return state?.error?.status === 404 && state.error.code === "no_offer";
}

export function canRetryOffer(state?: OfferState): boolean {
  const status = state?.error?.status;
  return state?.answer === null && status !== undefined &&
    (status === 0 || status >= 500 || status === 408 || status === 429);
}

async function requestOffer(source: OfferSource, { country, currency }: ReturnType<typeof priceSet>): Promise<OfferAnswer> {
  const link = readJson<LinkCodes>("lg_dyn_link_codes");
  const controller = typeof AbortController === "function" ? new AbortController() : undefined;
  const timer = controller && setTimeout(() => controller.abort(), 15_000);
  try {
    const response = await fetch("/lg/dyn/l8/offer", {
      signal: controller?.signal,
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        quote, source, visitor: visitorKey(), test: window[GLOBAL_TEST_TOKEN], force,
        codes: link && { discount: link.discount, referral: link.referral },
        ...(country && { country }),
        ...(currency && { currency }),
      }),
    });
    const answer: (OfferAnswer & { error?: string }) | null = await response.json().catch(error => {
      if (controller?.signal.aborted || error?.name === "AbortError") throw error;
      if (response.ok && !(error instanceof SyntaxError)) throw error;
      return null;
    });
    if (!response.ok || !answer?.currency || !answer.applied || !Array.isArray(answer.products) || !Array.isArray(answer.price_lists)) {
      throw new OfferError(response.status, typeof answer?.error === "string" ? answer.error : "invalid_offer");
    }
    return answer;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

// Views sharing a source share its request and its automatic retry budget.
function offerState(source: OfferSource, retry = false): OfferState {
  const key = "auction" in source ? source.auction : source.offer;
  const state: OfferState = offers[key] ||= { key, views: new Map() };
  state.source = source;
  const price = priceSet();
  if (!state.request || (state.price !== price.key && !paymentInFlight()) || (retry && canRetryOffer(state))) {
    state.answer = undefined;
    state.error = undefined;
    state.price = price.key;
    const request = state.request = requestOffer(source, price);
    request.then(answer => {
      // A newer request (another price country or currency) supersedes this one.
      if (state.request !== request) return;
      state.autoRetries = 0;
      state.answer = answer;
      notify(state);
    }, error => {
      if (state.request !== request) return;
      state.error = error instanceof OfferError ? error : { status: 0, code: "network_error" };
      state.answer = null;
      const retries = state.autoRetries ?? 0;
      if (retries < 3 && canRetryOffer(state)) {
        setTimeout(() => {
          // A visitor retry or a new quote supersedes this failed request.
          if (offers[key] !== state || state.request !== request) return;
          state.autoRetries = retries + 1;
          offerState(source, true);
        }, 1000 * 2 ** retries);
      }
      notify(state);
    });
    if (retry) notify(state);
  }
  return state;
}

export const loadOffer = (source: OfferSource, retry?: boolean): Promise<OfferAnswer> => offerState(source, retry).request!;

export function subscribe(source: OfferSource, host: HTMLElement, render: () => void): OfferState {
  const state = offerState(source);
  state.views.set(host, render);
  return state;
}
