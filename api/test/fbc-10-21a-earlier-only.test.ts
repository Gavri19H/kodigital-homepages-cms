import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { renderVarPickerButton, VAR_PICKER_SCRIPT } from "../src/admin/leadgen/dynamic/var-picker";
import admin from "../src/admin/router";
import type { LeadgenSectionContent } from "../src/public/leadgen/components/content-schema";
import * as foundation from "../src/public/leadgen/dynamic/f";
import * as l1 from "../src/public/leadgen/dynamic/l1";
import { __resetDynamicRegistryForTests, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { call, createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";

type Entity = { public_id: string };
type Screen = Entity & { content_json: LeadgenSectionContent };
type Funnel = Entity & { variants: Entity[] };
type Quote = Entity & { funnels: Funnel[] };
const api = "/api/admin/leadgen/";
let db: SqliteDb;

beforeEach(() => {
  db = createDb();
  __resetDynamicRegistryForTests();
  registerDynamicLanes([foundation, l1]);
});
afterEach(() => {
  db.close();
  __resetDynamicRegistryForTests();
});

async function request<T>(method: string, path: string, body?: unknown, status = 200): Promise<T> {
  const reply = await call(db, method, api + path, body);
  expect(reply.status, method + " " + path + " " + JSON.stringify(reply.json)).toBe(status);
  return reply.json as T;
}

function screen(key: string) {
  return request<Screen>("POST", "sections", {
    section_name: key, headline_text: key, activity: "quote_funnel", vertical: "finance",
    content_json: { components: [
      { type: "QuestionHeadline", question_id: "heading", bind: "section_headline" },
      { type: "TextBlock", question_id: "intro", props: { text: "Your plan" } },
      { type: "NumberInputQuestion", question_id: key, question_key: key, internal_field: key,
        answer_type: "number", props: { label: key } },
      { type: "TextBlock", question_id: "summary", props: { text: "Summary" } },
    ] },
  }, 201);
}

function setPages(variant: Entity, screens: Screen[]) {
  return request("PUT", "variants/" + variant.public_id, {
    pages: screens.map(s => ({ slots: [{ kind: "fixed", section_id: s.public_id }] })),
  });
}

async function quote(name: string, shared: Screen | null, ...screens: Screen[]) {
  const q = await request<Quote>("POST", "quotes", {
    quote_name: name, activity: "quote_funnel", verticals: ["finance"],
  }, 201);
  if (shared) await request("PUT", "quotes/" + q.public_id + "/shared-page", { sections: [{ section_id: shared.public_id }] });
  await setPages(q.funnels[0]!.variants[0]!, screens);
  return q;
}

function picker(openingQuote: Entity) {
  // Studio widgets can retain the quote they were opened from while the preview changes.
  const document = miniDocument('<html><head></head><body><select data-frame-pick-quote></select>' +
    '<select data-frame-pick-funnel></select><select data-frame-pick-variant></select>' +
    '<div data-lg-quote-id="' + openingQuote.public_id + '"><textarea id="copy"></textarea>' +
    renderVarPickerButton("copy", openingQuote.public_id) + '<input id="lg-section-headline">' +
    renderVarPickerButton("lg-section-headline") + '</div></body></html>');
  let current: Screen;
  let selectedId: string;
  const studio = {
    state: () => ({ public_id: current.public_id, content: current.content_json }),
    selected: () => current.content_json.components.find(part => part.question_id === selectedId) ?? null,
  };
  for (const field of document.querySelectorAll("textarea, input")) {
    Object.assign(field, {
      selectionStart: null, selectionEnd: null,
      insertAdjacentElement: (_position: string, row: MiniNode) => field.parentNode!.appendChild(row),
      dispatchEvent: (event: Event) => field.fire(event.type),
    });
  }
  const bindings = env(db);
  const fetch = (url: string, init?: RequestInit) => admin.request(url, init, bindings);
  runInNewContext(VAR_PICKER_SCRIPT, { document, window: { __LG_INSPECTOR__: { studio } }, fetch, Event });
  const dialog = document.querySelector("dialog")!;
  Object.assign(dialog, { showModal: () => dialog.setAttribute("open", ""), close: () => dialog.removeAttribute("open") });
  const group = (title: string) => dialog.querySelectorAll("fieldset").find(el => el.querySelector("legend")?.textContent === title);
  const answers = () => group("Earlier answers")?.querySelectorAll("button") ?? [];
  const labels = () => answers().map(row => row.firstChild!.textContent);
  return {
    document, group, answers, labels,
    preview(q?: Entity, funnel?: Entity, variant?: Entity) {
      for (const [key, entity] of [["quote", q], ["funnel", funnel], ["variant", variant]] as const) {
        const select = document.querySelector("[data-frame-pick-" + key + "]")!;
        const option = document.createElement("option");
        option.value = entity?.public_id ?? "";
        select.appendChild(option);
        select.value = option.value;
        select.fire("change");
      }
    },
    async open(section: Screen, partId = "intro", target = "copy") {
      if (dialog.hasAttribute("open")) dialog.querySelector("[data-dyn-var-close]")!.click();
      current = section;
      selectedId = partId;
      document.querySelector('[data-dyn-var-target="' + target + '"]')!.click();
      expect(dialog.hasAttribute("open")).toBe(true);
      await vi.waitFor(() => expect(dialog.querySelector('[role="status"]')!.textContent).toBe(""));
      return labels();
    },
  };
}

it("offers only age on screen two, then age and weight in order on screen three", async () => {
  // Create in reverse order. The operator's placements determine the menu order.
  const goal = await screen("goal"), weight = await screen("weight"), age = await screen("age");
  const plan = await quote("Plan", age, weight, goal);
  await markNewerEngine(db, plan.funnels[0]!.public_id); // CR-S2-8: saved values (calculations) are newer-engine features
  await request("PUT", "dyn/l1/variables?quote_id=" + plan.public_id, {
    v: 1, calcs: [{ id: "c1", label: "Score", tree: { num: 3 } }],
    timers: [{ id: "t1", label: "Countdown", start: "@price_list", seconds: 30 }], samples: {},
  });
  for (const param of ["section_id", "section"]) {
    const raw = await request<{ groups: { group: string; items: { id: string }[] }[] }>("GET",
      "dyn/variables?quote_id=" + plan.public_id + "&" + param + "=" + weight.public_id + "&before=intro");
    expect(raw.groups.find(group => group.group === "Answers")!.items.map(item => item.id)).toEqual(["answer:age"]);
  }

  const ui = picker(plan);
  ui.preview(plan);
  expect(await ui.open(weight)).toEqual(["age"]);
  expect(ui.group("Calculations")?.textContent).toContain("Score");
  expect(ui.group("Timers")?.textContent).toContain("Countdown");
  expect(ui.group("Ready-made")?.textContent).toContain("Today");
  const search = ui.document.querySelector('dialog input[type="search"]')!;
  search.value = "goal";
  search.fire("input");
  expect(ui.labels()).toEqual([]);
  expect(await ui.open(goal)).toEqual(["age", "weight"]);
  expect(await ui.open(age)).toEqual([]);
});

it("uses the preview quote or the earliest placement across quotes and keeps an inserted weight chip", async () => {
  const age = await screen("age"), weight = await screen("weight"), goal = await screen("goal");
  const long = await quote("Full plan", age, weight, goal);
  const short = await quote("Short plan", age, goal);
  const ui = picker(long);
  ui.preview(long);
  expect(await ui.open(goal)).toEqual(["age", "weight"]);
  ui.answers()[1]!.click();
  const field = ui.document.getElementById("copy")!;
  for (const preview of [short, undefined]) {
    ui.preview(preview);
    expect(await ui.open(goal)).toEqual(["age"]);
    expect(field.value).toBe("{{v:s1}}");
    expect(field.getAttribute("data-dyn-spans")).toBe('{"s1":{"var":"answer:weight"}}');
    expect(ui.document.querySelector(".badge")?.textContent).toBe("weight");
  }
});

it("keeps an answer given before the target on both paths even when its screen changes position", async () => {
  const age = await screen("age"), weight = await screen("weight"), goal = await screen("goal");
  const full = await quote("Full plan", null, weight, age, goal);
  await quote("Short plan", null, age, goal, weight);
  const ui = picker(full);
  ui.preview();
  expect(await ui.open(goal)).toEqual(["age"]);
});

it("uses the funnel and variant selected in the preview bar within a single quote", async () => {
  const age = await screen("age"), weight = await screen("weight"), goal = await screen("goal");
  const plan = await quote("Plan", age, weight, goal);
  const full = plan.funnels[0]!, original = full.variants[0]!;
  const short = await request<Funnel>("POST", "quotes/" + plan.public_id + "/funnels", { funnel_name: "Short" }, 201);
  await setPages(short.variants[0]!, [goal, weight]);
  const ui = picker(plan);
  ui.preview(plan, full);
  expect(await ui.open(goal)).toEqual(["age", "weight"]);
  ui.preview(plan, short);
  expect(await ui.open(goal)).toEqual(["age"]);

  const experiment = await request<Entity>("POST", "funnels/" + full.public_id + "/experiments", {}, 201);
  await request("POST", "experiments/" + experiment.public_id + "/start", {});
  const fork = await request<Entity>("POST", "variants/" + original.public_id + "/fork", {}, 201);
  await setPages(fork, [goal, weight]);
  ui.preview(plan, full, original);
  expect(await ui.open(goal)).toEqual(["age", "weight"]);
  ui.preview(plan, full, fork);
  expect(await ui.open(goal)).toEqual(["age"]);
});

it("orders library placements by the page and slot the visitor sees", async () => {
  const age = await screen("age"), weight = await screen("weight"), goal = await screen("goal");
  const height = await screen("height");
  const plan = await quote("Plan", null, age, weight, goal);
  await request("POST", "funnels/" + plan.funnels[0]!.public_id + "/place-section", {
    section_id: height.public_id, page: 1, as: "same",
  });
  const ui = picker(plan);
  ui.preview(plan);
  expect(await ui.open(height)).toEqual(["age"]);
  expect(await ui.open(goal)).toEqual(["age", "height", "weight"]);
});

it("uses the bound headline or selected text position and excludes a question moved below the text", async () => {
  const age = await screen("age"), weight = await screen("weight");
  const plan = await quote("Plan", age, weight);
  const ui = picker(plan);
  ui.preview(plan);
  expect(await ui.open(weight, "summary")).toEqual(["age", "weight"]);
  expect(await ui.open(weight, "summary", "lg-section-headline")).toEqual(["age"]);
  const parts = weight.content_json.components;
  parts.push(...parts.splice(parts.findIndex(part => part.question_id === "weight"), 1));
  expect(await ui.open(weight, "summary")).toEqual(["age"]);
  expect(await ui.open({ ...weight, public_id: "" }, "summary")).toEqual([]);
  expect(ui.group("Answers")).toBeUndefined();
  expect(ui.group("Earlier answers")).toBeUndefined();
  expect(ui.group("Ready-made")?.textContent).toContain("Today");
});
