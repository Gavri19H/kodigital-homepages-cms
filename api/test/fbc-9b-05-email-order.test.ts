import { createHash, randomUUID } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";
import { mintPublicId } from "../src/leadgen/ids";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { buildPublicConfig } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import type { LgDynEngineApi, LgDynRuntime } from "../src/public/leadgen/dynamic/client/hooks";
import { buildCellRequests, type EventContext } from "../src/public/leadgen/dynamic/l11/server/build";
import type { Cell, Connector, ConnectorsArea } from "../src/public/leadgen/dynamic/l11/shared/model";
import { PRESETS } from "../src/public/leadgen/dynamic/l11/shared/presets";
import { projectConnectorsArea } from "../src/public/leadgen/dynamic/l11/shared/project";
import { validateConnectorsForSave } from "../src/public/leadgen/dynamic/l11/shared/validate";
import { DYN_READY_GLOBAL, GLOBAL_ACCOUNT } from "../src/public/leadgen/dynamic/shared/actions";
import { DYN_MOMENTS } from "../src/public/leadgen/dynamic/shared/moments";
import { makeResolved } from "./helpers/leadgen-analytics-harness";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

const address = "WalkER@example.test";
const pixelId = "123456789";
const appBase = "https://stand-in.test/app";
const account: Connector = { id: randomUUID(), name: "App account", kind: "app_account", app_account: { base_url: appBase } };
const amp: Connector = { id: randomUUID(), name: "Amplitude", kind: "web", preset: "amplitude",
  web: { ...PRESETS.amplitude.defaults, url: "https://stand-in.test/amp" } };
const fb: Connector = { id: randomUUID(), name: "Facebook", kind: "facebook", preset: "facebook_server",
  facebook: { ...PRESETS.facebook_server.facebook!, pixel_ids: [pixelId] },
  web: { ...PRESETS.facebook_server.defaults, url: "https://stand-in.test/graph" } };

function cells(connector: Connector, defaults: Omit<Cell, "key" | "connector_id">[]) {
  return defaults.map(cell => ({ ...cell, connector_id: connector.id, key: randomUUID() }));
}
const emailReports = cells(amp, PRESETS.amplitude.defaultCells.email_given!);
const [checkout] = cells(fb, PRESETS.facebook_server.defaultCells.checkout_opened!);
const area: ConnectorsArea = { v: 1, connectors: [account, amp, fb], plan: [
  { moment: "email_given", cells: [
    ...cells(account, PRESETS.app_account.defaultCells.email_given!),
    ...cells(fb, PRESETS.facebook_server.defaultCells.email_given!), ...emailReports,
  ] },
  { moment: "screen_seen", cells: cells(amp, [PRESETS.amplitude.defaultCells.screen_seen![0]!]) },
  { moment: "checkout_opened", cells: [checkout!] },
] };
type Post = EventContext & { cells: string[]; fb_fired: string[] };
const settle = () => new Promise<void>(resolve => setImmediate(resolve));
const emailQuestion: LeadgenComponentNode = {
  type: "EmailInputQuestion", question_id: "contact", question_key: "email", internal_field: "field_one", required: true,
};

