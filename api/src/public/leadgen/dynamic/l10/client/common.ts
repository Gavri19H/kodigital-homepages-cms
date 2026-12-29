import type { LgDynEngineApi, LgDynRuntime, PaymentHost } from "../../client/hooks";
import { DYN_ADS_GLOBAL, DYN_READY_GLOBAL, GLOBAL_ACCOUNT, GLOBAL_TEST_TOKEN } from "../../shared/actions";
import type { AdIds } from "../../shared/attribution";
import type { PaymentTexts, PaymentText } from "../shared/texts";
import { forgetAwayReturn, type AwayReturn } from "./away";
import type { ShownAmount } from "./money";
import type { CheckoutForm } from "./pack-form";
import type { CheckoutTools } from "./pack-checkout";
import type { StripeAddonReturn } from "./addons";
import type { PayProMount } from "./paypro";

const RUNTIME_GLOBAL = "__LG_DYN__";
const READY_AD_IDS = "ready:ad_ids";
const browser = window as Window & {
  [RUNTIME_GLOBAL]?: LgDynRuntime;
  [DYN_ADS_GLOBAL]?: AdIds;
  [DYN_READY_GLOBAL]?: Record<string, unknown> & { [READY_AD_IDS]?: AdIds };
  [GLOBAL_ACCOUNT]?: { accessToken?: string; userId?: string };
  [GLOBAL_TEST_TOKEN]?: string;
};
export const runtime = browser[RUNTIME_GLOBAL]!;
export const STRIPE_JS_URL = "https://js.stripe.com/v3/";
export const PAYPRO_RETURN = "lg_pp_return";
export const PAYMENT_INFO_ADDED = "payment_info_added";
export const PAYMENT_FAILED = "payment_failed";
export const PAYMENT_FORM_FAILED = "payment_form_failed";
export const PAYMENT_RETRIED = "payment_retried";

export type PaymentSuccessExtra = {
  planName?: string;
  planType?: string;
  firstPurchase?: "first" | "returning" | "unknown";
  paymentMethod?: "card" | "digital_wallet" | "paypro";
  cardFunding?: string;
  predictedValue?: number;
  contentName?: string;
  addonId?: string;
  addonName?: string;
  /** Another tab of this browser has already reported this purchase. */
  replay?: true;
};
export type PaymentResult = Parameters<Parameters<PaymentHost["mount"]>[2]["success"]>[0] & PaymentSuccessExtra;
export type ExpiredList = { list: string; timer: string; section_public_id: string; dyn_id: string };
export type PaymentRequest = Parameters<PaymentHost["mount"]>[1] & {
  expired?: ExpiredList;
  ticket?: string;
  texts?: PaymentTexts;
  amountCents?: number;
  currency?: string;
  shownAmount?: ShownAmount;
  /** The prices the page draws besides today's: the plan's regular price and that of the plan it renews into. Checked again at Pay. */
  names?: (pressed?: boolean) => ("regular" | "renewal" | "crossed")[];
  productKey?: string;
  checkoutSource?: string;
  receiptOnly?: boolean;
  variantLabel?: string;
  quote?: string;
  emit_moments?: boolean;
  use_fallback?: true;
};
export interface Prepared {
  provider: "stripe" | "paypro";
  mode: "test" | "live";
  identity: "email" | "app_account";
  amountCents: number;
  /** What a renewal will be charged, for the prices the page named. */
  regularCents?: number;
  renewalCents?: number;
  currency: string;
  wallets: { apple_pay: boolean; google_pay: boolean; paypal?: boolean; layout?: "choice" };
  publishableKey?: string;
  stripePackUrl?: string;
  payproPackUrl?: string;
  addonPackUrl?: string;
  paypro?: { delivery: "iframe" | "redirect" };
  appApiBase?: string;
  fallback?: { offerId: string; productId: string };
  predictedValueVar?: string;
  abVariantVar?: string;
  productKind: "subscription" | "one_time" | "addon";
  productName: string;
  planType?: string;
  appPlanId?: string;
  addonRoute?: "special" | "feature_unlock";
}
export interface Selection {
  quote_id: string;
  offer_id: string;
  product_id: string;
  price_list_id?: string;
  expired?: ExpiredList;
  use_fallback?: true;
  ticket?: string;
  email?: string;
}
type Callbacks = {
  success(result: PaymentResult, planId?: string): void;
  fail(reason: string, redrawRetry?: () => void): void;
};
export interface Checkout extends Callbacks {
  el: HTMLElement;
  req: PaymentRequest;
  engine: LgDynEngineApi;
  prepared: Prepared;
  selection: Selection;
  services: StripeServices;
  text: PaymentText;
  payProReturn?: PayProReturn;
  stripeAddonReturn?: StripeAddonReturn;
  fallback?: Prepared["fallback"];
  section(): number;
  active(): boolean;
  beginSubmission(): void;
  loadAddons(): Promise<ProviderMount>;
  whenMounted(deliver: () => void): void;
  remount(useFallback?: true): void;
}

