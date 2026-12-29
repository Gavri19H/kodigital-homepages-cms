import { loopsTestEndings, matchesLoopsTestEnding } from "./test-endings";
export { loopsTestEndings };
import type { Context } from "hono";
import { hiddenAnswersForSave, readConnectorSections } from "../../../../../admin/leadgen/dynamic/l11/routes";
import { postDynAlert } from "../../../../../admin/leadgen/dynamic/slack";
import type { Env } from "../../../../../env";
import { isPublicId } from "../../../../../leadgen/ids";
import { normalizeMetaValue } from "../../../../../leadgen/meta-hash";
import { paidInvoice, readActiveSubscription } from "../../l10/server/finalize";
import { verifyChallenge } from "../../l10/server/one-tap";
import { claimCells, confirmCell, purchaseReport, settleReport, stripePurchaseAttempt, stripeReceiptAmounts, type BuyerPage, type PayAttempt } from "../../l10/server/store";
import { dynProductOfferReader } from "../../registry";
import { DYN_MOMENTS, type DynEventEnvelope } from "../../shared/moments";
import { testVisitSecret, verifyTestToken } from "../../shared/test-visit-server";
import { parseVarRef } from "../../shared/variables";
import { ECOMMERCE_REF, ecommerceOf } from "../shared/ecommerce";
import { hasVaultReference, skipsReturningPurchase, type Cell, type CellField, type Connector } from "../shared/model";
import { PRESETS } from "../shared/presets";
import { loadConnectorsArea } from "./area-cache";
import { buildCellRequests, resolveSource, setPath, type BuiltRequest, type EventContext } from "./build";
import { markSeen, recordFailure } from "./outbox";
import { withoutPersonal, withoutPersonalAddresses } from "./personal";
import { sendBuilt } from "./send";
import { LOCAL_REASONS, logSend, outcomeOf } from "./send-log";
import { applyTransforms } from "./transforms";

interface EventBody {
  envelope: Omit<DynEventEnvelope, "test">;
  cells: string[];
  values: Record<string, unknown>;
  formatContexts?: EventContext["formatContexts"];
  fb_fired?: string[];
  page: { url: string; referrer: string };
  test_token?: string;
  notes?: Array<{ k: string; m: string; a: boolean }>;
}

const BODY_LIMIT = 64 * 1024;
const moments: ReadonlySet<string> = new Set(DYN_MOMENTS);
const permanentFailureMessage = "A partner send failed and cannot be retried";

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function strings(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(item => typeof item === "string");
}

function validFormatContexts(contexts: unknown): boolean {
  return record(contexts) && Object.entries(contexts).every(([ref, context]) => {
    if (!parseVarRef(ref) || !record(context) || typeof context.locale !== "string"
        || (context.currency !== undefined && typeof context.currency !== "string")) return false;
    const { choices, unit } = context;
    if (!ref.startsWith("answer:") && (choices !== undefined || unit !== undefined)) return false;
    if (choices !== undefined && !(Array.isArray(choices) && choices.every(choice => record(choice)
        && typeof choice.label === "string" && ["string", "number", "boolean"].includes(typeof choice.value)))) return false;
    return unit === undefined || (record(unit) && typeof unit.base === "string" && typeof unit.alt === "string"
      && Number.isFinite(unit.factor) && (unit.exact === undefined || Number.isFinite(unit.exact)) && (unit.pair === undefined || typeof unit.pair === "string")
      && (unit.chosen === "base" || unit.chosen === "alt"));
  });
}

// D11 browser notes: closed shape {k: cell key, m: moment, a: script answered}, at most 50 per POST.
function validNotes(notes: unknown): boolean {
  return Array.isArray(notes) && notes.length <= 50 && notes.every(note => record(note)
    && Object.keys(note).length === 3 && typeof note.k === "string" && note.k !== "" && note.k.length <= 80
    && typeof note.m === "string" && moments.has(note.m) && typeof note.a === "boolean");
}

