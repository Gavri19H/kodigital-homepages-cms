// OL-25. Two independent editor states over one admin router and one stored funnel.
import { setImmediate as settle } from "node:timers/promises";
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, expect, it } from "vitest";
import { studioRecordsScript } from "../src/admin/leadgen/inspector/studio-records";
import { QUOTE_EDITOR_SCRIPT, QUOTE_EDITOR_SCRIPT_V2 } from "../src/admin/leadgen/quotes-tabs/funnel";
import { LOOK_VERSION } from "../src/admin/leadgen/record-etag";
import { ADMIN, FUNNEL, SEC, routerFetch, seed } from "./helpers/dyn-look-s6-apply";
import { renderTemplatesTabPanel } from "../src/admin/leadgen/quotes-tabs/templates";
import { hostSave, renderScreenHost, savedThemeProviderScript, screenHostScript, THEME_SCREEN_ENTRIES } from "../src/admin/leadgen/inspector/screen-host";
import { themeScreenClientScript } from "../src/admin/leadgen/inspector/spec/screens-theme";
import admin from "../src/admin/router";
import { env } from "./helpers/x06-a2-sqlite";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { useDocument } from "./helpers/dyn-look-b3";
import { miniDocument } from "./helpers/mini-dom";
import type { SqliteDb } from "./helpers/x06-a2-sqlite";

const base = "/api/admin/leadgen/funnels/" + FUNNEL;
const frame = base + "/frame", theme = base + "/theme";
const initial = { version: 1, template: "header-footer", header: { enabled: true, tagline: "Original" },
  section_slot: { card: "card" }, mobile: { side_margin_px: 8 } };
const heading = { ...initial, header: { ...initial.header, tagline: "First edit" } };
const margin = { ...initial, mobile: { side_margin_px: 17 } };
const colour = { ...initial, header: { ...initial.header, background_role: "own_315478" } };
const reason = "Changes were made in another tab or by someone else. Review your changes and press Save again.";
let db: SqliteDb;
let send: typeof fetch;
function start(config: object, design: object | null = null) {
  db.prepare("UPDATE leadgen_funnels SET frame_config_json = ?, theme_json = ? WHERE public_id = ?")
    .run(JSON.stringify(config), design && JSON.stringify(design), FUNNEL);
}
beforeEach(() => {
  db = seed();
  send = routerFetch(db);
  start(initial);
});
afterEach(() => db.close());

async function read(url = frame) {
  const response = await send(ADMIN + url, { headers: LOOK_VERSION });
  expect(response.status).toBe(200);
  return { tag: response.headers.get("ETag")!, body: await response.json() as {
    frame_config: typeof initial; frame_record: { frame_config_json: string | null; theme_json: string | null }; bumped_variants: number;
  } };
}
function put(url: string, body: object, tag?: string, versioned = true) {
  return send(ADMIN + url, { method: "PUT", body: JSON.stringify(body), headers: {
    "Content-Type": "application/json", ...(versioned && LOOK_VERSION), ...(tag && { "If-Match": tag }),
  } });
}
const save = (value: object, tag?: string) => put(frame, { frame_config_json: value }, tag);

async function editor(script: string, key: string, value: string) {
  const boot = { funnel_public_id: FUNNEL, selected_variant_is_control: true, sections: [],
    frame: await (await send(ADMIN + frame)).json() };
  const document = miniDocument(`<html><head></head><body>
    <div id="lg-quote-editor" data-funnel-public-id="${FUNNEL}">
      <button id="lg-variant-save">Save</button><p id="lg-quote-ok" hidden></p><p id="lg-quote-error" hidden></p>
      <input data-frame-key="${key}" type="text">
      <script id="lg-quote-data" type="application/json">${JSON.stringify(boot)}</script>
    </div></body></html>`);
  const window = { addEventListener() {}, clearTimeout() {}, setTimeout() {}, location: { hash: "", search: "" } };
  const puts: Headers[] = [];
  async function fetch(path: string, init?: RequestInit) {
    if (init?.method === "PUT" && path === frame) puts.push(new Headers(init.headers));
    return send(ADMIN + path, init);
  }
  runInNewContext(script, { document, window, fetch, URLSearchParams, setTimeout: window.setTimeout });
  const input = document.querySelector("[data-frame-key]")!;
  input.value = value;
  input.fire("change");
  return {
    input, puts,
    change(text: string) { input.value = text; input.fire("change"); },
    notice: () => document.querySelector("#lg-quote-error .studio-reason")?.textContent,
    async save() {
      const button = document.getElementById("lg-variant-save")!;
      button.click();
      for (const end = performance.now() + 5000; button.disabled && performance.now() < end;) await settle();
      expect(button.disabled).toBe(false);
      const error = document.getElementById("lg-quote-error")!;
      return error.hidden ? document.getElementById("lg-quote-ok")!.textContent : error.textContent;
    },
  };
}

it.each([true, false])("Templates keeps the first edit and retries only the draft (heading first %s)", async first => {
  const a = await editor(QUOTE_EDITOR_SCRIPT, "header.tagline", "First edit");
  const bare = { ...initial, section_slot: { card: "bare" } };
  const b = await editor(QUOTE_EDITOR_SCRIPT_V2, "section_slot.card", "bare");
  const [winner, other] = first ? [a, b] : [b, a];
  const opened = await read();
  expect(await winner.save()).toBe("Saved.");
  expect((await read()).body.frame_config).toMatchObject(first ? heading : bare);
  const notice = await other.save();
  expect.soft((await read()).body.frame_config).toMatchObject(first ? heading : bare);
  expect.soft(notice).toMatch(/someone else|another editor/i);
  expect(other.input.value).toBe(first ? "bare" : "First edit");
  expect(winner.puts[0]?.get("If-Match")).toBe(opened.tag);
  expect(winner.puts[0]?.get("X-Look-Version")).toBe("1");
  expect(await other.save()).toBe("Saved.");
  expect((await read()).body.frame_config).toMatchObject({ ...heading, section_slot: bare.section_slot });
  const count = other.puts.length;
  expect(await other.save()).toBe("Saved.");
  expect(other.puts).toHaveLength(count);
});

