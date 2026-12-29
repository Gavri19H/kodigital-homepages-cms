import { parseSnapshot } from "../../../runtime/state";
import type { LgDynHooks, LgDynRuntime } from "../../client/hooks";
import { POPUP_ENDED_EVENT } from "../../l7/popups-model";
import { captureStripeReturn, handAwayReturn, takeAwayReturn, keepAwayReturn, readAwayReturn } from "../../l10/client/away";
import { DYN_ADS_GLOBAL, DYN_READY_GLOBAL, EVENT_DYN_VARS, GLOBAL_TEST_TOKEN } from "../../shared/actions";
import type { AdIds } from "../../shared/attribution";
import { base64UrlDecode, type TestTokenClaims } from "../../shared/test-visit";
import { AB_REPORT_NAME, abReportName, type AbNameFlow } from "./ab-name";
import { captureAttribution, type AttributionFlow } from "./attribution";
import { createBack, OPENED_WITH_BACK, SCREEN_REPORT_NAME, screenPlan, type ScreenFlow } from "./back";
import { fillFromLink, linkValues, type PrefillFlow } from "./prefill";
import { mirror, restoreBeforeBoot, type ProgressConfig, type ProgressFlow } from "./progress";
import { readJson, safeStorage, writeItem } from "./store";

declare const window: Window & {
  __LG_DYN__: LgDynRuntime;
  [DYN_READY_GLOBAL]?: Record<string, unknown>;
  [DYN_ADS_GLOBAL]?: AdIds;
  [GLOBAL_TEST_TOKEN]?: string;
  __LG_ASSIGNMENT__?: { funnel_variant_id?: string; variant_label?: string };
};

function visitorUuid(): string {
  if (typeof window.crypto.randomUUID === "function") return window.crypto.randomUUID();
  // HTTP pages can use getRandomValues even where randomUUID requires HTTPS.
  const bytes = window.crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join("-");
}

// Server readers verify the signature. The pack reads the options for this browser's visit.
function linkClaims(token: string | null): Partial<TestTokenClaims> | undefined {
  if (!token) return;
  const [payload, signature, extra] = token.split(".");
  if (!payload || !signature || extra !== undefined) return;
  try {
    return JSON.parse(new TextDecoder().decode(base64UrlDecode(payload)));
  } catch {
    return;
  }
}

function removeMatching(storage: Storage | undefined, matches: (key: string, store: Storage) => boolean): void {
  if (!storage) return;
  try {
    const keys: string[] = [];
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (key !== null && matches(key, storage)) keys.push(key);
    }
    for (const key of keys) storage.removeItem(key);
  } catch {
    // A denied storage area must not prevent the funnel from starting.
  }
}

function clearSavedVisit(config: ProgressConfig, quoteNumber: number, local?: Storage, session?: Storage): void {
  const quote = config.quote_id;
  const progressKey = "lgd:p:" + quote;
  // A runtime snapshot identifies its variant. The quote's mirror can identify a previous A/B version too.
  const remembered = readJson<{ v?: { tuple?: { funnel_variant_id?: string } } }>(local, progressKey);
  const variants = new Set([config.funnel_variant_id, remembered?.v?.tuple?.funnel_variant_id]);
  const timerPrefix = "lgd:t:" + quote + ":";
  removeMatching(local, key => key === progressKey || key === progressKey + ":purchase" ||
    key === "lg-dyn-l7:" + quote || key === "lg_dyn_l9_paid:" + quote || key.startsWith(timerPrefix));
  removeMatching(session, (key, store) => {
    if (key.startsWith("lg:")) {
      const snapshot = parseSnapshot(store.getItem(key));
      return snapshot !== null && variants.has(snapshot.tuple.funnel_variant_id);
    }
    if (key === "lg_dyn_l9_pending") {
      try {
        return JSON.parse(store.getItem(key) ?? "null")?.quote === quote;
      } catch {
        return false;
      }
    }
    // A previously forced offer for this quote must not override the new link's choice.
    if (key === "lg_dyn_offer") return linkClaims(store.getItem(key))?.q === quoteNumber;
    return key === "lgd:test" || (key.startsWith("lg_dyn_l9_") && key.split(":")[1] === quote);
  });
}