function validBody(value: unknown): value is EventBody {
  if (!record(value) || !record(value.envelope) || !record(value.page)) return false;
  const { envelope, page } = value;
  return typeof envelope.moment === "string" && moments.has(envelope.moment)
    && typeof envelope.event_id === "string" && envelope.event_id.trim() !== "" && envelope.event_id.length <= 80
    && typeof envelope.quote_id === "string" && isPublicId("quote", envelope.quote_id)
    && typeof envelope.variant_id === "string" && typeof envelope.visitor_id === "string"
    && typeof envelope.ts === "number" && Number.isFinite(new Date(envelope.ts).getTime())
    && record(envelope.props) && strings(value.cells) && record(value.values)
    && Object.keys(value.values).every(ref => parseVarRef(ref) !== null)
    && (value.formatContexts === undefined || validFormatContexts(value.formatContexts))
    && (value.fb_fired === undefined || strings(value.fb_fired))
    && typeof page.url === "string" && typeof page.referrer === "string"
    && (value.test_token === undefined || typeof value.test_token === "string")
    && (value.notes === undefined || validNotes(value.notes));
}

async function readEvent(request: Request): Promise<EventBody | 400 | 413> {
  if (Number(request.headers.get("content-length")) > BODY_LIMIT) return 413;
  if (!request.body) return 400;
  const reader = request.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: false });
  let bytes = 0;
  let text = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > BODY_LIMIT) {
        void reader.cancel().catch(() => {});
        return 413;
      }
      text += decoder.decode(value, { stream: true });
    }
    const parsed: unknown = JSON.parse(text + decoder.decode());
    return validBody(parsed) ? parsed : 400;
  } catch {
    return 400;
  } finally {
    reader.releaseLock();
  }
}

async function dropPrivateValues(body: EventBody, stored: string[], db: D1Database, quoteId: number): Promise<void> {
  const sections = await readConnectorSections(db, quoteId);
  const secretAnswers = [...new Set([...stored, ...hiddenAnswersForSave(sections)])];
  if (secretAnswers.length && Object.keys(body.values).some(key => key.startsWith("calc:"))) {
    const variables = await db.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id = ? AND area = 'variables'")
      .bind(quoteId).first<{ json: string }>();
    const hidden = new Set(secretAnswers.map(name => "answer:" + name));
    const calcs = JSON.parse(variables?.json ?? "{}").calcs ?? [];
    type Input = { var?: string; args?: Input[] };
    function privateInput(node: Input): boolean {
      return !!(node.var && hidden.has(node.var)) || !!node.args?.some(privateInput);
    }
    // Follow dependencies regardless of definition order, including cycles.
    let size;
    do {
      size = hidden.size;
      for (const calc of calcs) if (privateInput(calc.tree)) hidden.add("calc:" + calc.id);
    } while (size !== hidden.size);
    for (const key of hidden) delete body.values[key];
  }
  for (const key of secretAnswers) delete body.values["answer:" + key];
  delete body.values["ready:test_token"];
  const { moment, props } = body.envelope;
  if (moment === "answer" && typeof props.question_key === "string" && secretAnswers.includes(props.question_key)) {
    delete props.answer;
    delete props.answer_words;
    delete body.values["ready:m_answer"];
    delete body.values["ready:m_answer_words"];
  }
}

function serverConnector(connector: Connector, cell: Cell, fired: ReadonlySet<string>, test: boolean): Connector | null {
  if (connector.kind === "web") return connector;
  const fb = connector.facebook;
  if (connector.kind !== "facebook" || !fb?.server) return null;
  if (test || !cell.rules.only_if_browser_fired) return connector;
  const pixels = fb.pixel_ids.filter(id => fired.has(id));
  return pixels.length ? { ...connector, facebook: { ...fb, pixel_ids: pixels } } : null;
}

function populated(value: unknown): boolean {
  if (typeof value === "string") return value.trim() !== "";
  if (value !== null && typeof value === "object") return Object.keys(value).length > 0;
  return value !== undefined && value !== null;
}

// setPath accepts dotted fields and bracketed array indexes. Both can be
// selected by name in a required-field rule.
function fieldPath(name: string): string[] {
  return Array.from(name.matchAll(/([^.[\]]+)|\[(\d+)\]/g), match => match[1] ?? String(Number(match[2])));
}

