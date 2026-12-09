import { randomUUID } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";
import { mintPublicId } from "../src/leadgen/ids";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { buildPublicConfig } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import type { LgDynEngineApi, LgDynRuntime } from "../src/public/leadgen/dynamic/client/hooks";
import { buildCellRequests, type EventContext } from "../src/public/leadgen/dynamic/l11/server/build";
import type { Connector, ConnectorsArea } from "../src/public/leadgen/dynamic/l11/shared/model";
import { PRESETS } from "../src/public/leadgen/dynamic/l11/shared/presets";
import { projectConnectorsArea } from "../src/public/leadgen/dynamic/l11/shared/project";
import { POPUP_ENDED_EVENT } from "../src/public/leadgen/dynamic/l7/popups-model";
import { ACTION_OPEN_POPUP, DYN_READY_GLOBAL } from "../src/public/leadgen/dynamic/shared/actions";
import { DYN_MOMENTS, type DynMoment } from "../src/public/leadgen/dynamic/shared/moments";
import { makeResolved } from "./helpers/leadgen-analytics-harness";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

const amp: Connector = { id: randomUUID(), name: "Amplitude", kind: "web", preset: "amplitude",
  web: { ...PRESETS.amplitude.defaults, url: "https://stand-in.test/amp" } };
const quiz = mintPublicId("section"), paywall = mintPublicId("section"), last = mintPublicId("section"), popup = mintPublicId("section");
const sections = [quiz, paywall, last, popup];
const exits = ["popup_shown", "popup_converted", "popup_closed"] as const;

function reporting(configured: boolean): ConnectorsArea {
  function row(moment: DynMoment, event: string, screens: string[]) {
    const preset = PRESETS.amplitude.defaultCells[moment]!.find(cell => cell.event === event)!;
    return { moment, cells: [{ ...preset, key: randomUUID(), connector_id: amp.id, rules: { ...preset.rules, screens } }] };
  }
  const plan = [row("screen_seen", "step_viewed", sections)];
  if (configured) plan.push(row("answer", "quiz_answer", [quiz, paywall, last]), row("email_given", "lead", [quiz]),
    ...exits.map(moment => row(moment, PRESETS.amplitude.defaultCells[moment]![0]!.event, [paywall])));
  return { v: 1, connectors: [amp], plan };
}