function load(): void {
  const element = document.getElementById("lg-config");
  if (!element) return;
  let config: ProgressConfig & { variant_label?: string } & {
    dyn?: { quote?: { flow?: AttributionFlow & ProgressFlow & ScreenFlow & AbNameFlow & PrefillFlow } };
  };
  try {
    config = JSON.parse(element.textContent ?? "");
  } catch {
    return;
  }
  if (!config || typeof config !== "object" || Array.isArray(config)) return;
  // Back from the bank on a version without a Checkout: clean the address before the first event and let l10 finish the purchase.
  if (!document.querySelector('script[src*="/dyn/l10."]')) {
    const away = readAwayReturn(config.quote_id, captureStripeReturn());
    if (away) {
      keepAwayReturn(config.quote_id, away);
      handAwayReturn(away);
      window.__LG_DYN__.loadPack("/lg/dyn/pay/return.js").catch(() => { takeAwayReturn(); });
    }
  }
  const flow = config.dyn?.quote?.flow ?? { v: 1 };
  const local = safeStorage("localStorage");
  const session = safeStorage("sessionStorage");
  const progress = { config, flow, local, session };
  const now = Date.now();
  const search = window.location.search;
  const params = new URLSearchParams(search);
  const token = params.get("lg_test");
  const claims = linkClaims(token);
  let attributionSearch = search;
  let unmarkedOffer: string | null = null;
  if (claims?.fresh === true) {
    if (claims.test === false) {
      // An unmarked link uses lg_test only for its one-time reset.
      params.delete("lg_test");
      attributionSearch = params.toString();
    }
    if (typeof claims.q === "number" && typeof claims.exp === "number" && claims.exp > now / 1000) {
      clearSavedVisit(config, claims.q, local, session);
      if (claims.test === false && claims.force_offer) unmarkedOffer = token;
    }
  }
  let consumedScreen: string | undefined;
  if (flow.remember || flow.links?.length) {
    // Deferred packs run at interactive, before the engine's DOMContentLoaded scan.
    if (document.querySelector('[data-lg-ready="1"]')) console.warn("l12 pack loaded after boot");
    else consumedScreen = restoreBeforeBoot({ ...progress, search, now, consumeOnResume: true });
  }

  let cookie = "";
  if (flow.ads) {
    try {
      cookie = document.cookie;
    } catch {
      // Cookie access can be denied independently of web storage.
    }
  }
  const ready = captureAttribution({
    flow, search: attributionSearch, host: window.location.origin, referrer: document.referrer, cookie,
    setCookie: value => { document.cookie = value; },
    local, session, now, uuid: visitorUuid,
  });
  const ids = Object.keys(ready).filter(id => {
    if (id === "ready:visitor_id" || id === "ready:test_token" || id === "ready:test_visit") return true;
    return id.startsWith("ready:link_") ? flow.codes : flow.ads;
  });
  const store: Record<string, unknown> = window[DYN_READY_GLOBAL] ??= {};
  for (const id of ids) store[id] = ready[id];
  const abName = abReportName(flow, config, window.__LG_ASSIGNMENT__);
  if (abName !== undefined) {
    store[AB_REPORT_NAME] = abName;
    ids.push(AB_REPORT_NAME);
  }
  if (ready["ready:ad_ids"]) window[DYN_ADS_GLOBAL] = ready["ready:ad_ids"];
  if (ready["ready:test_token"]) window[GLOBAL_TEST_TOKEN] = ready["ready:test_token"];
  window.dispatchEvent(new CustomEvent(EVENT_DYN_VARS, { detail: { ids } }));

  const url = new URL(window.location.href);
  const removeScreen = consumedScreen !== undefined && url.searchParams.get("lg_screen") === consumedScreen;
  if (removeScreen || url.searchParams.has("lg_test")) {
    if (removeScreen) url.searchParams.delete("lg_screen");
    url.searchParams.delete("lg_test");
    if (unmarkedOffer) url.searchParams.set("lg_offer", unmarkedOffer);
    try {
      window.history.replaceState(window.history.state, "", url.href);
    } catch {
      // Checkout also reads this tab key when the address cannot be updated (l9/client/offer.ts).
      if (unmarkedOffer) writeItem(session, "lg_dyn_offer", unmarkedOffer);
    }
  }
  const hooks: Partial<LgDynHooks> = {};
  if (flow.remember) {
    const save = () => mirror({ ...progress, now: Date.now() });
    const afterPersist = (): void => { setTimeout(save, 0); };
    hooks.answer = afterPersist;
    hooks.screenEnter = afterPersist;
    window.addEventListener("pagehide", save);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") save();
    });
  }
  // Only a quote whose rules use "Opened with Back" lets this pack answer every Back.
  const byBack = element.textContent!.includes(OPENED_WITH_BACK);
  if (flow.screens?.length || byBack) screenHooks(hooks, flow, store, byBack);
  const values = linkValues(flow.prefill ?? [], search);
  if (values.size) {
    const boot = hooks.boot;
    hooks.boot = engine => {
      boot?.(engine);
      // The engine binds its input listeners right after the packs boot.
      setTimeout(() => fillFromLink(engine, values), 0);
    };
  }
  window.__LG_DYN__.register("l12", hooks);
  // The page keeps working without it (Back moves as usual, no address name).
  // A failed load is reported like a failed hook (client/registry.ts): a warning naming the pack.
  if (flow.nav_pack) window.__LG_DYN__.loadPack(flow.nav_pack).catch(error => console.warn("l12-nav", error));
  if ("progress_pack" in flow && typeof flow.progress_pack === "string" && !document.querySelector(`script[src="${flow.progress_pack}"]`)) window.__LG_DYN__.loadPack(flow.progress_pack).catch(error => console.warn("l6-progress", error));
  if ("stick_pack" in flow && typeof flow.stick_pack === "string" && !document.querySelector(`script[src="${flow.stick_pack}"]`)) {
    window.__LG_DYN__.loadPack(flow.stick_pack).catch(error => console.warn("l3-stick", error));
  }
}