function readField(fields: Record<string, unknown>, path: string[]): unknown {
  let value: unknown = fields;
  for (const key of path) {
    if (!value || typeof value !== "object" || !Object.hasOwn(value, key)) return undefined;
    value = Reflect.get(value, key);
  }
  return path.length ? value : undefined;
}

async function metaRuleValue(connector: Connector, cell: Cell, ctx: EventContext, field: CellField, value: unknown) {
  const { name } = field;
  if (name !== "em" && name !== "ph" && name !== "fn" && name !== "ln" && name !== "external_id") return value;
  if (value === undefined || field.transforms?.includes("sha256")) return value;
  if (hasVaultReference(value)) {
    if ("vault" in field.source) return value;
    // T3 distinguishes a configured vault reference from literal visitor text.
    const [probe] = await buildCellRequests(connector, { ...cell, fields: [field] }, ctx);
    const body = JSON.parse(probe!.body!) as { data: [{ user_data: Record<string, unknown> }] };
    return body.data[0].user_data[name];
  }
  const normalized = name === "external_id" ? String(value ?? "").trim() : normalizeMetaValue(name, value);
  // T3 omits an empty normalization and hashes a populated one. Only its
  // presence matters to the gate.
  return normalized === "" ? undefined : normalized;
}

async function checkLoopsAddress(
  connector: Connector, cell: Cell, ctx: EventContext, email: unknown,
): Promise<boolean> {
  if (typeof email !== "string") return false;
  const endings = loopsTestEndings(connector.web?.test_address_pattern);
  const matches = (address: string) => matchesLoopsTestEnding(address, endings);
  if (!hasVaultReference(email)) return matches(email);

  // Retries use the same placeholder request. Its gated mailbox must stay
  // fixed across attempts. T3 escapes literal vault syntax from picked text.
  const fields = cell.fields.filter(f =>
    (f.group === undefined || f.group === "event" || f.group === "contact") && fieldPath(f.name)[0] === "email");
  try {
    const [probe] = await buildCellRequests(
      { ...connector, kind: "web", web: { ...PRESETS.loops.defaults, headers: [] } },
      { ...cell, fields }, ctx,
      { ...PRESETS.loops, envelope: (_, groups) => ({ email: groups.contact.email ?? groups.event.email }) },
    );
    if (!probe?.body || hasVaultReference(probe.body)) return false;
    const recipient: unknown = JSON.parse(probe.body).email;
    return typeof recipient === "string" && matches(recipient);
  } catch {
    return false;
  }
}

async function passesRules(connector: Connector, cell: Cell, ctx: EventContext): Promise<boolean> {
  const { rules } = cell;
  const { props, test } = ctx.envelope;
  if (rules.first_purchase_only && props.first_purchase !== "first") return false;
  if (rules.plans_only && props.kind !== "plan") return false;
  if (rules.new_accounts_only && ctx.values["ready:already_customer"] === true) return false;

  const checkAddress = connector.preset === "loops" && (test || connector.web?.test_addresses_only);
  const required = new Map((rules.require ?? []).map(name => [name, fieldPath(name)]));
  if (checkAddress) required.set("email", ["email"]);
  if (!required.size) return true;
  const roots = new Set(Array.from(required.values(), path => path[0]));
  const groups: Partial<Record<NonNullable<CellField["group"]>, Record<string, unknown>>> = {};
  try {
    // Only resolve fields that can write a gated path. Replay them in builder
    // order so a later mapping can replace an earlier value or its parent.
    for (const field of cell.fields) {
      if (!roots.has(fieldPath(field.name)[0])) continue;
      const group = connector.preset || connector.kind === "facebook" ? field.group ?? "event" : "event";
      let value = await applyTransforms(resolveSource(field.source, ctx), field.transforms);
      if (connector.kind === "facebook" && group === "user_data") value = await metaRuleValue(connector, cell, ctx, field, value);
      setPath(groups[group] ??= {}, field.name, value);
    }
  } catch {
    return false;
  }
  const email = groups.contact?.email ?? groups.event?.email;
  for (const [name, path] of required) {
    if (name === "email" && connector.preset === "loops") {
      if (!populated(email)) return false;
    } else if (!Object.values(groups).some(fields => populated(readField(fields, path)))) {
      return false;
    }
  }
  return checkAddress ? checkLoopsAddress(connector, cell, ctx, email) : true;
}

