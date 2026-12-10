// X4 run-through follow-ups, driven through the built l11 packs (l11, l11-pixels,
// l11-account) as a page loads them: P7 quiz end, P8 part seen, sign-up failure.
import { randomUUID } from "node:crypto";
import { runInNewContext } from "node:vm";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ProjectedCell, PublicConnectorsPlan } from "../src/public/leadgen/dynamic/l11/shared/project";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { DYN_READY_GLOBAL, GLOBAL_ACCOUNT } from "../src/public/leadgen/dynamic/shared/actions";
import type { LgSectionConfig } from "../src/public/leadgen/runtime/state";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

type Values = Record<string, unknown>;
type Hooks = {
  boot(engine: unknown): void;
  screenEnter(index: number, section: LgSectionConfig, el: MiniNode): void;
  screenLeave(index: number, section: LgSectionConfig): void;
  beforeNext(index: number): unknown;
};
type Intersection = { target: MiniNode; intersectionRatio: number; isIntersecting: boolean };

const quote = "q_x4";
const base = "https://account.example/app";
const section = (id: string, index: number, components: unknown[]) => ({
  section_public_id: id, section_index: index, headline: id, continue_mode: "button", components,
  address_validation_enabled: false, section_mapping_version: 1, answer_mapping_version: "1",
}) as unknown as LgSectionConfig;
const question = (key: string, type: string, extra: Values = {}) => ({
  type, question_id: "q-" + key, question_key: key, internal_field: "field_" + key, props: {}, ...extra,
});
const sections = [
  section("lgs_goal", 0, [question("goal", "ButtonAnswerGroup", { choices: [{ label: "Walk", value: "walk" }] })]),
  section("lgs_age", 1, [question("age", "ButtonAnswerGroup", { choices: [{ label: "40-49", value: "40" }] })]),
  section("lgs_email", 2, [question("email", "EmailInputQuestion")]),
  section("lgs_pay", 3, [
    { type: "TextBlock", question_id: "plans", props: { text: "Plans" } },
    { type: "TextBlock", question_id: "faq", props: { title: "Common questions" } },
    { type: "ImageBlock", question_id: "img", props: {} },
  ]),
];
const html = `<html><body><main id="lg-funnel-root">
  <section id="lgs_goal"><div data-lg-question="q-goal" data-question-id="q-goal" data-question-key="goal"></div></section>
  <section id="lgs_age"><div data-lg-question="q-age" data-question-id="q-age" data-question-key="age"></div></section>
  <section id="lgs_email"><div data-lg-question="q-email" data-question-id="q-email" data-question-key="email">
    <input id="email" type="email"><p class="lg-error lg-error-auto" role="alert" hidden data-lg-error-for="field_email"></p></div></section>
  <section id="lgs_pay"><div data-question-id="plans"></div><div data-question-id="faq"></div><div data-question-id="img"></div></section>
</main></body></html>`;

const server = (k: string, r?: ProjectedCell["r"]): ProjectedCell => ({ c: "s", k, v: [], r });
const register: ProjectedCell = {
  k: "register", c: "app", op: "register",
  f: [{ n: "email", s: { template: "{{v:a}}", spans: { a: { var: "ready:m_email" } } }, t: ["trim", "lower"] }],
};
const settle = () => new Promise<void>(resolve => setImmediate(resolve));

function storage() {
  const entries = new Map<string, string>();
  return {
    getItem: (k: string) => entries.get(k) ?? null, removeItem: (k: string) => entries.delete(k),
    setItem: (k: string, value: string) => { entries.set(k, value); },
  };
}
class Browser extends EventTarget {
  location = new URL("https://quote.example/walk");
  sessionStorage = storage();
  localStorage = storage();
  [DYN_READY_GLOBAL]: Values = {};
  [GLOBAL_ACCOUNT]?: unknown;
}

