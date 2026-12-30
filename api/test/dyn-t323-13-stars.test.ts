import { setImmediate as tick } from "node:timers/promises";
import { createContext, Script } from "node:vm";
import { beforeAll, expect, it } from "vitest";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { sectionRevision } from "../src/admin/leadgen/section-revision";
import { patchSectionHandler, sectionRowToApi } from "../src/admin/leadgen/sections-handlers";
import { buildSectionStudioScript } from "../src/admin/leadgen/ui-section-studio";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { projectRatingProps, renderRating } from "../src/public/leadgen/dynamic/l6/rating";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

const settings = { quoteId: 1, sectionPublicId: null, live: false };
const popup = "lgs_01K0000000000000000000000A", variable = "answer:first_name", picture = "face.png";
const rating = { stars: 5, size: "large" };
const avatar = { ...rating, show: "stars_avatar", avatar: { letter: "A" } };
const letters = { ...avatar, avatar: { letter: "XY" } };
const link = { do: "link", links: { other: "https://example.org/" } };
const linked = { ...rating, dyn: { button_action: link } };
let client: Script, studio: Script;

// Run Studio's own canvas read, Save guard and request builder without booting the page.
beforeAll(() => {
  ensureDynamicRegistered();
  client = new Script(inspectorClientScript() + "\nwindow.__LG_INSPECTOR__");
  const source = buildSectionStudioScript(true, undefined, true, false, true, settings);
  function between(start: string, end: string) {
    const from = source.indexOf(start), to = source.indexOf(end, from);
    if (from < 0 || to < 0) throw Error("Missing Studio code " + start);
    return source.slice(from, to + end.length);
  }
  const functions = ["sectionInput", "inspectorFormValues", "sectionSettings", "changedFormFields",
    "visibleRows", "nodeRowId", "canvasDraftSection", "collectSection", "mapPath", "inspectorMapsEdited",
    "unchangedSectionReply", "cleanSubmission", "submitInspectorSectionNow", "sectionLooksChanged",
    "ownersChanged", "refreshSaveEnabled"];
  studio = new Script([
    ...functions.map(name => between("\n  function " + name + "(", "\n  }")),
    between("var SAVE_FIELD_CONTROL_IDS = {", "\n  };"),
    "var " + between("guardInspectorSave = function () {", "\n    };"),
    "inspectorApi.studio = {" + between("draftSection: function () {", "\n    }") + "};",
  ].join("\n"));
});

// One detached section. Only record the bound content bytes when the handler executes its UPDATE.
async function patch(row: { public_id: string; content_json: string }, request: RequestInit) {
  const writes: string[] = [];
  const DB = {
    prepare(sql: string) {
      const query = sql.replace(/\s+/g, " ").trim();
      let args: string[] = [];
      return {
        bind(...values: string[]) { args = values; return this; },
        async first() { return /^SELECT \* FROM leadgen_sections WHERE (public_)?id =/.test(query) ? { ...row } : null; },
        async all() {
          // The picker's one pop-up exists for the handler's destination check too.
          const results = query.startsWith("SELECT public_id FROM leadgen_sections WHERE public_id IN")
            && JSON.parse(args[0]!).includes(popup) ? [{ public_id: popup }] : [];
          return { results, success: true, meta: { changes: 0 } };
        },
        async run() {
          if (query.startsWith("UPDATE leadgen_sections SET section_name")) {
            expect(query.split("content_json = ?")[0]!.split("?")).toHaveLength(7);
            writes.push(row.content_json = args[6]!);
          }
          return { success: true, meta: { changes: writes.length } };
        },
      };
    },
    async batch(items: { run(): Promise<unknown> }[]) { return Promise.all(items.map(item => item.run())); },
  };
  const body = JSON.parse(String(request.body));
  const response = await patchSectionHandler({
    env: { DB }, req: { param: () => row.public_id, json: async () => body, query: () => undefined,
      header: (key: string) => new Headers(request.headers).get(key) },
    header() {}, json: (data: unknown, status = 200) => Response.json(data, { status }),
  } as never);
  expect(response.status, await response.text()).toBe(200);
  expect(writes).toHaveLength(1);
  return { sent: JSON.parse(body.content_json), stored: JSON.parse(writes[0]!) };
}

