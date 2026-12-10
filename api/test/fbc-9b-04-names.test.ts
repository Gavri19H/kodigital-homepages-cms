import { afterEach, expect, it, vi } from "vitest";
import { mintPublicId } from "../src/leadgen/ids";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { buildPublicConfig } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import type { LgDynRuntime } from "../src/public/leadgen/dynamic/client/hooks";
import { buildCellRequests, type EventContext } from "../src/public/leadgen/dynamic/l11/server/build";
import type { Cell, Connector, ConnectorsArea } from "../src/public/leadgen/dynamic/l11/shared/model";
import { PRESETS } from "../src/public/leadgen/dynamic/l11/shared/presets";
import { projectConnectorsArea } from "../src/public/leadgen/dynamic/l11/shared/project";
import { flowArea } from "../src/public/leadgen/dynamic/l12/area";
import { SCREEN_REPORT_NAME } from "../src/public/leadgen/dynamic/l12/client/back";
import { LgStateStore } from "../src/public/leadgen/runtime/state";
import { makeResolved } from "./helpers/leadgen-analytics-harness";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

const quiz = mintPublicId("section"), paywall = mintPublicId("section");
const design = getFunnelDesign("default");
const questions: LeadgenComponentNode[] = [
  { type: "FreeTextQuestion", question_id: "who", internal_field: "field_one", question_key: "first_name",
    answer_type: "string", props: { label: "First name" } },
  { type: "ButtonAnswerGroup", question_id: "goal", internal_field: "field_two", question_key: "primary_goal",
    answer_type: "enum", choices: [{ label: "More energy", value: "health_energy", analytics_id: "energy" }] },
  { type: "EmailInputQuestion", question_id: "mail", internal_field: "field_three", question_key: "email", answer_type: "string" },
];
const parts: LeadgenComponentNode[] = ["summary", "detail"].map(question_id => ({
  type: "TextBlock", question_id, props: { role: "body", text: "Plan for {{v:person}}",
    dyn: { vars: { spans: { person: { var: "answer:first_name" } } } } },
}));
const amp: Connector = { id: crypto.randomUUID(), name: "Amplitude", kind: "web", preset: "amplitude",
  web: { method: "POST", body: "json", headers: [], url: "https://stand-in.test/amp" } };
const account: Connector = { id: crypto.randomUUID(), name: "Profile", kind: "app_account",
  app_account: { base_url: "https://stand-in.test/app" } };
const defaults = PRESETS.amplitude.defaultCells;
function amplitudeCell(cell: Omit<Cell, "key" | "connector_id">, rules: Cell["rules"] = {}): Cell {
  return { ...cell, key: cell.event, connector_id: amp.id, rules };
}
const savedIdCell = amplitudeCell({
  event: "explicit_id", rules: {}, fields: [{ name: "step", source: {
    template: "{{v:pick}}", spans: { pick: { var: "ready:m_screen_id" } },
  } }],
});
const area: ConnectorsArea = { v: 1, connectors: [amp, account], plan: [
  { moment: "quote_started", cells: [amplitudeCell(defaults.quote_started!.find(c => c.event === "page_view")!)] },
  { moment: "screen_seen", cells: [amplitudeCell(defaults.screen_seen![0]!), savedIdCell] },
  { moment: "answer", cells: [amplitudeCell(defaults.answer!.find(c => c.event === "quiz_answer")!, { parts: ["goal"] })] },
  { moment: "part_seen", cells: [amplitudeCell(defaults.part_seen![0]!, { screens: [paywall], parts: ["summary", "detail"] })] },
  { moment: "email_given", cells: [
    { ...PRESETS.app_account.defaultCells.email_given![0]!, key: "register", connector_id: account.id },
    { key: "profile", connector_id: account.id, event: "", op: "profile", rules: {}, fields:
      PRESETS.app_account.operations!.profile.fields.filter(f => ["firstName", "primaryGoal"].includes(f.name)) },
  ] },
] };

