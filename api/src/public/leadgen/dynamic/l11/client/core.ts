import type { LgDynEngineApi, LgDynRuntime } from "../../client/hooks";
import { DYN_ADS_GLOBAL, DYN_READY_GLOBAL, GLOBAL_ACCOUNT, GLOBAL_TEST_TOKEN } from "../../shared/actions";
import type { AdIds } from "../../shared/attribution";
import { DYN_MOMENTS, newEventId, type DynEventEnvelope, type DynMoment } from "../../shared/moments";
import { SKIP_RETURNING_PURCHASE, skipsReturningPurchase } from "../shared/model";
import type { PickFormatContext } from "../shared/picks";
import type { ProjectedCell, PublicConnectorsPlan } from "../shared/project";
import { createEmitters } from "./emitters";
import type { PartWatcher } from "./parts";
import type { serverFormatContext } from "./picks";

type Props = Record<string, unknown>;
interface Account {
  accessToken?: string;
  userId?: string;
  email?: string;
  isReturning?: boolean;
}
type Host = Window & {
  [DYN_READY_GLOBAL]?: Props;
  [DYN_ADS_GLOBAL]?: AdIds;
  [GLOBAL_ACCOUNT]?: Account;
  [GLOBAL_TEST_TOKEN]?: string;
};

interface RunnerContext {
  plan: PublicConnectorsPlan;
  values: LgDynRuntime["vars"];
  props: Props;
}
export interface Runners {
  account(cell: ProjectedCell, ctx: RunnerContext & {
    quotePublicId: string; emit: LgDynRuntime["emit"]; answers: LgDynEngineApi["answers"];
    // The emitted object itself (props is its copy): tells one press from another.
    input?: Props;
  }): Promise<true | void> | void;
  pixel(cell: ProjectedCell, ctx: RunnerContext & { eventId: string; test: boolean; moment?: DynMoment }): string[];
  // Pixel pack (D11): settled browser notes {cell key, moment, script answered}, at most 50, oldest first.
  notes?: () => BrowserNote[];
  // Shipped by the account pack, which the connectors area always loads with this one:
  // the main pack has no bytes left within its budget.
  format?: typeof serverFormatContext;
  // Shipped by the pixel pack (parts.ts), for the same reason.
  parts?: PartWatcher;
  // Account pack: back to the email screen after a sign-up that truly failed.
  signup?: { boot(engine: LgDynEngineApi): void; beforeNext(index: number): void };
}

export const ACCOUNT_PACK = "l11-account";
export const PIXEL_PACK = "l11-pixels";

export interface BrowserNote { k: string; m: string; a: boolean }

interface Delivery {
  envelope: DynEventEnvelope;
  cells: string[];
  values: Props;
  formatContexts?: Record<string, PickFormatContext>;
  fb_fired: string[];
  page: { url: string; referrer: string };
  notes?: BrowserNote[];
}

const endpoint = "/lg/dyn/events";
const popupMoments: readonly DynMoment[] = ["popup_shown", "popup_answered", "popup_closed", "popup_converted"];
function stored(key: string): string | null {
  try { return window.sessionStorage.getItem(key); } catch { return null; }
}
function store(key: string, value: string | null) {
  try {
    if (value === null) window.sessionStorage.removeItem(key);
    else window.sessionStorage.setItem(key, value);
    return true;
  } catch { return false; }
}
function parseJson(raw: string | null): unknown {
  try { return raw === null ? null : JSON.parse(raw); } catch { return null; }
}