function visit(m: PublicConnectorsPlan["m"], flow?: Values, app = false) {
  const win = new Browser();
  const doc = Object.assign(miniDocument(html), { cookie: "", referrer: "" });
  Object.assign(doc.documentElement, { scrollHeight: 500, clientHeight: 100, scrollTop: 0 });
  const replies: Response[] = [];
  const fetch = vi.fn(async (url: string, _init: { body: string }) =>
    url.startsWith(base) ? replies.shift() ?? new Response("{}", { status: 500 }) : new Response(null, { status: 202 }));
  const observers: Observer[] = [];
  class Observer {
    targets = new Set<MiniNode>();
    constructor(public callback: (entries: Intersection[]) => void, public options: { threshold: number }) { observers.push(this); }
    observe(el: MiniNode) { this.targets.add(el); }
    unobserve(el: MiniNode) { this.targets.delete(el); }
    disconnect() { this.targets.clear(); }
  }
  const hooks: Record<string, Hooks> = {};
  const emitted: Array<[string, Values]> = [];
  const runtime = {
    register: (lane: string, value: Hooks) => { hooks[lane] = value; },
    actions: Object.create(null),
    emit: (moment: string, props: Values) => {
      emitted.push([moment, props]);
      win.dispatchEvent(new CustomEvent(moment, { detail: props }));
    },
    vars: (ref: string) => win[DYN_READY_GLOBAL][ref],
  };
  Object.assign(win, { __LG_DYN__: runtime });
  const globals = {
    window: win, document: doc, fetch, crypto: { randomUUID }, setTimeout, clearTimeout, CustomEvent, Event,
    IntersectionObserver: Observer, navigator: { sendBeacon: () => true },
  };
  for (const name of ["l11-pixels", "l11-account", "l11"]) runInNewContext(LG_DYN_PACKS[name]!.js, globals);
  let current = 0;
  const goTo = vi.fn((index: number) => { current = index; });
  const host = (index: number) => doc.getElementById(sections[index]!.section_public_id)!;
  const plan: PublicConnectorsPlan = { ...(app ? { app: { base_url: base } } : {}), m };
  const engine = {
    config: { quote_id: quote, funnel_variant_id: "fv_x4", sections, dyn: { quote: { connectors: plan, ...(flow ? { flow } : {}) } } },
    answers: () => ({}), current: () => current, goTo, next: () => {}, sectionEl: host,
  };
  hooks.l11!.boot(engine);
  return {
    win, doc, fetch, observers, emitted, goTo, replies,
    l11: hooks.l11!,
    enter(index: number) { current = index; hooks.l11!.screenEnter(index, sections[index]!, host(index)); },
    move(from: number, to: number) { current = to; hooks.l11!.screenLeave(from, sections[from]!); this.enter(to); },
    moments: (name: string) => emitted.filter(([moment]) => moment === name).map(([, props]) => props),
    posted: () => fetch.mock.calls.filter(([url]) => url === "/lg/dyn/events")
      .map(([, init]) => JSON.parse(init.body) as { envelope: { moment: string }; cells: string[] }),
    registers: () => fetch.mock.calls.filter(([url]) => url === base + "/auth/register").map(([, init]) => JSON.parse(init.body)),
  };
}
afterEach(() => { vi.restoreAllMocks(); });

describe("P7 quiz completed: Flow > Screens > The quiz ends after this screen", () => {
  const completed = { quote_completed: [server("quiz-completed")] };

  it("sends Quote completed when the visitor moves on from the picked screen", async () => {
    const page = visit(completed, { v: 1, screens: [{ section: "lgs_age", quiz_end: true }] });
    page.enter(0);
    page.move(0, 1);
    expect(page.moments("quote_completed")).toHaveLength(0);
    page.move(1, 2);
    expect(page.moments("quote_completed")).toHaveLength(1);
    page.move(2, 3);
    expect(page.moments("quote_completed")).toHaveLength(1);
    await settle();
    expect(page.posted().filter(post => post.envelope.moment === "quote_completed").map(post => post.cells))
      .toEqual([["quiz-completed"]]);
  });

  it("still completes when a rule skips the picked screen", () => {
    const page = visit(completed, { v: 1, screens: [{ section: "lgs_age", quiz_end: true }] });
    page.enter(0);
    page.move(0, 2);
    expect(page.moments("quote_completed")).toHaveLength(1);
  });

  it("keeps today's end (the last screen with a question) when no screen is picked", () => {
    for (const flow of [undefined, { v: 1, screens: [{ section: "lgs_age", report_name: "age" }] }]) {
      const page = visit(completed, flow);
      page.enter(0);
      page.move(0, 1);
      page.move(1, 2);
      expect(page.moments("quote_completed")).toHaveLength(0);
      page.move(2, 3);
      expect(page.moments("quote_completed")).toHaveLength(1);
    }
  });
});