export type ProviderMount = (el: HTMLElement, req: PaymentRequest, cb: Checkout, prepared: Prepared) => void | Promise<void>;
export let mountPayPro: PayProMount | undefined;
export let mountOneTap: ProviderMount | undefined;
export function setPayProMount(fn: PayProMount | undefined): void { mountPayPro = fn; }
export function setOneTapMount(fn: ProviderMount): void { mountOneTap = fn; }

export function accountToken(): string | undefined {
  return browser[GLOBAL_ACCOUNT]?.accessToken;
}

export class CheckoutError extends Error {
  // Plain assignment keeps the pack free of the class-field helper (every pack byte counts).
  declare readonly code: string;
  declare readonly status?: number;
  declare readonly reason?: string;
  declare readonly orderId?: string;
  constructor(code: string, message: string, status?: number, reason?: string, orderId?: string) {
    super(message);
    Object.assign(this, { code, status, reason, orderId });
  }
}

// Live api.ts checks the response text before parsing, including error responses.
export async function readBoundedJson<T>(response: Response): Promise<T> {
  try {
    const text = await response.text();
    if (text.length <= 65_536) return text.trim() ? JSON.parse(text) as T : {} as T;
  } catch { /* Map unreadable, malformed, and oversized replies to the same checkout error. */ }
  throw new CheckoutError("WORKER_INVALID_RESPONSE", "", response.status);
}

export const currentAccount = () => browser[GLOBAL_ACCOUNT];
type RefreshRejected = (response: Response, account: NonNullable<ReturnType<typeof currentAccount>>, signal?: AbortSignal) => Promise<boolean>;
let refreshRejected: RefreshRejected | undefined;
export function setRefreshRejected(refresh: RefreshRejected): void { refreshRejected = refresh; }

export async function accountRequest(send: (token?: string) => Promise<Response>, auth: boolean, signal?: AbortSignal) {
  // The account connector parks a sign-up still in flight on the carrier as a promise
  // (l11 account.ts). Wait for it, as the live paywall waits for its pending sign-up.
  const account = auth ? await browser[GLOBAL_ACCOUNT] : undefined;
  const token = account?.accessToken;
  const response = await send(token);
  if (response.status === 401 && account && account === browser[GLOBAL_ACCOUNT] && !signal?.aborted &&
      (token !== account.accessToken || await refreshRejected?.(response, account, signal)) &&
      account === browser[GLOBAL_ACCOUNT] && !signal?.aborted) return send(account.accessToken);
  return response;
}