// Lose the response only after the real handler has committed the edit.
function loseNextFrameReply() {
  const transport = send;
  send = async (url, init) => {
    const reply = await transport(url, init);
    if (String(url) === ADMIN + frame && init?.method === "PUT" && reply.ok) {
      send = transport;
      throw new Error("Reply lost");
    }
    return reply;
  };
}

for (const [name, script] of [["plain", QUOTE_EDITOR_SCRIPT], ["inspector", QUOTE_EDITOR_SCRIPT_V2]] as const) {
  it.each(["First edit", "New text"])("Templates " + name + " recovers a lost answer, then saves %s", async text => {
    const ui = await editor(script, "header.tagline", "First edit");
    loseNextFrameReply();
    expect(await ui.save()).toContain("Reply lost");
    expect((await read()).body.frame_config).toEqual(heading);
    if (text !== "First edit") ui.change(text);
    expect(await ui.save()).toBe("Saved.");
    expect((await read()).body.frame_config.header.tagline).toBe(text);
  });

  it("Templates " + name + " protects a foreign edit after losing its own reply", async () => {
    const ui = await editor(script, "header.tagline", "First edit");
    loseNextFrameReply();
    expect(await ui.save()).toContain("Reply lost");
    const other = await editor(script, "header.tagline", "Other");
    expect(await other.save()).toBe("Saved.");
    ui.change("New text");
    expect(await ui.save()).toContain("in another tab or by someone else");
    expect(ui.input.value).toBe("New text");
    expect((await read()).body.frame_config.header.tagline).toBe("Other");
  });

  it.each(["First edit", "Original"])("Templates " + name + " protects the same field until the draft matches %s", async text => {
    const first = await editor(script, "header.tagline", "First edit");
    const second = await editor(script, "header.tagline", "Other");
    expect(await first.save()).toBe("Saved.");
    for (let i = 0; i < 2; i++) {
      const message = await second.save();
      expect.soft(message).toContain("in another tab or by someone else");
      expect.soft(message).not.toMatch(/save again|reload/i);
      expect.soft(second.notice()).toContain("in another tab or by someone else");
      expect(second.input.value).toBe("Other");
      expect((await read()).body.frame_config).toEqual(heading);
    }
    second.change(text);
    expect(await second.save()).toBe("Saved.");
    expect((await read()).body.frame_config).toEqual(heading);
    expect(second.input.value).toBe("First edit");
    second.change("Reviewed");
    expect(await second.save()).toBe("Saved.");
    expect((await read()).body.frame_config.header.tagline).toBe("Reviewed");
  });
}

it("two simultaneous saves of one revision commit only the winner", async () => {
  const { tag } = await read();
  const replies = await Promise.all([save(heading, tag), save(margin, tag)]);
  expect(replies.map(r => r.status).sort()).toEqual([200, 412]);
  expect((await read()).body.frame_config).toEqual(replies[0]!.ok ? heading : margin);
});

function pageFrame() {
  type Provider = { read(): Promise<typeof initial>; write(value: typeof initial, paths: string[]): Promise<void> };
  const providers = new Map<string, Provider>();
  const inspector = { records: (name: string, provider: Provider) => providers.set(name, provider) };
  const document = miniDocument(`<div id="lg-quote-editor" data-funnel-public-id="${FUNNEL}">
    <div data-insp-root data-insp-quote-id="61"></div></div>`);
  const fetch = (path: string, init?: RequestInit) => send(ADMIN + path, init);
  runInNewContext(studioRecordsScript(), { window: { __LG_INSPECTOR__: inspector }, document, fetch, URLSearchParams });
  return providers.get("frame")!;
}

it("Page frame recovers a lost answer even after typing new text", async () => {
  const provider = pageFrame();
  const draft = await provider.read();
  const press = () => provider.write(draft, ["header.tagline"]);
  draft.header.tagline = "First edit";
  loseNextFrameReply();
  await expect(press()).rejects.toThrow("Reply lost");
  expect((await read()).body.frame_config).toEqual(heading);
  draft.header.tagline = "New text";
  await press();
  expect((await read()).body.frame_config.header.tagline).toBe("New text");
});

it("the Page frame inspector refuses a stale phone margin and preserves the draft on retry", async () => {
  const provider = pageFrame();
  const draft = await provider.read();
  draft.mobile.side_margin_px = 17;
  expect((await save(heading, (await read()).tag)).status).toBe(200);
  const retry = () => provider.write(draft, ["mobile.side_margin_px"]);
  const error = await retry().catch((e: Error) => e.message);
  expect.soft((await read()).body.frame_config).toMatchObject(heading);
  expect(error).toBe(reason);
  expect(draft.mobile.side_margin_px).toBe(17);
  await retry();
  expect((await read()).body.frame_config).toMatchObject({ ...heading, mobile: margin.mobile });
});

it("the Page frame inspector saves twice and Templates retries its stale tagline", async () => {
  const other = await editor(QUOTE_EDITOR_SCRIPT_V2, "header.tagline", "First edit");
  const provider = pageFrame();
  const draft = await provider.read();
  for (const px of [12, 17]) {
    draft.mobile.side_margin_px = px;
    await provider.write(draft, ["mobile.side_margin_px"]);
    expect((await read()).body.frame_config.mobile.side_margin_px).toBe(px);
  }
  expect(await other.save()).toMatch(/someone else/i);
  expect((await read()).body.frame_config).toEqual(margin);
  expect(other.input.value).toBe("First edit");
  expect(await other.save()).toBe("Saved.");
  expect((await read()).body.frame_config).toEqual({ ...heading, mobile: margin.mobile });
});

it("Page frame retries a sibling field but refuses a second change to the same field", async () => {
  const provider = pageFrame();
  const draft = await provider.read();
  draft.header.tagline = "Draft";
  const retry = () => provider.write(draft, ["header.tagline"]);
  const sibling = { ...initial, header: { ...initial.header, enabled: false } };
  expect((await save(sibling, (await read()).tag)).status).toBe(200);
  await expect(retry()).rejects.toThrow(reason);
  await retry();
  expect((await read()).body.frame_config.header).toEqual({ enabled: false, tagline: "Draft" });
  draft.header.tagline = "Another draft";
  expect((await save(heading, (await read()).tag)).status).toBe(200);
  await expect(retry()).rejects.toThrow(reason);
  await expect(retry()).rejects.toThrow(/another editor|someone else/i);
  expect(draft.header.tagline).toBe("Another draft");
  expect((await read()).body.frame_config).toEqual(heading);
});

