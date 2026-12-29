import { sha256Hex } from "../../../../../leadgen/meta-hash";
import { isAnswered } from "../../../runtime/dependencies";
import { setFieldError } from "../../../runtime/render";
import { flattenGridChildren, type LgPublicConfig } from "../../../runtime/state";
import { formatKindFor } from "../../../runtime/validation";
import type { LgDynEngineApi, LgDynRuntime } from "../../client/hooks";
import { answerRefNames } from "../../l1/answer-key";
import { ACTION_SECRET } from "../../l2/shared/secret-rules";
import { DYN_ADS_GLOBAL, DYN_READY_GLOBAL, EVENT_DYN_VARS, GLOBAL_ACCOUNT } from "../../shared/actions";
import type { AdIds } from "../../shared/attribution";
import { EVENT_PASSWORD_REFUSED } from "../shared/password-refused";
import { splitName } from "../shared/picks";
import type { ProjectedCell } from "../shared/project";
import type { Runners } from "./core";
import { partnerAddress, partnerValues } from "./page-address";
import { pickBrowserTemplate } from "./picks";

type Context = Parameters<Runners["account"]>[1];
type Fields = Record<string, unknown>;
type Field = NonNullable<ProjectedCell["f"]>[number];
// "existing_account": the address already has an account, so the visitor went back to the email screen.
export type SignUpEngine = LgDynEngineApi & {
  retryFailedSignUp?(waitedForSignUp?: boolean): "existing_account" | void;
  existingAccount?(): boolean;
};
export interface Account {
  accessToken: string;
  userId: string;
  email: string;
  isReturning: boolean;
  paypro_pending?: string;
}
declare const window: Window & {
  __LG_DYN__?: Partial<LgDynRuntime>;
  // While a sign-up is in flight the carrier holds its promise. Checkout awaits
  // the carrier, so a slow sign-up delays payment instead of refusing it.
  [GLOBAL_ACCOUNT]?: Account | Promise<Account | undefined>;
  [DYN_READY_GLOBAL]?: Fields;
  [DYN_ADS_GLOBAL]?: AdIds;
};

const emailRef = "ready:account_email";
const userRef = "ready:app_user_id";
const returningRef = "ready:already_customer";
const checkoutOpened = new Set<string>();
const refreshing = new WeakMap<Account, Promise<boolean>>();
// The core can release its envelope before a slow registration finishes.
// Its profile cell must still use the account registered for that same moment.
const registrations = new WeakMap<Fields, Promise<Account | undefined>>();
let latestRegistration = 0;
let announcingAccount = false;
const successMoments = new WeakSet<Fields>();
// The last sign-up that truly failed (no reply, an error or no account in the reply;
// never a known address, which is a 401/409 answer).
let failed: { email: string; registration: number; message: string; emptyToken: boolean } | undefined;
// The last sign-up answered 401/409: the address already has an account. Checkout cannot
// charge without one, so a waiting checkout sends the visitor back to the email screen.
let existing: { email: string; registration: number; message?: string; linkSent: boolean } | undefined;
let retryAt = -1;
let retryInput: HTMLInputElement | undefined;
let showSignUpMessage: ((email: string, message: string, retry?: boolean) => void) | undefined;
export const SIGN_UP_FAILED = "Registration failed. Please try again.";
// A visitor sent back to the email screen is always told why; the editor shows this sentence as the hint.
export const ACCOUNT_EXISTS = "You already have an account. We sent you a link to set your password.";
// On existing "none" sends no sign-in link, so its default makes no link claim.
export const ACCOUNT_EXISTS_NO_LINK = "You already have an account.";
const SIGN_UP_WAIT_MS = 15_000;

function publish(values: Fields) {
  Object.assign(window[DYN_READY_GLOBAL] ??= {}, values);
  window.dispatchEvent(new CustomEvent(EVENT_DYN_VARS, { detail: { ids: Object.keys(values) } }));
}