function alertFailure(env: Env, connector: Connector, envelope: DynEventEnvelope, status: number | undefined, error: string) {
  return postDynAlert(env, permanentFailureMessage, {
    quote: envelope.quote_id, connector: connector.name, moment: envelope.moment,
    event_id: envelope.event_id, status: status ?? null, error, test: envelope.test,
  });
}

// The browser pack notes only Facebook (browser on), Google Ads, AppLovin and pixel cells.
function browserNoted(connector: Connector): boolean {
  return connector.kind === "google_ads" || connector.kind === "applovin" || connector.kind === "pixel"
    || (connector.kind === "facebook" && connector.facebook?.browser === true);
}

async function deliverRequest(
  env: Env, quoteId: number, connector: Connector, envelope: DynEventEnvelope, request: BuiltRequest, event: string,
) {
  const result = await sendBuilt(env, request, { connectorId: connector.id });
  if (!result.ok) {
    const error = result.error ?? "Partner request failed";
    if (result.permanent) {
      // An HTTP response can echo picked values. Only send local diagnostics to Slack.
      await alertFailure(env, connector, envelope, result.status,
        result.status === undefined ? error : "Partner rejected the request with HTTP " + result.status);
    } else {
      await recordFailure(env.DB, {
        quoteId, connectorId: connector.id, connectorName: connector.name, moment: envelope.moment,
        eventId: envelope.event_id, reqKey: request.key, request, status: result.status, error, test: envelope.test,
      }, Date.now());
    }
  }
  // F7: one log row per request, after delivery's own writes; logSend never throws.
  await logSend(env.DB, {
    quoteId, connectorId: connector.id, moment: envelope.moment, event, test: envelope.test, attempt: 1,
    ...outcomeOf(result, request),
  });
}

// A failed outbox write must not shorten the lifetime of its sibling sends.
async function finishAll(work: Promise<void>[]): Promise<void> {
  const results = await Promise.allSettled(work);
  if (results.some(result => result.status === "rejected")) throw new Error("Partner delivery did not finish");
}

async function deliverCell(env: Env, quoteId: number, connector: Connector, cell: Cell, ctx: EventContext): Promise<void> {
  const preset = connector.preset && PRESETS[connector.preset];
  let requests: BuiltRequest[];
  try {
    requests = await buildCellRequests(connector, cell, ctx, preset);
  } catch {
    await alertFailure(env, connector, ctx.envelope, undefined, "Could not build the partner request");
    await logSend(env.DB, {
      quoteId, connectorId: connector.id, moment: ctx.envelope.moment, event: cell.event, test: ctx.envelope.test,
      outcome: "not_sent", reason: LOCAL_REASONS.build,
    });
    return;
  }
  await finishAll(requests.map(request => deliverRequest(env, quoteId, connector, ctx.envelope, request, cell.event)));
}

