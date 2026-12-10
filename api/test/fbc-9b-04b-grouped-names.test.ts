import { afterEach, expect, it, vi } from "vitest";
import { mintPublicId } from "../src/leadgen/ids";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { buildPublicConfig } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import type { LgDynRuntime } from "../src/public/leadgen/dynamic/client/hooks";
import { projectConnectorsArea, type PublicConnectorsPlan } from "../src/public/leadgen/dynamic/l11/shared/project";
import { GLOBAL_ACCOUNT } from "../src/public/leadgen/dynamic/shared/actions";
import type { LgPublicConfig } from "../src/public/leadgen/runtime/state";
import { makeResolved } from "./helpers/leadgen-analytics-harness";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

const design = getFunnelDesign("default");
const baseUrl = "https://stand-in.test/app";

function publicConfig(screens: LeadgenComponentNode[][], connectors?: PublicConnectorsPlan) {
  const resolved = makeResolved(screens.map(() => ({ public_id: mintPublicId("section"), content_version: 1 })));
  resolved.quote.public_id = mintPublicId("quote");
  resolved.funnel.public_id = mintPublicId("funnel");
  resolved.variant.public_id = mintPublicId("funnel_variant");
  resolved.sections.forEach(({ section }, index) => Object.assign(section, {
    continue_mode: "button", content_json: JSON.stringify({ components: screens[index] }),
  }));
  if (connectors) resolved.dyn = { quote: { connectors } };
  return buildPublicConfig(resolved, design);
}

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it.each([
  { questionKey: "first_name", fields: ["given", "family"], order: ["last", "first"] },
  { questionKey: "last_name", fields: undefined, order: ["first", "last"] },
] as const)("sends both stored name slots on the real answer moment for a group named $questionKey", async ({ questionKey, fields, order }) => {
  vi.resetModules();
  vi.useFakeTimers();
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  vi.stubGlobal("__LG_DYN__", true);
  const accountId = crypto.randomUUID();
  const plan = projectConnectorsArea({
    v: 1, connectors: [{ id: accountId, name: "Account", kind: "app_account", app_account: { base_url: baseUrl } }],
    plan: [{ moment: "answer", cells: [{
      key: "profile", connector_id: accountId, op: "profile", event: "", rules: {},
      fields: ["first_name", "last_name"].map(name => ({
        name, source: { template: "{{v:pick}}", spans: { pick: { var: "answer:" + name } } },
      })),
    }] }],
  });
  const screens: LeadgenComponentNode[][] = [[
    { type: "NameFieldsGroup", question_id: "contact", question_key: questionKey, props: fields ? { fields } : {} },
    { type: "ContinueButton", question_id: "continue" },
  ], []];
  const config = publicConfig(screens, plan);
  const markup = screens.map((nodes, i) => `<section data-lg-section data-lg-index="${i}"` +
    ` data-lg-section-id="${config.sections[i]!.section_public_id}"${i ? " hidden" : ""}>` +
    renderSectionComponents(nodes, design) + "</section>").join("");
  const doc = Object.assign(miniDocument('<html><body><main id="lg-funnel-root">' + markup +
    '</main><script id="lg-config"></script></body></html>'), { readyState: "loading", referrer: "", cookie: "" });
  doc.getElementById("lg-config")!.textContent = JSON.stringify(config);
  for (const node of doc.querySelectorAll("[data-question-id]")) Object.assign(node, { dataset: {} });
  const win = Object.assign(new EventTarget(), {
    crypto, location: new URL("https://stand-in.test/quote"),
    [GLOBAL_ACCOUNT]: { accessToken: "fixture", userId: "visitor", email: "visitor@example.test", isReturning: false },
    __LG_ENGINE__: undefined as { getAnswers(): Record<string, unknown> } | undefined,
    __LG_DYN__: undefined as LgDynRuntime | undefined,
  });
  vi.stubGlobal("window", win);
  vi.stubGlobal("location", win.location);
  vi.stubGlobal("document", doc);
  vi.stubGlobal("addEventListener", win.addEventListener.bind(win));
  vi.stubGlobal("dispatchEvent", win.dispatchEvent.bind(win));
  vi.stubGlobal("CSS", { escape: String });
  for (const name of ["Element", "HTMLElement", "HTMLInputElement"]) vi.stubGlobal(name, MiniNode);
  const fetch = vi.fn(async (_url: string, _init: { method: string; body: string }) => Response.json({ success: true }));
  vi.stubGlobal("fetch", fetch);
  const moments: unknown[] = [];
  win.addEventListener("answer", event => moments.push((event as CustomEvent).detail));

  for (const path of ["client/registry", "l1/client/pack", "l11/client/pack", "l11/client/pack-account"]) {
    await vi.importActual("../src/public/leadgen/dynamic/" + path);
  }
  const { LgEngine } = await vi.importActual<{
    LgEngine: new (root: MiniNode, config: LgPublicConfig, preview: boolean) => { init(): Promise<void> };
  }>("../src/public/leadgen/runtime/engine");
  await new LgEngine(doc.getElementById("lg-funnel-root")!, config, true).init();
  const names = { first: "Robin", last: "Chen" };
  for (const slot of order) {
    const input = doc.querySelector(`input[data-name-field="${slot}"]`)!;
    input.value = names[slot];
    input.fire("input");
  }
  expect(win.__LG_ENGINE__!.getAnswers()).toEqual({ [fields?.[0] ?? "first"]: "Robin", [fields?.[1] ?? "last"]: "Chen" });
  expect(win.__LG_DYN__!.vars("answer:q_contact")).toBe("Robin");
  doc.querySelector("[data-lg-continue]")!.click();
  expect(moments).toMatchObject([{ question_key: questionKey, answer: names[order[1]] }]);
  await vi.waitFor(() => expect(fetch.mock.calls.map(([url, init]) => ({
    url, method: init.method, body: JSON.parse(init.body),
  }))).toEqual([{ url: baseUrl + "/users/profile", method: "PUT", body: { first_name: "Robin", last_name: "Chen" } }]));
});