type Delivery = EventContext & { cells: string[] };
async function visit(configured = true, firstQuestion?: LeadgenComponentNode) {
  vi.resetModules();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  vi.stubGlobal("__LG_DYN__", true);
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  const design = getFunnelDesign("default");
  const area = reporting(configured);
  const resolved = makeResolved(sections.map(public_id => ({ public_id, content_version: 1 })));
  resolved.quote.public_id = mintPublicId("quote");
  resolved.funnel.public_id = mintPublicId("funnel");
  resolved.variant.public_id = mintPublicId("funnel_variant");
  const names = ["Walking goal", "Membership", "Finish", "Exit offer"];
  const screens = sections.map((section, index) => ({ section, report_name: names[index], ...(section === paywall && { back: quiz }) }));
  resolved.dyn = { quote: { connectors: projectConnectorsArea(area), flow: { v: 1, screens } } };
  const markup = resolved.sections.map(({ section }, i) => {
    const key = ["goal", "note", "feedback"][i];
    const nodes: LeadgenComponentNode[] = key ? [
      i === 0 && firstQuestion ? firstQuestion :
        { type: "FreeTextQuestion", question_id: key, question_key: key, internal_field: key, answer_type: "string", required: i === 0 },
      { type: "ContinueButton", question_id: "next" },
    ] : [{ type: "FooterBar", question_id: "details", props: { links: [{ label: "Offer details", href: "#details" }] } }];
    section.content_json = JSON.stringify({ components: nodes });
    section.continue_mode = "button";
    if (section.public_id === popup) section.display_mode = "popup";
    return '<section data-lg-section data-lg-index="' + i + '" data-lg-section-id="' + section.public_id +
      '"' + (i ? " hidden" : "") + ">" + renderSectionComponents(nodes, design) + "</section>";
  }).join("");
  const config = buildPublicConfig(resolved, design);
  const doc = Object.assign(miniDocument('<html><head></head><body><main id="lg-funnel-root">' + markup +
    '<button data-lg-back>Back</button></main><script id="lg-config"></script></body></html>'),
  { readyState: "loading", cookie: "", referrer: "", createComment: () => new MiniNode("#comment", 8) });
  doc.getElementById("lg-config")!.textContent = JSON.stringify(config);
  const root = doc.getElementById("lg-funnel-root")!;
  for (const node of root.all()) Object.assign(node, { dataset: {}, ownerDocument: doc });
  // L7 moves the actual section to a dialog and restores it at a comment placeholder.
  Object.assign(root, { replaceChild(child: MiniNode, old: MiniNode) {
    child.parentNode?.removeChild(child);
    root.childNodes.splice(root.childNodes.indexOf(old), 1, child);
    child.parentNode = root;
    old.parentNode = null;
  } });
  doc.createElement = tag => {
    const node = new MiniNode(tag);
    return Object.assign(node, { remove: () => node.parentNode?.removeChild(node) });
  };
  const win = Object.assign(new EventTarget(), { location: new URL("https://stand-in.test/funnel"), crypto,
    matchMedia: (query: string) => ({ matches: query === "(prefers-reduced-motion: reduce)" }), clearTimeout });
  vi.stubGlobal("window", win);
  vi.stubGlobal("document", doc);
  vi.stubGlobal("location", win.location);
  vi.stubGlobal("addEventListener", win.addEventListener.bind(win));
  vi.stubGlobal("dispatchEvent", win.dispatchEvent.bind(win));
  vi.stubGlobal("CSS", { escape: String });
  vi.stubGlobal("getComputedStyle", () => ({ getPropertyValue: () => "" }));
  for (const name of ["Element", "HTMLElement", "HTMLInputElement"]) vi.stubGlobal(name, MiniNode);
  const posts: Delivery[] = [];
  vi.stubGlobal("fetch", async (url: string, init: { body: string }) => {
    expect(url).toBe("/lg/dyn/events");
    posts.push(JSON.parse(init.body));
    return Response.json({ ok: true });
  });
  const moments: { name: string; props: Record<string, unknown> }[] = [];
  for (const name of [...DYN_MOMENTS, POPUP_ENDED_EVENT]) {
    win.addEventListener(name, event => moments.push({ name, props: (event as CustomEvent).detail }));
  }
  const dynamic = "../src/public/leadgen/dynamic/";
  for (const path of ["client/registry", "l1/client/pack", "l7/client/pack", "l11/client/pack", "l12/client/pack"]) {
    await import(dynamic + path);
  }
  const host = win as typeof win & { __LG_DYN__: LgDynRuntime; [DYN_READY_GLOBAL]: Record<string, unknown> };
  const runtime = host.__LG_DYN__;
  let api!: LgDynEngineApi;
  runtime.register("navigation-probe", { boot(engine) { api = engine; } });
  const { LgEngine } = await vi.importActual<{ LgEngine: new (root: MiniNode, config: LgDynEngineApi["config"], preview: boolean) =>
    { init(): Promise<void> } }>("../src/public/leadgen/runtime/engine");
  await new LgEngine(root, config, true).init();
  await new Promise<void>(resolve => setImmediate(resolve));
  const screen = (index: number) => doc.querySelector('[data-lg-index="' + index + '"]')!;
  const dialog = () => doc.querySelector("[data-lg-dyn-popup-open]");
  return { api, runtime, moments, screen, dialog, ready: host[DYN_READY_GLOBAL],
    open() { runtime.actions[ACTION_OPEN_POPUP]!({ section: popup }); },
    back() { root.querySelector("[data-lg-back]")!.click(); },
    next() { screen(api.current()).querySelector("[data-lg-continue]")!.click(); },
    type(value: string) {
      const input = screen(api.current()).querySelector("[data-lg-input]")!;
      input.value = value;
      input.fire("input");
    },
    async deliveries(...wanted: DynMoment[]) {
      const cells = area.plan.flatMap(row => row.cells);
      return Promise.all(posts.filter(post => wanted.includes(post.envelope.moment)).map(async post => {
        const cell = cells.find(cell => cell.key === post.cells[0])!;
        const [wire] = await buildCellRequests(amp, cell, post, PRESETS.amplitude);
        return JSON.parse(wire!.body!).events[0] as { event_type: string; event_properties: Record<string, unknown> };
      }));
    },
  };
}

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

