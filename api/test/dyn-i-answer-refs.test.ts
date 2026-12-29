import { createContext, runInContext } from "node:vm";
import { expect, it, onTestFinished, vi } from "vitest";
import admin from "../src/admin/router";
import { mintPublicId } from "../src/leadgen/ids";
import type { PublicSectionComponent } from "../src/public/leadgen/config-dto";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { LG_DYN_ENGINE_JS } from "../src/public/leadgen/dynamic/client/dyn-engine.generated";
import { readVariableSamples } from "../src/public/leadgen/dynamic/l1/samples";
import { resolveSource, type EventContext } from "../src/public/leadgen/dynamic/l11/server/build";
import type { PublicConnectorsPlan } from "../src/public/leadgen/dynamic/l11/shared/project";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { DYN_READY_GLOBAL, GLOBAL_ACCOUNT, GLOBAL_TEXT } from "../src/public/leadgen/dynamic/shared/actions";
import { ctxCapture } from "./helpers/leadgen-analytics-harness";
import { miniDocument, MiniNode } from "./helpers/mini-dom";
import { createDb, env } from "./helpers/x06-a2-sqlite";

const quote = mintPublicId("quote");
const weight: PublicSectionComponent = {
  type: "NumberInputQuestion", question_id: "m6grid::homeowner", internal_field: "mass", props: { label: "Weight" },
  dyn: { units: { pair: "kg_lbs", base: "kg", alt: "lbs", factor: 2.205 } },
};
const weightRef = "answer:q_m6grid__homeowner_39aa48";
const pin: PublicSectionComponent = {
  type: "FreeTextQuestion", question_id: "pin", internal_field: "private_field", props: { label: "Password" },
  dyn: { hidden_typing: { min_length: 1 }, secret: true },
};
const pick = (ref: string, format?: string) => ({ template: "{{v:p}}", spans: { p: { var: ref, format } } });

function page(parts: PublicSectionComponent[], answers: Record<string, unknown>, plan?: PublicConnectorsPlan) {
  const config = { quote_id: quote, sections: [{ section_public_id: "screen", components: parts }],
    dyn: { quote: { connectors: plan } } };
  const doc = Object.assign(miniDocument('<html><head></head><body><script id="lg-config"></script><section><input data-question-id="pin" data-lg-input></section></body></html>'),
    { cookie: "", referrer: "" });
  doc.getElementById("lg-config")!.textContent = JSON.stringify(config);
  const input = Object.assign(doc.querySelector("input")!, { dataset: {} });
  const createElement = doc.createElement;
  doc.createElement = tag => {
    const element = createElement(tag);
    Object.defineProperty(element, "id", { set: (id: string) => element.setAttribute("id", id) });
    return element;
  };
  Object.assign(doc.head!, { append: (node: MiniNode) => doc.head!.appendChild(node) });
  const session = new Map<string, string>();
  const ready: Record<string, unknown> = {};
  const fetch = vi.fn(async (_url: string, _init: { method: string; body: string }) => new Response('{"success":true}'));
  const win = Object.assign(new EventTarget(), {
    [DYN_READY_GLOBAL]: ready, [GLOBAL_ACCOUNT]: { userId: "visitor", accessToken: "fixture", email: "visitor@example.com" },
    location: new URL("https://quote.example/"), sessionStorage: {
      getItem: (key: string) => session.get(key) ?? null, setItem: (key: string, value: string) => session.set(key, value),
      removeItem: (key: string) => session.delete(key),
    },
  });
  const warn = vi.fn();
  onTestFinished(() => expect(warn).not.toHaveBeenCalled());
  const vm = createContext({ window: win, document: doc, navigator: { language: "en-US" }, fetch, TextEncoder, crypto,
    CSS: { escape: String }, console: { warn }, AbortController, setTimeout, clearTimeout, CustomEvent,
    dispatchEvent: win.dispatchEvent.bind(win), Element: MiniNode, HTMLElement: MiniNode, Node: { TEXT_NODE: 3 } });
  const runtime = runInContext(LG_DYN_ENGINE_JS + "\nwindow.__LG_DYN__", vm);
  for (const [name, pack] of Object.entries(LG_DYN_PACKS)) {
    if (name === "l1" || (plan && (name === "l11" || name.startsWith("l11-"))) ||
        (parts.some(part => part.dyn?.secret) && name === "l2-secret")) runInContext(pack.js, vm);
  }
  runtime.c("boot", { config, answers: () => answers, current: () => 0, sectionEl: () => doc.querySelector("section") });
  return { runtime, input, ready, session, fetch,
    text: runInContext("window." + GLOBAL_TEXT, vm) as { fill(raw: string, spans: ReturnType<typeof pick>["spans"]): string } };
}