async function questionIndex(nodes: LeadgenComponentNode[]) {
  const { questionsFor } = await vi.importActual<{
    questionsFor(config: LgPublicConfig): { find(name: string): { field: string } };
  }>("../src/public/leadgen/dynamic/l1/client/resolve");
  return questionsFor(publicConfig([nodes]));
}

it("resolves named addresses, both two-ended slider types and operator-named groups to recorded fields", async () => {
  const index = await questionIndex([
    { type: "AddressAutocompleteQuestion", question_id: "address", question_key: "postcode", internal_field: "home",
      props: { fields: [{ field: "zip" }], maps: { fills: { zip: "postal" } } } },
    { type: "AddressAutocompleteQuestion", question_id: "work", question_key: "workplace", props: { fields: [{ field: "full_address" }] } },
    { type: "AddressAutocompleteQuestion", question_id: "delivery", question_key: "destination", internal_field: "shipping" },
    { type: "AddressAutocompleteQuestion", question_id: "location", question_key: "zip", internal_field: "office",
      props: { fields: [{ field: "city" }, { field: "zip" }], maps: { fills: { zip: "office_postcode" } } } },
    { type: "AddressAutocompleteQuestion", question_id: "old", question_key: "old_address", props: { fields: ["street", "city"] } },
    { type: "QuestionGrid", question_id: "grid", children: [
      { type: "NumberRangeQuestion", question_id: "range", question_key: "budget", internal_field: "amount",
        props: { slider_type: "dual_range" } },
      { type: "NumberRangeQuestion", question_id: "interval", question_key: "duration", internal_field: "hours",
        props: { slider_type: "from_to" } },
      { type: "NumberRangeQuestion", question_id: "limit", question_key: "max",
        props: { slider_type: "from_to" } },
    ] },
    { type: "NameFieldsGroup", question_id: "custom", question_key: "contact", props: { fields: ["personal", "surname"] } },
    { type: "NameFieldsGroup", question_id: "raw", question_key: "second_part", props: { fields: ["first_part", "second_part"] } },
    { type: "NameFieldsGroup", question_id: "slot", question_key: "last", props: { fields: ["preferred", "family_key"] } },
    { type: "NameFieldsGroup", question_id: "legacy", question_key: "legacy_name", internal_field: "combined" },
  ]);
  for (const [name, expected] of Object.entries({
    postcode: "postal", q_address: "postal", workplace: "work", destination: "shipping_street",
    zip: "office_postcode", q_location: "office_city", old_address: "old_street", q_old: "old_street",
    budget: "amount_min", duration: "hours_min", max: "limit_max", q_limit: "limit_min",
    contact: "personal", second_part: "second_part", q_raw: "first_part", last: "family_key", legacy_name: "combined",
  })) expect(index.find(name).field, name).toBe(expected);
});

it("keeps explicit question names and single-field storage keys ahead of a group's companion name", async () => {
  const group: LeadgenComponentNode = { type: "NameFieldsGroup", question_id: "name", question_key: "first_name",
    props: { fields: ["given", "family"] } };
  for (const [questionKey, field] of [["last_name", "other_surname"], ["nickname", "last_name"]] as const) {
    const single: LeadgenComponentNode = { type: "FreeTextQuestion", question_id: "single", question_key: questionKey, internal_field: field };
    for (const nodes of [[group, single], [single, group]]) {
      const index = await questionIndex(nodes);
      expect(index.find("first_name").field).toBe("given");
      expect(index.find("last_name").field).toBe(field);
      expect(index.find("q_single").field).toBe(field);
    }
  }
});