it("an ordinary frame write leaves the theme column alone and saves the same bytes", async () => {
  db.prepare(`CREATE TRIGGER no_theme_write BEFORE UPDATE OF theme_json ON leadgen_funnels
    BEGIN SELECT RAISE(ABORT, 'unexpected theme update'); END`).run();
  expect((await save(margin, (await read()).tag)).status).toBe(200);
  expect((await read()).body.frame_record).toEqual({ frame_config_json: JSON.stringify(margin), theme_json: null });
});

it.each(["none", "before theme", "before frame", "after frame"])("companion frame guards its plan against a competing edit (%s)", async when => {
  const original = { ...initial, progress: { style: "dyn_sections", label_upcoming: "own_513765" } };
  start(original, { looks: { headline: { "text.size": 30 } } });
  const opened = await read();
  const response = await send(ADMIN + "/api/admin/leadgen/looks/plan", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ scope: "funnel", targetId: FUNNEL, role: "progress_label",
      changes: { "state.upcoming.text_colour": "#634a81" } }),
  });
  expect(response.status).toBe(200);
  const { requests } = await response.json() as { requests: {
    url: string; method: string; body: unknown; headers?: Record<string, string>;
  }[] };
  expect(requests.map(r => r.url)).toEqual([theme, frame]);
  const apply = (index: number) => {
    const r = requests[index]!;
    return send(ADMIN + r.url, { method: r.method, headers: { "Content-Type": "application/json", ...r.headers },
      body: JSON.stringify(r.body) });
  };
  const competing = { ...original, header: heading.header };
  if (when === "before theme") expect((await save(competing, opened.tag)).status).toBe(200);
  expect((await apply(0)).status).toBe(200);
  const afterTheme = await read();
  expect(afterTheme.tag).not.toBe(opened.tag);
  if (when === "before frame") expect((await save(competing, afterTheme.tag)).status).toBe(200);
  const result = await apply(1);
  if (when.startsWith("before")) {
    expect(result.status).toBe(412);
    expect((await read()).body.frame_config.header).toEqual(heading.header);
  } else {
    expect(result.status).toBe(200);
    expect(requests[1]!.headers?.["If-Match"]).toBe(afterTheme.tag);
    if (when === "after frame") expect((await save(competing, afterTheme.tag)).status).toBe(412);
    const saved = (await read()).body.frame_record;
    expect(JSON.parse(saved.theme_json!)).toMatchObject({ looks: {
      headline: { "text.size": 30 }, progress_label: { "state.upcoming.text_colour": "#634a81" },
    } });
    expect(saved.frame_config_json).not.toContain("label_upcoming");
  }
});

it.each([true, false])("a frame and a mapped look share one revision (look first %s)", async first => {
  const a = await read(), b = await read();
  expect((await save(first ? colour : margin, a.tag)).status).toBe(200);
  const saved = await read();
  expect(saved.body.frame_config).toMatchObject(first ? colour : margin);
  const stale = await save(first ? margin : colour, b.tag);
  expect(stale.status).toBe(412);
  expect(await stale.json()).toEqual({ error: reason });
  expect((await read()).body.frame_record).toEqual(saved.body.frame_record);
});

it.each([true, false])("a slot look and a palette change protect each other (slot first %s)", async first => {
  const a = await read(theme), b = await read(theme);
  const slot = { looks: { slot: { "place.align": "start" } } };
  const palette = { theme_json: { version: 1, palette: { brand_primary: "#315478" } } };
  expect((await put(theme, first ? slot : palette, a.tag)).status).toBe(200);
  const saved = (await read()).body.frame_record;
  expect(JSON.parse(saved.theme_json!)).toMatchObject(first ? slot : palette.theme_json);
  expect((await put(theme, first ? palette : slot, b.tag)).status).toBe(412);
  expect((await read()).body.frame_record).toEqual(saved);
});

it.each([true, false])("a theme edit and a plain frame edit (theme first %s)", async first => {
  const a = await read(), b = await read(theme);
  const palette = { version: 1, palette: { brand_primary: "#315478" } };
  if (!first) expect((await save(heading, a.tag)).status).toBe(200);
  expect((await put(theme, { theme_json: palette }, b.tag)).status).toBe(200);
  if (first) expect((await save(heading, a.tag)).status).toBe(412);
  const saved = (await read()).body;
  expect(saved.frame_config).toMatchObject(first ? initial : heading);
  expect(JSON.parse(saved.frame_record.theme_json!)).toEqual(palette);
});

it("REQUESTS 1771: only a specific revision opts into a comparison", async () => {
  expect((await put(frame, { frame_config_json: heading }, undefined, false)).status).toBe(200);
  for (const [tag, draft] of [[undefined, margin], ["*", initial]] as const) {
    expect.soft((await save(draft, tag)).status).toBe(200);
    expect.soft((await read()).body.frame_config).toMatchObject(draft);
  }
});

it("repeating an unchanged save keeps the same revision and does not invalidate the page", async () => {
  const opened = await read();
  for (let n = 0; n < 2; n++) {
    const result = await save(opened.body.frame_config, opened.tag);
    expect(result.status).toBe(200);
    expect(result.headers.get("ETag")).toBe(opened.tag);
    expect(await result.json()).toMatchObject({ bumped_variants: 0 });
  }
});

it.each(["writes a look", "only retains an existing look", "classic"])("keep-engine when a save %s", async mode => {
  db.prepare("UPDATE leadgen_sections SET content_json = ?").run(JSON.stringify({ components: [
    { type: "QuestionHeadline", question_id: "heading", props: { text: "Question" } },
  ] }));
  const before = mode === "classic" ? initial : { ...initial, progress: { style: "dyn_sections" } };
  const existing = mode === "only retains an existing look" ? { looks: { headline: { "text.size": 30 } } } : null;
  start(before, existing);
  const opened = await read();
  const result = await save(existing ? margin : colour, opened.tag);
  const saved = (await read()).body;
  if (mode === "writes a look") {
    expect(result.status).toBe(200);
    expect(JSON.parse(saved.frame_record.theme_json!)).toMatchObject({
      engine: "dyn", looks: { header_row: { "box.fill.colour": "#315478" } },
    });
    expect(result.headers.get("ETag")).toBe((await read()).tag);
  } else if (existing) {
    // S0, 23 Dec: removing the last newer setting retains the look and the engine together.
    expect(result.status).toBe(200);
    expect(saved.frame_config).toEqual(margin);
    expect(JSON.parse(saved.frame_record.theme_json!)).toEqual({ ...existing, engine: "dyn" });
    expect(result.headers.get("ETag")).toBe((await read()).tag);
  } else {
    expect(result.status).toBe(200);
    expect(saved.frame_record.theme_json).toBeNull();
    expect(saved.frame_config).toMatchObject(colour);
  }
});