it("keeps a text pick and a chart start at 92 after an Analytics label is added", async () => {
  ensureDynamicRegistered();
  const bindings = placedQuestions([weight]);
  const listed = await admin.request("/api/admin/leadgen/dyn/variables?quote_id=1", {}, bindings);
  const { groups } = await listed.json() as { groups: { group: string; items: { id: string }[] }[] };
  const picked = groups.find(group => group.group === "Answers")!.items.map(item => item.id);
  expect(picked).toEqual([weightRef]);
  const ref = picked[0]!;
  const { linePoints } = await vi.importActual<{
    linePoints(ctx: { props: { start: { var: string }; end: { num: number } };
      value(ref: { var: string } | { num: number }): number | undefined }): Array<{ value: number }>;
  }>("../src/public/leadgen/dynamic/l6/client/line");
  for (const component of [weight, { ...weight, question_key: "current_weight" }]) {
    const visitor = page([component], { mass: 92 });
    const points = linePoints({ props: { start: { var: ref }, end: { num: 78 } },
      value: ref => "num" in ref ? ref.num : visitor.runtime.vars(ref.var) });
    expect([visitor.text.fill("Weight {{v:p}}", pick(ref).spans), points[0]?.value]).toEqual(["Weight 92", 92]);
  }
});

it("keeps the original field of an id-based pick for a newly labelled multi-field question", () => {
  const range = { type: "NumberRangeQuestion", question_id: "budget", question_key: "range", internal_field: "budget_field",
    props: { slider_type: "from_to" } };
  expect(page([range], { budget_field_min: 0, budget_field_max: 20 }).runtime.vars("answer:q_budget")).toBe(0);
});

it("converts id-picked choices and visitor units in the connector's server cell", () => {
  const goal = { type: "ButtonAnswerGroup", question_id: "goal", internal_field: "choice", props: {},
    choices: [{ value: "lose", label: "Lose weight", analytics_id: "lose" }] };
  const refs = ["answer:q_goal", weightRef];
  const visitor = page([goal, weight], { choice: "lose", mass: 92 }, {
    m: { button_tapped: [{ c: "s", k: "measurements", v: refs, formatRefs: refs }] },
  });
  visitor.ready["ready:unit_mass"] = "alt";
  visitor.runtime.emit("button_tapped", {});
  const [url, init] = visitor.fetch.mock.calls[0]!;
  expect(url).toBe("/lg/dyn/events");
  const sent: EventContext = JSON.parse(init.body);
  expect([resolveSource(pick(refs[0]!, "words"), sent), resolveSource(pick(weightRef, "unit_visitor"), sent)])
    .toEqual(["Lose weight", "203 lbs"]);
});

