import { afterAll, beforeAll, expect, it, onTestFinished, vi } from "vitest";
import { toPublicComponent } from "../src/public/leadgen/config-dto";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { variablesArea, type L1Timer } from "../src/public/leadgen/dynamic/l1/area";
import { projectCheckout, renderCheckoutSkeleton, validateCheckout } from "../src/public/leadgen/dynamic/l9/model";
import { checkoutTimedListWarning } from "../src/public/leadgen/dynamic/l9/rules";
import { __resetDynamicRegistryForTests, dynComponents, type DynComponentDef } from "../src/public/leadgen/dynamic/registry";
import { call, createDb } from "./helpers/x06-a2-sqlite";

// checkoutSection in test-ui/dyn-l9-seed.ts, with a stable question ID.
const seed = {
  type: "Checkout", question_id: "walk_checkout_12345678",
  props: {
    source: { auction: "lga_01J00000000000000000000001" }, mode: "buy",
    show: { plans: true, summary: true, payment: true, guarantee: true }, plans_look: "theme",
    picked_first: "four_week", most_popular: "twelve_week", price_shown: "per_day",
    texts: { guarantee: "Try your walking plan with a 30-day guarantee." },
  },
};
const list = "exit_discount";
const timer = { id: "t12", label: "Offer countdown", start: "walk_plans", seconds: 60 };
const variables = variablesArea.project({ v: 1, calcs: [], timers: [timer], samples: {} }) as {
  timers: Omit<L1Timer, "label">[];
};

function withTimedList<T>(timed_list: T) {
  return { ...seed, props: { ...seed.props, timed_list } };
}

let checkout: DynComponentDef;
beforeAll(() => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  ensureDynamicRegistered();
  checkout = dynComponents().find(part => part.type === "Checkout")!;
});
afterAll(() => {
  __resetDynamicRegistryForTests();
  vi.unstubAllGlobals();
});

it.each([{ list }, { list, timer: "t1" }])("saves and reloads %j byte for byte without a matching timer", async timed => {
  const db = createDb();
  onTestFinished(() => db.close());
  const path = "/api/admin/leadgen/sections";
  const created = await call(db, "POST", path, {
    section_name: "Walking plans", activity: "quote_funnel", vertical: "life", headline_text: "Choose your walking plan",
    continue_mode: "button", content_json: JSON.stringify({ components: [seed] }),
  });
  expect(created.status, JSON.stringify(created.json)).toBe(201);
  const section = path + "/" + created.json.public_id;
  const node = withTimedList(timed);
  const content = JSON.stringify({ components: [node] });
  expect(validateCheckout(node)).toStrictEqual([]);
  const saved = await call(db, "PATCH", section, { content_json: content });
  expect(saved.status, JSON.stringify(saved.json)).toBe(200);
  const reloaded = await call(db, "GET", section);
  expect(reloaded.status).toBe(200);
  expect(JSON.stringify(reloaded.json.content_json)).toBe(content);
  const [stored] = (reloaded.json.content_json as { components: [typeof node] }).components;
  expect(JSON.stringify(projectCheckout(stored).props.timed_list)).toBe(JSON.stringify(timed));
});

it.each([
  { list, timer: "Offer countdown" }, { list: "Bad key!", timer: "t12" }, { timer: "t12" }, list,
])("keeps the existing validation issue for %j", timed => {
  expect(validateCheckout(withTimedList(timed))).toStrictEqual([{
    path: "props.timed_list", code: "invalid_checkout_setting", message: "Choose a price list and a timer.",
  }]);
});

it("preserves the seed Checkout projection and skeleton byte for byte without a timed list", () => {
  expect(validateCheckout(seed)).toStrictEqual([]);
  const projected = checkout.project(seed);
  expect(projected.props).not.toHaveProperty("timed_list");
  expect(JSON.stringify(projected)).toBe(JSON.stringify(projectCheckout(seed)));
  expect(checkout.renderServer!(projected)).toBe(renderCheckoutSkeleton(seed));
});

it("omits only the unpaired list from the registered projection and preserves the saved props", () => {
  const conditional = { internal_field: "show_plans", operator: "eq", value: "yes" };
  const pending = { ...withTimedList({ list }), conditional };
  const before = JSON.stringify(pending);
  const projected = checkout.project(pending);
  expect(projected).toStrictEqual({ ...projectCheckout(seed), conditional });
  expect(JSON.stringify(pending)).toBe(before);
  expect(projectCheckout(pending).props.timed_list).toStrictEqual({ list });

  const paired = { ...withTimedList({ list, timer: "t1" }), conditional };
  expect(JSON.stringify(checkout.project(paired))).toBe(JSON.stringify({ ...projectCheckout(paired), conditional }));
});

it("warns until the saved list names a timer in this quote's Variables area", () => {
  const ids = variables.timers.map(row => row.id);
  const pending = withTimedList({ list });
  expect(checkoutTimedListWarning(projectCheckout(seed).props, ids)).toBeUndefined();
  expect(checkoutTimedListWarning(pending.props, [])).toBe("Pick a timer");
  expect(checkoutTimedListWarning(projectCheckout(pending).props, ids)).toBe("Pick a timer");
  const paired = projectCheckout(withTimedList({ list, timer: timer.id })).props;
  expect(checkoutTimedListWarning(paired, ids)).toBeUndefined();
  expect(checkoutTimedListWarning(paired, [])).toBe("Pick a timer");
  expect(checkoutTimedListWarning(withTimedList({ list, timer: "t1" }).props, ids)).toBe("Pick a timer");
});

it("applies the visitor list only while the selected quote timer runs", async () => {
  vi.useFakeTimers();
  onTestFinished(() => { vi.useRealTimers(); });
  const page = {} as { __LG_DYN__: { c(name: string, ...args: unknown[]): unknown } };
  vi.stubGlobal("window", page);
  await vi.importActual("../src/public/leadgen/dynamic/client/registry");
  await vi.importActual("../src/public/leadgen/dynamic/l1/client/pack-calc");
  const { extraFor } = await vi.importActual<{
    extraFor(props: { timed_list?: { list: string; timer: string } }): string | undefined;
  }>("../src/public/leadgen/dynamic/l9/client/offer");
  const section = { section_public_id: timer.start, components: [] };
  const config = { quote_id: "walk", sections: [section], dyn: { quote: { variables } } };
  page.__LG_DYN__.c("boot", { config, current: () => 0, sectionEl: () => null });
  page.__LG_DYN__.c("screenEnter", 0, section);
  expect(page.__LG_DYN__.c("ruleValue", "timer:" + timer.id)).toBe(timer.seconds);
  expect(extraFor(toPublicComponent(withTimedList({ list })).props!)).toBeUndefined();
  expect(extraFor(toPublicComponent(withTimedList({ list, timer: "t1" })).props!)).toBeUndefined();
  const paired = toPublicComponent(withTimedList({ list, timer: timer.id })).props!;
  expect(extraFor(paired)).toBe(list);
  vi.setSystemTime(Date.now() + timer.seconds * 1000);
  expect(extraFor(paired)).toBeUndefined();
});
