import { setImmediate as tick } from "node:timers/promises";
import { Script } from "node:vm";
import { beforeAll, expect, it, vi } from "vitest";
import { renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { buildSectionStudioScript } from "../src/admin/leadgen/ui-section-studio";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { miniDocument, type MiniEvent } from "./helpers/mini-dom";
import { studioPatchReply } from "./helpers/studio-patch-reply";

const id = "lgs_middle", settings = { quoteId: 1, sectionPublicId: id, live: false };
const hidden = { v: 1, screens: [{ section: id, header: "hide" }] };
const stars = { stars: 5, size: "large", show: "stars_avatar", avatar: { letter: "A" } };
const rating = (question_id: string) => ({ type: "Rating", question_id, props: stars });
let boot: Script, panels: string;

beforeAll(() => {
  ensureDynamicRegistered();
  panels = renderInspectorV2(settings, { entries: ["screen-settings", "part-rating"] });
  // As in fbc-1-29, run through first selection and the Save listeners. No canvas iframe or library.
  const source = buildSectionStudioScript(true, undefined, true, false, true, settings);
  const end = source.indexOf("  studioBooted = true;");
  if (end < 0) throw Error("Missing Studio boot");
  boot = new Script(source.slice(0, end) + "return { api: inspectorApi, ready: loadUsage() }; }());");
});

async function open({ loseFlowReply = false, loseChecks = false } = {}) {
  const section = { public_id: id, section_name: "Height", headline_text: "Height", subheadline_text: null,
    activity: "quote_funnel", vertical: "life", section_settings_loaded: true,
    content: { components: [rating("one"), rating("two")] } };
  const document = miniDocument(`<body><input id="lg-section-headline" value="Height"><button id="lg-section-save">Save</button>
    <details><button id="lg-section-archive">Archive</button></details>
    <div data-studio-maps-job-risk-banner></div><div data-studio-maps-banner></div>
    <span data-studio-dirty-indicator></span><p id="lg-section-error" hidden></p>
    <nav data-insp-screens><button data-insp-screen="screen-settings"></button></nav>
    <script id="lg-section-data" type="application/json">${JSON.stringify(section)}</script>${panels}</body>`);
  const el = (selector: string) => document.querySelector(selector)!;
  const save = el("#lg-section-save");
  // Native cancellation for the adapter's capture listener, before Studio builds the request.
  const clicks = new EventTarget();
  save.addEventListener = (type, fn, capture = false) => clicks.addEventListener(type, fn as unknown as EventListener, capture);
  save.click = () => {
    Object.assign(document, { activeElement: document.body });
    const event = new Event("click", { cancelable: true });
    if (!save.disabled) clicks.dispatchEvent(event);
    return event as unknown as MiniEvent;
  };
  const puts: unknown[] = [], patches: { content_json: string }[] = [], unexpected: string[] = [];
  let flow: object = { v: 1 }, reject = false;
  async function fetch(path: string, init: RequestInit = {}) {
    if (path.endsWith("/component-presets") || path.endsWith("/offers")) return Response.json({ items: [], offers: [] });
    if (path.endsWith("/usage")) return Response.json({ usage: { variants: [] }, live_funnels: 0 });
    if (path.endsWith("/quotes/1/funnels")) return Response.json({ items: [{ public_id: "lgf_test", quote_id: 1 }] });
    if (path.endsWith("/dyn/screens?quote_id=1")) return Response.json({ screens: [] });
    if (path.endsWith("/dyn/l1/variables?quote_id=1")) return Response.json({ answers: [] });
    if (path.endsWith("/dyn/l6/progress?quote=1")) return Response.json({ settings: {}, screens: [] });
    if (path.endsWith("/dyn/l12/flow?quote_id=1")) {
      if (init.method === "PUT") {
        const submitted = JSON.parse(String(init.body));
        puts.push(submitted);
        if (reject) return Response.json({}, { status: 400 });
        flow = submitted;
        if (loseFlowReply) throw new TypeError("Lost Flow response");
      }
      if (loseChecks && puts.length) throw new TypeError("Lost Flow check");
      return Response.json({ settings: flow, screens: [], rule_fields: [] });
    }
    if (init.method === "PATCH" && path.endsWith("/sections/" + id)) {
      patches.push(JSON.parse(String(init.body)));
      if (reject) return Response.json({}, { status: 400 });
      return studioPatchReply(id, init);
    }
    unexpected.push(path);
    throw Error(path);
  }
  const location = { search: "", hash: "", href: "", reload: vi.fn() };
  const events = new EventTarget();
  const window = { location, addEventListener: events.addEventListener.bind(events) };
  const { api, ready } = boot.runInNewContext({ window, document, location, fetch, URLSearchParams, URL, Event,
    setTimeout: vi.fn(), clearTimeout: vi.fn() });
  await ready;
  await tick();
  const confirmStep = vi.fn(async (_question: { body: string }) => false);
  const studio = (window as typeof window & { __studio: { messages: object } }).__studio;
  Object.assign(studio.messages, { confirmStep });
  async function checkDeparture(warn: boolean) {
    await tick();
    const event = new Event("beforeunload", { cancelable: true });
    events.dispatchEvent(event);
    confirmStep.mockClear();
    el("#lg-section-archive").click();
    await tick();
    expect(confirmStep).toHaveBeenCalledOnce();
    expect(unexpected).toEqual([]);
    expect({
      dot: el("[data-studio-dirty-indicator]").getAttribute("data-dirty"),
      archive: confirmStep.mock.calls.at(-1)?.[0].body, unload: event.defaultPrevented,
    }).toEqual({
      dot: String(warn), archive: warn ? "Unsaved changes are lost." : "", unload: warn,
    });
  }
  async function check(paths: string[], warn: boolean) {
    await checkDeparture(warn);
    expect({
      paths: api.changes().map((c: { path: string }) => c.path),
      label: el("[data-insp-save-label]").textContent, enabled: !save.disabled, aria: save.getAttribute("aria-disabled"),
    }).toEqual({
      paths, label: "Save " + paths.length + (paths.length === 1 ? " change" : " changes"),
      enabled: !!paths.length, aria: String(!paths.length),
    });
  }
  const pick = (field: string, label: string) => el(`[data-insp-control="screen-settings/${field}"] [data-insp-option="${label}"]`).click();
  return { api, el, location, puts, patches, check, checkDeparture, pick, stored: () => flow, refuse(value: boolean) { reject = value; },
    star: (label: string) => el(`[data-insp-entry="part-rating"] [data-insp-option="${label}"]`),
    hide: () => pick("look/header", "Hide on this screen"),
    background: (label: string) => pick("look/background", label),
    back: () => pick("flow/back", "Back to a chosen screen"),
    async save() { save.click(); await tick(); await api.saving(); await tick(); },
  };
}

it("a confirmed Header needs no departure warning until another edit", async () => {
  const ui = await open({ loseFlowReply: true });
  ui.hide();
  await ui.save();
  expect(ui.puts).toEqual([hidden]);
  expect(ui.el("#lg-section-error").hidden).toBe(true);
  await ui.check([], false);
  ui.pick("look/header", "Theme");
  await ui.check(["screens"], true);
});

it("returning Header to Theme after losing the reply and both checks keeps both departure warnings", async () => {
  const ui = await open({ loseFlowReply: true, loseChecks: true });
  ui.hide();
  await ui.save();
  expect(ui.puts).toEqual([hidden]);
  expect(ui.el("#lg-section-error").hidden).toBe(false);
  await ui.check(["screens"], true);
  ui.pick("look/header", "Theme");
  expect(ui.stored()).toEqual(hidden);
  expect(ui.api.changes()).toEqual([]);
  await ui.checkDeparture(true);
});

it("returning Header to Theme after a refused Save with an empty image picker keeps both departure warnings", async () => {
  const ui = await open();
  ui.hide();
  ui.background("An image");
  ui.refuse(true);
  await ui.save();
  expect(ui.puts).toEqual([hidden]);
  expect(ui.stored()).toEqual({ v: 1 });
  expect(ui.el("#lg-section-error").hidden).toBe(false);
  await ui.check(["screens"], true);
  ui.pick("look/header", "Theme");
  const image = ui.el('[data-insp-control="screen-settings/look/background"] [data-insp-option="An image"]');
  expect(image.getAttribute("aria-pressed")).toBe("true");
  expect(ui.api.changes()).toEqual([]);
  await ui.checkDeparture(true);
});

for (const redo of [false, true]) {
  const action = redo ? "Undo then Redo" : "Undo";
  it(action + " of Accent with an empty image picker reaches panel, canvas and Save", async () => {
    const ui = await open();
    ui.hide(); // Keep a separate edit so even Undo must send the restored row.
    ui.background("A theme colour");
    const role = () => ui.el('[name="background_role"]');
    role().value = "accent";
    role().fire("change");
    ui.background("An image");
    await ui.check(["screens"], true);
    const waiting = ui.api.studio.canvasScreen?.(id).row;
    const undo = ui.api.studio.undo();
    const replay = redo && ui.api.studio.redo();
    const panel = ui.el('[data-insp-control="screen-settings/look/background"] [aria-pressed="true"]').getAttribute("data-insp-option");
    const colour = role().value;
    const canvas = ui.api.studio.canvasScreen?.(id).row;
    await ui.save();
    const accent = { ...hidden.screens[0], background: "role", background_role: "accent" };
    const row = redo ? accent : hidden.screens[0];
    const expected = { v: 1, screens: [row] };
    expect({ waiting, undo, replay, panel, colour, canvas, puts: ui.puts, stored: ui.stored() }).toEqual({
      waiting: accent,
      undo: true, replay: redo, panel: redo ? "A theme colour" : "Theme", colour: redo ? "accent" : "",
      canvas: row, puts: [expected], stored: expected,
    });
    await ui.check([], false);
  });

  it.each(["avatar", "colour", "link"])(action + " of Stars %s with an unfinished choice reaches panel, canvas and Save", async kind => {
    const ui = await open();
    ui.api.studio.select("one");
    ui.star("Small").click();
    const url = "https://example.org/";
    const link = ui.el("[data-p10-rating-url]");
    if (kind === "avatar") {
      avatar(ui).value = "XY";
      avatar(ui).fire("input");
      ui.star("A picture").click();
    } else if (kind === "colour") {
      ui.star("Theme accent").click();
      ui.star("Pick a theme colour").click();
    } else {
      ui.star("Open a link").click();
      link.value = url;
      link.fire("input");
      ui.star("Open a pop-up").click();
    }
    const undo = ui.api.studio.undo();
    const replay = redo && ui.api.studio.redo();
    const option = kind === "avatar" ? "Two letters" : kind === "colour" ? (redo ? "Theme accent" : "Theme success")
      : (redo ? "Open a link" : "Nothing");
    const panel = ui.star(option).getAttribute("aria-pressed");
    const letters = avatar(ui).value, address = link.value;
    const canvas = structuredClone(ui.api.studio.draftSection().content.components[0].props);
    await ui.save();
    const change = kind === "avatar" ? { avatar: { letter: "XY" } } : kind === "colour" ? { colour: "accent" }
      : { dyn: { button_action: { do: "link", links: { other: url } } } };
    const expected = { ...stars, size: "small", ...(redo && change) };
    const written = ui.patches.map(body => JSON.parse(body.content_json).components[0].props);
    expect({ undo, replay, panel, letters, address, canvas, written }).toEqual({
      undo: true, replay: redo, panel: "true", letters: redo && kind === "avatar" ? "XY" : "A",
      address: redo && kind === "link" ? url : "", canvas: expected, written: [expected],
    });
    await ui.check([], false);
  });
}

for (const label of ["A theme colour", "An image"]) {
  it(label + " alone asks without enabling Save, cancelling clears the warning", async () => {
    const ui = await open();
    await ui.check([], false);
    ui.background(label);
    await ui.check([], true);
    await ui.save();
    ui.background("Theme");
    await ui.check([], false);
    expect(ui.puts).toEqual([]);
  });
  it("Header survives " + label + ", Undo leaves only the picker, Save writes only Header", async () => {
    const ui = await open();
    ui.hide();
    ui.background(label);
    await ui.check(["screens"], true);
    expect(ui.api.studio.undo()).toBe(true);
    await ui.check([], true);
    ui.hide();
    await ui.save();
    expect(ui.location.href).toContain("/sections/" + id + "/edit");
    expect(ui.puts).toEqual([hidden]);
    expect(ui.patches).toEqual([]);
    await ui.check([], false);
  });
}
it("a missing Back destination keeps Header listed and refuses the whole Flow write", async () => {
  const ui = await open();
  ui.hide();
  ui.back();
  await ui.check(["screens"], true);
  await ui.save();
  expect(ui.el("#lg-section-error").textContent).toBe("Section saved. Other changes not saved. Try again.");
  expect(ui.api.unread()).toEqual([{ owner: "quote-area:flow", message: "Choose a screen for Back.", unread: true }]);
  expect(ui.puts).toEqual([]);
  await ui.check(["screens"], true);
});

it("Back alone asks, cancelling it and undoing the only complete edit leaves nothing", async () => {
  const ui = await open();
  ui.back();
  await ui.check([], true);
  ui.pick("flow/back", "Back allowed: previous screen shown");
  ui.hide();
  await ui.check(["screens"], true);
  expect(ui.api.studio.undo()).toBe(true);
  await ui.check([], false);
  expect(ui.puts).toEqual([]);
});

function avatar(ui: Awaited<ReturnType<typeof open>>) {
  return ui.el("[data-p10-rating-letters]");
}
it.each([
  ["A picture", "Two letters"],
  ["First letter of a value", "Two letters"],
  ["Pick a theme colour", "Theme success"],
  ["Open a link", "Nothing"],
  ["Open a pop-up", "Nothing"],
])("Stars waiting for %s alone asks, with Header it saves just Header", async (choice, reset) => {
  const ui = await open();
  const pick = (label: string) => ui.el(`[data-insp-entry="part-rating"] [data-insp-option="${label}"]`).click();
  ui.api.studio.select("one");
  pick(choice);
  await ui.check([], true);
  pick(reset);
  await ui.check([], false);
  ui.api.studio.select(null);
  ui.hide();
  ui.api.studio.select("one");
  pick(choice);
  await ui.check(["screens"], true);
  await ui.save();
  expect(ui.puts).toEqual([hidden]);
  expect(ui.patches).toEqual([]);
  await ui.check([], false);
});

it("a half-typed number asks until cleared, without becoming a change", async () => {
  const ui = await open();
  const input = ui.el('[data-insp-control="screen-settings/look/backdrop-fade"] [data-insp-input]');
  const validity = { badInput: true };
  Object.assign(input, { validity, value: "" });
  input.fire("input");
  await ui.check([], true);
  validity.badInput = false;
  input.fire("input");
  await ui.check([], false);
});

it("a refused field still asks after reverting an edit flushed on a panel switch", async () => {
  const ui = await open();
  ui.api.studio.select("one");
  ui.el('[data-insp-entry="part-rating"] [data-insp-option="Small"]').click();
  ui.api.studio.select("two");
  ui.api.studio.select("one");
  avatar(ui).value = "";
  avatar(ui).fire("input");
  await ui.check(["props.size"], true);
  ui.el('[data-insp-entry="part-rating"] [data-insp-option="Large"]').click();
  await ui.check([], true);
});

it("a selected part with an empty required field cannot hide another part or its own size", async () => {
  const ui = await open();
  ui.api.studio.select("one");
  ui.el('[data-insp-entry="part-rating"] [data-insp-option="Small"]').click();
  ui.api.studio.select("two");
  ui.el('[data-insp-entry="part-rating"] [data-insp-option="Small"]').click();
  avatar(ui).value = "";
  avatar(ui).fire("input");
  await ui.check(["props.size", "props.size"], true);
  await ui.save();
  expect(ui.el("#lg-section-error").textContent).toBe("Could not save “Avatar shows”. Enter one or two letters for the avatar.");
  expect(ui.patches).toEqual([]);
  await ui.check(["props.size", "props.size"], true);
});

it("Header remains after a failed Save with a pending picker, a successful retry clears the warning", async () => {
  const ui = await open();
  ui.hide();
  ui.background("An image");
  ui.refuse(true);
  await ui.save();
  expect(ui.puts).toEqual([hidden]);
  await ui.check(["screens"], true);
  expect(ui.el("#lg-section-error").textContent).toBe("Section saved. Other changes not saved. Try again.");
  ui.back();
  await ui.check(["screens"], true);
  ui.pick("flow/back", "Back allowed: previous screen shown");
  ui.refuse(false);
  await ui.save();
  expect(ui.puts).toEqual([hidden, hidden]);
  await ui.check([], false);
});

it("cleared Stars letters alone ask without enabling Save, retyping the stored letters clears the warning", async () => {
  const ui = await open();
  ui.api.studio.select("one");
  avatar(ui).value = "";
  avatar(ui).fire("input");
  await ui.check([], true);
  avatar(ui).value = "A";
  avatar(ui).fire("input");
  await ui.check([], false);
});

it("Header stays listed when Stars refuse a read, Save still names the missing letters", async () => {
  const ui = await open();
  ui.hide();
  await ui.check(["screens"], true);
  ui.api.studio.select("one");
  avatar(ui).value = "";
  avatar(ui).fire("input");
  await ui.check(["screens"], true);
  await ui.save();
  expect(ui.el("#lg-section-error").textContent).toBe("Could not save “Avatar shows”. Enter one or two letters for the avatar.");
  expect(ui.puts).toEqual([]);
  expect(ui.patches).toEqual([]);
  await ui.check(["screens"], true);
});