async function verifyPurchase(env: Env, quoteId: number, body: Pick<EventBody, "envelope" | "values" | "formatContexts">, test: boolean): Promise<PayAttempt | "untracked" | "retry"> {
  const { props } = body.envelope;
  const { transaction_id: id } = props;
  const provider = "stripe";
  const external = props.provider === "paypro" || (props.kind ?? props.purchase_kind) === "addon";
  if (typeof id !== "string" || !id.trim()) return external || props.provider === provider ? "retry" : "untracked";
  const attempt = await stripePurchaseAttempt(env.DB, quoteId, id);
  if (!attempt && id.startsWith("sub_")) return "retry";
  if (!attempt && !external && props.provider !== provider) return "untracked";
  if (id.length > 80) return "retry";
  if (!attempt) return "retry";
  const { kind } = attempt;
  if ((kind !== "plan" && kind !== "addon") || (attempt.test && !test)) return "retry";
  if (attempt.status !== "succeeded" && attempt.status !== "requires_payment") return "retry";

  const offer = kind === "plan" || attempt.status === "requires_payment"
    ? await dynProductOfferReader()?.read(env.DB, env, attempt.offerId) : undefined;
  let amount: number, currency: string;
  if (attempt.status === "succeeded") {
    const { amountCents, currency: code } = attempt;
    if (amountCents === null || !Number.isSafeInteger(amountCents) || amountCents < 0 || !code || !/^[a-z]{3}$/iu.test(code)) return "retry";
    ({ amount, currency } = stripeReceiptAmounts(amountCents, code));
  } else {
    // Recover a missing receipt without repeating finalization or the charge.
    if (offer?.provider !== provider || offer.id !== attempt.offerId || offer.mode !== attempt.mode) return "retry";
    if (kind === "plan") {
      const owner = offer.payment_settings?.identity === "app_account" ? attempt.buyerKey : undefined;
      const { sub } = await readActiveSubscription(env, attempt, offer, owner);
      if (sub.pending_setup_intent !== null) return "retry";
      ({ amount, currency } = paidInvoice(sub));
    } else {
      const receipt = await verifyChallenge(env, offer, attempt);
      if (!("transactionId" in receipt) || receipt.transactionId !== id) return "retry";
      ({ amount, currency } = receipt);
    }
  }

  body.envelope.event_id = id;
  const facts = { transaction_id: id, currency, provider, kind, purchase_kind: kind };
  Object.assign(props, facts, { amount });
  for (const [name, value] of Object.entries(facts)) body.values["ready:m_" + name] = value;
  body.values["ready:payment_provider"] = provider;
  function chargePick(ref: string) {
    body.values[ref] = amount;
    const context = body.formatContexts?.[ref];
    if (context) context.currency = currency;
  }
  chargePick("ready:m_amount");
  if (kind === "plan") {
    body.values["ready:transaction_id"] = id;
    chargePick("ready:charged_amount");
    body.values["ready:charged_currency"] = currency;
    if (!offer?.payment_settings?.predicted_value_var) {
      props.predicted_value = amount;
      chargePick("ready:m_predicted_value");
      chargePick("ready:predicted_value");
    }
  } else {
    chargePick("ready:addon_amount");
  }
  delete body.values[ECOMMERCE_REF];
  return attempt;
}

type Loaded = NonNullable<Awaited<ReturnType<typeof loadConnectorsArea>>>;
type Queued = { cell: Cell; connector: Connector };

async function selectCells(area: Loaded["area"], allowed: ReadonlySet<string>, fired: ReadonlySet<string>, ctx: EventContext) {
  const connectors = new Map(area.connectors.map(connector => [connector.id, connector]));
  const queued: Queued[] = [];
  for (const row of area.plan) {
    if (row.moment !== ctx.envelope.moment) continue;
    for (const cell of row.cells) {
      const connector = connectors.get(cell.connector_id);
      if (!connector || !allowed.has(cell.key)) continue;
      const target = serverConnector(connector, cell, fired, ctx.envelope.test);
      if (target && await passesRules(target, cell, ctx)) queued.push({ connector: target, cell });
    }
  }
  return queued;
}

function deliverCells(
  env: Env, { quoteId, personal, personalParameters }: Loaded, queued: Queued[], ctx: EventContext, over?: (cellKey: string) => Promise<void>,
): Promise<void>[] {
  return queued.map(async ({ connector, cell }) => {
    await deliverCell(env, quoteId, connector, withoutPersonal(connector, cell, personal, ctx), withoutPersonalAddresses(connector, ctx, personalParameters));
    await over?.(cell.key);
  });
}

/** A plan's cells are taken one by one, by the page's event or the minute job, and the attempt remembers them.
 *  An add-on, and a plan finished before attempts did so, is taken as a whole. */