it.each([
  ["keyless private input", pin],
  ["labelled private input", { ...pin, question_key: "password" }],
  ["ordinary stored answer", { ...pin, dyn: undefined }],
] as const)("finds an id-picked password for the profile PUT (%s)", async (_which, component) => {
  const ref = "answer:q_pin";
  const typed = "example-from-visitor";
  const hidden = component.dyn?.secret;
  const visitor = page([component], hidden ? {} : { private_field: typed }, {
      app: { base_url: "https://account.example" }, m: { button_tapped: [
        { c: "app", k: "password", op: "set_password", f: [{ n: "password", s: pick(ref) }] },
        { c: "s", k: "event", v: [ref] },
      ] },
    });
  if (hidden) {
    visitor.input.value = typed;
    visitor.input.fire("input");
    expect(visitor.runtime.vars(ref)).toBeUndefined();
  }
  visitor.runtime.emit("button_tapped", {});
  await new Promise<void>(resolve => setImmediate(resolve));
  const calls = visitor.fetch.mock.calls;
  const profile = calls.filter(([url]) => url === "https://account.example/users/profile");
  expect(profile.map(([, init]) => [init.method, JSON.parse(init.body)])).toEqual([["PUT", { password: typed }]]);
  if (hidden) {
    expect(calls.filter(([url]) => url === "/lg/dyn/events").map(([, init]) => JSON.parse(init.body).values)).toEqual([{}]);
    expect(JSON.stringify([...visitor.session])).not.toContain(typed);
  }
});

function placedQuestions(components: object[]) {
  const sql = createDb("0084");
  onTestFinished(() => sql.close());
  const bindings = env(sql);
  sql.prepare("INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json) VALUES (1, ?, 'Test', 'quote_funnel', '[]')").run(quote);
  sql.prepare("INSERT INTO leadgen_sections (id, public_id, section_name, activity, vertical, headline_text, content_json) VALUES (1, ?, 'Test', 'quote_funnel', 'life', 'Test', ?)")
    .run(mintPublicId("section"), JSON.stringify({ components }));
  sql.prepare("INSERT INTO leadgen_funnel_variant_sections (quote_id, section_id, position) VALUES (1, 1, 1)").run();
  return bindings;
}

it("resolves both names to the same saved sample, keeping one answer in the picker", async () => {
  const bindings = placedQuestions([{ ...weight, question_key: "current_weight" }]);
  for (const name of [weightRef, "answer:current_weight"]) {
    const scope = await readVariableSamples(bindings.DB, 1, { v: 1, samples: { [name]: 0 }, timers: [], calcs: [] }, Date.now());
    expect([scope.resolve(weightRef), scope.resolve("answer:current_weight")]).toEqual([0, 0]);
    expect(scope.answers.map(answer => answer.id)).toEqual(["answer:current_weight"]);
  }
});

it("clears a labelled sample without losing the original answer id used in saved text", async () => {
  ensureDynamicRegistered();
  const bindings = placedQuestions([{ ...weight, question_key: "current_weight" }, {
    type: "TextBlock", question_id: "summary", props: { text: "Weight {{v:p}}", dyn: { vars: { spans: pick(weightRef).spans } } },
  }]);
  const url = "/api/admin/leadgen/dyn/l1/variables?quote_id=1";
  const put = async (samples: Record<string, number>) => admin.request(url, {
    method: "PUT", headers: { "Content-Type": "application/json", "X-L1-Revision": (await admin.request(url, {}, bindings)).headers.get("X-L1-Revision")! }, body: JSON.stringify({ v: 1, calcs: [], timers: [], samples }),
  }, bindings, ctxCapture().ctx);
  expect((await put({ "answer:current_weight": 92 })).status).toBe(200);
  const response = await put({});
  expect(response.status).toBe(200);
  const get = (suffix: string) => admin.request("/api/admin/leadgen/dyn/l1/variables?quote_id=1" + suffix, {}, bindings, ctxCapture().ctx);
  expect((await (await get("")).json() as { settings: { samples: object } }).settings.samples).toEqual({});
  const refs = await (await get("&answer_refs=1")).json() as { groups: { items: { id: string; questionId: string }[] }[] };
  for (const id of [weightRef, "answer:current_weight"]) {
    expect(refs.groups[0]!.items).toContainEqual(expect.objectContaining({ id, questionId: weight.question_id }));
  }
});

const publicPin = { type: "FreeTextQuestion", question_id: "public", question_key: "q_pin", internal_field: "public_field",
  props: { label: "Public answer" } };