// The real quote Save, inspector queue, look panel and record providers share a document and fetch.
// A second tab has its own scripts but the same database. Only the transport is local.
async function tab(between?: () => Promise<void>) {
  const boot = { funnel_public_id: FUNNEL, selected_variant_is_control: true, sections: [],
    frame: await (await send(ADMIN + frame)).json(), theme: await (await send(ADMIN + theme)).json() };
  const document = miniDocument(`<html><head></head><body>
    <div id="lg-quote-editor" data-funnel-public-id="${FUNNEL}">
    <button id="lg-variant-save">Save</button><p id="lg-quote-ok" hidden></p><p id="lg-quote-error" hidden></p>
    ${renderTemplatesTabPanel(true, [], true)}<input data-theme-key="palette.brand_primary" type="text">
    ${renderScreenHost({ live: true, sectionPublicId: null, quoteId: 61 }, ["theme-frame", "part-defaults"])}
    <script id="lg-quote-data" type="application/json">${JSON.stringify(boot)}</script></div></body></html>`);
  useDocument(document);
  const window = { addEventListener() {}, clearTimeout() {}, setTimeout() {}, confirm: () => true,
    location: { hash: "", search: "?funnel=" + FUNNEL },
    __LG_INSPECTOR__: undefined as undefined | { assignFunnelTheme(id: string, theme: object): Promise<void> } };
  const writes: number[] = [];
  async function fetch(path: string, init?: RequestInit) {
    const reply = await send(ADMIN + path, init);
    if (init?.method === "PUT" && path === frame) writes.push(reply.status);
    if (init?.method === "PUT" && path === theme && reply.ok && between) await between();
    return reply;
  }
  const scope = { window, document, fetch, Event, FormData, URLSearchParams, setTimeout: window.setTimeout };
  runInNewContext([QUOTE_EDITOR_SCRIPT_V2, themeScreenClientScript("funnel-theme"), studioRecordsScript(),
    screenHostScript(false)].join("\n;\n"), scope);
  const field = (selector: string) => document.querySelector(selector)!;
  const edit = (selector: string, value: string) => {
    const input = field(selector);
    input.value = value;
    input.fire("input");
    input.fire("change");
  };
  async function open(name: string) {
    field(`[data-insp-screen="${name}"]`).click();
    await settle();
  }
  await open("theme-frame");
  const phone = '[data-insp-control="theme-frame/background/content-area/side-margin-on-phones"] input';
  async function press() {
    const button = field("#lg-variant-save");
    button.click();
    for (const end = performance.now() + 5000; button.disabled && performance.now() < end;) await settle();
    expect(button.disabled).toBe(false);
    return field("#lg-quote-error").hidden ? field("#lg-quote-ok").textContent : field("#lg-quote-error").textContent;
  }
  const saved = async () => expect(await press()).toMatch(/^Saved\./);
  return {
    request: scope.fetch, writes, press, saved, phone: () => field(phone).value,
    async margin(px: number) { await open("theme-frame"); edit(phone, String(px)); },
    title(value: string) { edit('[data-frame-key="header.tagline"]', value); },
    type(value: string) { edit('[data-theme-key="palette.brand_primary"]', value); },
    async colour(value: string) { edit('[data-theme-key="palette.brand_primary"]', value); await saved(); },
    async pick(value: string) {
      await window.__LG_INSPECTOR__!.assignFunnelTheme(FUNNEL, { version: 1, palette: { brand_primary: value } });
    },
    async openLook() {
      await open("part-defaults");
      const kind = field('[data-look-kind="headline"]');
      if (kind.querySelector("[data-look-kind-toggle]")!.getAttribute("aria-expanded") !== "true") {
        kind.querySelector("[data-look-kind-toggle]")!.click();
        await settle();
      }
      return kind;
    },
    async look(radius: number, says = "Saved.") {
      const kind = await this.openLook();
      const input = kind.querySelector('[data-look-key="box.corners.all"]')!.querySelector('[data-look-input] input[type="number"]')!;
      input.value = String(radius);
      input.fire("change");
      kind.querySelector("[data-look-save]")!.click();
      for (const end = performance.now() + 5000; performance.now() < end && kind.querySelector("[data-look-status]")!.textContent === "Saving…";) await settle();
      expect(kind.querySelector("[data-look-status]")!.textContent).toBe(says);
    },
  };
}

it("Page frame A: reverting after a refusal shows the other tab's margin and allows a new edit", async () => {
  const ui = await tab();
  expect(ui.phone()).toBe("8");
  await ui.margin(17);
  const other = await tab();
  await other.margin(33);
  await other.saved();
  expect(await ui.press()).toContain(reason);
  expect(ui.phone()).toBe("17");
  await ui.margin(8);
  await ui.saved();
  expect({ shown: ui.phone(), stored: (await read()).body.frame_config.mobile.side_margin_px })
    .toEqual({ shown: "33", stored: 33 });
  await ui.margin(21);
  await ui.saved();
  expect((await read()).body.frame_config.mobile.side_margin_px).toBe(21);
});

