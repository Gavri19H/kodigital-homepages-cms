import { runInNewContext } from "node:vm";
import { expect, it, onTestFinished, vi } from "vitest";
import { checkoutInspector } from "../src/admin/leadgen/dynamic/l9/inspector";
import { projectCheckout, validateCheckout, type CheckoutProps } from "../src/public/leadgen/dynamic/l9/model";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

const offer = "lgpo_01ARZ3NDEKTSV4RRFFQ69G5FAV";
const list = "timer_discount";
const sources = "/api/admin/leadgen/dyn/l8/checkout-sources";
const variables = "/api/admin/leadgen/dyn/variables?quote_id=17";
const timer = { id: "timer:t1", label: "Paywall 10 min" };
type StoredProps = Omit<Partial<CheckoutProps>, "show"> & { show?: Partial<CheckoutProps["show"]> };
type Checkout = { type: "Checkout"; question_id: string; props: StoredProps };

function checkout(props: StoredProps = {}): Checkout {
  return { type: "Checkout", question_id: "plans", props: { source: { offer }, ...props } };
}

function studio(readVariables: () => Response | Promise<Response>) {
  const document = miniDocument("<body>" + checkoutInspector.html() + "</body>");
  const root = document.body!;
  type Handle = (node: Checkout, root: MiniNode) => void;
  const register = vi.fn<(key: string, impl: { populate: Handle; collect: Handle }) => void>();
  const location = new URL("https://studio.example/admin/leadgen/sections/edit?quote_id=17");
  const fetch = vi.fn(async (url: string) => {
    if (url === sources) return Response.json({ auctions: [], offers: [{ id: offer, name: "Walking plans",
      products: [{ key: "monthly", name: "Monthly", addon: false }, { key: "weekly", name: "Weekly", addon: false }],
      price_lists: [{ key: list, name: "Timer discount", kind: "extra" }] }] });
    if (url === variables) return readVariables();
    throw new Error("Unexpected inspector request " + url);
  });
  runInNewContext(checkoutInspector.script, { document, window: { __LG_STUDIO_DYN__: { group: register }, location },
    URLSearchParams, fetch, state: {} });
  const impl = register.mock.calls[0]![1];
  let current: Checkout;
  const collect = () => impl.collect(current, root);
  root.addEventListener("input", collect);
  root.addEventListener("change", collect);
  return {
    root, fetch, collect,
    open(node: Checkout) { current = node; impl.populate(node, root); },
    get list() { return root.querySelector("#l9-timed-list")!; },
    get timer() { return root.querySelector("#l9-timed-timer")!; },
    get warning() { return root.querySelector("[data-l9-timed-warning]")!.textContent; },
  };
}

function pick(select: MiniNode, value: string) {
  expect(select.querySelectorAll("option").map(option => option.value)).toContain(value);
  select.value = value;
  select.fire("change");
}

function persisted(node: Checkout): Checkout {
  expect(validateCheckout(node)).toEqual([]);
  return JSON.parse(JSON.stringify(node));
}

