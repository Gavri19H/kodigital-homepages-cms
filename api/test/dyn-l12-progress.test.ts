import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mirror, restoreBeforeBoot, type ProgressFlow } from "../src/public/leadgen/dynamic/l12/client/progress";
import { writeEnv } from "../src/public/leadgen/dynamic/l12/client/store";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import {
  LgStateStore, scanForRestorableSnapshot, storageKeyForAttempt,
  type LgAnswerEntry, type LgPersistedSnapshot, type LgStorageAdapter,
} from "../src/public/leadgen/runtime/state";
import { miniDocument } from "./helpers/mini-dom";

const now = Date.UTC(2026, 11, 7, 12);
const day = 86_400_000;
const tuple = { funnel_variant_id: "lgn_a", section_order_hash: "intro-profile-paywall", content_version: 4 };
const remember = { v: 1, remember: { days: 7 } } as const;
const attemptKey = storageKeyForAttempt("attempt-a");
const restoreKey = storageKeyForAttempt("lgd_restore");

function field(name: string, dyn?: Record<string, unknown>) {
  return { type: "FreeTextQuestion", question_id: "q_" + name, internal_field: name, props: {}, dyn };
}

const config = {
  ...tuple, quote_id: "lgq_walk",
  sections: [
    { section_public_id: "lgs_intro", components: [field("goal"), field("passphrase", { hidden_typing: false })] },
    { section_public_id: "lgs_profile", components: [{
      type: "QuestionGrid", question_id: "q_grid", props: {},
      children: [field("credential", { secret: true }), field("pin", { hidden_typing: {} }), field("pace", { secret: false })],
    }] },
    { section_public_id: "lgs_paywall", components: [] },
  ],
};
const progressKey = "lgd:p:" + config.quote_id;
const paywallSearch = "?lg_screen=lgs_paywall";

function links(who: "returning" | "anyone", section = "lgs_paywall"): ProgressFlow {
  return { v: 1, links: [{ id: "reminder", section, who }] };
}

function memoryStorage() {
  const values = new Map<string, string>();
  const adapter: LgStorageAdapter = {
    get: key => values.get(key) ?? null,
    set: (key, value) => { values.set(key, value); },
    remove: key => { values.delete(key); },
    keys: () => [...values.keys()],
  };
  return {
    get length() { return values.size; }, key: (i: number) => adapter.keys()[i] ?? null,
    getItem: adapter.get, setItem: adapter.set, removeItem: adapter.remove, adapter,
  };
}

function visit() {
  return { config, flow: remember, local: memoryStorage(), session: memoryStorage(), now, search: "" };
}

function answer(name: string, value: unknown, section = "lgs_intro"): LgAnswerEntry {
  return { question_id: "q_" + name, section_public_id: section, value, answer_source: "user_selected", answered_at: now };
}

function snapshot(overrides: Partial<LgPersistedSnapshot> = {}): LgPersistedSnapshot {
  return { v: 1, tuple, section_index: 1, back_stack: [0], answers: { goal: answer("goal", "walk") }, saved_at: now, ...overrides };
}

function persistAttempt(session: ReturnType<typeof memoryStorage>) {
  const store = new LgStateStore({ storage: session.adapter, now: () => now });
  store.bindIdentity({ session_id: "session-a", page_view_id: "view-a", funnel_attempt_id: "attempt-a", signed_config_token: "", tuple });
  store.recordUserAnswer("goal", "walk", { question_id: "q_goal", section_public_id: "lgs_intro" });
  store.pushBack(0);
  store.setSectionIndex(1);
  store.persist(new Set());
  return store;
}