function saveSession(key: string, account: Account, refreshToken?: string) {
  const { accessToken, userId, email, isReturning } = account;
  try {
    window.sessionStorage.setItem(key, JSON.stringify({ accessToken, refreshToken, userId, email, isReturning }));
  } catch { /* The carrier still works for this page when storage is unavailable. */ }
}

function readConfig(ctx: Context): LgPublicConfig | undefined {
  const config: LgPublicConfig | null = JSON.parse(document.getElementById("lg-config")?.textContent || "null");
  if (config && config.quote_id === ctx.quotePublicId) return config;
}

// The questions an answer pick names, preferring an explicit question key.
function questionParts(config: LgPublicConfig, key: string) {
  const matches = config.sections.flatMap(section => flattenGridChildren(section.components))
    .filter(part => part.internal_field && answerRefNames(part).includes(key));
  const explicit = matches.filter(part => part.question_key === key);
  return explicit.length ? explicit : matches;
}

// Only the password field of set_password receives this resolver. The engine's
// public variable resolver deliberately hides a hidden-typing answer, and the
// hidden-typing pack keeps it out of the answer store. Its secret action is the
// one way to read it, and only this password request asks.
function passwordValue(ref: string, ctx: Context): unknown {
  if (!ref.startsWith("answer:")) return ctx.values(ref);
  const config = readConfig(ctx);
  if (!config) return;
  let secret: string | undefined;
  window.__LG_DYN__?.actions?.[ACTION_SECRET]?.({ ref, use(value: string | undefined) { secret = value; } });
  if (secret !== undefined) return secret;
  const key = ref.slice(7);
  const fields = new Set(questionParts(config, key).map(part => part.internal_field));
  if (fields.size !== 1) return;
  const [field] = fields;
  if (field) {
    const answers = ctx.answers();
    if (Object.prototype.hasOwnProperty.call(answers, field)) return answers[field];
  }
}

function fieldValue(field: Field, cell: ProjectedCell, ctx: Context, now: number): unknown {
  const source = field.s;
  if ("const" in source) return source.const;
  if ("template" in source) {
    const read = cell.op === "set_password" && field.n === "password"
      ? (ref: string) => passwordValue(ref, ctx) : partnerValues(ctx.values);
    return pickBrowserTemplate(source, read, ref => {
      const config = ref.startsWith("answer:") ? readConfig(ctx) : undefined;
      const parts = config ? questionParts(config, ref.slice(7)) : [];
      return parts[parts.length - 1];
    });
  } else if ("event" in source) {
    switch (source.event) {
      case "page_url": return partnerAddress(window.location.href);
      case "referrer": return partnerAddress(document.referrer);
      case "user_agent": return navigator.userAgent;
      case "ts_ms": return now;
      case "ts_s": return Math.floor(now / 1000);
      case "ts_iso": return new Date(now).toISOString();
      case "test": return ctx.values("ready:test_visit") === true;
      case "event_name": return Object.entries(ctx.plan.m).find(([, cells]) => cells?.includes(cell))?.[0];
      case "event_id": return ctx.props.event_id ?? ctx.props.transaction_id;
    }
  }
}

async function transform(value: unknown, steps: Field["t"]): Promise<unknown> {
  for (const step of steps ?? []) {
    if (typeof step === "object") {
      if (value === undefined || value === "") value = step.default;
      continue;
    }
    if (value === undefined) continue;
    const text = String(value ?? "");
    switch (step) {
      case "trim": if (typeof value === "string") value = value.trim(); break;
      case "lower": value = text.toLowerCase(); break;
      case "upper": value = text.toUpperCase(); break;
      case "text": value = text; break;
      case "sha256": value = text && await sha256Hex(text); break;
      case "e164": {
        const digits = text.replace(/\D/g, "");
        value = digits && (digits.length === 10 ? "+1" : "+") + digits;
        break;
      }
      case "number": {
        const n = typeof value === "number" || (typeof value === "string" && value.trim()) ? Number(value) : NaN;
        value = Number.isFinite(n) ? n : undefined;
        break;
      }
      case "bool":
        if (typeof value === "object") value = undefined;
        else if (/^(true|yes|y|1)$/i.test(text.trim())) value = true;
        else if (/^(false|no|n|0)$/i.test(text.trim())) value = false;
        else value = undefined;
        break;
      case "first_word":
      case "after_first_word": value = splitName(value, step); break;
      case "iso_date":
      case "unix_s":
      case "unix_ms": {
        const date = new Date(typeof value === "string" || typeof value === "number" ? value : NaN);
        value = !Number.isFinite(date.getTime()) ? undefined : step === "iso_date" ? date.toISOString()
          : step === "unix_s" ? Math.floor(date.getTime() / 1000) : date.getTime();
        break;
      }
    }
  }
  return value;
}

