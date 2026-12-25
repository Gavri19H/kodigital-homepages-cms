// The words of the visitor's link for a "Show when" rule, in a funnel that doesn't keep ad details (registry.ts
// packsFor). Same names and reading as the Flow pack; kept in this tab for the visit only, no cookie is written.
import type { LgDynRuntime } from "../../client/hooks";
import { captureAttribution } from "../../l12/client/attribution";
import { safeStorage } from "../../l12/client/store";
import { DYN_READY_GLOBAL, EVENT_DYN_VARS } from "../../shared/actions";
import { LINK_READY } from "../link-rule";

declare const window: Window & { __LG_DYN__: LgDynRuntime; [DYN_READY_GLOBAL]?: Record<string, unknown> };

const tab = safeStorage("sessionStorage");
const own = (key: string) => "lg_dyn_link:" + key;
const local = tab && {
  getItem: (key: string) => tab.getItem(own(key)),
  setItem: (key: string, value: string) => tab.setItem(own(key), value),
  removeItem: (key: string) => tab.removeItem(own(key)),
};
const params = new URLSearchParams(window.location.search);
params.delete("lg_test");
const values = captureAttribution({
  flow: { v: 1, ads: {} }, search: params.toString(), host: window.location.origin, referrer: document.referrer,
  cookie: "", setCookie() {}, local, now: Date.now(), uuid: () => "",
});
const ids = Object.keys(values).filter(id => LINK_READY.test(id));
const store = window[DYN_READY_GLOBAL] ??= {};
for (const id of ids) store[id] = values[id];
window.__LG_DYN__.register("l1-link", {});
window.dispatchEvent(new CustomEvent(EVENT_DYN_VARS, { detail: { ids } }));