/** The saved theme's page (Themes): the same Page frame panel, its own Save and status line. */
async function themesPage() {
  const document = miniDocument(`<html><head></head><body>${hostSave()}${renderScreenHost(
    { live: false, sectionPublicId: null, quoteId: null, themeId: "sample" }, THEME_SCREEN_ENTRIES, { externalSave: true })}</body></html>`);
  useDocument(document);
  const window = { addEventListener() {}, clearTimeout() {}, setTimeout() {}, confirm: () => true,
    location: { hash: "", search: "" }, __LG_THEME_FUNNELS__: [FUNNEL], __LG_THEME_ID__: "sample" };
  const record = { id: "sample", name: "Sample", roles: {}, typography: {}, controls: {} };
  const fetch = async (path: string, init?: RequestInit) => path.includes("/themes/sample")
    ? new Response(JSON.stringify({ item: record })) : send(ADMIN + path, init);
  runInNewContext([themeScreenClientScript("theme"), studioRecordsScript(), savedThemeProviderScript("sample"), screenHostScript(false)]
    .join("\n;\n"), { window, document, fetch, Event, FormData, URLSearchParams, setTimeout: window.setTimeout });
  const field = (selector: string) => document.querySelector(selector)!;
  field('[data-insp-screen="theme-frame"]').click();
  for (let n = 0; n < 10; n++) await settle();
  const input = (name: string) => field(`[data-insp-control="theme-frame/background/content-area/${name}"] input`);
  return {
    phone: () => input("side-margin-on-phones").value,
    async set(name: string, value: number) {
      input(name).value = String(value);
      input(name).fire("input");
      input(name).fire("change");
      await settle();
    },
    async press() {
      const button = field("[data-insp-host-save]");
      if (button.disabled) return "Save is off";
      button.click();
      for (let n = 0; n < 60; n++) await settle();
      return field("[data-insp-host-status]").textContent;
    },
  };
}
const storedFrame = async () => (await read()).body.frame_config;

it.each([false, true])("Themes page: reverting after a refusal shows the other tab's margin (second field %s)", async second => {
  const ui = await themesPage();
  expect(ui.phone()).toBe("8");
  await ui.set("side-margin-on-phones", 17);
  if (second) await ui.set("width-on-desktop", 700);
  const other = await tab();
  await other.margin(33);
  await other.saved();
  expect(await ui.press()).toContain(reason);
  await ui.set("side-margin-on-phones", 8);
  expect(await ui.press()).toMatch(/^Saved\./);
  expect({ shown: ui.phone(), stored: (await storedFrame()).mobile.side_margin_px }).toEqual({ shown: "33", stored: 33 });
  if (second) expect((await storedFrame()).section_slot).toMatchObject({ max_width_px: 700 });
});

it("Page frame and Templates edited together: reverting the margin after a refusal shows the other tab's", async () => {
  const ui = await tab();
  await ui.margin(17);
  ui.title("Mine");
  const other = await tab();
  await other.margin(33);
  await other.saved();
  expect(await ui.press()).toContain(reason);
  await ui.margin(8);
  await ui.saved();
  expect({ shown: ui.phone(), stored: (await storedFrame()).mobile.side_margin_px }).toEqual({ shown: "33", stored: 33 });
  expect((await storedFrame()).header.tagline).toBe("Mine");
  await ui.margin(21);
  await ui.saved();
  expect((await storedFrame()).mobile.side_margin_px).toBe(21);
});

it.each(["B", "C"])("Page frame %s: reverting after a lost answer restores the original margin", async which => {
  const ui = await tab();
  expect(ui.phone()).toBe("8");
  await ui.margin(17);
  loseNextFrameReply();
  expect(await ui.press()).toContain("Reply lost");
  expect((await read()).body.frame_config.mobile.side_margin_px).toBe(17);
  await ui.margin(8);
  await ui.saved();
  if (which === "B") {
    ui.title("Revised");
    const result = await ui.press();
    if (!result.startsWith("Saved.")) {
      expect(result).toContain(reason);
      await ui.saved();
    }
    expect((await read()).body.frame_config.header.tagline).toBe("Revised");
  }
  expect({ shown: ui.phone(), stored: (await read()).body.frame_config.mobile.side_margin_px })
    .toEqual({ shown: "8", stored: 8 });
});

it.each(["colour", "look", "pick"] as const)("one tab: %s then frame, first press five times", async action => {
  const ui = await tab();
  for (let i = 1; i <= 5; i++) {
    const value = "#31457" + i;
    if (action === "look") await ui.look(i);
    else await ui[action](value);
    if (action === "colour") await ui.margin(10 + i);
    else ui.title("Title " + i);
    await ui.saved();
    const saved = (await read()).body;
    expect(saved.frame_config).toMatchObject(action === "colour"
      ? { mobile: { side_margin_px: 10 + i } } : { header: { tagline: "Title " + i } });
    expect(JSON.parse(saved.frame_record.theme_json!)).toMatchObject(action === "look"
      ? { looks: { headline: { "box.corners.all": i } } } : { palette: { brand_primary: value } });
    expect(ui.writes).toEqual(Array(i).fill(200));
  }
});

it("one tab: frame first, then theme, both drafts open in either order", async () => {
  const ui = await tab();
  await ui.margin(12);
  await ui.saved();
  await ui.colour("#435678");
  ui.title("Together");
  await ui.margin(15);
  await ui.saved();
  expect((await read()).body.frame_config).toMatchObject({ header: { tagline: "Together" }, mobile: { side_margin_px: 15 } });
  await ui.margin(17);
  ui.title("Reversed");
  await ui.look(8);
  await ui.pick("#315478");
  await ui.saved();
  expect((await read()).body.frame_config).toMatchObject({ header: { tagline: "Reversed" }, mobile: margin.mobile });
  expect(ui.writes).toEqual([200, 200, 200, 200, 200]);
});

// T-TWO: the same theme setting in two windows. The second person is told once; the first value stays until they save again.
const CLASH = "Someone else changed this setting. Save again to use yours.";
it("theme look: the second window is told, keeps its draft, and its next Save is a decision", async () => {
  const a = await tab(), b = await tab();
  const radius = async () => JSON.parse((await read()).body.frame_record.theme_json!).looks.headline["box.corners.all"];
  await b.openLook();
  await a.look(2);
  await a.look(4); // one person, twice in a row
  await b.look(9, CLASH);
  expect(await radius()).toBe(4);
  await b.look(9);
  expect(await radius()).toBe(9);
  await b.look(12);
  expect(await radius()).toBe(12);
  // The other way round, and a warning already answered is given again when the same value comes back.
  await a.look(5, CLASH);
  expect(await radius()).toBe(12);
  await a.look(5);
  await a.look(4);
  await b.look(13, CLASH);
  expect(await radius()).toBe(4);
});