function resolvedQuote(screens: LeadgenComponentNode[][]) {
  const resolved = makeResolved([quiz, paywall].map(public_id => ({ public_id, content_version: 1 })));
  resolved.quote.public_id = mintPublicId("quote");
  resolved.funnel.public_id = mintPublicId("funnel");
  resolved.variant.public_id = mintPublicId("funnel_variant");
  resolved.sections.forEach(({ section }, i) => Object.assign(section, {
    section_name: i ? "Offer details" : "Intake", headline_text: i ? "Choose a plan" : "Welcome!",
    continue_mode: "button", content_json: JSON.stringify({ components: screens[i] }),
  }));
  return resolved;
}

class Observer {
  static visits: Observer[] = [];
  targets = new Set<MiniNode>();
  constructor(private notify: (entries: { target: MiniNode; isIntersecting: boolean; intersectionRatio: number }[]) => void,
    readonly options: { threshold: number }) { Observer.visits.push(this); }
  observe(node: MiniNode) { this.targets.add(node); }
  unobserve(node: MiniNode) { this.targets.delete(node); }
  disconnect() { this.targets.clear(); }
  view(ratio: number) {
    this.notify([...this.targets].map(target => ({ target, isIntersecting: true, intersectionRatio: ratio })));
  }
}

afterEach(() => { vi.unstubAllGlobals(); });

it("keeps the classic public config byte-identical when only the section name changes", () => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  const resolved = resolvedQuote([questions, []]);
  const classic = JSON.stringify(buildPublicConfig(resolved, design));
  resolved.sections[0]!.section.section_name = "Renamed in the CMS";
  expect(JSON.stringify(buildPublicConfig(resolved, design))).toBe(classic);
});