async function takePurchase(db: D1Database, quoteId: number, attempt: PayAttempt, queued: Queued[], now: number) {
  const { attemptId } = attempt;
  if (attempt.kind === "plan" && (attempt.status === "requires_payment" || purchaseReport(attempt))) {
    const keys = await claimCells(db, attemptId, queued.map(({ cell }) => cell.key), now);
    return { taken: queued.filter(({ cell }) => keys.has(cell.key)), over: (cellKey: string) => confirmCell(db, attemptId, cellKey) };
  }
  return { taken: queued.length && await markSeen(db, "purchase:" + attempt.providerRef, quoteId, now) ? queued : [] };
}

// Facebook refuses an event that says nothing about the customer, and a browser's name alone says nothing.
async function facebookCanMatch({ connector, cell }: Queued, ctx: EventContext): Promise<boolean> {
  if (connector.kind !== "facebook") return true;
  try {
    const [request] = await buildCellRequests(connector, cell, ctx);
    const { data } = JSON.parse(request!.body!) as { data: [{ user_data?: Record<string, unknown> }] };
    return Object.keys(data[0].user_data ?? {}).some(name => name !== "client_user_agent");
  } catch {
    return true; // deliverCell says what is wrong with it.
  }
}

/** Reports a purchase the server finished without its browser. Only what the attempt holds is told: the receipt and what
 *  the browser sent by itself at Pay, no answer or browser pixel. A cell that depends on one of them is left out (l11/client/core.ts allowed). */
export async function deliverStoredPurchase(env: Env, attempt: PayAttempt): Promise<void> {
  const quote = await env.DB.prepare("SELECT public_id FROM leadgen_quotes WHERE id = ?").bind(attempt.quoteId).first<{ public_id: string }>();
  const loaded = quote && await loadConnectorsArea(env.DB, quote.public_id);
  if (!loaded) {
    // Settings that can't be read are tried again. A funnel without connections has nobody to tell.
    if (quote && await env.DB.prepare("SELECT 1 FROM leadgen_dyn_quote_settings WHERE quote_id = ? AND area = 'connectors'")
      .bind(attempt.quoteId).first()) throw new Error("CONNECTIONS_NOT_READABLE");
    return settleReport(env.DB, attempt.attemptId, []);
  }
  const paidAt = purchaseReport(attempt)?.paidAt ?? Math.floor(Date.now() / 1000);
  const receipt = JSON.parse(attempt.resultJson!) as { page?: BuyerPage; transactionId: string; firstAcquisition: string; cardFunding: string | null; planId: string; planType: string };
  const props: Record<string, unknown> = {
    transaction_id: receipt.transactionId, provider: "stripe", kind: "plan", plan_id: receipt.planId, plan_type: receipt.planType,
    content_name: "plan_" + receipt.planType, first_purchase: receipt.firstAcquisition,
    ...(receipt.cardFunding && { card_funding: receipt.cardFunding }),
  };
  const values = Object.fromEntries(Object.entries(props).map(([name, value]) => ["ready:m_" + name, value]));
  const test = attempt.test === 1 || loaded.testAll;
  const body: Pick<EventBody, "envelope" | "values" | "formatContexts"> = {
    envelope: { moment: "purchase", event_id: receipt.transactionId, quote_id: quote.public_id, ts: paidAt * 1000, props }, values,
  };
  if (typeof await verifyPurchase(env, attempt.quoteId, body, test) === "string") throw new Error("PURCHASE_NOT_VERIFIED");
  values["ready:test_visit"] = test;
  const ecommerce = ecommerceOf(props);
  if (ecommerce) values[ECOMMERCE_REF] = ecommerce;
  const { fbp, fbc, ...page } = receipt.page ?? {};
  if (fbp) values["ready:fbp"] = fbp;
  if (fbc) values["ready:fbc"] = fbc;
  if (fbp || fbc) props.attribution = { fbp, fbc };
  const ctx: EventContext = { envelope: { ...body.envelope, test }, values, page };
  const cells = loaded.area.plan.flatMap(row => row.moment === "purchase" ? row.cells : []).filter(({ rules }) =>
    !rules.screens?.length && !rules.parts?.length && !rules.browser_only && !rules.new_accounts_only && !skipsReturningPurchase(rules, "purchase", props.first_purchase));
  const selected = await selectCells(loaded.area, new Set(cells.map(cell => cell.key)), new Set(), ctx);
  const matched = await Promise.all(selected.map(item => facebookCanMatch(item, ctx)));
  // What is left out isn't marked as sent: the buyer's own browser can still report it.
  const queued = selected.filter((_, i) => matched[i]);
  const { taken, over } = await takePurchase(env.DB, attempt.quoteId, attempt, queued, Date.now());
  await finishAll(deliverCells(env, loaded, taken, ctx, over));
  await settleReport(env.DB, attempt.attemptId, queued.map(({ cell }) => cell.key));
}