describe("remember progress", () => {
  it.each(["lgn_a", "lgn_b"])("returns to the saved screen in a fresh tab assigned to %s", variant => {
    const input = visit();
    persistAttempt(input.session);
    mirror(input);
    expect(JSON.parse(input.local.getItem(progressKey)!)).toEqual({ exp: now + remember.remember.days * day, v: snapshot() });

    const session = memoryStorage();
    const current = { ...tuple, funnel_variant_id: variant };
    restoreBeforeBoot({ ...input, session, config: { ...config, ...current }, now: now + day });
    expect(scanForRestorableSnapshot(session.adapter, current)).toEqual({
      key: restoreKey, snapshot: snapshot({ tuple: current, saved_at: now + day }),
    });
  });

  it.each([{ content_version: 5 }, { section_order_hash: "different-order" }])("drops saved progress after a quote change %j", change => {
    const input = visit();
    writeEnv(input.local, progressKey, snapshot(), now + day);
    const current = { ...config, ...change };
    restoreBeforeBoot({ ...input, config: current });
    expect(scanForRestorableSnapshot(input.session.adapter, current)).toBeNull();
    expect(input.local.getItem(progressKey)).toBeNull();
  });

  it("mirrors the newest exact tuple and leaves other session entries intact", () => {
    const input = visit();
    const entries = {
      [attemptKey]: JSON.stringify(snapshot()),
      "lg:older": JSON.stringify(snapshot({ saved_at: now - 1, section_index: 0 })),
      "lg:other-variant": JSON.stringify(snapshot({ tuple: { ...tuple, funnel_variant_id: "lgn_b" }, saved_at: now + 1 })),
      "lg:broken": "{",
      unrelated: JSON.stringify(snapshot({ saved_at: now + 2, section_index: 2 })),
    };
    for (const [key, value] of Object.entries(entries)) input.session.setItem(key, value);
    mirror(input);
    expect(JSON.parse(input.local.getItem(progressKey)!).v).toEqual(snapshot());
    for (const [key, value] of Object.entries(entries)) expect(input.session.getItem(key)).toBe(value);
  });

  it("strips secret fields, including grid children, on both progress writes", () => {
    const input = visit();
    const safe = { goal: answer("goal", "walk"), pace: answer("pace", "steady", "lgs_profile") };
    const original = snapshot({ answers: {
      ...safe, credential: answer("credential", "fixture", "lgs_profile"), pin: answer("pin", "fixture", "lgs_profile"),
      passphrase: answer("passphrase", "fixture"),
    } });
    input.session.setItem(attemptKey, JSON.stringify(original));
    mirror(input);
    expect(JSON.parse(input.local.getItem(progressKey)!).v.answers).toEqual(safe);
    expect(JSON.parse(input.session.getItem(attemptKey)!)).toEqual(original);

    // Recheck the current component flags even if the local entry predates them.
    writeEnv(input.local, progressKey, original, now + day);
    const session = memoryStorage();
    restoreBeforeBoot({ ...input, session });
    expect(scanForRestorableSnapshot(session.adapter, tuple)?.snapshot.answers).toEqual(safe);
  });

  it("leaves progress storage alone while remember is off", () => {
    const input = visit();
    persistAttempt(input.session);
    mirror({ ...input, flow: { v: 1 } });
    expect(input.local.length).toBe(0);
    writeEnv(input.local, progressKey, snapshot(), now + day);
    const session = memoryStorage();
    const disabled = { ...input, session, flow: { v: 1 } as const };
    mirror(disabled);
    restoreBeforeBoot(disabled);
    expect(input.local.getItem(progressKey)).not.toBeNull();
    expect(scanForRestorableSnapshot(session.adapter, tuple)).toBeNull();
  });

  it("removes only this quote's progress after the engine clears its attempt", () => {
    const input = visit();
    const store = persistAttempt(input.session);
    mirror(input);
    expect(input.local.getItem(progressKey)).not.toBeNull();
    input.local.setItem("lgd:p:other", "other quote");
    store.clearPersisted();
    mirror(input);
    expect(input.local.getItem(progressKey)).toBeNull();
    expect(input.local.getItem("lgd:p:other")).toBe("other quote");
  });

  it("preserves progress when session reads throw and tolerates denied writes and removals", () => {
    const input = visit();
    writeEnv(input.local, progressKey, snapshot(), now + day);
    const original = input.local.getItem(progressKey);
    const denied = () => { throw new Error("Storage unavailable"); };
    input.session.setItem(attemptKey, JSON.stringify(snapshot()));
    for (const session of [
      { ...input.session, get length() { return denied(); } },
      { ...input.session, key: denied }, { ...input.session, getItem: denied },
    ]) {
      expect(() => mirror({ ...input, session })).not.toThrow();
      expect(() => restoreBeforeBoot({ ...input, session })).not.toThrow();
      expect(input.local.getItem(progressKey)).toBe(original);
    }
    const session = { ...memoryStorage(), setItem: denied };
    expect(restoreBeforeBoot({ ...input, session, flow: links("anyone"), search: paywallSearch })).toBeUndefined();
    const local = { getItem: denied, setItem: denied, removeItem: denied };
    expect(() => mirror({ ...input, local })).not.toThrow();
    expect(() => mirror({ ...input, local, session: memoryStorage() })).not.toThrow();
    expect(restoreBeforeBoot({ ...input, local, session: memoryStorage(), flow: links("anyone"), search: paywallSearch })).toBe("lgs_paywall");
  });
});

