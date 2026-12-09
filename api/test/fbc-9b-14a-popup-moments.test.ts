import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import admin from "../src/admin/router";
import { mintPublicId } from "../src/leadgen/ids";
import type { LgDynEngineApi, LgDynRuntime } from "../src/public/leadgen/dynamic/client/hooks";
import type { Cell, CellRules, Connector, ConnectorsArea, PlanRow } from "../src/public/leadgen/dynamic/l11/shared/model";
import { projectConnectorsArea, type PublicConnectorsPlan } from "../src/public/leadgen/dynamic/l11/shared/project";
import { validateConnectorsForSave } from "../src/public/leadgen/dynamic/l11/shared/validate";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { ACTION_CLOSE_POPUP, ACTION_OPEN_POPUP } from "../src/public/leadgen/dynamic/shared/actions";
import type { DynEventEnvelope } from "../src/public/leadgen/dynamic/shared/moments";
import { ctxCapture } from "./helpers/leadgen-analytics-harness";
import { miniDocument, MiniNode } from "./helpers/mini-dom";
import { createDb, env } from "./helpers/x06-a2-sqlite";

const quote = mintPublicId("quote"), otherQuote = mintPublicId("quote"), variant = mintPublicId("funnel_variant");
const screen = mintPublicId("section"), loader = mintPublicId("section"), exit = mintPublicId("section");
const foreign = mintPublicId("section"), unplaced = mintPublicId("section");
const moments = ["popup_shown", "popup_answered", "popup_closed", "popup_converted"] as const;
const pixelId = "12345678";
const connector: Connector = { id: crypto.randomUUID(), name: "Facebook", kind: "facebook",
  facebook: { pixel_ids: [pixelId], browser: true, server: true, api_version: "v22.0" } };
const cell = (key: string, rules: CellRules = {}): Cell => ({ key, connector_id: connector.id, event: key, fields: [], rules });
const area = (...plan: PlanRow[]): ConnectorsArea => ({ v: 1, connectors: [connector], plan });
const path = (id = quote) => "/api/admin/leadgen/dyn/l11/quotes/" + id + "/connectors";

function database() {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  const db = createDb(), bindings = env(db), { ctx, promises } = ctxCapture();
  onTestFinished(async () => { await Promise.all(promises); db.close(); });
  const addQuote = db.prepare("INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json) VALUES (?, ?, ?, 'quote_funnel', '[]')");
  addQuote.run(1, quote, "Membership");
  addQuote.run(2, otherQuote, "Other membership");
  db.prepare("INSERT INTO leadgen_funnels (id, public_id, quote_id, funnel_name) VALUES (1, ?, 1, 'Membership')")
    .run(mintPublicId("funnel"));
  db.prepare("INSERT INTO leadgen_funnel_variants (id, public_id, funnel_id) VALUES (1, ?, 1)").run(variant);
  const section = db.prepare(`INSERT INTO leadgen_sections (id, public_id, section_name, activity, vertical, headline_text, content_json, display_mode)
    VALUES (?, ?, ?, 'quote_funnel', 'life', '', '{"components":[]}', ?)`);
  section.run(1, screen, "Welcome", null);
  section.run(2, loader, "Loader question 1", "popup");
  section.run(3, exit, "Exit offer", "popup");
  section.run(4, foreign, "Loader question 1", "popup");
  section.run(5, unplaced, "Library offer", "popup");
  const place = db.prepare("INSERT INTO leadgen_funnel_variant_sections (section_id, position, quote_id, variant_id) VALUES (?, ?, ?, ?)");
  place.run(1, 0, 1, null);
  place.run(2, 1, 1, null);
  place.run(3, 0, null, 1);
  place.run(3, 0, 2, null);
  place.run(4, 1, 2, null);

  function request(method: string, url: string, body?: unknown) {
    return admin.request(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }, bindings, ctx);
  }
  const stored = () => (db.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id = 1 AND area = 'connectors'")
    .get() as { json: string } | undefined)?.json;
  return { db, request, stored };
}