type PostOptions = { auth?: boolean; signal?: AbortSignal; onResponse?: (response: Response) => Promise<void> | void };
export async function postJson<T>(path: string, body: object, { auth = false, signal, onResponse }: PostOptions = {}): Promise<T> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  const test = browser[GLOBAL_TEST_TOKEN];
  if (test) headers["x-lg-test"] = test;
  const payload = JSON.stringify(body);
  const response = await accountRequest(token => fetch("/lg/dyn/pay/" + path, {
    method: "POST", headers: token ? { ...headers, Authorization: "Bearer " + token } : headers, body: payload, redirect: "error", signal,
  }), auth, signal).catch(() => { throw new CheckoutError("WORKER_NETWORK_ERROR", ""); });
  if (onResponse) await onResponse(response);
  const data = await readBoundedJson<T & { error?: { code?: string; reason?: string; orderId?: string } }>(response);
  if (!response.ok) {
    const problem = data?.error;
    throw new CheckoutError(problem?.code ?? "", "",
      response.status, problem?.reason, problem?.orderId);
  }
  return data as T;
}

const adIds = () => browser[DYN_ADS_GLOBAL] ?? browser[DYN_READY_GLOBAL]?.[READY_AD_IDS];
export function firstTouchLabels(): Record<string, string> {
  const utm = adIds()?.first?.utm;
  const result: Record<string, string> = {};
  for (const key of ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content"]) {
    const value = utm?.[key];
    if (value) result[key] = value;
  }
  return result;
}

export function labels({ abVariantVar }: Pick<Prepared, "abVariantVar">): Record<string, string> {
  const result: Record<string, string> = { ...firstTouchLabels(), funnel_source: "join" };
  const ads = adIds();
  if (ads?.fbp) result.fbp = ads.fbp;
  if (ads?.fbc) result.fbc = ads.fbc;
  if (ads?.first?.click_ids?.ttclid) result.ttclid = ads.first.click_ids.ttclid;
  const variant = abVariantVar && runtime.vars(abVariantVar);
  if (typeof variant === "string" && variant) result.ab_variant = variant;
  return result;
}

export function predictedValue({ predictedValueVar: ref }: Pick<Prepared, "predictedValueVar">, amount: number): number {
  const value = ref ? runtime.vars(ref) ?? browser[DYN_READY_GLOBAL]?.[ref] : undefined;
  return typeof value === "number" && Number.isFinite(value) ? value : amount;
}

// HTTP pages lack randomUUID (HTTPS only), but getRandomValues still yields a v4 UUID there.
export function newAttemptId(): string {
  return crypto.randomUUID ? crypto.randomUUID() : "10000000-1000-4000-8000-100000000000".replace(/[018]/g,
    c => (+c ^ crypto.getRandomValues(new Uint8Array(1))[0]! & 15 >> +c / 4).toString(16));
}