it("saves a list before the quote has a timer, reopens it, and pairs it only after an explicit pick", async () => {
  const items = [{ id: "answer:goal", label: "Goal" }];
  const ui = studio(() => Response.json({ groups: [{ items }] }));
  const node = checkout();
  ui.open(node);
  await vi.waitFor(() => expect(ui.list.textContent).toContain("Timer discount"));
  pick(ui.list, list);
  expect(persisted(node).props).toStrictEqual({ source: { offer }, timed_list: { list } });
  expect(ui.fetch).toHaveBeenCalledWith(variables, expect.anything());
  await vi.waitFor(() => expect(ui.root.querySelector("[data-l9-timed-help]")!.textContent).toContain("Funnel tools"));
  expect(ui.timer.querySelectorAll("option").map(option => option.textContent)).toEqual(["Waiting for a timer"]);
  expect(ui.warning).toBe("Pick a timer");
  ui.collect();
  const saved = persisted(node);
  expect(saved.props.timed_list).toStrictEqual({ list });
  expect(projectCheckout(saved).props.timed_list).toStrictEqual({ list });

  ui.open(saved);
  expect(ui.list.value).toBe(list);
  expect(ui.timer.value).toBe("");
  expect(ui.warning).toBe("Pick a timer");
  await vi.waitFor(() => expect(ui.root.querySelector("[data-l9-timed-help]")!.textContent).toContain("Funnel tools"));
  items.push(timer);
  ui.open(saved);
  await vi.waitFor(() => expect(ui.timer.textContent).toContain(timer.label));
  expect(ui.timer.value).toBe("");
  expect(ui.timer.firstChild!.textContent).toBe("Waiting for a timer");
  expect(ui.warning).toBe("Pick a timer");
  ui.collect();
  expect(persisted(saved).props.timed_list).toStrictEqual({ list });
  pick(ui.timer, "t1");
  expect(ui.warning).toBe("");
  expect(projectCheckout(persisted(saved)).props.timed_list).toStrictEqual({ list, timer: "t1" });
  pick(ui.timer, "");
  expect(persisted(saved).props.timed_list).toStrictEqual({ list });
  expect(ui.warning).toBe("Pick a timer");
  pick(ui.list, "");
  expect(ui.warning).toBe("");
  expect(persisted(saved).props).not.toHaveProperty("timed_list");
});

const timedSettings: StoredProps[] = [{}, { timed_list: { list } }, { timed_list: { timer: "t1", list } }];
it.each(timedSettings)("round-trips an offer with %j byte for byte before and after the inspector loads", async props => {
  const node = checkout(props);
  const before = JSON.stringify(node);
  const ui = studio(() => Response.json({ groups: [{ items: [timer] }] }));
  ui.open(node);
  ui.collect();
  expect(JSON.stringify(node)).toBe(before);
  await vi.waitFor(() => expect(ui.list.textContent).toContain("Timer discount"));
  const timed = node.props.timed_list;
  if (timed) await vi.waitFor(() => expect(ui.timer.textContent).toContain(timer.label));
  expect(ui.warning).toBe(timed && !timed.timer ? "Pick a timer" : "");
  ui.collect();
  expect(JSON.stringify(persisted(node))).toBe(before);
  const projected = projectCheckout(node).props;
  if (timed?.timer) expect(JSON.stringify(projected.timed_list)).toBe(JSON.stringify({ list, timer: "t1" }));
  else if (timed) expect(projected.timed_list).toStrictEqual({ list });
  else expect(projected).not.toHaveProperty("timed_list");
});

it("writes only Mode when the operator changes Mode on an offer-only Checkout", async () => {
  const ui = studio(() => Response.json({ groups: [] }));
  const node = checkout();
  ui.open(node);
  await vi.waitFor(() => expect(ui.list.textContent).toContain("Timer discount"));
  pick(ui.root.querySelector("#l9-mode")!, "one_tap");
  ui.collect();
  expect(persisted(node).props).toStrictEqual({ source: { offer }, mode: "one_tap" });
});

it("preserves explicitly stored controls, including false, and the order of stored keys", async () => {
  const node = checkout({
    mode: "buy", plans_look: "cards", price_shown: "total",
    show: { payment: true, summary: false, guarantee: false, plans: true }, show_save_line: false,
    timed_list: { timer: "t1", list },
  });
  const before = JSON.stringify(node);
  const ui = studio(() => Response.json({ groups: [{ items: [timer] }] }));
  ui.open(node);
  await vi.waitFor(() => expect(ui.timer.textContent).toContain(timer.label));
  ui.collect();
  expect(JSON.stringify(persisted(node))).toBe(before);
});

