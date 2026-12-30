// WI-37, S0's answer of 23 Dec 2026 on REQUESTS.csv file line 2287, point 3: in Plan cards › Content the sale-price row is
// a sentence that is read in place (studio-prototype.html:443, 690, 713): "Sale price until [timer name] ends", with the
// picked timer's name, and "Sale price until a timer ends" when none is picked. Same stored value; the price list and the
// timer are both still picked in this row. Author: w1-tests-3 (never the builder).
// S0's answer on file line 2311: a stored timer that has no name to show reads "Sale price until a timer ends" and stays in
// the list as "Custom (kept)"; the Checkout that has only Payment on uses the same sentence as its heading.
import { studioEvents } from "./helpers/mini-dom";
import { runInNewContext } from "node:vm";
import { afterAll, expect, it, vi } from "vitest";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { mediaUrl } from "../src/public/view-models/media-url";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });

const offer = "lgpo_01ARZ3NDEKTSV4RRFFQ69G5FAV";
const NONE = "Sale price until a timer ends";
const FIRST = "Sale price until Offer timer ends";
const SECOND = 'Sale price until Last "48 h" & <b>more</b> ends';
type Timed = { list: string; timer?: string };
type Part = { type: string; question_id: string; props: { timed_list?: Timed } & Record<string, unknown> };
const PAY_ONLY = { plans: false, payment: true };
const part = (timed?: Timed, show = { plans: true, payment: false }): Part => ({ type: "Checkout", question_id: "walk_checkout",
  props: { source: { offer }, show, ...(timed && { timed_list: timed }) } });

interface Client {
  select(node: object): void;
  collect<T>(node: T): { changed: boolean; record: T };
  studio?: object;
}

async function open(node: Part) {
  ensureDynamicRegistered();
  const payOnly = JSON.stringify(node.props.show) === JSON.stringify(PAY_ONLY);
  const html = renderInspectorV2({ quoteId: 17, sectionPublicId: null, live: true }, { entries: [payOnly ? "part-checkout" : "part-plan-cards"] });
  const document = miniDocument("<html><head></head><body>" + html + "</body></html>");
  const location = new URL("https://studio.example/admin/leadgen/sections/edit?quote_id=17");
  const window = { addEventListener() {}, location, __LG_INSPECTOR__: undefined as unknown as Client, __LG_STUDIO_DYN__: {
    _groups: {} as Record<string, unknown>, group(id: string, impl: unknown) { this._groups[id] = impl; },
  } };
  const fetch = async (url: string) => {
    if (url.endsWith("/checkout-sources")) return Response.json({ auctions: [], offers: [{ id: offer, name: "Walking plans", products: [
      { key: "one_week", name: "One week", addon: false },
    ], price_lists: [{ key: "sale", name: "Sale", kind: "extra" }, { key: "spring", name: "Spring", kind: "extra" }] }] });
    if (url.endsWith("/dyn/variables?quote_id=17")) return Response.json({ groups: [{ items: [
      { id: "answer:goal", label: "Goal" }, { id: "timer:t_one", label: "Offer timer" }, { id: "timer:t_two", label: 'Last "48 h" & <b>more</b>' },
    ] }] });
    throw new Error("Unexpected editor request " + url);
  };
  const state = { content: { components: [node] }, public_id: null, answer_maps: [] };
  // The stand-in page has no MutationObserver and no dispatchEvent. The offers and the timers arrive later and the row is
  // drawn again by an observer, so both are needed here: after each wait every observer hears that the group's own
  // price list and timer fields have changed.
  type Seen = (changes: { target: MiniNode }[]) => void;
  const observers = new Set<MutationObserver>();
  class MutationObserver {
    constructor(readonly seen: Seen) {}
    observe() { observers.add(this); }
    disconnect() { observers.delete(this); }
  }
  const settle = async () => {
    for (let i = 0; i < 3; i++) {
      await new Promise(resolve => setImmediate(resolve));
      const changes = ["#l9-timed-list", "#l9-timed-timer"].flatMap(id => document.querySelector(id) ?? []).map(target => ({ target }));
      for (const observer of [...observers]) observer.seen(changes);
    }
  };
  Object.defineProperty(Object.getPrototypeOf(document.querySelector("[data-insp-entry]")!), "dispatchEvent", {
    configurable: true, value(this: MiniNode, event: Event) { this.fire(event.type); return true; },
  });
  const scope = { window, document, location, URLSearchParams, Event, console, fetch, mediaSrc: mediaUrl, state, MutationObserver };
  runInNewContext(dynInspectorGroups().find(group => group.key === "checkout")!.script, scope);
  runInNewContext(inspectorClientScript(), scope);
  const client = window.__LG_INSPECTOR__;
  client.studio = { ...studioEvents, selected: () => node, state: () => state, afterModelChange() {} };
  client.select(node);
  await settle();
  const row = () => document.querySelector(payOnly ? '[data-insp-entry="part-checkout"] [data-l9-timed]' : '[data-insp-control="part-plan-cards/action/discount-while-a-timer-runs"]')!;
  return {
    collect: () => client.collect(node),
    tab: () => row().closest("[data-insp-tab]")!.getAttribute("data-insp-tab"),
    sentence: () => row().querySelector(payOnly ? "legend" : ".form-label")!.textContent.replace(/\s+/g, " ").trim(),
    picked: () => row().querySelectorAll("select").map(select => select.value),
    timers: () => row().querySelectorAll("select")[1]!.querySelectorAll("option").map(option => [option.value, option.textContent]),
    drawn: () => { for (let at: MiniNode | null = row(); at; at = at.parentNode as MiniNode | null) if (at.hidden) return false; return true; },
    async pick(which: "price list" | "timer", value: string) {
      const select = row().querySelectorAll("select")[which === "price list" ? 0 : 1]!;
      expect(select.querySelectorAll("option").map(option => option.value), which).toContain(value);
      select.value = value;
      select.fire("change");
      await settle();
    },
  };
}