interface AttemptLocation {
  attemptId: string;
  section: number;
  offerId: string;
  planId: string;
  priceListId?: string;
  succeeded?: boolean;
  texts?: PaymentTexts;
}
export interface SavedAttempt extends AttemptLocation {
  bankReturned?: true;
  subscriptionId: string;
  checkoutSource?: string;
  stripeIntentId?: string;
  identity?: Prepared["identity"];
  emitMoments?: boolean;
  paymentMethod: "card" | "digital_wallet";
  cardFunding?: string;
  useFallback?: true;
  fallback?: Prepared["fallback"];
}
export interface PayProAttempt extends AttemptLocation {
  memberId?: string;
  paymentMethod: "paypro";
  mode?: "one_tap";
  addonRoute?: Prepared["addonRoute"];
  variant?: string;
  orderId?: string;
  reversed?: true;
  /** This tab left for PayPro's own page with this attempt. */
  redirected?: true;
  returnQuery?: { pathname: string; search: string };
  amountCents?: number;
  currency?: string;
  appPlanId?: string;
  planName?: string;
  planType?: string;
}
export type PayProReturn = { attempt: PayProAttempt; outcome: string; redrawRetry?: () => void };
type StoredAttempt = SavedAttempt | PayProAttempt;
export interface StripeReceipt {
  transactionId: string; amountCents: number; amount?: number; currency: string;
  firstAcquisition: "first" | "returning" | "unknown"; cardFunding?: string | null; planId: string; planType: string;
}
export interface BankReturn {
  // A local recovery uses the HttpOnly proof (null). Missing recovery data is undefined.
  attempt: SavedAttempt; token: string | null | undefined; bankSearch?: string;
  receipt?: Promise<StripeReceipt>;
  /** Nothing was remembered here: the server named the purchase. `stands` tells it where no Checkout can. */
  away?: { stands?: () => void };
}
export type StripeBankReturn = Omit<BankReturn, "bankSearch" | "away"> & { failed?: boolean; refusedSecret?: string };
// A bank return can race activation and the finishing job. Requests and sleeps share one minute.
const RETURN_PAUSES = [500, 1000, 2000, 4000, 6000, 8000, 10000];
async function whileFinishing<T>(ask: (signal: AbortSignal) => Promise<T>, returning: boolean): Promise<T> {
  const deadline = returning ? Date.now() + 60_000 : Infinity;
  const pauses = returning ? RETURN_PAUSES : [500, 1000, 2000, 2000, 2000];
  for (let i = 0; ; i++) {
    const controller = new AbortController();
    // The account connector can still be awaiting a token before fetch even starts.
    const timeout = new CheckoutError("WORKER_NETWORK_ERROR", "");
    let timer: ReturnType<typeof setTimeout>;
    const limit = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        reject(timeout);
        controller.abort();
      }, Math.min(10_000, deadline - Date.now()));
    });
    try {
      return await Promise.race([ask(controller.signal), limit]).finally(() => clearTimeout(timer));
    } catch (error) {
      const busy = error instanceof CheckoutError && (error.code === "PURCHASE_IN_PROGRESS" ||
        returning && error.code === "FINALIZE_NOT_ACTIVE");
      if (!busy && !(returning && error === timeout)) throw error;
      if (!returning && i === pauses.length) throw error;
      const left = deadline - Date.now();
      if (left <= 0) throw error;
      const delay = pauses[Math.min(i, pauses.length - 1)]!;
      await new Promise(resolve => setTimeout(resolve, Math.min(delay, left)));
      if (Date.now() >= deadline) throw error;
    }
  }
}
export async function finalizeReceipt(quote: string, attempt: SavedAttempt, token: string | null, auth: boolean, returning = false): Promise<StripeReceipt> {
  const receipt = await whileFinishing(signal => postJson<StripeReceipt>("stripe/finalize", {
    quote_id: quote, attempt_id: attempt.attemptId, subscription_id: attempt.subscriptionId, finalize_token: token ?? undefined,
  }, { auth, signal }), returning);
  checkReceipt(receipt, attempt.subscriptionId);
  return receipt;
}
function checkReceipt(receipt: StripeReceipt, transactionId: string): void {
  if (receipt.transactionId !== transactionId || !Number.isSafeInteger(receipt.amountCents) ||
      receipt.amountCents < 0 || !/^[a-z]{3}$/i.test(receipt.currency) ||
      receipt.amount !== undefined && (!Number.isFinite(receipt.amount) || receipt.amount < 0)) throw new Error();
}

export type AwayReceipt = StripeReceipt & {
  returned: { offerId: string; planId: string; fallback?: Prepared["fallback"]; testToken?: string };
};
export async function finalizeAway(quote: string, away: AwayReturn, testAll: boolean): Promise<AwayReceipt> {
  const receipt = await whileFinishing(signal => postJson<AwayReceipt>("stripe/finalize", {
    quote_id: quote, attempt_id: away.attemptId, payment_intent: away.paymentIntent, client_secret: away.clientSecret,
  }, { signal }), true);
  checkReceipt(receipt, receipt.transactionId);
  // A test purchase stays a test, a real one stays real, whatever this browser is. "Every visit is a test" goes on.
  const test = receipt.returned.testToken;
  browser[GLOBAL_TEST_TOKEN] = test;
  try { // L12 reads the tab's mark again after a reload (l12/client/attribution.ts).
    if (test) window.sessionStorage.setItem("lgd:test", test);
    else window.sessionStorage.removeItem("lgd:test");
  } catch { /* This page still knows it. */ }
  Object.assign(browser[DYN_READY_GLOBAL] ??= {}, { "ready:test_token": test, "ready:test_visit": testAll || !!test });
  return receipt;
}
/** The purchase is known in this browser, from this tab or another one (l9/client/guards.ts). */
export const purchased = (): boolean => runtime.c?.("ruleValue", "dyn:l9:has_purchased") === "yes";