// Walk 6620ff0 controller.ts:546-549,1067,1106,1150,1168 and analytics.ts:1595-1599.
it("sends only the final typed answer after the page and all packs accept Continue", async () => {
  const page = await visit();
  const guard = vi.fn<() => false | undefined>(() => false);
  page.runtime.register("later-pack", { beforeNext: guard });
  page.type("draft");
  page.type("");
  page.next();
  expect(guard).not.toHaveBeenCalled();
  page.type("first choice");
  page.next();
  expect(guard).toHaveBeenCalledOnce();
  expect(page.api.current()).toBe(0);
  expect(page.moments.filter(m => m.name === "answer")).toEqual([]);
  expect(await page.deliveries("answer")).toEqual([]);
  page.type("more energy");
  guard.mockReturnValue(undefined);
  page.next();
  expect(page.api.current()).toBe(1);
  page.next();
  expect(page.moments.filter(m => m.name === "answer")).toHaveLength(1);
  expect(await page.deliveries("answer")).toMatchObject([{ event_type: "quiz_answer", event_properties: {
    step: "Walking goal", step_name: "Walking goal", step_number: 1, answer: "more energy",
  } }]);
});

it("holds a grouped input's field through a veto, including a later Back without submission", async () => {
  const page = await visit(true, { type: "NameFieldsGroup", question_id: "names", props: { fields: ["given", "family"] } });
  const guard = vi.fn<() => false | undefined>(() => false);
  page.runtime.register("later-pack", { beforeNext: guard });
  page.type("draft");
  page.next();
  expect(guard).toHaveBeenCalledOnce();
  expect(await page.deliveries("answer")).toEqual([]);
  page.type("Robin");
  guard.mockReturnValue(undefined);
  page.next();
  expect(page.api.current()).toBe(1);
  page.type("unsubmitted note");
  guard.mockReturnValue(false);
  page.next();
  await vi.advanceTimersByTimeAsync(0);
  page.back();
  await vi.advanceTimersByTimeAsync(0);
  expect(page.api.current()).toBe(0);
  expect(await page.deliveries("answer")).toMatchObject([{ event_properties: { answer: "Robin" } }]);
});

it("dispatches the email before the next screen even when the typed quiz answer waits for departure", async () => {
  const page = await visit(true, { type: "EmailInputQuestion", question_id: "mail", question_key: "email",
    internal_field: "address", answer_type: "string", required: true });
  page.type("walker@example.test");
  page.moments.length = 0;
  page.next();
  expect(page.moments.filter(m => ["email_given", "answer", "screen_seen"].includes(m.name)).map(m => m.name))
    .toEqual(["email_given", "answer", "screen_seen"]);
  expect(await page.deliveries("email_given", "answer")).toMatchObject([
    { event_type: "lead" }, { event_type: "quiz_answer", event_properties: { answer: "walker@example.test" } },
  ]);
});