export async function eventsHandler(c: Context<{ Bindings: Env }>): Promise<Response> {
  const body = await readEvent(c.req.raw);
  if (body === 413) return c.json({ error: "Event body too large" }, 413);
  if (body === 400) return c.json({ error: "Invalid event" }, 400);
  const loaded = await loadConnectorsArea(c.env.DB, body.envelope.quote_id);
  if (!loaded) return c.json({ accepted: 0 }, 202);

  const { quoteId, area } = loaded;
  const now = Date.now();
  const token = c.req.header("x-lg-test") ?? body.test_token;
  const secret = token && await testVisitSecret(c.env);
  const claims = secret && token ? await verifyTestToken(secret, token, Math.floor(now / 1000)) : null;
  const test = (claims?.q === quoteId && claims.test === true) || loaded.testAll;
  const purchase = body.envelope.moment === "purchase"
    ? await verifyPurchase(c.env, quoteId, body, test).catch(() => "retry" as const) : "untracked";
  if (purchase === "retry") return c.json({ accepted: 0 }, 409);
  if (purchase === "untracked" && !await markSeen(c.env.DB, body.envelope.event_id, quoteId, now)) return c.json({ duplicate: true }, 202);
  await dropPrivateValues(body, area.secret_answers ?? [], c.env.DB, quoteId);
  body.values["ready:test_visit"] = test;
  if (body.values[ECOMMERCE_REF] === undefined) {
    const ecommerce = ecommerceOf(body.envelope.props);
    if (ecommerce) body.values[ECOMMERCE_REF] = ecommerce;
  }
  const ctx: EventContext = {
    envelope: { ...body.envelope, test }, values: body.values, formatContexts: body.formatContexts,
    page: { url: body.page.url, referrer: body.page.referrer, clientIp: c.req.header("cf-connecting-ip"), userAgent: c.req.header("user-agent") },
  };
  const connectors = new Map(area.connectors.map(connector => [connector.id, connector]));
  const queued = await selectCells(area, new Set(body.cells), new Set(body.fb_fired), ctx);
  // A note-only or filtered replay must leave the transaction available for delivery.
  if (typeof purchase === "object" && body.notes?.length && !await markSeen(c.env.DB, "notes:" + body.envelope.event_id, quoteId, now)) {
    if (!queued.length) return c.json({ duplicate: true }, 202);
    body.notes = [];
  }
  const { taken, over } = typeof purchase === "object" ? await takePurchase(c.env.DB, quoteId, purchase, queued, now) : { taken: queued };
  const duplicate = queued.length > 0 && !taken.length;
  const work = deliverCells(c.env, loaded, taken, ctx, over);
  // D11: one log row per note whose cell key is a browser cell of that moment in the stored area; others are ignored.
  for (const note of body.notes ?? []) {
    const cell = area.plan.flatMap(row => row.moment === note.m ? row.cells : []).find(item => item.key === note.k);
    const connector = cell && connectors.get(cell.connector_id);
    if (!cell || !connector || !browserNoted(connector)) continue;
    work.push(logSend(c.env.DB, {
      quoteId, connectorId: connector.id, moment: note.m, event: cell.event, test,
      outcome: note.a ? "browser_sent" : "browser_failed", reason: note.a ? LOCAL_REASONS.browserOk : LOCAL_REASONS.browserFail,
    }));
  }
  if (work.length) c.executionCtx.waitUntil(finishAll(work));
  return duplicate ? c.json({ duplicate: true }, 202) : c.json({ accepted: taken.length }, 202);
}