const pageUrl = "https://quote.example/funnel";
async function visit(plan: PublicConnectorsPlan) {
  vi.resetModules();
  const ids = [screen, loader, exit];
  const sections = ids.map(id => ({ section_public_id: id, components: [], ...(id !== screen && { display_mode: "popup" }) }));
  const markup = ids.map((id, i) => `<section id="${id}" data-lg-section data-lg-section-id="${id}"${i ? " hidden" : ""}></section>`).join("");
  const doc = Object.assign(miniDocument('<html><head></head><body><main id="lg-funnel-root">' + markup + "</main></body></html>"),
    { cookie: "ko_sid=visitor", referrer: "", createComment: () => new MiniNode("#comment", 8) });
  // The real pop-up moves its section into the dialog, leaving a comment in its place.
  const root = doc.getElementById("lg-funnel-root")!;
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
  const fbq = vi.fn(), post = vi.fn(async (_url: string, _init: { body: string }) => ({ ok: true }));
  const win = Object.assign(new EventTarget(), { fbq, location: new URL(pageUrl), clearTimeout,
    matchMedia: () => ({ matches: true }) });
  vi.stubGlobal("window", win);
  vi.stubGlobal("dispatchEvent", win.dispatchEvent.bind(win));
  vi.stubGlobal("document", doc);
  vi.stubGlobal("CSS", { escape: String });
  vi.stubGlobal("HTMLElement", MiniNode);
  vi.stubGlobal("getComputedStyle", () => ({ getPropertyValue: () => "" }));
  vi.stubGlobal("fetch", post);
  const dynamic = "../src/public/leadgen/dynamic/";
  for (const module of ["client/registry", "l7/client/pack", "l11/client/pack", "l11/client/pack-pixels"]) await import(dynamic + module);
  const runtime = (win as typeof win & { __LG_DYN__: LgDynRuntime }).__LG_DYN__;
  runtime.c("boot", { config: { quote_id: quote, funnel_variant_id: variant, sections, dyn: { quote: { connectors: plan } } },
    current: () => 0, answers: () => ({}), sectionEl: (i: number) => doc.getElementById(ids[i]!),
  } as unknown as LgDynEngineApi);
  await Promise.resolve();
  return { runtime, fbq, post,
    open: (id: string) => runtime.actions[ACTION_OPEN_POPUP]!({ section: id }),
    close: (converted: boolean) => runtime.actions[ACTION_CLOSE_POPUP]!({ converted }),
  };
}

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); __resetDynamicRegistryForTests(); });

it("saves the chosen pop-ups and sends both legs of each moment only for its own pop-up", async () => {
  const { request, stored } = database();
  const settings = area(...moments.map(moment => ({ moment, cells: [
    cell(moment + "-loader", { popups: [loader] }), cell(moment + "-exit", { popups: [exit] }),
  ] })));
  const saved = await request("PUT", path(), settings);
  expect(saved.status).toBe(200);
  expect(await saved.text()).toBe(JSON.stringify(settings));
  expect(stored()).toBe(JSON.stringify({ ...settings, secret_answers: [] }));
  const plan = projectConnectorsArea(JSON.parse(stored()!))!;
  const page = await visit(plan);
  const expected: [string, string, string[]][] = [];
  for (const [id, name] of [[loader, "loader"], [exit, "exit"]] as const) {
    page.open(id);
    // L7b-19 supplies this moment in wave C. Use its envelope on the real runtime event bus.
    page.runtime.emit("popup_answered", { popup: id, rule: "loader-rule", source: "answer" });
    page.close(false);
    page.open(id);
    page.close(true);
    for (const moment of ["popup_shown", "popup_answered", "popup_closed", "popup_shown", "popup_converted"]) {
      expected.push([moment, id, [moment + "-" + name]]);
    }
  }
  for (const moment of moments) page.runtime.emit(moment, { rule: loader, source: exit });
  expect(page.post.mock.calls.map(([url, init]) => {
    expect(url).toBe("/lg/dyn/events");
    const { envelope, cells } = JSON.parse(init.body) as { envelope: DynEventEnvelope; cells: string[] };
    return [envelope.moment, envelope.props.popup, cells];
  })).toEqual(expected);
  expect(page.fbq.mock.calls.filter(([op]) => op === "trackSingle").map(([, , event]) => event))
    .toEqual(expected.flatMap(([, , keys]) => keys));
});

it("matches either selected ID on a pop-up moment and leaves other moments alone", async () => {
  const settings = area(
    { moment: "popup_answered", cells: [cell("both", { popups: [loader, exit] }), cell("none", { popups: [] })] },
    { moment: "button_tapped", cells: [cell("button", { popups: [loader] })] },
  );
  const page = await visit(projectConnectorsArea(settings)!);
  for (const popup of [loader, exit, foreign, 42]) page.runtime.emit("popup_answered", { popup });
  page.runtime.emit("button_tapped", {});
  expect(page.post.mock.calls.map(([, init]) => JSON.parse(init.body).cells)).toEqual([["both"], ["both"], ["button"]]);
});