function open(props: object) {
  const node = { type: "Rating", question_id: "q_test", props: structuredClone(props) };
  const row = { id: 1, public_id: "lgs_01K0000000000000000000000B", section_name: "Example", headline_text: "Headline",
    subheadline_text: null, activity: "quote_funnel", vertical: "life", image_json: null,
    content_json: JSON.stringify({ components: [node] }), status: "active", continue_mode: "button",
    design_overrides_json: null, address_validation_enabled: 0, section_mapping_version: 1, content_version: 1,
    dyn_json: null, display_mode: "screen", continue_timing_json: null };
  const document = miniDocument("<body><button id='lg-section-save'>Save</button><input id='lg-section-headline' value='Headline'>" +
    renderInspectorV2(settings, { entries: ["part-rating"] }) + "</body>");
  const saveBtn = document.getElementById("lg-section-save")!;
  const window = { location: { search: "" } };
  let media: { input: MiniNode; onpick(): void } | undefined;
  const api = client.runInNewContext({ document, window, URL, URLSearchParams, Event, selectedNode: () => node,
    openMediaPicker: (target: NonNullable<typeof media>) => { media = target; },
    fetch: async (path: string) => {
      if (path.endsWith("/screens?quote_id=1")) return Response.json({ screens: [{ id: popup, name: "Details", popup: true }] });
      if (path.endsWith("/variables?quote_id=1")) return Response.json({ answers: [{ id: variable, label: "First name" }] });
      throw Error("Unexpected picker request " + path);
    },
  });
  const list = [node];
  const context = createContext({ document, window, state: { ...row, content: { components: list } },
    selectedNode: () => node, inspectorApi: api, findRef: () => ({ list, index: 0 }),
    cloneJson: structuredClone, pendingSectionEdit: () => null, inspectorSectionColumns: () => ({}),
    sectionInputs: {}, stripTextIds: { headline_text: "lg-section-headline" }, trimStr: (s: string) => s.trim(),
    clearedSectionColumns: { dyn: {}, display_mode: "screen", continue_timing: null },
    copying: false, liveCount: 0, asking: false, saveBusy: () => false, feedback() {}, clearFindings() {}, picker: {}, cancel: {},
    guardedSave: true, mapsWidgetTouched: false, replayConflict: null, uncertainSection: null, uncertainCreation: false,
    saveRunning: false, saveInFlight: false, dirty: false, typingHere: false, readingSectionDraft: false, saveBtn });
  studio.runInContext(context);
  Object.assign(api.studio, { selected: () => node, state: () => context.state, on() {} });
  api.select(node);
  context.savedSectionBody = { ...context.collectSection(), ...context.sectionSettings() };
  api.studio.formChanges = context.changedFormFields;
  api.on("changes", context.refreshSaveEnabled);
  context.refreshSaveEnabled();
  expect(saveBtn.disabled).toBe(true);
  const panel = document.querySelector('[data-insp-entry="part-rating"]')!;
  const field = (name: string) => panel.querySelector(`[data-p10-rating-${name}]`)!;
  function press(label: string) {
    const button = panel.querySelector(`[data-insp-option="${label}"]`)!;
    expect(button.disabled).toBe(false);
    button.click();
    expect(button.getAttribute("aria-pressed")).toBe("true");
  }
  function edit(name: string, value: string) {
    const input = field(name);
    if (input.tagName === "SELECT") expect(input.querySelectorAll("option").map(option => option.value)).toContain(value);
    input.value = value;
    expect(input.value).toBe(value);
    input.fire(input.tagName === "SELECT" ? "change" : "input");
  }
  function pick() {
    field("pick-picture").click();
    media!.input.value = picture;
    media!.onpick();
  }
  function waiting(name: string, message: string) {
    const input = field(name);
    expect(input.value).toBe("");
    expect(input.closest("[data-insp-control]")!.querySelector("[data-p10-rating-status]")!.textContent).toBe(message);
  }
  const draft = () => structuredClone(api.collect(node).record.props);
  async function save(expected: object, changed = true) {
    const before = draft(), canvas = structuredClone(context.canvasDraftSection().content.components[0].props);
    context.state.revision = await sectionRevision(sectionRowToApi(row as never));
    context.refreshSaveEnabled();
    const enabled = !saveBtn.disabled;
    const requests: RequestInit[] = [];
    if (enabled && !saveBtn.click().defaultPrevented && context.guardInspectorSave()) {
      context.submitInspectorSectionNow("/api/admin/leadgen/sections/" + row.public_id, { method: "PATCH" },
        (_url: string, request: RequestInit) => { requests.push(request); return new Promise(() => {}); });
    }
    // Each request is a snapshot from this still-open panel. Don't install a server reply.
    list[0] = node;
    const results = [];
    for (const request of requests) results.push(await patch({ ...row }, request));
    const content = { components: [{ ...node, props: expected }] };
    expect({ before, canvas, enabled, results }).toStrictEqual({
      before: expected, canvas: expected, enabled: changed, results: changed ? [{ sent: content, stored: content }] : [],
    });
    expect(node.props).toStrictEqual(props);
    return renderRating(projectRatingProps(canvas));
  }
  return { press, edit, field, pick, waiting, draft, save };
}