it.each([
  ["nothing picked", undefined, NONE, ["", ""]],
  ["a price list without a timer", { list: "sale" }, NONE, ["sale", ""]],
  ["the first timer stored", { list: "sale", timer: "t_one" }, FIRST, ["sale", "t_one"]],
  ["the second timer stored", { list: "spring", timer: "t_two" }, SECOND, ["spring", "t_two"]],
] as const)("reads right when the panel opens: %s", async (_name, timed, words, picked) => {
  const ui = await open(part(timed));
  expect(ui.tab()).toBe("Content");
  expect(ui.sentence()).toBe(words);
  expect(ui.picked()).toEqual(picked);
  expect(ui.collect().changed).toBe(false);
});

it("follows each pick at once, stores what it stored before, and reads the same when opened again", async () => {
  const ui = await open(part());
  await ui.pick("price list", "sale");
  expect(ui.sentence()).toBe(NONE);
  for (const [timer, words] of [["t_one", FIRST], ["t_two", SECOND]] as const) {
    await ui.pick("timer", timer);
    expect(ui.sentence()).toBe(words);
    const { record } = ui.collect();
    expect(record.props.timed_list).toEqual({ list: "sale", timer });
    expect((await open(record)).sentence()).toBe(words);
  }
  await ui.pick("price list", "spring");
  expect(ui.sentence()).toBe(SECOND);
  expect(ui.collect().record.props.timed_list).toEqual({ list: "spring", timer: "t_two" });
  await ui.pick("timer", "");
  expect(ui.sentence()).toBe(NONE);
  const { record } = ui.collect();
  expect(record.props.timed_list).toEqual({ list: "spring" });
  expect((await open(record)).sentence()).toBe(NONE);
});

it("goes back to a timer without a name when the price list is taken out", async () => {
  const ui = await open(part({ list: "sale", timer: "t_one" }));
  await ui.pick("price list", "");
  expect(ui.sentence()).toBe(NONE);
  expect(ui.collect().record.props).not.toHaveProperty("timed_list");
});

// S0's answer on file line 2311 (a): the quote no longer lists the stored timer.
it.each([["Plan cards", undefined], ["a Checkout with only Payment on", PAY_ONLY]] as const)("a stored timer the quote no longer lists has no name to show and is kept: %s", async (_name, show) => {
  const ui = await open(part({ list: "sale", timer: "t_gone" }, show));
  expect(ui.sentence()).toBe(NONE);
  expect(ui.picked()).toEqual(["sale", "t_gone"]);
  expect(ui.timers()).toContainEqual(["t_gone", "Custom (kept)"]);
  expect(ui.collect().changed).toBe(false);
  await ui.pick("timer", "t_two");
  expect(ui.sentence()).toBe(SECOND);
  expect(ui.collect().record.props.timed_list).toEqual({ list: "sale", timer: "t_two" });
});

// S0's answer on file line 2311 (b): the same stored setting has the same name in the Checkout that has only Payment on.
it.each([
  ["a price list without a timer", { list: "sale" }, NONE, ["sale", ""]],
  ["the first timer stored", { list: "sale", timer: "t_one" }, FIRST, ["sale", "t_one"]],
  ["the second timer stored", { list: "spring", timer: "t_two" }, SECOND, ["spring", "t_two"]],
] as const)("a Checkout with only Payment on has the sentence as its heading: %s", async (_name, timed, words, picked) => {
  const ui = await open(part(timed, PAY_ONLY));
  expect(ui.drawn()).toBe(true);
  expect(ui.sentence()).toBe(words);
  expect(ui.picked()).toEqual(picked);
  expect(ui.collect().changed).toBe(false);
});

it("a Checkout with only Payment on: the heading follows each pick at once and reads the same when opened again", async () => {
  const ui = await open(part({ list: "sale" }, PAY_ONLY));
  for (const [timer, words] of [["t_one", FIRST], ["t_two", SECOND]] as const) {
    await ui.pick("timer", timer);
    expect(ui.sentence()).toBe(words);
    const { record } = ui.collect();
    expect(record.props.timed_list).toEqual({ list: "sale", timer });
    expect((await open(record)).sentence()).toBe(words);
  }
  await ui.pick("timer", "");
  expect(ui.sentence()).toBe(NONE);
  const { record } = ui.collect();
  expect(record.props.timed_list).toEqual({ list: "sale" });
  expect((await open(record)).sentence()).toBe(NONE);
});