describe("links to a screen", () => {
  it.each(["returning", "anyone"] as const)("opens a link for %s with saved answers and a way back", who => {
    const input = visit();
    writeEnv(input.local, progressKey, snapshot(), now + day);
    restoreBeforeBoot({ ...input, flow: links(who), search: paywallSearch });
    expect(scanForRestorableSnapshot(input.session.adapter, tuple)).toEqual({
      key: restoreKey, snapshot: snapshot({ section_index: 2, back_stack: [0, 1] }),
    });
  });

  it.each(["absent", "outdated"])("opens an anyone link with a minimal snapshot when progress is %s", state => {
    const input = visit();
    if (state === "outdated") writeEnv(input.local, progressKey, snapshot({ tuple: { ...tuple, content_version: 3 } }), now + day);
    restoreBeforeBoot({ ...input, flow: links("anyone"), search: paywallSearch });
    expect(scanForRestorableSnapshot(input.session.adapter, tuple)).toEqual({
      key: restoreKey, snapshot: { v: 1, tuple, section_index: 2, back_stack: [0], answers: {}, saved_at: now },
    });
    expect(input.local.getItem(progressKey)).toBeNull();
  });

  it.each(["absent", "expired", "malformed"])("ignores a returning link when saved progress is %s", state => {
    const input = visit();
    if (state === "expired") writeEnv(input.local, progressKey, snapshot(), now);
    if (state === "malformed") writeEnv(input.local, progressKey, { v: 1, tuple }, now + day);
    expect(restoreBeforeBoot({ ...input, flow: links("returning"), search: paywallSearch })).toBeUndefined();
    expect(scanForRestorableSnapshot(input.session.adapter, tuple)).toBeNull();
    expect(input.local.getItem(progressKey)).toBeNull();
  });

  it("ignores targets missing from the allowed links or from the quote's screens", () => {
    const input = visit();
    writeEnv(input.local, progressKey, snapshot(), now + day);
    for (const [allowed, requested] of [["lgs_intro", "lgs_paywall"], ["lgs_missing", "lgs_missing"]] as const) {
      const request = { ...input, flow: links("anyone", allowed), search: "?lg_screen=" + requested };
      expect(restoreBeforeBoot(request)).toBeUndefined();
      expect(scanForRestorableSnapshot(input.session.adapter, tuple)).toBeNull();
    }
    restoreBeforeBoot({ ...input, flow: { ...remember, ...links("anyone", "lgs_intro") }, search: paywallSearch });
    expect(scanForRestorableSnapshot(input.session.adapter, tuple)?.snapshot).toEqual(snapshot());
  });

  it.each([tuple, { ...tuple, content_version: 3, funnel_variant_id: "lgn_previous" }])(
    "gives a same-tab snapshot with a matching order hash precedence (%j)", existing => {
      const input = visit();
      const raw = JSON.stringify(snapshot({ tuple: existing, section_index: 0 }));
      input.session.setItem(attemptKey, raw);
      writeEnv(input.local, progressKey, snapshot(), now + day);
      expect(restoreBeforeBoot({ ...input, flow: { ...remember, ...links("returning") }, search: paywallSearch })).toBeUndefined();
      expect(input.session.adapter.keys()).toEqual([attemptKey]);
      expect(input.session.getItem(attemptKey)).toBe(raw);
    },
  );
});

function packPage(flow: ProgressFlow, search = "") {
  const document = Object.assign(miniDocument('<main id="lg-funnel-root"></main><script id="lg-config"></script>'), {
    readyState: "interactive", visibilityState: "visible", referrer: "",
  });
  document.getElementById("lg-config")!.textContent = JSON.stringify({ ...config, dyn: { quote: { flow } } });
  const location = new URL("https://quote.example/lg/walk" + search);
  const history = {
    state: { page: "walk" },
    replaceState: vi.fn((_state: unknown, _title: string, href: string) => { location.href = href; }),
  };
  const events = new EventTarget();
  const register = vi.fn<(lane: string, hooks: { answer?: () => void; screenEnter?: () => void }) => void>();
  const window = {
    localStorage: memoryStorage(), sessionStorage: memoryStorage(), location, history, __LG_DYN__: { register },
    addEventListener: events.addEventListener.bind(events), dispatchEvent: events.dispatchEvent.bind(events),
    crypto: { randomUUID: vi.fn(() => "test-visitor") },
  };
  const warn = vi.fn();
  const run = () => runInNewContext(LG_DYN_PACKS.l12!.js, {
    ...window, window, document, Date, setTimeout, URL, URLSearchParams, CustomEvent, console: { warn },
  });
  return { document, window, register, warn, run };
}