const attemptKey = (quote: string): string => "lg-dyn-pay:" + quote;
const proofKey = (id: string): string => "lg_dyn_ft_" + id;
const pendingKey = (quote: string, id = ""): string => "lg-dyn-finalize:" + quote + ":" + id;

export function saveAttempt(quote: string, attempt: StoredAttempt, key = attemptKey(quote)): void {
  try { window.sessionStorage.setItem(key, JSON.stringify(attempt)); }
  catch { /* Inline confirmation still works when tab storage is unavailable. */ }
}

const nonempty = (value: unknown): value is string => typeof value === "string" && !!value.trim();
function validLocation(saved: Partial<AttemptLocation> | null): saved is AttemptLocation {
  return !!saved && nonempty(saved.attemptId) && nonempty(saved.offerId) && nonempty(saved.planId) &&
    Number.isSafeInteger(saved.section) && saved.section! >= 0;
}

export function readAttemptRecord(key: string): (AttemptLocation & { mode?: unknown; paymentMethod?: unknown; subscriptionId?: unknown }) | null {
  try {
    const saved = JSON.parse(window.sessionStorage.getItem(key) ?? "null");
    if (validLocation(saved)) return saved;
  } catch { /* A malformed or inaccessible entry cannot resume a purchase. */ }
  return null;
}

export function loadAttempt(quote: string, key = attemptKey(quote)): StoredAttempt | null {
  const saved = readAttemptRecord(key);
  if (saved && (saved.paymentMethod === "paypro" || (typeof saved.subscriptionId === "string" &&
      (saved.paymentMethod === "card" || saved.paymentMethod === "digital_wallet")))) return saved as StoredAttempt;
  return null;
}

export function clearAttempt(quote: string, attemptId: string, key = attemptKey(quote)): void {
  const saved = loadAttempt(quote, key);
  if (saved?.attemptId === attemptId && !saved.succeeded) {
    try { window.sessionStorage.removeItem(key); } catch { /* Storage unavailable. */ }
  }
}

// The issuer signs "<expiry in seconds>.<MAC>". Read only the expiry here. Finalize verifies the MAC.
function tokenExpiry(token: unknown): number | undefined {
  const match = typeof token === "string" && /^([1-9]\d{0,15})\.[A-Za-z0-9_-]{43}$/.exec(token);
  if (match && Number.isSafeInteger(Number(match[1]))) return Number(match[1]) * 1000;
}

export function readBankToken(attemptId: string): string | null {
  try {
    const token = window.sessionStorage.getItem(proofKey(attemptId));
    return (tokenExpiry(token) ?? Infinity) > Date.now() ? token : null;
  } catch { return null; }
}

// The shared entry of a reported purchase. It holds nothing but the word and its end.
function reported(key: string): boolean {
  try {
    const entry = JSON.parse(window.localStorage.getItem(key) ?? "null");
    return entry?.reported === true && entry.expiresAt > Date.now();
  } catch { return false; }
}

// The page's own record (l9/client/pay.ts) or the event of a Checkout without one (pack-checkout.ts).
function recorded(quote: string, transactionId: string): boolean {
  const storage = window.sessionStorage;
  return !!storage.getItem("lg-dyn-moment:" + quote + ":" + transactionId) ||
    JSON.parse(storage.getItem("lg_dyn_l9_purchase:" + quote) ?? "null")?.transactionId === transactionId;
}

