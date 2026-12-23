// OL-25. Two independent editor states over one admin router and one stored funnel.
import { setImmediate as settle } from "node:timers/promises";
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, expect, it } from "vitest";
import { studioRecordsScript } from "../src/admin/leadgen/inspector/studio-records";
import { QUOTE_EDITOR_SCRIPT, QUOTE_EDITOR_SCRIPT_V2 } from "../src/admin/leadgen/quotes-tabs/funnel";
import { LOOK_VERSION } from "../src/admin/leadgen/record-etag";
import { ADMIN, FUNNEL, routerFetch, seed } from "./helpers/dyn-look-s6-apply";
import { miniDocument } from "./helpers/mini-dom";
import type { SqliteDb } from "./helpers/x06-a2-sqlite";

const base = "/api/admin/leadgen/funnels/" + FUNNEL;
const frame = base + "/frame", theme = base + "/theme";
const initial = { version: 1, template: "header-footer", header: { enabled: true, tagline: "Original" },
  section_slot: { card: "card" }, mobile: { side_margin_px: 8 } };
const heading = { ...initial, header: { ...initial.header, tagline: "First edit" } };
const margin = { ...initial, mobile: { side_margin_px: 17 } };
const colour = { ...initial, header: { ...initial.header, background_role: "own_315478" } };
const reason = "Someone else made changes, so nothing was saved. Reload and retry.";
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
  return { input, puts, async save() {
    const button = document.getElementById("lg-variant-save")!;
    button.click();
    for (let n = 0; button.disabled && n < 100; n++) await settle();
    expect(button.disabled).toBe(false);
    const error = document.getElementById("lg-quote-error")!;
    return error.hidden ? document.getElementById("lg-quote-ok")!.textContent : error.textContent;
  } };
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

it("a legacy API write still works, but a versioned save cannot omit the revision", async () => {
  expect((await put(frame, { frame_config_json: heading }, undefined, false)).status).toBe(200);
  for (const tag of [undefined, "*"]) {
    expect.soft((await save(margin, tag)).status).toBe(412);
    expect.soft((await read()).body.frame_config).toMatchObject(heading);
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
    expect.soft(saved.frame_record).toEqual(opened.body.frame_record);
    expect(result.status).toBe(409);
  } else {
    expect(result.status).toBe(200);
    expect(saved.frame_record.theme_json).toBeNull();
    expect(saved.frame_config).toMatchObject(colour);
  }
});