it("theme colour: the second window is told, and its next Save is a decision", async () => {
  const a = await tab(), b = await tab();
  const colour = async () => JSON.parse((await read()).body.frame_record.theme_json!).palette.brand_primary;
  await a.colour("#111111");
  await a.colour("#222222");
  b.type("#333333");
  expect(await b.press()).toContain(CLASH);
  expect(await colour()).toBe("#222222");
  await b.saved();
  expect(await colour()).toBe("#333333");
  await b.colour("#444444");
  expect(await colour()).toBe("#444444");
  // The other way round.
  a.type("#555555");
  expect(await a.press()).toContain(CLASH);
  expect(await colour()).toBe("#444444");
  await a.saved();
  expect(await colour()).toBe("#555555");
});

it("another tab saves a frame between our theme write and its re-read", async () => {
  const ui = await tab(async () => {
    // The second editor opens on the theme just stored, while the first is still waiting for its reply.
    const fresh = await editor(QUOTE_EDITOR_SCRIPT_V2, "header.tagline", "First edit");
    expect(await fresh.save()).toBe("Saved.");
  });
  await ui.colour("#324567");
  await ui.margin(17);
  expect(await ui.press()).toContain(reason);
  expect(ui.phone()).toBe("17");
  expect((await read()).body.frame_config).toEqual(heading);
  await ui.saved();
  expect((await read()).body.frame_config).toEqual({ ...heading, mobile: margin.mobile });
  expect(ui.writes).toEqual([412, 200]);
});

it("a new caller can save a frame with both drafts open, without naming either panel", async () => {
  const ui = await tab();
  await ui.margin(17);
  ui.title("Keep both drafts");
  const result = await ui.request(frame, { method: "PUT", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ frame_config_json: { ...initial, section_slot: { card: "bare" } } }) });
  expect(result.status).toBe(200);
  await ui.saved();
  expect(ui.writes).toEqual([200, 200, 200]);
  expect((await read()).body.frame_config).toMatchObject({
    mobile: margin.mobile, header: { tagline: "Keep both drafts" }, section_slot: { card: "bare" },
  });
});

it("a foreign frame before our theme stays foreign, then the next own save follows a successful retry", async () => {
  const ui = await tab();
  expect((await save(margin, (await read()).tag)).status).toBe(200);
  await ui.pick("#314678");
  ui.title("Kept");
  expect(await ui.press()).toMatch(/someone else/i);
  expect((await read()).body.frame_config).toEqual(margin);
  await ui.saved();
  await ui.look(6);
  ui.title("Next");
  await ui.saved();
  expect(ui.writes).toEqual([412, 200, 200]);
  expect((await read()).body.frame_config).toMatchObject({ mobile: margin.mobile, header: { tagline: "Next" } });
});

it("Page frame cannot advance past a foreign frame before our theme save", async () => {
  const ui = await tab();
  await ui.margin(17);
  expect((await save(heading, (await read()).tag)).status).toBe(200);
  await ui.pick("#315478");
  expect(await ui.press()).toContain(reason);
  expect((await read()).body.frame_config).toEqual(heading);
  await ui.saved();
  expect(ui.writes).toEqual([412, 200]);
  expect((await read()).body.frame_config).toEqual({ ...heading, mobile: margin.mobile });
});

it("Templates cannot adopt a foreign frame after our theme save", async () => {
  const ui = await tab();
  await ui.colour("#315478");
  expect((await save(margin, (await read()).tag)).status).toBe(200);
  ui.title("First edit");
  expect(await ui.press()).toContain("in another tab or by someone else");
  expect((await read()).body.frame_config).toEqual(margin);
  await ui.saved();
  expect(ui.writes).toEqual([412, 200]);
  expect((await read()).body.frame_config).toEqual({ ...heading, mobile: margin.mobile });
});

it.each(["Templates", "Page frame"])("%s waits for the pending theme reply before saving", async panel => {
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  const ui = await tab(() => pending);
  if (panel === "Templates") ui.title("First edit");
  else await ui.margin(17);
  const picking = ui.pick("#315478");
  await settle();
  expect((await read()).body.frame_record.theme_json).toContain("#315478");
  const saving = ui.press();
  await settle();
  expect.soft(ui.writes).toEqual([]);
  release();
  await picking;
  expect(await saving).toMatch(/^Saved[.]/);
  expect(ui.writes).toEqual([200]);
  expect((await read()).body.frame_config).toEqual(panel === "Templates" ? heading : margin);
});

const looks = { headline: { "text.size": 30 } };
const quote = "lgq_" + "61".padStart(26, "0");
const lane = { ...initial, progress: { style: "dyn_sections" } };
function plainSections() {
  db.prepare("UPDATE leadgen_sections SET content_json = ?").run(JSON.stringify({ components: [
    { type: "QuestionHeadline", question_id: "heading", props: { text: "Question" } },
  ] }));
}

// The SQLite adapter prepares the actual statement at run(), after the route
// has checked the revision. Let a competing edit land in that window.
function beforeFrameUpdate(edit: () => void) {
  let pending = true;
  send = routerFetch({
    prepare(sql) {
      if (pending && /^UPDATE leadgen_funnels SET frame_config_json/i.test(sql.trim())) {
        pending = false;
        edit();
      }
      return db.prepare(sql);
    },
    close: () => db.close(),
  });
}

it.each(["frame", "theme"])("frame undo loses a race at UPDATE against a new %s", async column => {
  const original = await read();
  const accepted = await save(heading, original.tag);
  expect(accepted.status).toBe(200);
  const other = column === "frame" ? margin : heading;
  const palette = column === "theme" ? { palette: { brand_primary: "#315478" } } : null;
  beforeFrameUpdate(() => start(other, palette));
  const reply = await put(frame, { restore: original.body.frame_record }, accepted.headers.get("ETag")!);
  expect(reply.status).toBe(412);
  expect(reply.headers.has("X-Frame-Change")).toBe(false);
  expect((await read()).body.frame_record).toEqual({
    frame_config_json: JSON.stringify(other), theme_json: palette && JSON.stringify(palette),
  });
});

it("a marker-only theme rewrite checks the same inline settings as a mapped colour", async () => {
  plainSections();
  start(lane, { looks, controls: { button_size: "s" } });
  const opened = await read();
  const reply = await save(margin, opened.tag);
  expect(reply.status).toBe(400);
  expect(await reply.json()).toMatchObject({ problems: [{ path: "theme.controls.button_size" }] });
  expect((await read()).body.frame_record).toEqual(opened.body.frame_record);
});