/** Tabs that hold the same receipt report it one after the other. Only the first one counts it. */
export async function reportOnce(quote: string, { attemptId, subscriptionId }: SavedAttempt, report: (replay: boolean) => void): Promise<void> {
  const key = pendingKey(quote, attemptId);
  let ran = false;
  function run() {
    ran = true;
    let shared = false;
    try { shared = window.localStorage.getItem(key) !== null; } catch { /* Storage unavailable. */ }
    report(reported(key));
    // A purchase that was never shared has no other tab to tell. One that no part here recorded stays for the other tab.
    if (shared) try { if (recorded(quote, subscriptionId)) window.localStorage.setItem(key, JSON.stringify({ reported: true, expiresAt: Date.now() + 86_400_000 })); } catch { /* Storage unavailable. */ }
  }
  try { await window.navigator.locks.request(key, { signal: AbortSignal.timeout(2000) }, run); }
  catch (error) { if (ran) throw error; }
  // An older browser, a refused lock, or a tab that never gave it back. Nothing waits between the check and the mark.
  if (!ran) run();
}

/** `declined` leaves a word for the other tabs: they needn't wait for this attempt. The next page load removes it. */
export function clearBankToken(quote: string, attemptId: string, declined = false): void {
  forgetAwayReturn(quote, attemptId);
  try {
    window.sessionStorage.removeItem(proofKey(attemptId));
    window.sessionStorage.removeItem(pendingKey(quote, attemptId));
  } catch { /* Storage unavailable. */ }
  try { if (!reported(pendingKey(quote, attemptId))) window.localStorage.removeItem(pendingKey(quote, attemptId)); } catch { /* Storage unavailable. */ }
  if (declined) try { window.localStorage.setItem(pendingKey(quote, attemptId), DECLINED); } catch { /* Storage unavailable. */ }
}

type Confirmation = { attempt: SavedAttempt; token: string | null };
function validConfirmation(attempt: SavedAttempt | undefined, expiresAt: unknown): attempt is SavedAttempt {
  const now = Date.now();
  if (!attempt || !validLocation(attempt) || typeof expiresAt !== "number" || !Number.isSafeInteger(expiresAt) ||
      expiresAt <= now || expiresAt > now + 86_400_000) return false;
  return nonempty(attempt.subscriptionId) && (attempt.paymentMethod === "card" || attempt.paymentMethod === "digital_wallet") &&
    (attempt.succeeded === undefined || attempt.succeeded === false) &&
    (attempt.identity === undefined || attempt.identity === "email" || attempt.identity === "app_account") &&
    (attempt.emitMoments === undefined || typeof attempt.emitMoments === "boolean") &&
    [attempt.stripeIntentId, attempt.priceListId, attempt.cardFunding, attempt.checkoutSource].every(value => value === undefined || nonempty(value)) &&
    (attempt.useFallback === undefined || attempt.useFallback === true) &&
    (attempt.fallback === undefined || nonempty(attempt.fallback?.offerId) && nonempty(attempt.fallback?.productId));
}
function readLocalConfirmation(storage: Storage, key: string, prefix: string): Confirmation | undefined {
  if (reported(key)) return;
  try {
    const record = JSON.parse(storage.getItem(key) ?? "null");
    // Older tabs stored the signed proof here before the server issued a cookie.
    const expiresAt = record?.token === undefined ? record?.expiresAt : tokenExpiry(record.token);
    if (validConfirmation(record?.attempt, expiresAt) && key === prefix + record.attempt.attemptId) {
      return { attempt: record.attempt, token: record.token ?? null };
    }
  } catch { /* Malformed entries are removed like expired entries. */ }
  storage.removeItem(key);
}

export function otherConfirmations(quote: string): Confirmation[] {
  const pending = new Map<string, Confirmation>();
  const prefix = pendingKey(quote);
  for (const store of ["localStorage", "sessionStorage"] as const) {
    try {
      const storage = window[store];
      for (let i = storage.length - 1; i >= 0; i--) {
        const key = storage.key(i);
        if (!key?.startsWith(prefix)) continue;
        if (store === "localStorage") {
          const record = readLocalConfirmation(storage, key, prefix);
          if (record) pending.set(record.attempt.attemptId, record);
        } else {
          if (reported(key)) continue;
          const attempt = loadAttempt(quote, key);
          if (!attempt || attempt.paymentMethod === "paypro" || attempt.succeeded || key !== prefix + attempt.attemptId) continue;
          const token = readBankToken(attempt.attemptId);
          if (token) pending.set(attempt.attemptId, { attempt, token });
        }
      }
    } catch { /* Either store can be unavailable independently. */ }
  }
  return [...pending.values()];
}