describe("P8 part seen", () => {
  const seen = (page: ReturnType<typeof visit>, id: string) => {
    const observer = page.observers.at(-1)!;
    const target = [...observer.targets].find(node => node.getAttribute("data-question-id") === id)!;
    observer.callback([{ target, isIntersecting: true, intersectionRatio: 0.5 }]);
  };

  it("an empty Parts filter watches every part on the chosen screens", async () => {
    const page = visit({ part_seen: [server("paywall-section", { screens: ["lgs_pay"] })] });
    page.enter(2);
    expect(page.observers.flatMap(observer => [...observer.targets])).toHaveLength(0);
    page.move(2, 3);
    expect([...page.observers.at(-1)!.targets].map(node => node.getAttribute("data-question-id"))).toEqual(["plans", "faq", "img"]);
    seen(page, "faq");
    await settle();
    expect(page.posted().map(post => post.cells)).toEqual([["paywall-section"]]);
  });

  it("sends the part's name as the Parts picker shows it, not its id", () => {
    const page = visit({ part_seen: [server("paywall-section", { screens: ["lgs_pay"] })] });
    page.enter(3);
    seen(page, "plans");
    seen(page, "faq");
    seen(page, "img");
    expect(page.moments("part_seen")).toEqual([{ part_name: "Plans" }, { part_name: "Common questions" }, { part_name: "img" }]);
  });

  it("a cell that lists parts watches exactly those parts and still matches them by id", async () => {
    const page = visit({ part_seen: [server("faq-seen", { parts: ["faq"] })] });
    page.enter(3);
    expect([...page.observers.at(-1)!.targets].map(node => node.getAttribute("data-question-id"))).toEqual(["faq"]);
    seen(page, "faq");
    await settle();
    expect(page.posted().map(post => post.cells)).toEqual([["faq-seen"]]);
  });
});

describe("A sign-up that truly fails sends the visitor back to the email screen", () => {
  const plan = { email_given: [register] };
  const refuse = (page: ReturnType<typeof visit>) =>
    page.win.dispatchEvent(new CustomEvent("payment_failed", { detail: { provider: "stripe", reason: "account_missing" } }));

  async function failedSignUp(reply: Response) {
    const page = visit(plan, undefined, true);
    page.enter(2);
    page.doc.getElementById("email")!.value = "Jo@Example.com";
    page.replies.push(reply);
    page.l11.beforeNext(2);
    page.win.dispatchEvent(new CustomEvent("email_given", { detail: { email: "Jo@Example.com" } }));
    await settle();
    page.move(2, 3);
    return page;
  }

  it("goes back to the email screen with the message, and Continue signs up again", async () => {
    const page = await failedSignUp(new Response(JSON.stringify({ success: false }), { status: 500 }));
    expect(page.registers()).toEqual([{ name: "", email: "jo@example.com" }]);
    refuse(page);
    expect(page.goTo).toHaveBeenCalledWith(2);
    const note = page.doc.querySelector("[data-lg-error-for=field_email]")!;
    expect([note.textContent, note.hidden]).toEqual(["Registration failed. Please try again.", false]);
    page.replies.push(new Response(JSON.stringify({ success: true, data: {
      user: { id: "user-1", email: "jo@example.com" }, accessToken: "token-1",
    } }), { status: 200 }));
    page.l11.beforeNext(2);
    await settle();
    expect(page.registers()).toHaveLength(2);
    expect(page.win[GLOBAL_ACCOUNT]).toMatchObject({ userId: "user-1", accessToken: "token-1" });
  });

  it("leaves a known address (409) and a working account to checkout's own message", async () => {
    const known = await failedSignUp(new Response("{}", { status: 409 }));
    refuse(known);
    expect(known.goTo).not.toHaveBeenCalled();
    const ok = await failedSignUp(new Response(JSON.stringify({ success: true, data: {
      user: { id: "user-2", email: "jo@example.com" }, accessToken: "token-2",
    } }), { status: 200 }));
    refuse(ok);
    expect(ok.goTo).not.toHaveBeenCalled();
  });
});