function deliveryQueue(quote: string, token: () => string | undefined) {
  const key = "lg-dyn-evq:" + quote;
  // Freeze the wire bytes, including this event's variable values, before
  // the first fetch. A later moment can change answers or attribution.
  const queue = new Set<string>();
  let snapshot: string | null | undefined;
  function current() {
    // A keepalive response or a restored page can outlive another page's
    // writes to this tab. Apply each addition/removal to the latest queue.
    const raw = stored(key);
    if (raw !== snapshot) {
      snapshot = raw;
      queue.clear();
      const saved = parseJson(raw);
      if (Array.isArray(saved)) {
        for (const item of saved.slice(-50)) {
          if (item?.envelope?.quote_id === quote) queue.add(JSON.stringify(item));
        }
      }
    }
    return queue;
  }
  const inFlight = new Set<string>();
  function persist() {
    const raw = queue.size ? "[" + [...queue].join(",") + "]" : null;
    if (store(key, raw)) snapshot = raw;
  }
  async function post(body: string) {
    if (inFlight.has(body)) return;
    inFlight.add(body);
    try {
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      const test = token();
      if (test) headers["x-lg-test"] = test;
      const res = await fetch(endpoint, { method: "POST", headers, body, keepalive: true });
      if (res.ok && current().delete(body)) persist();
    } catch { /* Retain the original body for the next moment or page. */ }
    finally { inFlight.delete(body); }
  }
  return {
    add(delivery: Delivery, send: boolean) {
      const body = JSON.stringify(delivery);
      current().add(body);
      if (queue.size > 50) queue.delete(queue.values().next().value!);
      persist();
      if (send) void post(body);
    },
    retry() { current().forEach(body => void post(body)); },
    beacon() {
      for (const body of current()) {
        try {
          const test = token();
          const json = test ? JSON.stringify({ ...JSON.parse(body), test_token: test }) : body;
          navigator.sendBeacon(endpoint, new Blob([json], { type: "application/json" }));
        } catch { /* A subsequent page can still retry a refused beacon. */ }
      }
      // sendBeacon acknowledges queuing, not receipt. A fetch acknowledgement
      // removes the body. Both transports carry the same server dedupe id.
    },
  };
}

function cookieId(): string | undefined {
  try {
    const value = document.cookie.match(/(?:^|;\s*)ko_sid=([^;]+)/)?.[1];
    if (value) return decodeURIComponent(value);
  } catch { /* Use the tab's session id when cookies are unavailable. */ }
}

