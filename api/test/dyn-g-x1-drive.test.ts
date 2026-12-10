// Drive findings 2026-12-08 on the hand-built walk funnel (B4 drive report problems 1, 4 and 10).
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ProjectedCell, PublicConnectorsPlan } from "../src/public/leadgen/dynamic/l11/shared/project";
import { DYN_READY_GLOBAL, GLOBAL_ACCOUNT } from "../src/public/leadgen/dynamic/shared/actions";
import type { DynMoment } from "../src/public/leadgen/dynamic/shared/moments";
import type { LgComponentConfig, LgSectionConfig } from "../src/public/leadgen/runtime/state";
import { miniDocument } from "./helpers/mini-dom";

type Values = Record<string, unknown>;
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

// ---------------------------------------------------------------- problem 1
const base = "https://account.example/app";
const quote = "q_drive";
const account = { accessToken: "fixture-access", userId: "user-1", email: "walker@example.com", isReturning: false };
const registerCell: ProjectedCell = {
  k: "register", c: "app", op: "register",
  f: [{ n: "email", s: { template: "{{v:a}}", spans: { a: { var: "ready:m_email" } } } }],
};
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const registered = () => json(200, { success: true, data: {
  user: { id: account.userId, email: account.email }, accessToken: account.accessToken, refreshToken: "fixture-refresh",
} });

async function checkoutPage() {
  vi.resetModules();
  const storage = new Map<string, string>();
  const win = Object.assign(new EventTarget(), {
    __LG_DYN__: { actions: Object.create(null), vars: () => undefined, emit() {} },
    [DYN_READY_GLOBAL]: {} as Values,
    location: new URL("https://quote.example/walk"),
    sessionStorage: {
      getItem: (k: string) => storage.get(k) ?? null, setItem: (k: string, v: string) => { storage.set(k, v); },
      removeItem: (k: string) => { storage.delete(k); },
    },
  }) as unknown as EventTarget & Values;
  let answerService!: (reply: Response) => void;
  const fetch = vi.fn((url: string, _init: { headers: Record<string, string>; signal?: AbortSignal }) => {
    if (url === base + "/auth/register") return new Promise<Response>(resolve => { answerService = resolve; });
    return Promise.resolve(json(200, { ok: true }));
  });
  vi.stubGlobal("window", win);
  vi.stubGlobal("document", miniDocument("<html><body></body></html>"));
  vi.stubGlobal("fetch", fetch);
  const accountPath = "../src/public/leadgen/dynamic/l11/client/account";
  const checkoutPath = "../src/public/leadgen/dynamic/l10/client/common";
  const { runAccountCell } = await import(accountPath) as { runAccountCell(cell: ProjectedCell, ctx: unknown): Promise<void> };
  const { postJson } = await import(checkoutPath) as {
    postJson(path: string, body: object, options: { auth: boolean }): Promise<unknown>;
  };
  const ctx = {
    plan: { app: { base_url: base }, m: {} } as PublicConnectorsPlan, quotePublicId: quote, props: {},
    values: (ref: string) => ref === "ready:m_email" ? "walker@example.com" : undefined, answers: () => ({}), emit() {},
  };
  const signUp = () => runAccountCell(registerCell, ctx);
  const intentCalls = () => fetch.mock.calls.filter(([url]) => url === "/lg/dyn/pay/stripe/intent");
  return { win, fetch, signUp, postJson, intentCalls, answer: (reply: Response) => answerService(reply) };
}

describe("problem 1: a slow app sign-up no longer blocks payment", () => {
  it("keeps waiting for a sign-up that takes longer than eight seconds (live has no limit)", async () => {
    const page = await checkoutPage();
    vi.useFakeTimers();
    const signingUp = page.signUp();
    await vi.advanceTimersByTimeAsync(12_000);
    expect(page.fetch.mock.calls[0]![1].signal?.aborted).not.toBe(true);
    page.answer(registered());
    await signingUp;
    expect(page.win[GLOBAL_ACCOUNT]).toEqual(account);
  });

  it("holds the checkout call until the sign-up in flight answers, then pays with its account", async () => {
    const page = await checkoutPage();
    const signingUp = page.signUp();
    await new Promise(resolve => setImmediate(resolve));
    const paying = page.postJson("stripe/intent", { quote_id: quote }, { auth: true });
    await new Promise(resolve => setImmediate(resolve));
    expect(page.intentCalls()).toHaveLength(0);
    page.answer(registered());
    await signingUp;
    await paying;
    expect(page.intentCalls()).toHaveLength(1);
    expect(page.intentCalls()[0]![1].headers.Authorization).toBe("Bearer " + account.accessToken);
  });

  it.each([["refused (existing account)", 409], ["failed", 500]])("leaves no account carrier when the sign-up is %s", async (_name, status) => {
    const page = await checkoutPage();
    const signingUp = page.signUp();
    await new Promise(resolve => setImmediate(resolve));
    const paying = page.postJson("stripe/intent", { quote_id: quote }, { auth: true });
    page.answer(json(status, { success: false }));
    await signingUp;
    await paying;
    expect(GLOBAL_ACCOUNT in page.win).toBe(false);
    expect(page.intentCalls()).toHaveLength(1);
    expect(page.intentCalls()[0]![1].headers.Authorization).toBeUndefined();
  });
});

// ------------------------------------------------------------ problems 4, 10
interface Hooks {
  boot(engine: unknown): void;
  screenEnter(index: number, section: LgSectionConfig, el: unknown): void;
  screenLeave(index: number, section: LgSectionConfig): void;
  answer(key: string, value: unknown): void;
  beforeNext?(index: number): unknown;
}
const question = (key: string, type: string, extra: Partial<LgComponentConfig> = {}): LgComponentConfig =>
  ({ type, question_id: "part-" + key, question_key: key, internal_field: "field_" + key, props: {}, ...extra });