it.each(["marker", "colour"])("unversioned frame keeps a concurrent palette when writing a %s", async kind => {
  const marker = kind === "marker";
  if (marker) plainSections();
  const before = marker ? lane : initial;
  start(before, { looks });
  const competing = { looks, palette: { brand_primary: "#315478" } };
  beforeFrameUpdate(() => start(before, competing));
  const reply = await put(frame, { frame_config_json: marker ? margin : colour }, undefined, false);
  expect(reply.status).toBe(412);
  expect(reply.headers.has("X-Frame-Change")).toBe(false);
  expect((await read()).body.frame_record).toEqual({
    frame_config_json: JSON.stringify(before), theme_json: JSON.stringify(competing),
  });
});

it.each([true, false])("unversioned frame maps a colour while removing progress (look already stored %s)", async retained => {
  plainSections();
  start(lane, retained ? { looks } : null);
  const reply = await put(frame, { frame_config_json: colour }, undefined, false);
  expect(reply.status).toBe(retained ? 200 : 409);
  const saved = (await read()).body;
  if (retained) expect(JSON.parse(saved.frame_record.theme_json!)).toMatchObject({ engine: "dyn", looks });
  else {
    expect(saved.frame_config).toEqual(lane);
    expect(saved.frame_record.theme_json).toBeNull();
  }
});

it("a section save keeping the engine advances both open frame drafts", async () => {
  plainSections();
  start(initial, { looks });
  db.prepare("UPDATE leadgen_sections SET dyn_json = ? WHERE id = 61").run(JSON.stringify({ reveal: { reveal: "one_by_one" } }));
  const ui = await tab();
  await ui.margin(17);
  ui.title("First edit");
  const result = await ui.request("/api/admin/leadgen/sections/" + SEC.a, {
    method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ dyn: {} }),
  });
  expect(result.status, await result.text()).toBe(200);
  expect(JSON.parse((await read()).body.frame_record.theme_json!)).toEqual({ looks, engine: "dyn" });
  await ui.saved();
  expect(ui.writes).toEqual([200, 200]);
  expect((await read()).body.frame_config).toEqual({ ...heading, mobile: margin.mobile });
});

it("Apply and Undo use the preview's revision even when the write must keep the engine", async () => {
  plainSections();
  const before = { version: 1, progress: { thickness: "m" } };
  start(before, { looks });
  for (const [id, config] of [[61, lane], [62, { ...initial, progress: { thickness: "s" } }]] as const) {
    db.prepare("INSERT INTO leadgen_frame_templates (id, public_id, name, frame_json) VALUES (?, ?, ?, ?)")
      .run(id, "lgft_" + String(id).padStart(26, "0"), "Example " + id, JSON.stringify(config));
  }
  db.prepare("UPDATE leadgen_funnels SET frame_template_id = 61").run();
  const apply = (body: object, revision?: string) => send(ADMIN + base + "/apply-template", {
    method: "POST", headers: { "Content-Type": "application/json", ...LOOK_VERSION, ...(revision && { "If-Match": revision }) },
    body: JSON.stringify(body),
  });
  const opened = await read();
  const preview = await apply({ template_id: 62, dry_run: true });
  const { revision, undo_after } = await preview.json() as { revision: string; undo_after: object };
  expect(undo_after).toBeDefined();
  expect((await read()).tag).toBe(opened.tag);
  const reply = await apply({ template_id: 62 }, revision);
  expect(reply.status).toBe(200);
  expect(await reply.json()).toMatchObject({ undo: undo_after });
  const applied = await read();
  expect(JSON.parse(applied.body.frame_record.theme_json!)).toEqual({ looks, engine: "dyn" });
  expect(JSON.parse(reply.headers.get("X-Frame-Change")!)).toMatchObject({ previous: opened.tag, version: applied.tag });
  const undo = await apply({ undo: undo_after });
  expect(undo.status).toBe(200);
  const restored = await read();
  expect(restored.body.frame_record.frame_config_json).toBe(JSON.stringify(before));
  expect(JSON.parse(undo.headers.get("X-Frame-Change")!)).toMatchObject({ previous: applied.tag, version: restored.tag });
});

it("a lost template switch points back to the preview", async () => {
  plainSections();
  start(initial, { looks });
  db.prepare("INSERT INTO leadgen_frame_templates (id, public_id, name, frame_json) VALUES (61, ?, 'Example', ?)")
    .run("lgft_" + "61".padStart(26, "0"), JSON.stringify(lane));
  db.prepare("UPDATE leadgen_funnels SET frame_template_id = 61").run();
  db.prepare(`CREATE TRIGGER lost_switch BEFORE UPDATE OF frame_template_id ON leadgen_funnels
    BEGIN SELECT RAISE(IGNORE); END`).run();
  const result = await send(ADMIN + base + "/apply-template", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ template_id: null }),
  });
  expect(result.status).toBe(412);
  const { error } = await result.json() as { error: string };
  const panel = miniDocument(renderTemplatesTabPanel(true, [], true));
  expect(error).toContain("in another tab or by someone else");
  expect(error).toContain(panel.getElementById("lg-tpl-apply-back-btn")!.textContent);
  expect(error).not.toContain("Save");
});

it("keeping a part look cannot replace unreadable theme text with a marker", async () => {
  plainSections();
  db.prepare("UPDATE leadgen_sections SET content_json = json_set(content_json, '$.components[0].look', json(?))")
    .run(JSON.stringify({ "text.size": 30 }));
  start(lane);
  db.prepare("UPDATE leadgen_funnels SET theme_json = 'unreadable'").run();
  expect((await save(margin, (await read()).tag)).status).toBe(409);
  expect((await read()).body.frame_record).toEqual({ frame_config_json: JSON.stringify(lane), theme_json: "unreadable" });
});