// L12 owns the address bar. An unprocessed link may still appear in page
// metadata or a referrer. Keep its credential out of partners and the queue.
export function reportingUrl(url: string): string {
  return url.replace(/([?&]lg_test=)[^&#]*/g, "$1");
}

export function createCore(engine: LgDynEngineApi, plan: PublicConnectorsPlan, runtime: LgDynRuntime, runners: Runners) {
  const win = window as Host;
  const ready = win[DYN_READY_GLOBAL] ??= {};
  const quote = engine.config.quote_id;
  const savedAccount = parseJson(stored("lg-dyn-acct:" + quote)) as Account | null;
  if (savedAccount && typeof savedAccount === "object") {
    const { accessToken, userId, email, isReturning } = savedAccount;
    win[GLOBAL_ACCOUNT] = { accessToken, userId, email, isReturning };
    if (userId !== undefined) ready["ready:app_user_id"] = userId;
    if (email !== undefined) ready["ready:account_email"] = email;
    if (isReturning !== undefined) ready["ready:already_customer"] = isReturning;
  }
  const session = stored("lg-dyn-sid") || newEventId();
  store("lg-dyn-sid", session);
  const fallbackDevice = cookieId() ?? session;
  function deviceId(): string {
    const visitor = ready["ready:visitor_id"];
    const id = typeof visitor === "string" && visitor ? visitor : fallbackDevice;
    ready["ready:device_id"] = id;
    return id;
  }
  ready["ready:session_id"] = session;
  ready["ready:ga4_measurement_id"] = engine.config.ga4_measurement_id;
  deviceId();
  function token() {
    const value = win[GLOBAL_TEST_TOKEN] || win[DYN_READY_GLOBAL]?.["ready:test_token"];
    return typeof value === "string" && value ? value : undefined;
  }
  const queue = deliveryQueue(quote, token);
  const pageOnce = new Set<string>();
  let formFailureReported = false;
  const pending = new Set<() => void>();
  const reportAcquisition = plan.m.purchase?.some(cell => cell.r?.on_existing === SKIP_RETURNING_PURCHASE);
  // The engine has already advanced current() when it hides an old screen.
  // Carry the emitting section through the synchronous CustomEvent dispatch.
  let origin: { props: Props; index: number; partId?: string } | undefined;
  const emitters = createEmitters(engine, plan, (moment, props, index = engine.current(), partId) => {
    const previous = origin;
    origin = { props, index, partId };
    try { runtime.emit(moment, props); } finally { origin = previous; }
  }, runners);
  const privateRefs = new Set([...emitters.secretKeys].map(key => "answer:" + key));
  privateRefs.add("ready:test_token");

  let published: Props = {};
  function publish(props: Props) {
    for (const ref of Object.keys(ready)) if (ref.startsWith("ready:m_")) delete ready[ref];
    for (const [key, value] of Object.entries(props)) ready["ready:m_" + key] = value;
    published = props;
  }

  async function handle(moment: DynMoment, input: Props) {
    queue.retry();
    const source = origin?.props === input ? origin : undefined;
    const index = source?.index ?? engine.current();
    const screen = engine.config.sections[index]?.section_public_id;
    const props = { ...input };
    const transactionMoment = moment === "purchase" || moment === "addon_accepted";
    // L9 emits purchase_kind. Saved picks and the server's plan-only rule also read kind.
    if (transactionMoment && props.purchase_kind != null) props.kind = props.purchase_kind;
    if (moment === "purchase") props.google_conversion = "withheld_unknown";
    if (moment === "answer" && emitters.secretKeys.has(String(props.question_key))) {
      props.answer = "";
      props.answer_words = "";
    }
    publish(props);
    const cells = plan.m[moment] ?? [];
    if (moment === "payment_retried") formFailureReported = false;
    if (!cells.length) return;
    // Walk 6620ff0 controller.ts:314 and analytics.ts:1715–1716 report each loader callback.
    // B13 counts the callbacks before a shopper retry as one form load failure.
    if (moment === "payment_form_failed") {
      if (formFailureReported) return;
      formFailureReported = true;
    }
    const eventId = transactionMoment ? props.transaction_id : newEventId();
    if (typeof eventId !== "string" || !eventId) return;
    const page = { url: reportingUrl(window.location.href), referrer: reportingUrl(document.referrer) };
    const attribution = win[DYN_ADS_GLOBAL] ?? ready["ready:ad_ids"];
    const envelope: DynEventEnvelope = {
      event_id: eventId, moment, quote_id: quote, variant_id: engine.config.funnel_variant_id,
      visitor_id: deviceId(), ts: Date.now(), test: false, props,
    };
    const claimed = new Set<string>();
    function allowed(cell: ProjectedCell) {
      const rules = cell.r;
      if (!rules) return true;
      const cellScreen = moment === "button_tapped" && cell.op === "set_password" && typeof props.section === "string"
        ? props.section : screen;
      if (rules.screens?.length && (!cellScreen || !rules.screens.includes(cellScreen))) return false;
      if (rules.popups && popupMoments.includes(moment)
          && (typeof props.popup !== "string" || !rules.popups.includes(props.popup))) return false;
      const part = props.part_name ?? props.part ?? props.question_key;
      if (rules.parts?.length && !rules.parts.some(id => id === part || id === source?.partId)) return false;
      if (rules.first_purchase_only && props.first_purchase !== "first") return false;
      if (skipsReturningPurchase(rules, moment, props.first_purchase)) return false;
      if (rules.plans_only && props.kind !== "plan") return false;
      if (rules.new_accounts_only && ready["ready:already_customer"] === true) return false;
      const frequency = rules.how_often;
      if (frequency !== "page" && frequency !== "session") return true;
      // A combined Facebook cell has two projections with the same key.
      if (claimed.has(cell.k)) return true;
      const onceKey = "lg-dyn-once:" + cell.k;
      if (pageOnce.has(cell.k) || (frequency === "session" && stored(onceKey) !== null)) return false;
      claimed.add(cell.k);
      pageOnce.add(cell.k);
      if (frequency === "session") store(onceKey, "1");
      return true;
    }
    function values(ref: string) {
      if (privateRefs.has(ref)) return undefined;
      const latest = published;
      // An account call can yield while another moment is emitted. Scope
      // even calculations that read ready:m_* to their originating moment.
      if (latest !== props) publish(props);
      try {
        const value = runtime.vars(ref);
        // L1 supplies these picks. A referrer can still carry a test link.
        return typeof value === "string" && (ref === "ready:page_url" || ref === "ready:referrer")
          ? reportingUrl(value) : value;
      }
      catch { return undefined; }
      finally { if (latest !== props) publish(latest); }
    }
    const fired = new Set<string>();
    function deliver(send: boolean) {
      // Live analytics.ts:450–453,1186–1196. Keep a successful Google send, including one from another configured cell.
      if (moment === "purchase" && reportAcquisition && props.google_conversion === "withheld_unknown") {
        if (props.kind !== "plan") props.google_conversion = "not_eligible";
        else if (props.first_purchase === "returning") props.google_conversion = "withheld_returning";
        if (published === props) ready["ready:m_google_conversion"] = props.google_conversion;
      }
      const servers = cells.filter(cell => cell.c === "s" && allowed(cell));
      if (!servers.length) return;
      const picked: Props = Object.create(null);
      let formatContexts: Delivery["formatContexts"];
      for (const cell of servers) {
        for (const ref of cell.v ?? []) {
          if (!(ref in picked) && !privateRefs.has(ref)) picked[ref] = values(ref);
        }
        for (const ref of cell.formatRefs ?? []) {
          if (picked[ref] === undefined || formatContexts?.[ref] || !runners.format) continue;
          formatContexts ??= {};
          formatContexts[ref] = runners.format(picked[ref], values, emitters.pickedQuestion(ref));
        }
      }
      props.attribution = attribution;
      // D11: browser notes ride this POST; they never cause one. None on a test visit.
      const notes = token() || ready["ready:test_visit"] === true ? undefined : runners.notes?.();
      queue.add({ envelope, cells: servers.map(cell => cell.k), values: picked, formatContexts, fb_fired: [...fired], page,
        ...(notes?.length ? { notes } : {}) }, send);
    }
    let dispatched = false;
    const onHide = () => { if (!dispatched) deliver(false); };
    pending.add(onHide);
    const dispatchPartners = () => {
      if (!token() && ready["ready:test_visit"] !== true) {
        for (const cell of cells) {
          if (cell.c === "s" || cell.c === "app" || !allowed(cell)) continue;
          try {
            for (const id of runners.pixel(cell, { plan, eventId, values, props, test: false, moment })) fired.add(id);
          } catch { /* A blocked browser pixel cannot suppress the server post. */ }
          if (moment === "purchase" && cell.c === "gads" && published === props) {
            ready["ready:m_google_conversion"] = props.google_conversion;
          }
        }
      }
      dispatched = true;
      if (pending.has(onHide)) deliver(true);
    };
    let cap: Promise<void> | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      for (const cell of cells) {
        if (cell.c !== "app" || !allowed(cell)) continue;
        cap ??= new Promise<void>(resolve => { timer = setTimeout(resolve, 6000); });
        let registerTimer: ReturnType<typeof setTimeout> | undefined;
        try {
          const seconds = cell.wait_s;
          const deadline = cell.op === "register" && seconds !== undefined
            ? new Promise<void>(resolve => { registerTimer = setTimeout(resolve, seconds * 1000); })
            : cap;
          let action = runners.account(cell, {
            plan, values, props, quotePublicId: quote, emit: runtime.emit, answers: () => engine.answers(), input,
          });
          if (moment === "button_tapped" && cell.op === "set_password" && cell.r?.how_often === "page") {
            // Walk controller.ts:3245,3252–3258 unlocks the form after a rejected save.
            // Keep the claim through the actual request, even if the dispatch deadline expires.
            action = Promise.resolve(action).catch(() => undefined).then(saved => {
              if (!saved) pageOnce.delete(cell.k);
            });
          }
          const account = Promise.race([action, deadline]);
          // Walk 6620ff0 controller.ts:1495,1523–1526 and analytics.ts:1750–1771.
          // Start sign-up and dispatch the lead and identifies before opening the next screen.
          if (moment === "email_given" && !dispatched) dispatchPartners();
          await account;
        } catch { /* One failed account action does not block other cells. */ }
        finally { if (registerTimer !== undefined) clearTimeout(registerTimer); }
        if (!pending.has(onHide)) return;
      }
      if (!dispatched) dispatchPartners();
    } finally {
      clearTimeout(timer);
      pending.delete(onHide);
    }
  }

  for (const moment of DYN_MOMENTS) {
    window.addEventListener(moment, event => { void handle(moment, (event as CustomEvent<Props>).detail ?? {}); });
  }
  window.addEventListener("pagehide", () => {
    for (const save of pending) save();
    pending.clear();
    queue.beacon();
  });
  return {
    ...emitters,
    ruleValue: (id: string) => id === "dyn:l11:already_customer" ? ready["ready:already_customer"] === true : undefined,
  };
}