// Run the source packs with the same projected fields on the browser and server legs.
async function visit(questions: (LeadgenComponentNode | undefined)[] = [emailQuestion], initial = 0, auto = false) {
  vi.resetModules();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  vi.stubGlobal("__LG_DYN__", true);
  const design = getFunnelDesign("default");
  const resolved = makeResolved(Array.from({ length: 3 }, () => ({ public_id: mintPublicId("section"), content_version: 1 })));
  resolved.quote.public_id = mintPublicId("quote");
  resolved.funnel.public_id = mintPublicId("funnel");
  resolved.variant.public_id = mintPublicId("funnel_variant");
  const screens = resolved.sections.map(({ section }, i) => {
    const part = questions[i];
    const nodes: LeadgenComponentNode[] = part ? [part] : [];
    nodes.push({ type: "ContinueButton", question_id: "next" });
    section.content_json = JSON.stringify({ components: nodes });
    section.continue_mode = auto && i === initial ? "auto_advance" : "button";
    return nodes;
  });
  expect(validateConnectorsForSave(area, { secretAnswerKeys: [] })).toEqual([]);
  resolved.dyn = { quote: { connectors: projectConnectorsArea(area) } };
  const config = buildPublicConfig(resolved, design);
  const { sections } = config;
  const markup = screens.map((nodes, i) => '<section data-lg-section data-lg-index="' + i +
    '" data-lg-section-id="' + sections[i]!.section_public_id + '"' + (i ? ' hidden' : '') + '>' +
    renderSectionComponents(nodes, design) + '</section>').join("");
  const doc = Object.assign(miniDocument('<html><body><main id="lg-funnel-root">' + markup +
    '</main><script id="lg-config"></script></body></html>'), { readyState: "loading", cookie: "", referrer: "" });
  doc.getElementById("lg-config")!.textContent = JSON.stringify(config);
  for (const node of doc.querySelectorAll("[data-question-id]")) Object.assign(node, { dataset: {} });
  const trace: string[] = [];
  const posts: Post[] = [];
  const profiles: unknown[] = [];
  const fbq = vi.fn((op: string, _id: string, event?: unknown) => {
    if (op === "trackSingle") trace.push("fbq " + event);
  });
  const win = Object.assign(new EventTarget(), { fbq, location: new URL("https://stand-in.test/funnel"),
    [DYN_READY_GLOBAL]: { "ready:visitor_id": "visitor" } as Record<string, unknown>, [GLOBAL_ACCOUNT]: undefined as unknown });
  vi.stubGlobal("window", win);
  vi.stubGlobal("location", win.location);
  vi.stubGlobal("addEventListener", win.addEventListener.bind(win));
  vi.stubGlobal("dispatchEvent", win.dispatchEvent.bind(win));
  vi.stubGlobal("document", doc);
  vi.stubGlobal("CSS", { escape: (s: string) => s });
  for (const name of ["Element", "HTMLElement", "HTMLInputElement"]) vi.stubGlobal(name, MiniNode);
  let release!: () => void;
  const registration = new Promise<void>(resolve => { release = resolve; });
  const fetch = vi.fn(async (url: string, init: { body: string }) => {
    const body = JSON.parse(init.body);
    if (url === "/lg/dyn/events") {
      posts.push(body);
      trace.push("POST " + body.envelope.moment);
    } else if (url === appBase + "/auth/register") {
      await registration;
      return Response.json({ success: true, data: { user: { id: "fixture", email: "account@example.test" }, accessToken: "fixture" } });
    } else if (url === appBase + "/users/profile") {
      profiles.push(body);
    } else throw new Error("Unexpected request " + url);
    return Response.json({ success: true });
  });
  vi.stubGlobal("fetch", fetch);
  for (const moment of DYN_MOMENTS) win.addEventListener(moment, () => trace.push(moment));
  const dynamic = "../src/public/leadgen/dynamic/";
  for (const path of ["client/registry", "l1/client/pack", "l11/client/pack", "l11/client/pack-account", "l11/client/pack-pixels"]) {
    await import(dynamic + path);
  }
  const runtime = (win as typeof win & { __LG_DYN__: LgDynRuntime }).__LG_DYN__;
  let api!: LgDynEngineApi;
  runtime.register("navigation-probe", { boot(engine) { api = engine; } });
  const { LgEngine } = await vi.importActual<{
    LgEngine: new (root: MiniNode, config: LgDynEngineApi["config"], preview: boolean) =>
      { init(): Promise<void>; autoGo(section: (typeof sections)[number]): void };
  }>("../src/public/leadgen/runtime/engine");
  const engine = new LgEngine(doc.getElementById("lg-funnel-root")!, config, true);
  await engine.init();
  await settle();
  if (initial) api.goTo(initial);
  trace.length = posts.length = 0;
  const host = () => doc.querySelector('[data-lg-index="' + api.current() + '"]')!;
  return { runtime, trace, posts, fbq, fetch, profiles, release, win, goTo: api.goTo, current: api.current,
    advance() { host().querySelector("[data-lg-continue]")!.click(); },
    autoAdvance() { engine.autoGo(sections[api.current()]!); },
    get input() { return host().querySelector("input")!; },
    type(value: string) {
      this.input.value = value;
      this.input.fire("input");
    },
    checkout() { runtime.emit("checkout_opened", { price: 29, currency: "USD", plan_id: "walk", plan_type: "4_week" }); },
  };
}

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

// Walk 6620ff0 controller.ts:1523–1526 and analytics.ts:1750–1771 (rows 8, I3, I4).
it.each(["Continue after change", "auto-advance before change", "action or timer without beforeNext"])(
  "dispatches all email reports before the next screen on %s", async path => {
    const p = await visit([emailQuestion], 0, path === "auto-advance before change");
    try {
      p.type(address);
      if (path === "Continue after change") {
        p.input.fire("change");
        p.advance();
      } else if (path === "auto-advance before change") p.autoAdvance();
      else p.goTo(1);
      expect(p.current()).toBe(1);
      p.goTo(2);
      p.checkout();
      const beforeReply = [...p.trace];
      await settle();
      const signup = p.win[GLOBAL_ACCOUNT];
      expect(signup).toBeInstanceOf(Promise);
      p.release();
      expect(await signup).toMatchObject({ accessToken: "fixture", email: "account@example.test" });
      await settle();
      const expected = ["email_given", "fbq Lead", "POST email_given", "screen_seen", "POST screen_seen",
        "screen_seen", "POST screen_seen", "checkout_opened", "fbq InitiateCheckout", "POST checkout_opened"];
      expect(p.trace.filter(item => expected.includes(item))).toEqual(expected);
      expect(beforeReply.filter(item => expected.includes(item))).toEqual(expected);
      expect(p.posts.filter(post => post.envelope.moment === "email_given")).toMatchObject([{
        cells: emailReports.map(cell => cell.key), values: { "ready:m_email": address },
      }]);
      expect(p.profiles).toHaveLength(1);
    } finally { p.release(); await settle(); }
  },
);