const DECLINED = '{"declined":true}';
/** The attempts of this browser that a tab has sent to the card company, and those it declined.
 *  `dropped` are those this page gave up itself. A browser that doesn't let its tabs share anything names only them. */
export function sharedAttempts(quote: string, dropped: readonly string[] = []): { confirming?: string[]; declined?: string[] } {
  const prefix = pendingKey(quote);
  try {
    const storage = window.localStorage;
    const confirming: string[] = [], declined = [...dropped];
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (key?.startsWith(prefix)) (storage.getItem(key) === DECLINED ? declined : confirming).push(key.slice(prefix.length));
    }
    return { confirming, ...(declined.length && { declined }) };
  } catch { return dropped.length ? { declined: [...dropped] } : {}; }
}

export function cleanPayProReturnUrl(url: URL): URL {
  // The return endpoint appends its outcome after any existing quote parameters.
  let outcomes = url.searchParams.get(PAYPRO_RETURN) === "1" ? url.searchParams.getAll("outcome").length : undefined;
  const keep = new URLSearchParams();
  let changed = false;
  url.searchParams.forEach((value, key) => {
    if (key === "outcome" && outcomes !== undefined) outcomes--;
    if (key.startsWith("lg_pp_") || key === "outcome" && outcomes === 0) changed = true;
    else keep.append(key, value);
  });
  if (changed) url.search = keep.toString();
  return url;
}

export function saveConfirmation(quote: string, attempt: SavedAttempt, token: string): void {
  const storage = window.sessionStorage;
  storage.setItem(proofKey(attempt.attemptId), token);
  try {
    const record = JSON.stringify(attempt);
    // L9 can mount another purchase while this one's finalize is still in flight.
    storage.setItem(pendingKey(quote, attempt.attemptId), record);
    storage.setItem(attemptKey(quote), record);
    if (readBankToken(attempt.attemptId) !== token || loadAttempt(quote)?.attemptId !== attempt.attemptId) throw new Error();
  } catch (error) {
    clearBankToken(quote, attempt.attemptId);
    throw error;
  }
  try {
    const expiresAt = tokenExpiry(token);
    if (validConfirmation(attempt, expiresAt)) {
      window.localStorage.setItem(pendingKey(quote, attempt.attemptId), JSON.stringify({ attempt, expiresAt }));
    }
  } catch { /* The tab's verified copy still supports the bank return. */ }
}

export function checkoutSection(el: HTMLElement, engine: LgDynEngineApi): number {
  const attribute = el.closest("[data-lg-section]")?.getAttribute("data-lg-index");
  const index = attribute?.trim() ? Number(attribute) : NaN;
  return Number.isSafeInteger(index) && index >= 0 ? index : engine.current();
}

export const checkoutServices = {
  accountRequest, readBoundedJson, CheckoutError, cleanPayProReturnUrl, finalizeReceipt, postJson,
};
export type StripeServices = typeof checkoutServices & CheckoutTools & {
  accountToken: typeof accountToken;
  loadAttempt: typeof loadAttempt;
  beforePayProMint(signal: AbortSignal): Promise<boolean> | undefined;
  openPayPro(): PayProAttempt | undefined;
  notifyCompleted(quote: string, attemptId: string): Promise<void>;
  saveConfirmation: typeof saveConfirmation;
};
export type StripeMount = (ctx: Checkout, returned: StripeBankReturn | undefined, services: StripeServices) => Promise<void>;
export interface StripeHost extends PaymentHost {
  mount(el: HTMLElement, req: PaymentRequest, cb: Parameters<PaymentHost["mount"]>[2], fallback?: Prepared["fallback"]): void;
  checkoutForm?: CheckoutForm; checkoutTools?: CheckoutTools; mountStripe?: StripeMount; mountPayPro?: PayProMount; mountAddons?: ProviderMount;
}
