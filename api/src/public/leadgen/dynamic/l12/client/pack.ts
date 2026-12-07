import type { LgDynHooks, LgDynRuntime } from "../../client/hooks";
import { DYN_ADS_GLOBAL, DYN_READY_GLOBAL, EVENT_DYN_VARS, GLOBAL_TEST_TOKEN } from "../../shared/actions";
import type { AdIds } from "../../shared/attribution";
import { captureAttribution, type AttributionFlow } from "./attribution";
import { mirror, restoreBeforeBoot, type ProgressConfig, type ProgressFlow } from "./progress";
import { safeStorage } from "./store";

declare const window: Window & {
  __LG_DYN__: LgDynRuntime;
  [DYN_READY_GLOBAL]?: Record<string, unknown>;
  [DYN_ADS_GLOBAL]?: AdIds;
  [GLOBAL_TEST_TOKEN]?: string;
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

function load(): void {
  const element = document.getElementById("lg-config");
  if (!element) return;
  let config: ProgressConfig & { dyn?: { quote?: { flow?: AttributionFlow & ProgressFlow } } };
  try {
    config = JSON.parse(element.textContent ?? "");
  } catch {
    return;
  }
  if (!config || typeof config !== "object" || Array.isArray(config)) return;
  const flow = config.dyn?.quote?.flow ?? { v: 1 };
  const local = safeStorage("localStorage");
  const session = safeStorage("sessionStorage");
  const progress = { config, flow, local, session };
  const now = Date.now();
  const search = window.location.search;
  let consumedScreen: string | undefined;
  if (flow.remember || flow.links?.length) {
    // Deferred packs run at interactive, before the engine's DOMContentLoaded scan.
    if (document.querySelector('[data-lg-ready="1"]')) console.warn("l12 pack loaded after boot");
    else consumedScreen = restoreBeforeBoot({ ...progress, search, now });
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
    flow, search, host: window.location.origin, referrer: document.referrer, cookie,
    setCookie: value => { document.cookie = value; },
    local, session, now, uuid: visitorUuid,
  });
  const ids = Object.keys(ready).filter(id => {
    if (id === "ready:visitor_id" || id === "ready:test_token" || id === "ready:test_visit") return true;
    return id.startsWith("ready:link_") ? flow.codes : flow.ads;
  });
  const store: Record<string, unknown> = window[DYN_READY_GLOBAL] ??= {};
  for (const id of ids) store[id] = ready[id];
  if (ready["ready:ad_ids"]) window[DYN_ADS_GLOBAL] = ready["ready:ad_ids"];
  if (ready["ready:test_token"]) window[GLOBAL_TEST_TOKEN] = ready["ready:test_token"];
  window.dispatchEvent(new CustomEvent(EVENT_DYN_VARS, { detail: { ids } }));

  const url = new URL(window.location.href);
  const removeScreen = consumedScreen !== undefined && url.searchParams.get("lg_screen") === consumedScreen;
  if (removeScreen || url.searchParams.has("lg_test")) {
    if (removeScreen) url.searchParams.delete("lg_screen");
    url.searchParams.delete("lg_test");
    try {
      window.history.replaceState(window.history.state, "", url.href);
    } catch {
      // A restricted history API does not prevent lane registration.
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
  window.__LG_DYN__.register("l12", hooks);
}

load();