it("keeps a partial Show and the saved plan picks while the offer loads with an implicit Mode", async () => {
  const node = checkout({
    show: { payment: false }, products: ["monthly"], picked_first: "monthly", most_popular: "monthly",
  });
  const before = JSON.stringify(node);
  const ui = studio(() => Response.json({ groups: [] }));
  ui.open(node);
  ui.collect();
  expect(JSON.stringify(node)).toBe(before);
  await vi.waitFor(() => expect(ui.list.textContent).toContain("Timer discount"));
  ui.collect();
  expect(JSON.stringify(persisted(node))).toBe(before);
  const summary = ui.root.querySelector("#l9-show-summary")!;
  summary.checked = false;
  summary.fire("change");
  expect(node.props.show).toStrictEqual({ payment: false, summary: false });
});

it("keeps a pending list when the timer lookup fails and ignores its late reply after the list is cleared", async () => {
  let reply!: (response: Response) => void;
  const ui = studio(() => new Promise(resolve => { reply = resolve; }));
  const node = checkout({ timed_list: { list } });
  ui.open(node);
  await vi.waitFor(() => expect(ui.list.textContent).toContain("Timer discount"));
  reply(new Response(null, { status: 503 }));
  await vi.waitFor(() => expect(ui.root.querySelector("#l9-timed-status")!.textContent).toContain("Could not load timers"));
  ui.collect();
  expect(persisted(node).props.timed_list).toStrictEqual({ list });
  expect(ui.warning).toBe("Pick a timer");
  pick(ui.list, "");
  pick(ui.list, list);
  pick(ui.list, "");
  reply(Response.json({ groups: [{ items: [timer] }] }));
  await new Promise<void>(resolve => setImmediate(resolve));
  expect(ui.timer.textContent).toBe("Not used");
  expect(ui.warning).toBe("");
  expect(persisted(node).props).not.toHaveProperty("timed_list");
});

it("still rejects malformed timed lists, including a timer field present with an invalid value", () => {
  for (const timed_list of [null, [], list, {}, { timer: "t1" }, { list: "" }, { list: "Not a key" }, { list: 2 },
    { list, timer: "" }, { list, timer: null }, { list, timer: undefined }, { list, timer: "timer:t1" },
    { list, other: true }, { list, timer: "t1", other: true }]) {
    const node = checkout();
    const issues = validateCheckout({ ...node, props: { ...node.props, timed_list } });
    expect(issues, JSON.stringify(timed_list)).toEqual([expect.objectContaining({
      code: "invalid_checkout_setting", path: expect.stringMatching(/^props\.timed_list(?:\.|$)/),
    })]);
  }
});

it("applies no visitor list for a pending selection even when another quote timer is running", async () => {
  vi.useFakeTimers();
  onTestFinished(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
  const page = {} as { __LG_DYN__: { c(name: string, ...args: unknown[]): unknown } };
  vi.stubGlobal("window", page);
  await vi.importActual("../src/public/leadgen/dynamic/client/registry");
  await vi.importActual("../src/public/leadgen/dynamic/l1/client/pack-calc");
  const { extraFor } = await vi.importActual<{
    extraFor(props: ReturnType<typeof projectCheckout>["props"]): string | undefined;
  }>("../src/public/leadgen/dynamic/l9/client/offer");
  const section = { section_public_id: "plans", components: [] };
  const config = { quote_id: "walk", sections: [section], dyn: { quote: { variables: {
    timers: [{ id: "t1", start: section.section_public_id, seconds: 60 }],
  } } } };
  page.__LG_DYN__.c("boot", { config, current: () => 0, sectionEl: () => null });
  page.__LG_DYN__.c("screenEnter", 0, section);
  expect(page.__LG_DYN__.c("ruleValue", "timer:t1")).toBe(60);
  const pending = projectCheckout(checkout({ timed_list: { list } })).props;
  expect(pending.timed_list).toStrictEqual({ list });
  expect(extraFor(pending)).toBeUndefined();
  expect(extraFor(projectCheckout(checkout({ timed_list: { list, timer: "t1" } })).props)).toBe(list);
});