it("Templates refuses a quote default until the quote chooses another template", async () => {
  db.prepare("PRAGMA foreign_keys = ON").run();
  expect(db.prepare("PRAGMA foreign_keys").get()).toEqual({ foreign_keys: 1 });
  for (const id of [61, 62]) {
    db.prepare("INSERT INTO leadgen_frame_templates (id, public_id, name, frame_json) VALUES (?, ?, ?, ?)")
      .run(id, "lgft_" + String(id).padStart(26, "0"), "Example " + id, JSON.stringify(initial));
  }
  db.prepare("INSERT INTO leadgen_quote_default_template (quote_public_id, frame_template_id) VALUES (?, 61)").run(quote);
  const remove = () => send(ADMIN + "/api/admin/leadgen/frame-template-records/61", { method: "DELETE" });
  const template = db.prepare("SELECT id FROM leadgen_frame_templates WHERE id = 61");
  const refused = await remove();
  expect(refused.status).toBe(409);
  expect(await refused.json()).toMatchObject({
    error: expect.stringMatching(/in use.*choose another default template.*Synthetic/i),
    in_use: { quotes: [{ public_id: quote, name: "Synthetic" }] },
  });
  expect(template.get()).toEqual({ id: 61 });
  expect(db.prepare("SELECT frame_template_id FROM leadgen_quote_default_template WHERE quote_public_id = ?").get(quote))
    .toEqual({ frame_template_id: 61 });
  db.prepare("UPDATE leadgen_quote_default_template SET frame_template_id = 62 WHERE quote_public_id = ?").run(quote);
  expect((await remove()).status).toBe(200);
  expect(template.get()).toBeUndefined();
});

// S0 23 Dec 20:20Z. Locations on f907f5c53. Each route removes the only newer-engine input.
const removals = {
  "quotes-handlers.ts:3367 delete shared page": async () => {
    db.prepare("DELETE FROM leadgen_funnel_variant_sections WHERE section_id = 64").run();
    db.prepare("INSERT INTO leadgen_funnel_pages (id, public_id, quote_id, position) VALUES (61, ?, 61, 0)")
      .run("lgpg_" + "61".padStart(26, "0"));
    db.prepare("INSERT INTO leadgen_funnel_variant_sections (quote_id, section_id, position, page_id) VALUES (61, 64, 0, 61)").run();
    db.prepare("UPDATE leadgen_sections SET dyn_json = ? WHERE id = 64").run(JSON.stringify({ reveal: { reveal: "one_by_one" } }));
    return send(ADMIN + "/api/admin/leadgen/quotes/" + quote + "/shared-page", { method: "DELETE" });
  },
  "frame-handlers.ts:277 unversioned progress style": async () => {
    db.prepare("UPDATE leadgen_funnels SET frame_config_json = ?").run(JSON.stringify(lane));
    return put(frame, { frame_config_json: { ...initial, progress: { style: "bar" } } }, undefined, false);
  },
  "frame-handlers.ts:960 remove quote default template": async () => {
    db.prepare("PRAGMA foreign_keys = ON").run();
    expect(db.prepare("PRAGMA foreign_keys").get()).toEqual({ foreign_keys: 1 });
    db.prepare("INSERT INTO leadgen_frame_templates (id, public_id, name, frame_json) VALUES (61, ?, 'Example', ?)")
      .run("lgft_" + "61".padStart(26, "0"), JSON.stringify(lane));
    db.prepare("INSERT INTO leadgen_quote_default_template (quote_public_id, frame_template_id) VALUES (?, 61)").run(quote);
    return send(ADMIN + "/api/admin/leadgen/frame-template-records/61", { method: "DELETE" });
  },
  "dynamic/l7/settings-handlers.ts:285 clear popups": async () => {
    // A real rule: a record the product could never store is refused earlier, before the engine guard is asked (R7-341).
    db.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (61, 'popups', ?)")
      .run(JSON.stringify({ rules: [{ id: "offer", popup: "lgs_00000000000000000000000099", trigger: { kind: "leave" }, where: [], once: true }] }));
    return put("/api/admin/leadgen/dyn/l7/settings?quote=" + quote, { rules: [] }, undefined, false);
  },
  "themes-handlers.ts:796 clear saved theme motion": async () => {
    const cache = makeKvStub();
    const record = { id: "sample", name: "Sample", roles: { brand_primary: "#135678", accent: "#356782",
      page_bg: "#ffffff", card: "#eeeeee", text: "#222222", success: "#117755", error: "#990000" },
      typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
      controls: { field_height: "medium", button_size: "m", corners: "rounded" },
      dyn: { motion: { speed: "quick", enter: "fade_up", screen: "fade", selected: "filled", reduce: true } } };
    cache.store.set("lg-funnel-themes", JSON.stringify({ sample: record }));
    db.prepare("UPDATE leadgen_funnels SET theme_json = json_set(coalesce(theme_json,'{}'), '$.theme_id', 'sample')").run();
    return admin.request("/api/admin/leadgen/themes/sample", { method: "PATCH",
      headers: { "Content-Type": "application/json" }, body: JSON.stringify({ dyn: { motion: null } }) },
      { ...env(db), CACHE: cache.kv });
  },
};
for (const [site, remove] of Object.entries(removals)) {
  it.each([true, false])(site + " (look retained %s)", async retained => {
    plainSections();
    start(initial, retained ? { looks } : null);
    const reply = await remove();
    // A quote default draws live pages even without a direct funnel reference.
    if (site.includes("default template")) {
      expect(reply.status).toBe(409);
      // X26 takes precedence when deleting the default would switch the engine.
      expect(await reply.json()).toMatchObject(retained
        ? { in_use: { quotes: [{ public_id: quote, name: "Synthetic" }] } }
        : { error: "This save would switch the funnel's engine", funnels: [FUNNEL] });
      expect(db.prepare("SELECT frame_template_id FROM leadgen_quote_default_template").get()).toEqual({ frame_template_id: 61 });
      expect(db.prepare("SELECT frame_json FROM leadgen_frame_templates WHERE id = 61").get()).toEqual({ frame_json: JSON.stringify(lane) });
      expect((await read()).body.frame_record.theme_json).toBe(retained ? JSON.stringify({ looks }) : null);
      return;
    }
    expect(reply.status, await reply.text()).toBe(retained ? 200 : 409);
    const saved = JSON.parse((await read()).body.frame_record.theme_json ?? "{}");
    if (retained) expect(saved).toMatchObject({ engine: "dyn", looks });
    else expect(saved.engine).toBeUndefined();
  });
}