function screenHooks(hooks: Partial<LgDynHooks>, flow: ScreenFlow, store: Record<string, unknown>, byBack: boolean): void {
  let closedByBack = false;
  // A pop-up answers Back by closing; it can finish closing before this pack runs.
  function popupEnded(event: Event) {
    if ((event as CustomEvent<{ reason?: string }>).detail?.reason !== "back") return;
    closedByBack = true;
    setTimeout(() => { closedByBack = false; }, 0);
  }
  window.addEventListener("popup_closed", popupEnded);
  window.addEventListener(POPUP_ENDED_EVENT, popupEnded);
  hooks.boot = engine => {
    const plan = screenPlan(engine.config.sections, flow);
    if (plan.names.size) {
      Object.defineProperty(store, SCREEN_REPORT_NAME, {
        configurable: true, enumerable: true, get() {
          // A deferred answer carries the page it left. Walk analytics.ts:1596
          // attributes quiz_answer to the question's step.
          const source = typeof store["ready:m_question_key"] === "string" && store["ready:m_screen_id"];
          return typeof source === "string" ? flow.screens?.find(s => s.section === source)?.report_name : plan.names.get(engine.current());
        },
      });
    }
    const backs = createBack({
      engine, back: plan.back,
      busy: () => closedByBack || document.querySelector("[data-lg-dyn-popup-open],.lg-dyn-popup-closing") !== null,
      purchased: () => window.__LG_DYN__.c("ruleValue", "dyn:l9:has_purchased") === "yes",
      defer: task => { queueMicrotask(task); },
      byBack,
    });
    hooks.back = backs.back;
    if (byBack) {
      hooks.ruleValue = id => id === OPENED_WITH_BACK ? (backs.opened() ? "yes" : "no") : undefined;
      hooks.beforeNext = backs.next;
      hooks.screenLeave = backs.leave;
    }
  };
}

load();
