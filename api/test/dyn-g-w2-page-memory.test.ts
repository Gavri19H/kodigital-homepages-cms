// Gap fix W2 item 1: picked rule fields "Exit discount claimed" and "Coupon applied" for
// show-when, from L9 page memory (live paywall banners "Your 69% discount is reserved" and
// "<code> - N% off applied", scout controller.ts:1762, shown only after the exit offer is
// claimed / a coupon applied).
import { runInNewContext } from "node:vm";
import { expect, it, vi } from "vitest";
import { checkoutRuleFields } from "../src/public/leadgen/dynamic/l9/rules";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { DYN_READY_GLOBAL, EVENT_DYN_VARS } from "../src/public/leadgen/dynamic/shared/actions";
import { miniDocument } from "./helpers/mini-dom";

const yesNo = [{ value: "yes", label: "Yes" }, { value: "no", label: "No" }];

it("lists the two picked Yes/No fields beside the other Checkout fields", async () => {
  const db = { prepare: () => ({ bind: () => ({ first: async () => ({ 1: 1 }) }) }) } as unknown as D1Database;
  const fields = await checkoutRuleFields.fields({ db, quoteId: 7 });
  expect(fields.slice(-2)).toEqual([
    { internal_field: "dyn:l9:exit_claimed", label: "Exit discount claimed", group: "visitor", choices: yesNo,
      stored_choices: [{ label: "Yes", stored: "yes" }, { label: "No", stored: "no" }] },
    { internal_field: "dyn:l9:coupon_applied", label: "Coupon applied", group: "visitor", choices: yesNo,
      stored_choices: [{ label: "Yes", stored: "yes" }, { label: "No", stored: "no" }] },
  ]);
  const none = { prepare: () => ({ bind: () => ({ first: async () => null }) }) } as unknown as D1Database;
  expect(await checkoutRuleFields.fields({ db: none, quoteId: 7 })).toEqual([]);
});

function visit() {
  const storage = new Map<string, string>();
  const document = miniDocument(`<body><section data-lg-index="0">
    <div data-lg-node="reserved" hidden>Your 69% discount is reserved</div>
    <div data-lg-node="coupon" hidden>WALK - 10% off applied</div>
    <div data-lg-node="plain">Plans</div></section>
    <section data-lg-index="1" hidden><div data-lg-node="later" hidden>Later</div></section></body>`);
  const hooks: Record<string, (...args: unknown[]) => unknown> = {};
  const target = new EventTarget();
  const window = Object.assign(target, {
    [DYN_READY_GLOBAL]: {} as Record<string, unknown>,
    __LG_DYN__: {
      register: (_lane: string, registered: typeof hooks) => Object.assign(hooks, registered),
      c: (name: string, ...args: unknown[]) => hooks[name]?.(...args),
      vars: () => undefined,
      actions: {},
    },
  });
  runInNewContext(LG_DYN_PACKS["l9-memory"]!.js, {
    window, document, CSS: { escape: String }, setTimeout, JSON,
    sessionStorage: { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => storage.set(key, value) },
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
  });
  const when = (field: string) => ({ when: field, op: "eq", value: "yes" });
  const sections = [
    { section_public_id: "paywall", components: [
      { type: "TextBlock", question_id: "reserved", conditional: when("dyn:l9:exit_claimed") },
      { type: "TextBlock", question_id: "coupon", conditional: { match: "all", conditions: [when("dyn:l9:coupon_applied")] } },
      { type: "TextBlock", question_id: "plain" },
    ] },
    { section_public_id: "later", components: [{ type: "TextBlock", question_id: "later", conditional: when("dyn:l9:exit_claimed") }] },
  ];
  const els = document.querySelectorAll("section");
  hooks.boot!({ config: { quote_id: "q1", sections }, answers: () => ({}), current: () => 0, sectionEl: (i: number) => els[i] });
  const shown = (id: string) => !document.querySelector(`[data-lg-node="${id}"]`)!.hidden;
  const changed = () => window.dispatchEvent(new CustomEvent(EVENT_DYN_VARS, { detail: { ids: [] } }));
  return { storage, window, hooks, shown, changed };
}

it("answers No until the visitor takes an extra price list, then Yes for the rest of the tab", () => {
  const v = visit();
  expect(v.hooks.ruleValue!("dyn:l9:exit_claimed")).toBe("no");
  // L9 offer.ts applyExtraList keeps the applied extra list under this key for the tab.
  v.storage.set("lg_dyn_l9_list:q1", "exit");
  expect(v.hooks.ruleValue!("dyn:l9:exit_claimed")).toBe("yes");
  v.storage.set("lg_dyn_l9_list:other", "exit");
  v.storage.delete("lg_dyn_l9_list:q1");
  expect(v.hooks.ruleValue!("dyn:l9:exit_claimed")).toBe("no");
});

it("answers Yes once the offer applied a code from the link", () => {
  const v = visit();
  expect(v.hooks.ruleValue!("dyn:l9:coupon_applied")).toBe("no");
  v.window[DYN_READY_GLOBAL]["ready:link_code"] = "WALK";
  expect(v.hooks.ruleValue!("dyn:l9:coupon_applied")).toBe("yes");
  expect(v.hooks.ruleValue!("dyn:l9:other")).toBeUndefined();
  expect(v.hooks.ruleValue!("constructor")).toBeUndefined();
});

it("re-checks the parts that use these fields on the shown page when the values change", () => {
  const v = visit();
  v.changed();
  expect([v.shown("reserved"), v.shown("coupon"), v.shown("plain")]).toEqual([false, false, true]);
  v.window[DYN_READY_GLOBAL]["ready:link_code"] = "WALK";
  v.changed();
  expect([v.shown("reserved"), v.shown("coupon"), v.shown("plain")]).toEqual([false, true, true]);
  v.storage.set("lg_dyn_l9_list:q1", "exit");
  v.changed();
  expect([v.shown("reserved"), v.shown("coupon")]).toEqual([true, true]);
  // A hidden screen is painted by the engine when the visitor reaches it.
  expect(v.shown("later")).toBe(false);
});

it("loads the pack where the page has no event target", () => {
  const hooks: Record<string, unknown> = {};
  expect(() => runInNewContext(LG_DYN_PACKS["l9-memory"]!.js, {
    window: { __LG_DYN__: { register: (_lane: string, registered: object) => Object.assign(hooks, registered) } },
  })).not.toThrow();
  expect(hooks).toHaveProperty("ruleValue");
  vi.restoreAllMocks();
});