it.each([false, true])("keeps XY while a picture is missing (also edit size: %s)", async alsoEdit => {
  const ui = open(avatar);
  ui.press("A picture");
  ui.waiting("picture", "Choose the avatar picture from the media library.");
  await ui.save(avatar, false);
  ui.press("Two letters");
  ui.edit("letters", "XYZ");
  expect(ui.draft).toThrow(/one or two letters/i);
  ui.edit("letters", "XY");
  expect(ui.draft()).toStrictEqual(letters);
  ui.press("A picture");
  if (alsoEdit) ui.press("Small");
  ui.waiting("picture", "Choose the avatar picture from the media library.");
  expect(await ui.save(alsoEdit ? { ...letters, size: "small" } : letters)).toContain("XY");
  ui.pick();
  expect(await ui.save({ ...avatar, size: alsoEdit ? "small" : "large", avatar: { picture } })).toContain("/media/" + picture);
});

it("accepts a chosen picture on its own, with no hidden variable", async () => {
  const ui = open(avatar);
  ui.press("A picture");
  ui.pick();
  expect(ui.field("variable").value).toBe("");
  expect(await ui.save({ ...avatar, avatar: { picture } })).toContain("/media/" + picture);
});

it("keeps XY until a value replaces the whole avatar", async () => {
  const ui = open(avatar);
  ui.press("First letter of a value");
  await tick();
  await ui.save(avatar, false);
  ui.press("Two letters");
  ui.edit("letters", "XY");
  ui.press("First letter of a value");
  await tick();
  await ui.save(letters);
  ui.waiting("variable", "Choose a value for the avatar.");
  ui.edit("variable", variable);
  await ui.save({ ...avatar, avatar: { var: variable } });
});

it.each(["success", "brand_secondary"])("keeps Accent until a theme colour is picked (opened on %s)", async colour => {
  const ui = open({ ...rating, colour });
  if (colour === "brand_secondary") {
    ui.edit("colour", "");
    expect(ui.draft).toThrow(/theme colour/i);
  } else {
    ui.press("Pick a theme colour");
    await ui.save({ ...rating, colour }, false);
  }
  ui.press("Theme accent");
  ui.press("Pick a theme colour");
  ui.waiting("colour", "Choose the theme colour for the stars.");
  expect(await ui.save({ ...rating, colour: "accent" })).toContain("--lg-dyn-role-accent");
  ui.edit("colour", "brand_primary");
  await ui.save({ ...rating, colour: "brand_primary" });
});

it("keeps new letters when the initially unconfigured value picker is still empty", async () => {
  const ui = open(rating);
  ui.press("Avatar and stars");
  ui.press("Two letters");
  ui.edit("letters", "XY");
  ui.press("First letter of a value");
  await tick();
  await ui.save(letters);
  ui.waiting("variable", "Choose a value for the avatar.");
});

it("keeps a pop-up while a link is blank, then replaces the entire action", async () => {
  const ui = open(rating);
  ui.press("Open a pop-up");
  await tick();
  await ui.save(rating, false);
  ui.edit("popup", popup);
  ui.press("Open a link");
  ui.waiting("url", "Enter the link to open on other devices.");
  await ui.save({ ...rating, dyn: { button_action: { do: "popup_open", popup } } });
  ui.edit("url", link.links.other);
  await ui.save(linked);
});

it("keeps the selected role when the new colour picker returns to its prompt", async () => {
  const ui = open(rating);
  ui.press("Pick a theme colour");
  ui.edit("colour", "brand_secondary");
  ui.edit("colour", "");
  ui.waiting("colour", "Choose the theme colour for the stars.");
  await ui.save({ ...rating, colour: "brand_secondary" });
});

it("keeps a link until a pop-up replaces it, without leftover links", async () => {
  const ui = open(rating);
  ui.press("Open a link");
  await ui.save(rating, false);
  ui.edit("url", link.links.other);
  ui.press("Open a pop-up");
  await tick();
  ui.waiting("popup", "Choose the pop-up to open.");
  await ui.save(linked);
  ui.edit("popup", popup);
  await ui.save({ ...rating, dyn: { button_action: { do: "popup_open", popup } } });
});

it("keeps the iPhone link removed and the other destinations intact while a pop-up waits", async () => {
  const links = { ...link.links, android: "/android" };
  const ui = open({ ...rating, dyn: { button_action: { ...link, links: { ...links, ios: "/ios" } } } });
  ui.edit("ios", "");
  ui.press("Open a pop-up");
  await tick();
  ui.waiting("popup", "Choose the pop-up to open.");
  await ui.save({ ...rating, dyn: { button_action: { ...link, links } } });
});

it("still refuses a blank saved link, and keeps an explicit Nothing while a pop-up waits", async () => {
  const ui = open(linked);
  ui.edit("url", "");
  expect(ui.draft).toThrow(/link/i);
  ui.press("Nothing");
  ui.press("Open a pop-up");
  await tick();
  ui.waiting("popup", "Choose the pop-up to open.");
  await ui.save(rating);
});