it.each([true, false])("gives a public analytics key precedence over a hidden id in connector cells (public first %s)", first => {
  const parts = first ? [publicPin, pin] : [pin, publicPin];
  const visitor = page(parts, { public_field: "Visible" }, {
    m: { button_tapped: [{ c: "s", k: "selected", v: ["answer:q_pin"] }] },
  });
  visitor.input.value = "private input";
  visitor.input.fire("input");
  visitor.runtime.emit("button_tapped", {});
  const sent: EventContext = JSON.parse(visitor.fetch.mock.calls[0]![1].body);
  expect(sent.values).toEqual({ "answer:q_pin": "Visible" });
});

it("sets the picked question's password when its id alias also names another input's private storage field", async () => {
  const privateQuestion = { ...pin, internal_field: "q_public" };
  const chosen = { ...publicPin, question_key: undefined };
  const visitor = page([privateQuestion, chosen], { public_field: "chosen value" }, {
    app: { base_url: "https://account.example" }, m: { button_tapped: [
      { c: "app", k: "password", op: "set_password", f: [{ n: "password", s: pick("answer:q_public") }] },
    ] },
  });
  visitor.input.value = "different private value";
  visitor.input.fire("input");
  visitor.runtime.emit("button_tapped", {});
  await new Promise<void>(resolve => setImmediate(resolve));
  expect(visitor.fetch.mock.calls.map(([, init]) => JSON.parse(init.body))).toEqual([{ password: "chosen value" }]);
});

it("keeps a public analytics key out of the hidden list when it shadows a secret id", async () => {
  ensureDynamicRegistered();
  const bindings = placedQuestions([{ ...pin, question_key: "private_pin", props: { ...pin.props, dyn: pin.dyn } }, publicPin]);
  // INT-F10 ruling: no-op save writes nothing. With no row the empty default stores nothing, so
  // this quote already has connector settings (stored before its hidden-answers list existed).
  await bindings.DB.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (?, ?, ?)")
    .bind(1, "connectors", JSON.stringify({ v: 1, connectors: [], plan: [] })).run();
  const response = await admin.request("/api/admin/leadgen/dyn/l11/quotes/" + quote + "/connectors", {
    method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ v: 1, connectors: [], plan: [] }),
  }, bindings, ctxCapture().ctx);
  expect(response.status).toBe(200);
  const row = await bindings.DB.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id = ? AND area = ?")
    .bind(1, "connectors").first<{ json: string }>();
  expect(JSON.parse(row!.json).secret_answers).toEqual(["private_pin"]);
});

it("saves the id of a keyless hidden-typing question in the quote's hidden-answers list", async () => {
  ensureDynamicRegistered();
  const bindings = placedQuestions([{ ...pin, props: { ...pin.props, dyn: pin.dyn } }]);
  // INT-F10 ruling: no-op save writes nothing. With no row the empty default stores nothing, so
  // this quote already has connector settings (stored before its hidden-answers list existed).
  await bindings.DB.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (?, ?, ?)")
    .bind(1, "connectors", JSON.stringify({ v: 1, connectors: [], plan: [] })).run();
  const saved = await admin.request("/api/admin/leadgen/dyn/l11/quotes/" + quote + "/connectors", {
    method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ v: 1, connectors: [], plan: [] }),
  }, bindings, ctxCapture().ctx);
  expect(saved.status).toBe(200);
  const row = await bindings.DB.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id = ? AND area = ?")
    .bind(1, "connectors").first<{ json: string }>();
  expect(JSON.parse(row!.json).secret_answers).toEqual(["q_pin"]);
});

it("supplies the Studio with the same units and name for both saved refs", async () => {
  ensureDynamicRegistered();
  const bindings = placedQuestions([{ ...weight, question_key: "current_weight",
    props: { label: "Weight", dyn: { units: { pair: "kg_lbs" } } } }]);
  const response = await admin.request("/api/admin/leadgen/dyn/l1/variables?quote_id=1&answer_refs=1", {}, bindings);
  const catalog = await response.json() as { groups?: { items: { id: string; label: string; units?: { pair: string } }[] }[] };
  expect(catalog.groups?.[0]?.items.map(({ id, label, units }) => [id, label, units?.pair])).toEqual([
    ["answer:current_weight", "Weight", "kg_lbs"], [weightRef, "Weight", "kg_lbs"],
  ]);
});