describe("built L12 progress pack", () => {
  beforeEach(() => { vi.useFakeTimers({ now }); });
  afterEach(() => { vi.useRealTimers(); });

  it("hands off the link at deferred pack execution before attribution and the DOMContentLoaded scan", () => {
    const page = packPage({ ...remember, ...links("returning") }, "?x=1&lg_screen=lgs_paywall&lg_test=test&x=2#details");
    const { localStorage, sessionStorage, history, location, crypto } = page.window;
    writeEnv(localStorage, progressKey, snapshot({ saved_at: now - day }), now + day);
    const expected = snapshot({ section_index: 2, back_stack: [0, 1] });
    crypto.randomUUID.mockImplementation(() => {
      expect(JSON.parse(sessionStorage.getItem(restoreKey)!)).toEqual(expected);
      return "test-visitor";
    });
    const onBoot = vi.fn(() => scanForRestorableSnapshot(sessionStorage.adapter, tuple));
    page.document.addEventListener("DOMContentLoaded", onBoot);
    page.run();
    expect(crypto.randomUUID).toHaveBeenCalledOnce();
    expect(onBoot).not.toHaveBeenCalled();
    expect(page.warn).not.toHaveBeenCalled();
    expect(location.href).toBe("https://quote.example/lg/walk?x=1&x=2#details");
    expect(history.replaceState).toHaveBeenCalledExactlyOnceWith(history.state, "", location.href);
    page.document.root.fire("DOMContentLoaded");
    expect(onBoot).toHaveReturnedWith({ key: restoreKey, snapshot: expected });
  });

  it("keeps an unconsumed returning link and skips a handoff after engine boot", () => {
    const fresh = packPage(links("returning"), paywallSearch);
    fresh.run();
    expect(fresh.window.history.replaceState).not.toHaveBeenCalled();
    expect(fresh.window.location.search).toBe(paywallSearch);
    const late = packPage(links("anyone"), paywallSearch);
    late.document.readyState = "complete";
    late.document.getElementById("lg-funnel-root")!.setAttribute("data-lg-ready", "1");
    late.run();
    expect(late.warn).toHaveBeenCalledExactlyOnceWith("l12 pack loaded after boot");
    expect(late.window.sessionStorage.getItem(restoreKey)).toBeNull();
    expect(late.window.location.search).toBe(paywallSearch);
  });

  it("mirrors after answer and screenEnter persistence, on hide, and on page exit", () => {
    const page = packPage(remember);
    const { localStorage, sessionStorage } = page.window;
    page.run();
    const hooks = page.register.mock.calls[0]![1];
    hooks.answer!();
    const store = persistAttempt(sessionStorage);
    expect(localStorage.getItem(progressKey)).toBeNull();
    vi.advanceTimersByTime(0);
    expect(JSON.parse(localStorage.getItem(progressKey)!).v).toEqual(snapshot());

    vi.setSystemTime(now + day);
    hooks.screenEnter!();
    store.setSectionIndex(2);
    store.persist(new Set());
    expect(JSON.parse(localStorage.getItem(progressKey)!).v.section_index).toBe(1);
    vi.advanceTimersByTime(0);
    expect(JSON.parse(localStorage.getItem(progressKey)!)).toEqual({
      exp: now + day + remember.remember.days * day, v: snapshot({ section_index: 2 }),
    });

    store.setSectionIndex(0);
    store.persist(new Set());
    page.document.root.fire("visibilitychange");
    expect(JSON.parse(localStorage.getItem(progressKey)!).v.section_index).toBe(2);
    page.document.visibilityState = "hidden";
    page.document.root.fire("visibilitychange");
    expect(JSON.parse(localStorage.getItem(progressKey)!).v.section_index).toBe(0);
    store.clearPersisted();
    page.window.dispatchEvent(new Event("pagehide"));
    expect(localStorage.getItem(progressKey)).toBeNull();
  });
});

it.each(["returning","anyone"] as const)("strips an allowed %s screen link when this tab already has progress", who => {
  const page = packPage(links(who), "?lg_screen=lgs_paywall&colour=red#details");
  const { sessionStorage, location } = page.window;
  const saved = JSON.stringify(snapshot());
  sessionStorage.setItem(attemptKey, saved);
  page.run();
  expect(location.href).toBe("https://quote.example/lg/walk?colour=red#details");
  expect(sessionStorage.getItem(attemptKey)).toBe(saved);
});