it("redacts a private answer on the accepted move after a veto", async () => {
  const page = await visit(true, { type: "FreeTextQuestion", question_id: "private", question_key: "code",
    internal_field: "private_code", props: { dyn: { hidden_typing: { min_length: 8 }, secret: true } } });
  const guard = vi.fn<() => false | undefined>(() => false);
  page.runtime.register("later-pack", { beforeNext: guard });
  const marker = "fixture-private-value";
  page.type(marker);
  page.next();
  expect(page.api.current()).toBe(0);
  expect(page.moments.filter(m => m.name === "answer")).toEqual([]);
  guard.mockReturnValue(undefined);
  page.next();
  expect(page.api.current()).toBe(1);
  expect(page.moments.filter(m => m.name === "answer")).toMatchObject([
    { props: { question_key: "code", answer: "", answer_words: "", first_answer: true } },
  ]);
  const deliveries = await page.deliveries("answer");
  expect(deliveries).toHaveLength(1);
  expect(JSON.stringify(deliveries)).not.toContain(marker);
});

it("commits a named Continue to an earlier screen and a successful final-page submission", async () => {
  const page = await visit();
  page.api.goTo(1);
  page.type("earlier destination");
  page.api.next(quiz);
  expect(page.api.current()).toBe(0);
  page.api.goTo(2);
  page.type("finished");
  page.next();
  expect(page.screen(2).hidden).toBe(true);
  expect(await page.deliveries("answer")).toMatchObject([
    { event_properties: { answer: "earlier destination", step_name: "Membership" } },
    { event_properties: { answer: "finished", step_name: "Finish" } },
  ]);
});

// Walk controller.ts:1835-1836,1874-1875,1885 and analytics.ts:1672-1703.
// L9a-26 publishes the selection. This boundary starts at its real ready store.
it("reads the current ready plan for each Amplitude exit post (event-map rows 35-37)", async () => {
  const page = await visit();
  page.api.goTo(1);
  page.ready["ready:plan_type"] = "4_week";
  page.open();
  page.ready["ready:plan_type"] = "1_week";
  page.dialog()!.querySelector("[data-lg-dyn-popup-x]")!.click();
  page.ready["ready:plan_type"] = "12_week";
  page.open();
  page.ready["ready:plan_type"] = "4_week";
  page.dialog()!.querySelector("a")!.click();
  page.back();
  expect((await page.deliveries(...exits)).map(e => [e.event_type, e.event_properties.plan])).toEqual([
    ["exit_intent_shown", "4_week"], ["exit_intent_dismissed", "1_week"],
    ["exit_intent_shown", "12_week"], ["exit_intent_converted", "4_week"],
  ]);
});

it.each([false, true])("consumes the Back that closes a pop-up (converted %s), then allows the next Back", async converted => {
  const page = await visit();
  page.api.goTo(1);
  page.open();
  if (converted) {
    const action = page.dialog()!.querySelector("a")!;
    action.click();
    action.click();
  }
  page.back();
  await vi.advanceTimersByTimeAsync(0);
  expect(page.dialog()).toBeNull();
  expect(page.screen(1).hidden).toBe(false);
  expect(page.api.current()).toBe(1);
  const lifecycle = page.moments.filter(m => m.name.startsWith("popup_") || m.name === POPUP_ENDED_EVENT);
  expect(lifecycle.map(m => m.name)).toEqual(converted ? ["popup_shown", "popup_converted", POPUP_ENDED_EVENT] : ["popup_shown", "popup_closed"]);
  expect(lifecycle.at(-1)!.props).toMatchObject({ popup, reason: "back" });
  page.back();
  await vi.advanceTimersByTimeAsync(0);
  expect(page.api.current()).toBe(0);
});

it("preserves the existing local moments when the quote has no answer or exit cells", async () => {
  const page = await visit(false);
  page.runtime.register("later-pack", { beforeNext: () => false });
  page.type("draft");
  page.next();
  expect(page.api.current()).toBe(0);
  page.api.goTo(1);
  page.open();
  page.back();
  expect(page.moments.filter(m => ["answer", ...exits].includes(m.name)).map(m => m.name))
    .toEqual(["answer", "popup_shown", "popup_closed"]);
  expect(await page.deliveries("answer", ...exits)).toEqual([]);
});