it("pairs the checkout pixel's advanced matching with the hashed email on its CAPI copy (row 13)", async () => {
  const p = await visit();
  try {
    p.type(address);
    p.advance();
    p.goTo(2);
    p.checkout();
    const post = p.posts.find(post => post.envelope.moment === "checkout_opened")!;
    const track = p.fbq.mock.calls.findIndex(call => call[2] === "InitiateCheckout");
    expect(p.fbq.mock.calls[track - 1]).toEqual(["init", pixelId, expect.objectContaining({ em: address.toLowerCase() })]);
    expect(p.fbq.mock.calls[track]).toEqual(["trackSingle", pixelId, "InitiateCheckout",
      { value: 29, currency: "USD" }, { eventID: post.envelope.event_id }]);
    expect(post.fb_fired).toEqual([pixelId]);
    const [request] = await buildCellRequests(fb, checkout!, post, PRESETS.facebook_server);
    expect(JSON.parse(request!.body!).data).toMatchObject([{ event_name: "InitiateCheckout", event_id: post.envelope.event_id,
      user_data: { em: createHash("sha256").update(address.toLowerCase()).digest("hex") } }]);
  } finally { p.release(); await settle(); }
});

it("commits a changed value once across native change and Continue", async () => {
  const p = await visit();
  try {
    for (const value of ["incomplete@", address, "new@example.test", address]) {
      p.type(value);
      p.input.fire("change");
      p.input.fire("change");
      p.runtime.c("beforeNext", 0);
    }
    p.release();
    await settle();
    expect(p.posts.filter(post => post.envelope.moment === "email_given").map(post => post.envelope.props.email))
      .toEqual([address, "new@example.test"]);
  } finally { p.release(); await settle(); }
});

it("captures the email before an action opens a destination earlier in DOM order", async () => {
  const p = await visit([undefined, emailQuestion], 1);
  try {
    p.type(address);
    p.goTo(0);
    expect(p.trace.slice(0, 4)).toEqual(["email_given", "fbq Lead", "POST email_given", "screen_seen"]);
  } finally { p.release(); await settle(); }
});

it("keeps an acknowledged email post out of the pagehide queue while registration is pending", async () => {
  const p = await visit();
  const sendBeacon = vi.fn();
  vi.stubGlobal("navigator", { sendBeacon });
  try {
    p.type(address);
    p.input.fire("change");
    await settle();
    expect(p.posts.filter(post => post.envelope.moment === "email_given")).toHaveLength(1);
    p.win.dispatchEvent(new Event("pagehide"));
    expect(sendBeacon).not.toHaveBeenCalled();
    p.release();
    await settle();
    expect(p.trace.filter(item => item === "POST email_given")).toHaveLength(1);
  } finally { p.release(); await settle(); }
});

it("deduplicates within each question when two sections reuse a component ID", async () => {
  const p = await visit([emailQuestion, { ...emailQuestion, question_key: "confirmation", internal_field: "field_two" }]);
  try {
    for (const index of [0, 1]) {
      expect(p.current()).toBe(index);
      p.type(address);
      p.input.fire("change");
      p.advance();
    }
    expect(p.posts.filter(post => post.envelope.moment === "email_given").map(post => post.envelope.props.email))
      .toEqual([address, address]);
  } finally { p.release(); await settle(); }
});

it.each(["secret", "text"] as const)("preserves navigation and omits email reporting for a %s question", async kind => {
  const text: LeadgenComponentNode = { ...emailQuestion, type: "FreeTextQuestion", required: false };
  const p = await visit([kind === "secret" ? { ...text, props: { dyn: { hidden_typing: { min_length: 8 }, secret: true } } } :
    { ...text, question_key: "comment" }]);
  p.type(address);
  p.input.fire("change");
  p.advance();
  expect(p.current()).toBe(1);
  p.checkout();
  await settle();
  expect(p.trace).toEqual(["answer", "time_on_screen", "quote_completed", "screen_seen", "POST screen_seen",
    "checkout_opened", "fbq InitiateCheckout", "POST checkout_opened"]);
  expect(JSON.stringify([p.posts, p.fbq.mock.calls]).toLowerCase()).not.toContain(address.toLowerCase());
  expect(p.fetch.mock.calls.some(([url]) => url === appBase + "/auth/register")).toBe(false);
});