it.each([true, false])("delivers question, screen and finished part names (explicit Flow name: %s)", async explicit => {
  vi.resetModules();
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  Observer.visits = [];
  const resolved = resolvedQuote([questions, parts]);
  const connectors = projectConnectorsArea(area);
  const quote = { connectors, ...(explicit && { flow: flowArea.project({ v: 1, screens: [{ section: quiz, report_name: "Quiz intake" }] }) }) };
  resolved.dyn = { quote };
  const saved = JSON.stringify(quote);
  const config = buildPublicConfig(resolved, design);
  expect(JSON.stringify(resolved.dyn.quote)).toBe(saved);
  expect(config.dyn?.quote?.connectors).toEqual(connectors);

  const markup = [questions, parts].map((nodes, i) => '<section id="s' + i + '"' + (i ? ' hidden' : '') + '>' +
    renderSectionComponents(nodes, design) + '</section>').join("");
  const doc = Object.assign(miniDocument('<html lang="en"><body>' + markup + '<script id="lg-config"></script></body></html>'),
    { cookie: "", referrer: "" });
  doc.getElementById("lg-config")!.textContent = JSON.stringify(config);
  for (const node of doc.root.all()) Object.assign(node, { dataset: { lgDyn: node.getAttribute("data-lg-dyn") } });
  const win = Object.assign(new EventTarget(), { crypto, location: new URL("https://stand-in.test/funnel") });
  const host = (index: number) => doc.getElementById("s" + index)!;
  vi.stubGlobal("window", win);
  vi.stubGlobal("dispatchEvent", win.dispatchEvent.bind(win));
  vi.stubGlobal("document", doc);
  vi.stubGlobal("location", win.location);
  vi.stubGlobal("Element", MiniNode);
  vi.stubGlobal("Node", { TEXT_NODE: 3 });
  vi.stubGlobal("CSS", { escape: (id: string) => id });
  vi.stubGlobal("IntersectionObserver", Observer);
  const deliveries: Array<EventContext & { cells: string[] }> = [];
  const profiles: unknown[] = [];
  vi.stubGlobal("fetch", async (url: string, init: { method: string; body: string }) => {
    const body = JSON.parse(init.body);
    if (url === "/lg/dyn/events") deliveries.push(body);
    else if (url === account.app_account!.base_url + "/auth/register") {
      return Response.json({ success: true, data: { user: { id: "fixture", email: body.email }, accessToken: "fixture" } });
    } else if (url === account.app_account!.base_url + "/users/profile" && init.method === "PUT") profiles.push(body);
    else throw new Error("Unexpected stand-in request " + url);
    return Response.json({ success: true });
  });

  // Load source packs in serving order, including the real resolver, emitters, queue and account sender.
  const dynamic = "../src/public/leadgen/dynamic/";
  for (const path of ["client/registry", "l1/client/pack", "l11/client/pack", "l11/client/pack-pixels", "l11/client/pack-account", "l12/client/pack"]) {
    await import(dynamic + path);
  }
  const runtime = (win as typeof win & { __LG_DYN__: LgDynRuntime }).__LG_DYN__;
  const store = new LgStateStore({ now: Date.now, storage: { get: () => null, set() {}, remove() {}, keys: () => [] } });
  let current = 0;
  runtime.c("boot", { config, current: () => current, answers: () => store.answerValues(), sectionEl: i => host(i) as never, goTo() {}, next() {} });
  await Promise.resolve();
  const step = explicit ? "Quiz intake" : "Intake";
  expect(runtime.vars(SCREEN_REPORT_NAME)).toBe(step);

  function answer(id: string, value: string) {
    const q = config.sections[0]!.components.find(c => c.question_id === id)!;
    store.recordUserAnswer(q.internal_field!, value, { question_id: q.question_id, section_public_id: quiz });
    runtime.c("answer", q.question_key!, value);
  }
  function navigate(to: number) {
    const from = current;
    current = to;
    host(from).hidden = true;
    runtime.c("screenLeave", from, config.sections[from]!);
    host(to).hidden = false;
    runtime.c("screenEnter", to, config.sections[to]!, host(to) as never);
  }
  answer("who", "Robin");
  answer("goal", "health_energy");
  answer("mail", "robin@example.test");
  runtime.c("beforeNext", 0);
  await vi.waitFor(() => expect(profiles).toEqual([{ firstName: "Robin", primaryGoal: "health_energy" }]));
  expect(deliveries.find(d => d.envelope.moment === "answer")?.envelope.props.question_key).toBe("primary_goal");

  navigate(1);
  expect(runtime.vars(SCREEN_REPORT_NAME)).toBe("Offer details");
  const visible = () => host(1).querySelectorAll(".lg-text-body").map(el => el.textContent);
  expect(visible()).toEqual(["Plan for Robin", "Plan for Robin"]);
  const visit = Observer.visits[0]!;
  expect(visit.options.threshold).toBe(0.3);
  expect(visit.targets.size).toBe(2);
  visit.view(0.29);
  expect(deliveries.filter(d => d.envelope.moment === "part_seen")).toHaveLength(0);
  visit.view(0.3);
  visit.view(0.95);
  navigate(0);
  expect(visit.targets.size).toBe(0);
  navigate(1);
  Observer.visits[1]!.view(0.7);

  const ampPosts = new Map<string, Record<string, unknown>[]>();
  for (const delivery of deliveries) {
    for (const key of delivery.cells) {
      const cell = area.plan.flatMap(row => row.cells).find(c => c.key === key)!;
      const [request] = await buildCellRequests(amp, cell, delivery, PRESETS.amplitude);
      const event = JSON.parse(request!.body!).events[0];
      const rows = ampPosts.get(event.event_type) ?? [];
      rows.push(event.event_properties);
      ampPosts.set(event.event_type, rows);
    }
  }
  expect(ampPosts.get("page_view")?.map(p => p.step)).toEqual([step]);
  expect(ampPosts.get("step_viewed")?.map(p => [p.step, p.step_index])).toEqual([
    [step, 1], ["Offer details", 2], [step, 1], ["Offer details", 2],
  ]);
  expect(ampPosts.get("quiz_answer")).toMatchObject([{ step, step_name: step, step_number: 1, answer: "health_energy" }]);
  expect(ampPosts.get("paywall_section_viewed")?.map(p => [p.step, p.section])).toEqual([
    ["Offer details", "Plan for Robin"], ["Offer details", "Plan for Robin"],
  ]);
  expect(ampPosts.get("explicit_id")?.map(p => p.step)).toEqual([quiz, paywall, quiz, paywall]);
  expect(JSON.stringify(projectConnectorsArea(area))).toBe(JSON.stringify(connectors));
});