const section = (id: string, index: number, components: LgComponentConfig[]): LgSectionConfig => ({
  section_public_id: id, section_index: index, headline: id, components,
  continue_mode: "button", address_validation_enabled: false, section_mapping_version: 1, answer_mapping_version: "1",
});
const sections = [
  section("height", 0, [question("height", "NumberInputQuestion")]),
  section("email", 1, [question("email", "EmailInputQuestion")]),
  section("goal", 2, [question("goal", "ButtonAnswerGroup", {
    choices: [{ label: "Walk", value: "walk", analytics_id: "walk" }, { label: "Run", value: "run", analytics_id: "run" }],
  })]),
];
const html = `<html><body><main id="lg-funnel-root">
  <section id="height"><div data-lg-question="part-height" data-question-key="height"><input id="height-input"></div></section>
  <section id="email"><div data-lg-question="part-email" data-question-key="email"><input id="email-input" type="email"></div></section>
  <section id="goal"></section></main></body></html>`;

async function funnel() {
  vi.resetModules();
  const win = new EventTarget() as EventTarget & Values;
  const doc = Object.assign(miniDocument(html), { referrer: "" });
  Object.assign(doc.documentElement, { scrollHeight: 100, clientHeight: 100, scrollTop: 0 });
  const emit = vi.fn<(moment: DynMoment, props: Values) => void>();
  let hooks!: Hooks;
  Object.assign(win, {
    location: new URL("https://quote.example/walk?email=walker%40example.com"),
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    __LG_DYN__: { emit, vars: () => undefined, actions: Object.create(null), register: (_lane: string, value: Hooks) => { hooks = value; } },
  });
  vi.stubGlobal("window", win);
  vi.stubGlobal("document", doc);
  vi.stubGlobal("navigator", { sendBeacon: () => true });
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true })));
  // A runtime path keeps the DOM-typed source out of the Worker typecheck (tsconfig.runtime.json covers it).
  const packPath = "../src/public/leadgen/dynamic/l11/client/pack";
  await import(packPath);
  let current = 0;
  const host = (i: number) => doc.getElementById(sections[i]!.section_public_id)!;
  hooks.boot({
    config: { quote_id: "q_funnel", funnel_variant_id: "fv", sections, dyn: { quote: { connectors: { m: {} } } } },
    answers: () => ({}), current: () => current, sectionEl: host, goTo() {}, next() {},
  });
  const enter = (i: number) => { current = i; hooks.screenEnter(i, sections[i]!, host(i)); };
  // The engine calls beforeNext on Continue, then moves current() and hides the old screen.
  const proceed = (from: number) => { hooks.beforeNext?.(from); current = from + 1; hooks.screenLeave(from, sections[from]!); enter(from + 1); };
  const moments = (name: DynMoment) => emit.mock.calls.filter(([moment]) => moment === name).map(([, props]) => props);
  return { doc, hooks, enter, proceed, moments, setCurrent: (i: number) => { current = i; } };
}

describe("problem 4: a link-filled email behaves exactly like a typed one", () => {
  it("gives the link-filled email when the visitor submits the email screen", async () => {
    const page = await funnel();
    page.enter(1);
    // The link fill types the value through the input event the engine records answers from.
    const input = page.doc.getElementById("email-input")!;
    input.value = "walker@example.com";
    page.hooks.answer("email", input.value);
    expect(page.moments("email_given")).toHaveLength(0);
    page.proceed(1);
    expect(page.moments("email_given")).toEqual([{ email: "walker@example.com" }]);
    expect(page.moments("answer")).toMatchObject([{ question_key: "email", answer: "walker@example.com" }]);
  });

  it("still gives a typed email once, on its commit, and not again on submit", async () => {
    const page = await funnel();
    page.enter(1);
    const input = page.doc.getElementById("email-input")!;
    input.value = "typed@example.com";
    page.hooks.answer("email", input.value);
    input.fire("change");
    expect(page.moments("email_given")).toEqual([{ email: "typed@example.com" }]);
    page.proceed(1);
    expect(page.moments("email_given")).toHaveLength(1);
  });
});

describe("problem 10: one quiz answer per typed question", () => {
  it("reports a typed answer once with its final value, despite the unit switch, keystrokes and the commit", async () => {
    const page = await funnel();
    page.enter(0);
    page.hooks.answer("height", "");
    page.hooks.answer("height", "16");
    page.hooks.answer("height", "165");
    page.hooks.answer("height", "165");
    expect(page.moments("answer")).toHaveLength(0);
    page.proceed(0);
    expect(page.moments("answer")).toEqual([
      { question_key: "height", answer: "165", answer_words: "", position: 1, first_answer: true },
    ]);
  });

  it("reports a picked choice at once and a typed answer left forward by an action, but not one left by Back", async () => {
    const page = await funnel();
    page.enter(2);
    page.hooks.answer("goal", "run");
    expect(page.moments("answer")).toMatchObject([{ question_key: "goal", answer: "run", answer_words: "Run" }]);
    page.enter(0);
    page.hooks.answer("height", "170");
    page.setCurrent(1);
    page.hooks.screenLeave(0, sections[0]!);
    expect(page.moments("answer").map(props => props.answer)).toEqual(["run", "170"]);
    page.enter(0);
    page.hooks.answer("height", "180");
    page.setCurrent(-1);
    page.hooks.screenLeave(0, sections[0]!);
    expect(page.moments("answer")).toHaveLength(2);
  });
});