async function mappedFields(cell: ProjectedCell, ctx: Context): Promise<Fields | undefined> {
  const fields: Fields = Object.create(null);
  const now = Date.now();
  for (const field of cell.f ?? []) {
    const raw = fieldValue(field, cell, ctx, now);
    const value = field.t?.length ? await transform(raw, field.t) : raw;
    if (value !== undefined) fields[field.n] = value;
  }
  if (!cell.r?.require?.some(name => !isAnswered(fields[name]))) return fields;
}

interface Reply {
  ok: boolean;
  status: number;
  timedOut?: true;
  data?: {
    user?: { id?: string; _id?: string; email?: string };
    accessToken?: string; refreshToken?: string; isReturningUser?: boolean;
  };
}

async function request(base: string, path: string, method: "POST" | "PUT", body: Fields, token?: string, waitMs?: number): Promise<Reply> {
  async function send(signal?: AbortSignal): Promise<Reply> {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (token) headers.Authorization = "Bearer " + token;
    const response = await fetch(base + path, {
      method, headers, body: JSON.stringify(body),
      mode: "cors", credentials: "omit", redirect: "error", signal,
    });
    const { ok, status } = response;
    if (!ok || status === 204) return { ok, status };
    const reply = await response.json();
    const accepted = reply !== null && typeof reply === "object" && !Array.isArray(reply)
      && (reply.success === true || (reply.success === undefined && !reply.error));
    return { ok: accepted, status, data: reply?.data };
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    if (waitMs === undefined) return await send();
    // Live api.ts:898-913 bounds the entire read, even if the transport ignores abort.
    const controller = typeof AbortController === "undefined" ? undefined : new AbortController();
    return await Promise.race([
      send(controller?.signal),
      new Promise<Reply>(resolve => {
        timer = setTimeout(() => {
          controller?.abort();
          resolve({ ok: false, status: 0, timedOut: true });
        }, waitMs);
      }),
    ]);
  } catch {
    return { ok: false, status: 0 };
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

async function register(cell: ProjectedCell, ctx: Context, base: string, key: string, registration: number) {
  const fields = await mappedFields(cell, ctx);
  if (!fields || typeof fields.email !== "string" || !fields.email.trim() || registration !== latestRegistration) return;
  // Editing the email starts a new registration. A duplicate or failed request
  // must never let its following cells update the previous visitor account.
  if (window[GLOBAL_ACCOUNT] || window[DYN_READY_GLOBAL]?.[returningRef] !== undefined) {
    delete window[GLOBAL_ACCOUNT];
    try { window.sessionStorage.removeItem(key); } catch { /* Storage is optional. */ }
    publish({ [emailRef]: undefined, [userRef]: undefined, [returningRef]: undefined });
  }
  const signingUp = signUp(cell, fields, base, key, registration);
  window[GLOBAL_ACCOUNT] = signingUp;
  try {
    return await signingUp;
  } finally {
    // A refused, failed or replaced sign-up leaves no carrier; a newer one keeps its own.
    if (window[GLOBAL_ACCOUNT] === signingUp) delete window[GLOBAL_ACCOUNT];
  }
}

function readRegisterMessages(cell: ProjectedCell) {
  return cell.msg ?? {};
}

async function signUp(cell: ProjectedCell, fields: Fields, base: string, key: string, registration: number) {
  const messages = readRegisterMessages(cell);
  const waitMs = cell.wait_s === undefined ? SIGN_UP_WAIT_MS : cell.wait_s * 1000;
  const reply = await request(base, "/auth/register", "POST", { name: "", ...fields }, undefined, waitMs);
  if (registration !== latestRegistration) return;
  if (reply.status === 401 || reply.status === 409) {
    failed = undefined;
    existing = { email: String(fields.email).trim(), registration, message: messages.already_has_account,
      linkSent: cell.r?.on_existing !== "none" };
    publish({ [returningRef]: true });
    // Live runtime.ts:530-536 sends the sign-in link independently of the registration result.
    if (cell.r?.on_existing !== "none") void request(base, "/auth/forgot-password", "POST", { email: fields.email });
    // Walk 6620ff0 controller.ts:1512-1517 shows ACCOUNT_EXISTS on the email screen as soon as registration answers.
    if (messages.already_has_account) showSignUpMessage?.(String(fields.email), messages.already_has_account);
    return;
  }
  const data = reply.data;
  const user = data?.user;
  const userId = user?.id ?? user?._id;
  if (!reply.ok || typeof data?.accessToken !== "string" || !data.accessToken
      || typeof userId !== "string" || !userId || typeof user?.email !== "string" || !user.email) {
    const message = (reply.timedOut ? messages.taking_too_long : messages.signup_failed) ?? SIGN_UP_FAILED;
    existing = undefined;
    failed = { email: String(fields.email).trim(), registration, message, emptyToken: reply.ok && !data?.accessToken };
    if (reply.timedOut) showSignUpMessage?.(failed.email, message, true);
    return;
  }
  failed = existing = undefined;
  const account = {
    accessToken: data.accessToken, userId, email: user.email, isReturning: data.isReturningUser === true,
    ...(messages.paypro_pending && { paypro_pending: messages.paypro_pending }),
  };
  window[GLOBAL_ACCOUNT] = account;
  saveSession(key, account, typeof data.refreshToken === "string" ? data.refreshToken : undefined);
  publish({ [emailRef]: account.email, [userRef]: userId, [returningRef]: account.isReturning });
  return account;
}

async function refresh(base: string, key: string, account: Account): Promise<boolean> {
  const saved = JSON.parse(window.sessionStorage.getItem(key) || "null");
  if (saved?.userId !== account.userId || saved.accessToken !== account.accessToken
      || typeof saved.refreshToken !== "string" || !saved.refreshToken) return false;
  const reply = await request(base, "/auth/refresh", "POST", { refreshToken: saved.refreshToken });
  const token = reply.data?.accessToken;
  if (!reply.ok || typeof token !== "string" || !token || window[GLOBAL_ACCOUNT] !== account) return false;
  account.accessToken = token;
  saveSession(key, account, typeof reply.data?.refreshToken === "string" ? reply.data.refreshToken : saved.refreshToken);
  return true;
}

async function updateProfile(base: string, key: string, account: Account, fields: Fields, retry: boolean): Promise<Reply | undefined> {
  let refreshed = false;
  let reply: Reply | undefined;
  const delays = [500, 1500];
  let failures = 0;
  const attempts = retry ? 3 : 2;
  for (let i = 0; i < attempts && window[GLOBAL_ACCOUNT] === account; i++) {
    const token = account.accessToken;
    reply = await request(base, "/users/profile", "PUT", fields, token);
    if (reply.ok) return window[GLOBAL_ACCOUNT] === account ? reply : undefined;
    if (i + 1 === attempts || window[GLOBAL_ACCOUNT] !== account) break;
    if (reply.status === 401) {
      if (refreshed) break;
      refreshed = true;
      // Another authenticated call may already have refreshed this same token.
      if (token === account.accessToken) {
        const pending = refreshing.get(account) ?? refresh(base, key, account).finally(() => refreshing.delete(account));
        refreshing.set(account, pending);
        if (!await pending) break;
      }
    } else {
      if (!retry) break;
      await new Promise(resolve => setTimeout(resolve, delays[failures++]));
    }
  }
  return reply;
}

// Why the password was not saved, in the visitor's words: never a code or a word of the server.
function passwordMessage(ctx: Context, reply: Reply | undefined): string {
  if (!reply && !window[GLOBAL_ACCOUNT]) {
    if (existing?.registration === latestRegistration)
      return existing.message || (existing.linkSent ? ACCOUNT_EXISTS : ACCOUNT_EXISTS_NO_LINK);
    if (failed?.registration === latestRegistration) return failed.message;
  }
  const written = Object.values(ctx.plan.m).flat().find(cell => cell?.msg?.signup_failed)?.msg?.signup_failed;
  if (written) return written;
  switch (reply?.status) {
    case 0: return "We couldn't save your password. Please check your connection and try again.";
    case 400:
    case 422: return "This password wasn't accepted. Please check it or choose another one, then try again.";
    case 429: return "There were too many tries. Please wait a minute, then try again.";
    default: return reply && reply.status >= 500
      ? "Something went wrong on our side and your password wasn't saved. Please try again."
      : "We couldn't save your password. Please try again.";
  }
}

function visitFields(fields: Fields, ads: AdIds | undefined): Fields {
  const visit: Fields = {};
  for (const key of ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"]) {
    const value = ads?.first?.utm?.[key] ?? fields["visit." + key] ?? fields[key];
    if (typeof value === "string" && value) visit[key] = value;
  }
  return visit;
}

export async function runAccountCell(cell: ProjectedCell, ctx: Context): Promise<true | void> {
  const result = await accountCell(cell, ctx);
  if (result === true) return true;
  // The account_made moment repeats no password (below); every other end without a saved one is told.
  if (cell.op !== "set_password" || successMoments.has(ctx.props)) return;
  window.dispatchEvent(new CustomEvent(EVENT_PASSWORD_REFUSED, {
    detail: { press: ctx.input, message: passwordMessage(ctx, result || undefined) },
  }));
}

async function accountCell(cell: ProjectedCell, ctx: Context): Promise<true | Reply | void> {
  if (cell.c !== "app" || !ctx.plan.app?.base_url) return;
  const base = ctx.plan.app.base_url.replace(/\/+$/, "");
  const key = "lg-dyn-acct:" + ctx.quotePublicId;
  try {
    // A success notification may itself have account cells. The core invokes
    // the first one synchronously and shares its props with the remaining cells.
    if (announcingAccount && ctx.plan.m.account_made?.includes(cell)) successMoments.add(ctx.props);
    if (cell.op === "set_password" && successMoments.has(ctx.props)) return;
    if (cell.op === "register") {
      const pending = register(cell, ctx, base, key, ++latestRegistration);
      registrations.set(ctx.props, pending);
      await pending;
      return;
    }
    const account = await (registrations.get(ctx.props) ?? window[GLOBAL_ACCOUNT]);
    if (!account?.accessToken || window[GLOBAL_ACCOUNT] !== account) return;
    const fields = await mappedFields(cell, ctx);
    if (!fields || window[GLOBAL_ACCOUNT] !== account) return;
    const ads = window[DYN_ADS_GLOBAL] ?? window[DYN_READY_GLOBAL]?.["ready:ad_ids"] as AdIds | undefined;
    switch (cell.op) {
      case "profile": {
        Object.assign(fields, visitFields(fields, ads));
        if (ads?.fbp) fields.metaFbp = ads.fbp;
        if (ads?.fbc) fields.metaFbc = ads.fbc;
        // An existing account receives only the fields the operator ticked for it; none ticked sends nothing.
        const keep = cell.r?.existing_fields;
        if (account.isReturning && keep) {
          for (const name in fields) if (!keep.includes(name)) delete fields[name];
          if (!Object.keys(fields).length) return;
        }
        await updateProfile(base, key, account, fields, true);
        break;
      }
      case "checkout_opened": {
        if (!account.userId || checkoutOpened.has(account.userId)) return;
        checkoutOpened.add(account.userId);
        const visit = visitFields(fields, ads);
        await request(base, "/users/checkout-opened", "POST", Object.keys(visit).length ? { visit } : {}, account.accessToken);
        break;
      }
      case "set_password": {
        if (typeof fields.password !== "string" || !fields.password) return;
        const reply = await updateProfile(base, key, account, fields, false);
        if (reply?.ok) {
          const email = typeof fields.email === "string" && fields.email ? fields.email : account.email;
          const name = fields.firstName ?? ctx.props.first_name;
          announcingAccount = true;
          try {
            ctx.emit("account_made", { email, first_name: typeof name === "string" ? name : "" });
          } finally { announcingAccount = false; }
          return true;
        }
        return reply;
      }
    }
  } catch { /* A missing answer, denied storage or failed account operation cannot stop the funnel. */ }
}

// Walk 6620ff0 controller.ts:1619-1633 returns a failed sign-up to the email screen for retry.
export const signUpRetry: NonNullable<Runners["signup"]> = {
  boot(api: SignUpEngine) {
    function showMessage(email: string, message: string | null, retry = false) {
      const address = email.trim().toLowerCase();
      api.config.sections.some((section, index) => {
        const sectionEl = api.sectionEl(index);
        if (!sectionEl) return false;
        for (const input of Array.from(sectionEl.querySelectorAll("input"))) {
          if (input.value.trim().toLowerCase() !== address) continue;
          const id = input.closest("[data-lg-question]")?.getAttribute("data-lg-question");
          const part = flattenGridChildren(section.components).find(node => node.question_id === id);
          if (!part?.internal_field || formatKindFor(part) !== "email") continue;
          if (retry || sectionEl.hidden) api.goTo(index);
          if (retry) {
            retryAt = index;
            retryInput = input;
          }
          setFieldError(sectionEl, part.internal_field, message);
          return true;
        }
        return false;
      });
    }
    showSignUpMessage = showMessage;
    function retryFailed(waitedForSignUp = false) {
      if (failed && failed.registration === latestRegistration && !window[GLOBAL_ACCOUNT]) {
        // A successful reply without a token skips the waiting checkout's status read quietly.
        showMessage(failed.email, waitedForSignUp && failed.emptyToken ? null : failed.message, true);
        return true;
      }
    }
    // Called by a Checkout that waited for sign-up and got no account.
    function retryFailedSignUp(waitedForSignUp = false): "existing_account" | void {
      if (retryFailed(waitedForSignUp) || window[GLOBAL_ACCOUNT]) return;
      if (existing && existing.registration === latestRegistration) {
        // Walk 6620ff0 controller.ts:1512-1517,1619-1633: back to the email screen with ACCOUNT_EXISTS.
        // Continue does not register the same address again (beforeNext retries only a failure).
        showMessage(existing.email, existing.message || (existing.linkSent ? ACCOUNT_EXISTS : ACCOUNT_EXISTS_NO_LINK), true);
        return "existing_account";
      }
    }
    api.retryFailedSignUp = retryFailedSignUp;
    // The latest sign-up found an existing account (the email screen may already show its text).
    api.existingAccount = () => !window[GLOBAL_ACCOUNT] && !!existing && existing.registration === latestRegistration;
    window.addEventListener("payment_failed", event => {
      // A refused payment returns only a truly failed sign-up; a known address keeps the Checkout's own message.
      if ((event as CustomEvent<Fields>).detail?.reason === "account_missing") retryFailed();
    });
  },
  beforeNext(index) {
    if (index !== retryAt || !failed || !retryInput) return;
    retryAt = -1;
    // Editing the email already started a newer sign-up.
    if (failed.registration === latestRegistration) window.__LG_DYN__?.emit?.("email_given", { email: retryInput.value.trim() });
  },
};