it("rejects screens, unplaced pop-ups and another funnel's pop-up on PUT, preserving the saved selection", async () => {
  const { request, stored } = database();
  const settings = area({ moment: "popup_shown", cells: [cell("shown", { popups: [exit, loader] })] });
  expect((await request("PUT", path(), settings)).status).toBe(200);
  const before = stored();
  expect(projectConnectorsArea(JSON.parse(before!))!.m.popup_shown!.map(c => c.r?.popups)).toEqual([[exit, loader], [exit, loader]]);
  settings.plan[0]!.cells[0]!.rules.popups = [exit, screen, unplaced, foreign];
  for (const body of [settings, { ...settings, secret_answers: [] }]) {
    const refused = await request("PUT", path(), body);
    expect(refused.status).toBe(400);
    expect(await refused.json()).toEqual({ issues: [1, 2, 3].map(i => ({
      path: `plan[0].cells[0].rules.popups[${i}]`, code: "invalid_popup", message: "Choose a pop-up of this funnel.",
    })) });
    expect(stored()).toBe(before);
  }
});

it("checks the list shape without a placement context and protects the public projection", () => {
  const picked = cell("shown", { popups: [loader] });
  const settings = area({ moment: "popup_shown", cells: [picked] });
  expect(validateConnectorsForSave(settings)).toEqual([]);
  expect(validateConnectorsForSave(settings, { popupIds: [] })).toMatchObject([{ code: "invalid_popup" }]);
  for (const popups of [loader, null, [3], [""], ["  "]]) {
    Object.assign(picked.rules, { popups });
    expect(validateConnectorsForSave(settings)).toHaveLength(1);
  }
  for (const popups of [loader, [3], [""], ["  ", exit], ["{{vault:partner_key}}"]]) {
    Object.assign(picked.rules, { popups });
    expect(projectConnectorsArea(settings)?.m).toEqual({});
  }
});

it("checks each copied cell against the destination funnel's placed pop-ups", async () => {
  const { request } = database();
  const source = area({ moment: "popup_answered", cells: [cell("mine", { popups: [loader] }), cell("shared", { popups: [exit] })] });
  expect((await request("PUT", path(), source)).status).toBe(200);
  expect((await request("PUT", path(otherQuote), area())).status).toBe(200);
  const preview = await request("POST", path(otherQuote) + "/copy-from/" + quote + "/preview", {
    matches: { connection: { [connector.id]: connector.id } },
  });
  expect(preview.status).toBe(200);
  expect(await preview.json()).toMatchObject({
    plan: [{ moment: "popup_answered", cells: [{ event: "shared", rules: { popups: [exit] } }] }],
    unmatched: [{ cell: { key: "mine" }, issues: [{ code: "invalid_popup", message: "Choose a pop-up of this funnel." }] }],
  });
});

it("keeps the response, storage, projection and send bytes of an old area with no pop-up filter", async () => {
  const { db, request, stored } = database();
  const original = area({ moment: "popup_shown", cells: [cell("seen")] });
  const editableJson = JSON.stringify(original), storedJson = JSON.stringify({ ...original, secret_answers: [] });
  db.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (1, 'connectors', ?)").run(storedJson);
  const read = await request("GET", path());
  expect(await read.text()).toBe(editableJson);
  const saved = await request("PUT", path(), JSON.parse(editableJson));
  expect(saved.status).toBe(200);
  expect(await saved.text()).toBe(editableJson);
  expect(stored()).toBe(storedJson);
  const plan = projectConnectorsArea(JSON.parse(stored()!))!;
  expect(JSON.stringify(plan)).toBe(JSON.stringify({ fb_owned: true, m: { popup_shown: [
    { k: "seen", c: "fb", e: "seen", f: [], r: {} }, { k: "seen", c: "s", r: {}, v: [] },
  ] }, fb: { pixel_ids: [pixelId] } }));
  const page = await visit(plan);
  const ts = 1700000000000;
  vi.spyOn(Date, "now").mockReturnValue(ts);
  for (const popup of [loader, exit]) {
    const id = crypto.randomUUID();
    vi.spyOn(crypto, "randomUUID").mockReturnValueOnce(id);
    const props = { popup, source: "button" };
    page.runtime.emit("popup_shown", props);
    expect(page.post.mock.lastCall?.[1].body).toBe(JSON.stringify({
      envelope: { event_id: id, moment: "popup_shown", quote_id: quote, variant_id: variant, visitor_id: "visitor", ts, test: false, props },
      cells: ["seen"], values: {}, fb_fired: [pixelId], page: { url: pageUrl, referrer: "" },
    }));
  }
  expect(page.post).toHaveBeenCalledTimes(2);
});
