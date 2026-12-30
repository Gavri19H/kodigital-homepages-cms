import { setImmediate as tick } from "node:timers/promises";
import { Script } from "node:vm";
import { beforeAll, beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { edgeResponse } from "./helpers/edge-response";
import { renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { dynQuoteTabs } from "../src/admin/leadgen/dynamic/slots";
import { buildSectionStudioScript } from "../src/admin/leadgen/ui-section-studio";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { miniDocument, type MiniEvent } from "./helpers/mini-dom";
import admin from "../src/admin/router";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";
import { ctxCapture } from "./helpers/leadgen-analytics-harness";
import { sectionRevision } from "../src/admin/leadgen/section-revision";

const id = "lgs_01K0000000000000000000000A", settings = { quoteId: 1, sectionPublicId: id, live: false };

const stars = { stars: 5, size: "large", show: "stars_avatar", avatar: { letter: "A" } };
const rating = (question_id: string) => ({ type: "Rating", question_id, props: stars });
let boot: Script, panels: string, framePanels: string;

beforeAll(() => {
  ensureDynamicRegistered();
  panels = renderInspectorV2(settings, { entries: ["screen-settings", "part-rating"] });
  framePanels = renderInspectorV2(settings, { entries: ["screen-settings", "part-rating", "theme-frame"] });
  // As in fbc-1-29, run through first selection and the Save listeners. No canvas iframe or library.
  const source = buildSectionStudioScript(true, undefined, true, false, true, settings);
  const end = source.indexOf("  studioBooted = true;");
  if (end < 0) throw Error("Missing Studio boot");
  boot = new Script(source.slice(0, end) + `return { api: inspectorApi, ready: loadUsage(),
    copy() {
      inspectorApi.screenId = state.public_id;
      copyProviders['quote-area:flow'].forCopy({ quote_id: 1 });
      state.public_id = 'lgs_copy';
    } }; }());`);
});

const path = "/api/admin/leadgen/dyn/l12/flow?quote_id=1";
const hide = "Hide on this screen", back = "look/back-button", logo = "look/logo";
const conflict = "Changed in another window. Copy your change, reload, then save again.";
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}
describe.each(["untouched", "weak"] as const)("%s ETags", mode => {
let beforeWrite: (() => void) | undefined;
let sectionRequest: (url: string, init: RequestInit) => Promise<Response>;
let db: SqliteDb, patch: (init: RequestInit) => Promise<Response>, route: (init?: RequestInit) => Promise<Response>;
beforeEach(() => {
  db = createDb("0084");
  db.prepare("INSERT INTO leadgen_quotes (id,public_id,quote_name,activity,verticals_json) VALUES (1,'lgq_one','One','quote_funnel','[]')").run();
  [id, "lgs_other", "lgs_copy", "lgs_new"].forEach((key, index) => {
    db.prepare(`INSERT INTO leadgen_sections (id,public_id,section_name,activity,vertical,headline_text,content_json)
      VALUES (?,?,?,'quote_funnel','life','Screen','{}')`).run(index + 1, key, key);
    db.prepare("INSERT INTO leadgen_funnel_variant_sections (section_id,quote_id,position) VALUES (?,1,?)").run(index + 1, index);
  });
  const bindings = env(db), { ctx } = ctxCapture();
  // Interleave a competing commit after the route has read and checked the version, at its actual SQL write.
  const prepare = bindings.DB.prepare.bind(bindings.DB);
  bindings.DB.prepare = sql => {
    if (/^\s*(UPDATE|INSERT INTO) leadgen_dyn_quote_settings/i.test(sql)) beforeWrite?.();
    return prepare(sql);
  };
  beforeWrite = undefined;
  sectionRequest = async (url, init) => edgeResponse(await admin.request(url, init, bindings, ctx), mode);
  patch = init => sectionRequest("/api/admin/leadgen/sections/" + id, init);
  route = (init = {}) => sectionRequest(path, init);
});
afterEach(() => db.close());
async function read() {
  const reply = await route();
  expect(reply.status).toBe(200);
  return ((await reply.json()) as { settings: { screens?: unknown[] } }).settings;
}

async function open(send = route, revision?: string, mode?: "live" | "frame", storage = new Map<string, string>()) {
  const section = { revision: revision ?? await sectionRevision({ headline_text: "Height" }), public_id: id, section_name: "Height", headline_text: "Height", subheadline_text: null,
    activity: "quote_funnel", vertical: "life", section_settings_loaded: true,
    content: { components: [rating("one"), rating("two")] } };
  const document = miniDocument(`<body><input id="lg-section-headline" value="Height"><button id="lg-section-save">Save</button>
    <details><button id="lg-section-archive">Archive</button></details>
    <div data-studio-maps-job-risk-banner></div><div data-studio-maps-banner></div>
    <span data-studio-dirty-indicator></span><p id="lg-section-error" hidden></p>
    <nav data-insp-screens><button data-insp-screen="screen-settings"></button></nav>
    <script id="lg-section-data" type="application/json">${JSON.stringify(section)}</script>${mode === "frame" ? framePanels : panels}</body>`);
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
  const statuses: number[] = [], patches: number[] = [];
  const copies: string[] = [], frames: object[] = [];
  const placement = { quote_id: 1, quote_public_id: "lgq_one", funnel_public_id: "lgf_test",
    variant_public_id: "lgv_test", variant_status: "active", position: 0 };
  async function fetch(path: string, init: RequestInit = {}) {
    if (path.endsWith("/component-presets") || path.endsWith("/offers")) return Response.json({ items: [], offers: [] });
    if (mode === "live" && path.endsWith("/" + id + "/usage")) {
      return Response.json({ usage: { variants: [placement, { quote_id: 1, quote_public_id: "lgq_one" }] }, live_funnels: 1 });
    }
    if (path.endsWith("/quotes/lgq_one")) return Response.json({ funnels: [] });
    if (path.endsWith("/duplicate")) {
      const reply = await sectionRequest(path, init);
      copies.push(((await reply.clone().json()) as { public_id: string }).public_id);
      return reply;
    }
    if (mode === "frame" && path.endsWith("/frame")) {
      if (init.method === "PUT") frames.push(JSON.parse(String(init.body)).frame_config_json);
      return Response.json({ frame_config: frames.at(-1) || { mobile: { side_margin_px: 10 } } });
    }
    if (path.endsWith("/usage")) return Response.json({ usage: { variants: [] }, live_funnels: 0 });
    if (path.endsWith("/quotes/1/funnels")) return Response.json({ items: [{ public_id: "lgf_test", quote_id: 1 }] });
    if (path.endsWith("/dyn/screens?quote_id=1")) return Response.json({ screens: [] });
    if (path.endsWith("/dyn/l1/variables?quote_id=1")) return Response.json({ answers: [] });
    if (path.endsWith("/dyn/l6/progress?quote=1")) return Response.json({ settings: {}, screens: [] });
    if (path.endsWith("/dyn/l12/flow?quote_id=1")) {
      const response = await send(init);
      if (init.method === "PUT") statuses.push(response.status);
      return response;
    }
    if (init.method === "PATCH" && path.includes("/sections/")) {
      const reply = await sectionRequest(path, init);
      patches.push(reply.status);
      return reply;
    }
    throw Error(path);
  }
  const location = { search: "", hash: "", href: "", reload: vi.fn() };
  const events = new EventTarget();
  const window = { location, addEventListener: events.addEventListener.bind(events), sessionStorage: {
    setItem: vi.fn((key: string, value: string) => storage.set(key, value)),
    getItem: (key: string) => storage.get(key) ?? null,
    removeItem: (key: string) => storage.delete(key),
  } };
  const { api, ready, copy } = boot.runInNewContext({ window, document, location, fetch, URLSearchParams, URL, Event,
    setTimeout: vi.fn(), clearTimeout: vi.fn() });
  await ready;
  if (mode === "live") {
    // Accept the live-funnel prompt. Only its temporary layout swap needs a DOM shim.
    const notice = el("[data-insp-live-notice]");
    Object.assign(notice, { replaceWith(strip: object) { Object.assign(strip, { replaceWith() {} }); } });
    Object.assign((window as any).__studio.messages, { confirmStep: async () => true });
  }
  await vi.waitFor(() => expect(el('[data-insp-control="screen-settings/look/back-button"] [data-insp-option]')).toBeTruthy(), { interval: 5 });
  const pick = (field: string, label: string) => el(`[data-insp-control="screen-settings/${field}"] [data-insp-option="${label}"]`).click();
  return { api, el, pick, copy, statuses, patches, copies, frames, dirty: () => api.changes().map((c: {path: string}) => c.path),
    selected: (field: string) => el(`[data-insp-control="screen-settings/${field}"] [aria-pressed="true"]`).getAttribute("data-insp-option"),
    notice: (field: string) => el(`[data-insp-control="screen-settings/${field}"] [role="status"]`).textContent,
    error: () => el("#lg-section-error").textContent, location,
    row: () => api.studio.canvasScreen(id).row,
    warns: () => !events.dispatchEvent(new Event("beforeunload", { cancelable: true })),
    saved: window.sessionStorage.setItem, storage,
    async save() { save.click(); await tick(); await api.saving(); await vi.waitFor(() => expect(api.studio.sectionSaveBusy()).toBeFalsy(), { interval: 5 }); await tick(); },
  };
}

it("same Back button, the first window keeps Hide and the second keeps its draft", async () => {
  const a = await open(), b = await open();
  a.pick(back, hide);
  b.pick(back, "Arrow only");
  await a.save();
  expect(a.statuses).toEqual([200]);
  await b.save();
  expect({ stored: (await read()).screens, draft: b.row(), dirty: b.dirty() }).toEqual({
    stored: [{ section: id, back_button: "hide" }], draft: { section: id, back_button: "arrow_only" }, dirty: ["screens"],
  });
});

it("Back and Logo survive when both fresh reads precede either write", async () => {
  let hold = false, reads = 0;
  const both = deferred<void>();
  async function overlap(init: RequestInit = {}) {
    const response = await route(init);
    if (hold && !init.method) {
      if (++reads === 2) both.resolve();
      await both.promise;
    }
    return response;
  }
  const a = await open(overlap), b = await open(overlap);
  a.pick(back, hide);
  b.pick(logo, hide);
  hold = true;
  await Promise.all([a.save(), b.save()]);
  expect(reads).toBeGreaterThanOrEqual(2);
  expect((await read()).screens).toEqual([{ section: id, back_button: "hide", logo: "hide" }]);
  expect([...a.statuses, ...b.statuses].sort()).toEqual([200, 200, 412]);
  expect([...a.dirty(), ...b.dirty()]).toEqual([]);
});

it("a quick second Save in the same window has no conflict", async () => {
  const a = await open();
  a.pick(back, hide);
  await Promise.all([a.save(), a.save()]);
  expect(a.statuses).toEqual([200]);
  expect((await read()).screens).toEqual([{ section: id, back_button: "hide" }]);
  expect(a.dirty()).toEqual([]);
  expect(a.el("#lg-section-error").hidden).toBe(true);
});

function put(settings: object, tag?: string) {
  return route({ method: "PUT", headers: { "Content-Type": "application/json", ...(tag && { "If-Match": tag }) },
    body: JSON.stringify(settings) });
}
async function seed(...screens: object[]) {
  expect((await put({ v: 1, screens })).status).toBe(200);
}
const hidden = { section: id, back_button: "hide" }, arrow = { section: id, back_button: "arrow_only" };

it("R1 both restore the last setting to Theme and B hides Logo on the first Save", async () => {
  await seed(hidden);
  const a = await open(), b = await open();
  a.pick(back, "Theme");
  await a.save();
  expect((await read()).screens).toBeUndefined();
  b.pick(back, "Theme");
  b.pick(logo, hide);
  for (let press = 1; press <= 2; press++) {
    await b.save();
    expect({ press, stored: (await read()).screens, notice: b.notice(logo), dirty: b.dirty(), writes: b.statuses })
      .toEqual({ press, stored: [{ section: id, logo: "hide" }], notice: "", dirty: [], writes: [200] });
  }
});

it("a second press cannot turn a refusal into consent", async () => {
  const b = await open();
  b.pick(back, "Arrow only");
  await seed(hidden);
  for (let i = 0; i < 2; i++) {
    await b.save();
    expect(b.error()).toBe(conflict);
    expect(b.notice(back)).toBe(conflict);
    expect(b.location.href).toBe("");
    expect(b.row()).toEqual(arrow);
    expect((await read()).screens).toEqual([hidden]);
    expect(b.statuses).toEqual([]);
  }
});

it("saves Logo, names only Back, and accepts a later undo of the confirmed Logo", async () => {
  const b = await open();
  b.pick(back, "Arrow only");
  b.pick(logo, hide);
  await seed(hidden);
  await b.save();
  expect((await read()).screens).toEqual([{ ...hidden, logo: "hide" }]);
  expect(b.notice(back)).toBe(conflict);
  expect(b.notice(logo)).toBe("");
  expect(b.dirty()).toEqual(["screens"]);
  b.pick(logo, "Theme");
  await b.save();
  expect(b.statuses).toEqual([200, 200]);
  expect((await read()).screens).toEqual([hidden]);
  expect(b.row()).toEqual(arrow);
  b.pick(back, "Theme");
  expect(b.dirty()).toEqual([]);
});

it("Background is one choice when one window edits the colour and another switches to an image", async () => {
  const bg = "look/background";
  await seed({ section: id, background: "role", background_role: "accent" });
  const a = await open(), b = await open();
  const colour = a.el('[name="background_role"]');
  colour.value = "brand_primary";
  colour.fire("change");
  b.api.studio.openMediaPicker = (target: {input: {value: string}, onpick(): void}) => {
    target.input.value = "2026/12/cover.webp";
    target.onpick();
  };
  b.pick(bg, "An image");
  b.el("[data-flow-pick]").click();
  await a.save();
  await b.save();
  expect((await read()).screens).toEqual([{ section: id, background: "role", background_role: "brand_primary" }]);
  expect(b.notice(bg)).toBe(conflict);
  expect(b.row()).toEqual({ section: id, background: "image", background_media: "2026/12/cover.webp" });
});

it("keeps added, removed and moved rows, matching by section", async () => {
  const old = { section: "lgs_other", report_name: "Other" };
  const moved = { section: "lgs_copy", logo: "hide" };
  const added = { section: "lgs_new", back_button: "arrow_only" };
  await seed(hidden, old, moved);
  const b = await open();
  b.pick(logo, hide);
  await seed(moved, added, arrow);
  await b.save();
  expect((await read()).screens).toEqual([moved, added, { ...arrow, logo: "hide" }]);
  expect(b.dirty()).toEqual([]);
});

it("a new Logo setting recreates a row cleared to Theme without restoring Back", async () => {
  await seed(hidden);
  const b = await open();
  b.pick(logo, hide);
  await seed();
  await b.save();
  expect((await read()).screens).toEqual([{ section: id, logo: "hide" }]);
  expect(b.notice(logo)).toBe("");
  expect(b.dirty()).toEqual([]);
});

it("Back cleared to Theme refuses Arrow even after Logo is stored and Save is pressed again", async () => {
  await seed(hidden);
  const b = await open();
  b.pick(back, "Arrow only");
  b.pick(logo, hide);
  await seed();
  for (let i = 0; i < 2; i++) {
    await b.save();
    expect((await read()).screens).toEqual([{ section: id, logo: "hide" }]);
    expect(b.notice(back)).toBe(conflict);
    expect(b.notice(logo)).toBe("");
    expect(b.row()).toEqual({ ...arrow, logo: "hide" });
    expect(b.dirty()).toEqual(["screens"]);
  }
  expect(b.statuses).toEqual([200]);
});

it("the route refuses a new setting when the screen has left the funnel", async () => {
  await seed(hidden);
  const issues: unknown[] = [];
  const b = await open(async init => {
    const reply = await route(init);
    if (reply.status === 400) issues.push(...((await reply.clone().json()) as { issues: unknown[] }).issues);
    return reply;
  });
  b.pick(logo, hide);
  await seed();
  db.prepare("DELETE FROM leadgen_funnel_variant_sections WHERE section_id=1").run();
  beforeWrite = vi.fn();
  await b.save();
  expect(b.statuses).toEqual([400]);
  expect(issues).toMatchObject([{ code: "unknown_screen_section", message: "Choose a screen from this funnel for screen row 1." }]);
  expect(beforeWrite).not.toHaveBeenCalled();
  expect((await read()).screens).toEqual([]);
  expect(b.row()).toEqual({ ...hidden, logo: "hide" });
  expect(b.dirty()).toEqual(["screens"]);
  expect(b.el("#lg-section-error").hidden).toBe(false);
  expect(b.saved).not.toHaveBeenCalled();
  expect(b.location.href).toBe("");
});

it("the route accepts settings for a triggered pop-up with no placement", async () => {
  db.prepare("DELETE FROM leadgen_funnel_variant_sections WHERE section_id=1").run();
  db.prepare("UPDATE leadgen_sections SET display_mode='popup', status='active' WHERE id=1").run();
  const rules = [{ id: "exit", popup: id, trigger: { kind: "back_press" }, where: [], once: false }];
  db.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id,area,json) VALUES (1,'popups',?)").run(JSON.stringify({ rules }));
  expect(((await (await route()).json()) as { screens: unknown[] }).screens).not.toContainEqual(expect.objectContaining({ public_id: id }));
  const b = await open();
  b.pick(back, hide);
  await b.save();
  expect(b.statuses).toEqual([200]);
  expect((await read()).screens).toEqual([hidden]);
  expect(b.dirty()).toEqual([]);
});

it("an edit on a copy competes with the copy alone", async () => {
  const copy = { ...hidden, section: "lgs_copy" };
  const b = await open();
  b.pick(back, "Arrow only");
  b.pick(logo, hide);
  b.copy();
  await seed(hidden, copy);
  await b.save();
  expect((await read()).screens).toEqual([hidden, { ...copy, logo: "hide" }]);
  expect(b.notice(back)).toBe(conflict);
  await b.save();
  expect((await read()).screens).toEqual([hidden, { ...copy, logo: "hide" }]);
  expect(b.row()).toEqual({ ...arrow, logo: "hide" });
  b.pick(back, "Theme");
  expect(b.dirty()).toEqual([]);
});

it("bounds real stale writes and rechecks even the last refusal", async () => {
  let tries = 0, reads = 0;
  const b = await open(async init => {
    if (init?.method === "PUT") {
      if (++tries > 4) throw Error("unbounded retry");
      await seed({ section: "lgs_other", counter_number: tries });
    } else reads++;
    return route(init);
  });
  b.pick(back, hide);
  await b.save();
  expect(b.statuses).toEqual([412, 412, 412]);
  expect(reads).toBe(5);
  expect(b.notice(back)).toBe(conflict);
  expect(b.error()).toBe(conflict);
  expect(b.row()).toEqual(hidden);
  expect((await read()).screens).toEqual([{ section: "lgs_other", counter_number: 3 }]);
});

for (const kind of ["list", "*", "absent"]) it("accepts If-Match " + kind, async () => {
  await seed(hidden);
  const tag = (await route()).headers.get("ETag")!;
  expect(tag.startsWith("W/")).toBe(mode === "weak");
  const match = kind === "list" ? `"stale", ${tag}` : kind === "*" ? "*" : undefined;
  const next = { v: 1, screens: [arrow] };
  expect((await put(next, match)).status).toBe(200);
  expect(await read()).toEqual(next);
});

it("unversioned writes still replace, stale equal values succeed and stale differing values return the present state", async () => {
  const tag = (await route()).headers.get("etag")!;
  expect(tag).toBeTruthy();
  await seed(hidden);
  await seed(arrow);
  const current = (await route()).headers.get("etag");
  expect(current).not.toBe(tag);
  expect((await put({ screens: [arrow], v: 1 }, tag)).status).toBe(200);
  const stale = await put({ v: 1, screens: [hidden] }, tag);
  expect(stale.status).toBe(412);
  expect(stale.headers.get("etag")).toBe(current);
  expect(await stale.json()).toEqual({ settings: { v: 1, screens: [arrow] } });
  expect((await read()).screens).toEqual([arrow]);
});

it("the section's own 412 stops the Flow write", async () => {
  const b = await open();
  const title = b.el("#lg-section-headline");
  title.value = "New title";
  title.fire("input");
  b.pick(back, hide);
  await b.save();
  expect(b.patches).toEqual([412]);
  expect(b.statuses).toEqual([]);
  expect(b.error()).toBe(conflict);
  expect(b.notice(back)).toBe("");
  expect(await read()).toEqual({ v: 1 });
});

for (const existing of [false, true]) it("the SQL " + (existing ? "update" : "insert") + " cannot clobber a race after the version check", async () => {
  if (existing) await seed({ section: id, logo: "hide" });
  const tag = (await route()).headers.get("etag")!;
  const other = { v: 1, screens: [hidden] };
  beforeWrite = vi.fn(() => {
    db.prepare("INSERT OR REPLACE INTO leadgen_dyn_quote_settings (quote_id,area,json) VALUES (1,'flow',?)").run(JSON.stringify(other));
  });
  const reply = await put({ v: 1, screens: [arrow] }, tag);
  expect(beforeWrite).toHaveBeenCalledOnce();
  expect(reply.status).toBe(412);
  expect(await reply.json()).toEqual({ settings: other });
  expect(await read()).toEqual(other);
});

it("a refused write never promotes its unconfirmed Logo to the opening baseline", async () => {
  let refuse = true;
  const b = await open(async init => {
    if (init?.method === "PUT" && refuse) return Response.json({}, { status: 400 });
    return route(init);
  });
  b.pick(back, "Arrow only");
  b.pick(logo, hide);
  await seed(hidden);
  await b.save();
  expect(b.statuses).toEqual([400]);
  expect((await read()).screens).toEqual([hidden]);
  refuse = false;
  await b.save();
  expect((await read()).screens).toEqual([{ ...hidden, logo: "hide" }]);
  expect(b.notice(back)).toBe(conflict);
});

it("a successful reply that omits the change does not mark it saved", async () => {
  const b = await open(async init => init?.method === "PUT" ? Response.json({ settings: { v: 1 } }) : route(init));
  b.pick(back, hide);
  await b.save();
  expect(b.row()).toEqual(hidden);
  expect(b.dirty()).toEqual(["screens"]);
  expect(b.location.href).toBe("");
  expect(b.el("#lg-section-error").hidden).toBe(false);
});

it("clearing one setting and setting another keeps the moved row in place", async () => {
  const other = { section: "lgs_other", report_name: "Other" };
  await seed(other, hidden);
  const b = await open();
  b.pick(back, "Theme");
  b.pick(logo, hide);
  await seed(hidden, other);
  await b.save();
  expect((await read()).screens).toEqual([{ section: id, logo: "hide" }, other]);
});

it("two queued saves of my own successive choices both finish", async () => {
  const a = await open();
  a.pick(back, hide);
  const first = a.api.saveOwners();
  a.pick(back, "Arrow only");
  const second = a.api.saveOwners();
  for (const result of await Promise.all([first, second])) expect(result.failed).toEqual([]);
  expect(a.statuses).toEqual([200, 200]);
  expect(a.dirty()).toEqual([]);
  expect((await read()).screens).toEqual([arrow]);
});

it("the last recheck accepts an equal setting even when other rows differ", async () => {
  let tries = 0;
  const b = await open(async init => {
    if (init?.method === "PUT") {
      const other = { section: "lgs_other", counter_number: ++tries };
      if (tries === 3) await seed(other, hidden);
      else await seed(other);
    }
    return route(init);
  });
  b.pick(back, hide);
  await b.save();
  expect(b.statuses).toEqual([412, 412, 412]);
  expect(b.notice(back)).toBe("");
  expect(b.dirty()).toEqual([]);
  expect((await read()).screens).toEqual([{ section: "lgs_other", counter_number: 3 }, hidden]);
});

it("Back destination and stay belong to one setting", async () => {
  const b = await open();
  b.pick("flow/back", "No back from this screen");
  const other = { section: id, back: "lgs_other" };
  await seed(other);
  await b.save();
  expect((await read()).screens).toEqual([other]);
  expect(b.notice("flow/back")).toBe(conflict);
  expect(b.row()).toEqual({ section: id, stay: true });
});

it("a stored section and refused Flow still warn on leaving and retry only Flow", async () => {
  db.prepare("UPDATE leadgen_sections SET headline_text='Height', content_json=? WHERE id=1")
    .run(JSON.stringify({ components: [rating("one"), rating("two")] }));
  const b = await open(route, (await patch({ method: "GET" })).headers.get("ETag")!);
  const title = b.el("#lg-section-headline");
  title.value = "New title";
  title.fire("input");
  b.pick(back, "Arrow only");
  await seed(hidden);
  for (let i = 0; i < 2; i++) {
    await b.save();
    expect(b.patches).toEqual([200]);
    expect(db.prepare("SELECT headline_text FROM leadgen_sections WHERE id=1").get()).toEqual({ headline_text: "New title" });
    expect(b.statuses).toEqual([]);
    expect((await read()).screens).toEqual([hidden]);
    expect(b.notice(back)).toBe(conflict);
    expect(b.dirty()).toEqual(["screens"]);
    expect(b.warns()).toBe(true);
    expect(b.saved).not.toHaveBeenCalled();
  }
});

it("real Undo and Redo of an edit after refusal keep Back protected on Save", async () => {
  const b = await open();
  b.pick(back, "Arrow only");
  await seed(hidden);
  await b.save();
  expect(b.notice(back)).toBe(conflict);
  // Save clears the old history. Make a new edit on the refused draft.
  b.pick(logo, hide);
  expect(b.api.studio.undo()).toBe(true);
  expect(b.row()).toEqual(arrow);
  expect(b.api.studio.redo()).toBe(true);
  expect(b.row()).toEqual({ ...arrow, logo: "hide" });
  await b.save();
  expect((await read()).screens).toEqual([{ ...hidden, logo: "hide" }]);
  expect(b.notice(back)).toBe(conflict);
  expect(b.dirty()).toEqual(["screens"]);
  expect(b.saved).not.toHaveBeenCalled();
});

it("opening and pressing Save without a change writes nothing", async () => {
  beforeWrite = vi.fn();
  const b = await open();
  await b.save();
  expect(b.patches).toEqual([]);
  expect(b.statuses).toEqual([]);
  expect(beforeWrite).not.toHaveBeenCalled();
  expect(await read()).toEqual({ v: 1 });
  expect(b.dirty()).toEqual([]);
  expect(b.warns()).toBe(false);
});

it("the separate Flow form still saves Visits without a version and keeps an intervening Studio save", async () => {
  const tab = dynQuoteTabs().find(item => item.key === "flow")!;
  const document = miniDocument('<div id="lg-quote-editor">' + await tab.render({ db: env(db).DB, quoteId: 1 }) + '</div>');
  const save = document.querySelector("[data-l12-save]")!;
  const status = document.querySelector("[data-l12-status]")!;
  Object.assign(status, { toggleAttribute(name: string, on: boolean) {
    if (on) status.setAttribute(name, "");
    else status.removeAttribute(name);
  } });
  const tags: (string | null)[] = [];
  async function fetch(url: string, init: RequestInit = {}) {
    if (url.endsWith("/offers")) return Response.json({ items: [] });
    if (url !== path) throw Error(url);
    if (init.method === "PUT") tags.push(new Headers(init.headers).get("If-Match"));
    return route(init);
  }
  new Script(tab.script!).runInNewContext({ document, fetch, window: new EventTarget() });
  await vi.waitFor(() => expect(document.querySelector("[data-l12-flow] fieldset")!.hasAttribute("disabled")).toBe(false));
  const remember = document.querySelector('[name="remember"]')!;
  remember.checked = true;
  remember.fire("change");
  const a = await open();
  a.pick(back, hide);
  await a.save();
  expect(save.disabled).toBe(false);
  save.click();
  await vi.waitFor(() => expect(status.textContent).toBe("Saved"));
  expect(tags).toEqual([null]);
  expect(await read()).toEqual({ v: 1, screens: [hidden], remember: { days: 30 } });
});

const logoOnly = { section: id, logo: "hide" }, both = { ...hidden, logo: "hide" };
type Page = Awaited<ReturnType<typeof open>>;
const unconfirmed = "Save not confirmed. Try again.";

// Break the first PUT at the transport boundary. Count every request from that PUT on,
// including any unexpected retry. All ordinary reads and writes go through the admin route.
async function uncertain(options: {
  delivered?: boolean;
  beforePut?: () => Promise<void>;
  afterPut?: () => Promise<void>;
  reply?: () => Response;
  during?: (page: Page) => void;
  lostReads?: number;
  readReply?: () => Response;
  revision?: string;
  mode?: "live" | "frame";
} = {}) {
  const requests: string[] = [], results: number[] = [];
  let reads = 0;
  const page: Page = await open(async (init = {}) => {
    const method = init.method || "GET";
    if (!requests.length && method !== "PUT") return route(init);
    requests.push(method === "GET" ? method + " " + init.cache : method);
    if (requests.length === 1) {
      await options.beforePut?.();
      if (options.delivered !== false) results.push((await route(init)).status);
      await options.afterPut?.();
      if (options.reply) return options.reply();
      throw new TypeError("lost PUT");
    }
    if (method === "GET") {
      if (++reads === 1) options.during?.(page);
      if (reads <= (options.lostReads || 0)) throw new TypeError("lost GET");
      if (options.readReply) return options.readReply();
    }
    return route(init);
  }, options.revision, options.mode);
  return { ...page, requests, results };
}
const checked = ["PUT", "GET no-store"], twice = [...checked, "GET no-store"];

function pending(b: Page) {
  expect(b.saved).not.toHaveBeenCalled();
  expect(b.location.href).toBe("");
  expect(b.location.reload).not.toHaveBeenCalled();
  expect(b.dirty()).toEqual(["screens"]);
  expect(b.warns()).toBe(true);
  expect(b.el("#lg-section-save").disabled).toBe(false);
  expect(b.el("#lg-section-save").getAttribute("aria-disabled")).toBe("false");
}

function complete(b: Page) {
  expect(b.dirty()).toEqual([]);
  expect(b.el("#lg-section-error").hidden).toBe(true);
  expect(b.saved).toHaveBeenCalledWith("lg-section-saved", id);
  expect(b.warns()).toBe(false);
}

for (const [label, options] of [
  ["1 stored Hide", {}],
  ["3b independent Hide", { delivered: false, afterPut: () => seed(hidden) }],
  ["8a/8b second read finds Hide", { lostReads: 1 }],
  ["malformed JSON success", { reply: () => new Response("{") }],
  ["missing settings success", { reply: () => Response.json({}) }],
  ["mismatched success", { reply: () => Response.json({ settings: { v: 1 } }) }],
  ["empty success", { reply: () => new Response(null, { status: 204 }) }],
] as const) it(label + " confirms this press without rewriting", async () => {
  const b = await uncertain(options);
  b.pick(back, hide);
  await b.save();
  expect(b.requests).toEqual("lostReads" in options ? twice : checked);
  expect((await read()).screens).toEqual([hidden]);
  complete(b);
  expect((await b.api.saveOwners()).failed).toEqual([]);
  expect(b.requests).toHaveLength("lostReads" in options ? 3 : 2);
});

// Contract X97 (13): "Undo covers every step since the editor was opened, also after a save". What Undo does after a
// Save is S0:UNDO-AFTER-SAVE; here only: a checked Save leaves Undo exactly as a normally answered one.
it("X97 (13): after a checked Save Undo does exactly what it does after a normal Save", async () => {
  const header = "look/header";
  async function undoAfter(b: Page) {
    b.pick(header, hide);
    await b.save();
    expect((await read()).screens).toEqual([{ section: id, header: "hide" }]);
    complete(b);
    const save = () => [b.el("#lg-section-save").disabled, b.el("#lg-section-save").getAttribute("aria-disabled")];
    const before = [b.selected(header), b.row(), save()], undone = b.api.studio.undo();
    return { before, undone, after: [b.selected(header), b.row(), save()] };
  }
  const normal = await undoAfter(await open(route));
  expect((await put({ v: 1 })).status).toBe(200);
  expect(await undoAfter(await uncertain())).toEqual(normal);
});

it("Header Theme after the read confirms a lost Hide reply", async () => {
  const b = await uncertain();
  const header = "look/header";
  b.pick(header, hide);
  await b.save();
  expect(b.results).toEqual([200]);
  expect(b.requests).toEqual(checked);
  expect((await read()).screens).toEqual([{ section: id, header: "hide" }]);
  complete(b);

  b.pick(header, "Theme");
  expect(b.selected(header)).toBe("Theme");
  expect(b.el("#lg-section-save").disabled).toBe(false);
  expect(b.el("#lg-section-save").getAttribute("aria-disabled")).toBe("false");
  expect(b.row()).toEqual({});
  await b.save();
  expect(b.statuses).toEqual([200]);
  expect(await read()).toEqual({ v: 1 });
  complete(b);
  expect(b.saved).toHaveBeenCalledTimes(2);
  const reopened = await open(route, undefined, undefined, b.storage);
  expect(reopened.el("[data-insp-save-status]").textContent).toBe("Saved.");
});

for (const lostReads of [0, 1]) it("2/8b undelivered Hide stays a draft until another Save, reads lost " + lostReads, async () => {
  const b = await uncertain({ delivered: false, lostReads });
  b.pick(back, hide);
  await b.save();
  expect(b.requests).toEqual(lostReads ? twice : checked);
  expect(await read()).toEqual({ v: 1 });
  expect(b.row()).toEqual(hidden);
  pending(b);
  await b.save();
  expect((await read()).screens).toEqual([hidden]);
  expect(b.statuses).toEqual([200]);
  complete(b);
});

for (const stale of [false, true]) it(stale ? "13b lost 412 reads once and stops" : "3a subsequent Arrow refuses Hide on every later Save", async () => {
  const change = () => seed(arrow);
  const b = await uncertain(stale ? { beforePut: change } : { afterPut: change });
  b.pick(back, hide);
  await b.save();
  expect(b.results).toEqual([stale ? 412 : 200]);
  expect(b.requests).toEqual(checked);
  pending(b);
  for (let i = 0; i < 2; i++) {
    await b.save();
    expect(b.notice(back)).toBe(conflict);
    expect(b.row()).toEqual(hidden);
    expect(b.statuses).toEqual([]);
    expect((await read()).screens).toEqual([arrow]);
    pending(b);
  }
});

it("3c confirms Hide immediately despite another window's Logo", async () => {
  const b = await uncertain({ afterPut: () => seed(both) });
  b.pick(back, hide);
  await b.save();
  expect(b.requests).toEqual(checked);
  complete(b);
  expect(b.selected(back)).toBe(hide);
  expect(b.selected(logo)).toBe("Theme");
  expect((await read()).screens).toEqual([both]);
});

it("does not adopt carried Back when checking Logo", async () => {
  const b = await uncertain({ afterPut: () => seed({ ...arrow, logo: "hide" }) });
  await seed(hidden);
  b.pick(logo, hide);
  await b.save();
  expect(b.requests).toEqual(checked);
  complete(b);
  expect(b.selected(logo)).toBe(hide);
  expect(b.selected(back)).toBe("Theme");
  b.pick(back, hide);
  await b.save();
  expect(b.notice(back)).toBe(conflict);
  expect((await read()).screens).toEqual([{ ...arrow, logo: "hide" }]);
});

for (const [label, press, draft] of [
  ["4a", (b: Page) => b.pick(back, "Arrow only"), arrow],
  ["4b", (b: Page) => b.pick(back, "Theme"), undefined],
  ["4c", (b: Page) => b.pick(logo, hide), both],
  ["4d", (b: Page) => b.pick(back, "Arrow only"), arrow],
  ["4e", (b: Page) => b.pick(back, hide), hidden],
  ["6a", (b: Page) => b.api.studio.undo(), undefined],
] as const) it(label + " keeps the choice made during the read", async () => {
  const b = await uncertain({ delivered: label !== "4d", during: press });
  b.pick(back, hide);
  await b.save();
  expect(b.requests).toEqual(checked);
  expect((await read()).screens).toEqual(label === "4d" ? undefined : [hidden]);
  if (label === "4e") return complete(b);
  expect(b.row()).toEqual(draft || {});
  pending(b);
  await b.save();
  expect(b.statuses).toEqual([200]);
  expect((await read()).screens).toEqual(draft && [draft]);
  complete(b);
});

it("a lost Hide, Theme during its check, then a new Hide during the clear check", async () => {
  let puts = 0;
  const requests: string[] = [];
  const b: Page = await open(async (init = {}) => {
    if (init.method === "PUT" && ++puts <= 2) {
      requests.push("PUT");
      await route(init);
      throw new TypeError("lost PUT");
    }
    if (requests.at(-1) === "PUT") {
      requests.push("GET " + init.cache);
      b.pick(back, puts === 1 ? "Theme" : hide);
    }
    return route(init);
  });
  b.pick(back, hide);
  await b.save();
  expect(requests).toEqual(checked);
  pending(b);
  await b.save();
  expect(requests).toEqual([...checked, ...checked]);
  expect(await read()).toEqual({ v: 1 });
  expect(b.row()).toEqual(hidden);
  pending(b);
  await b.save();
  expect((await read()).screens).toEqual([hidden]);
  complete(b);
});

it("5/14 Save stays busy, warns and blocks Edit a copy through the second question", async () => {
  const hold = deferred<void>(), started = deferred<void>();
  const calls: string[] = [];
  const b = await open(async (init = {}) => {
    if (init.method === "PUT") {
      calls.push("PUT");
      await route(init);
      throw new TypeError("lost PUT");
    }
    if (calls.length) {
      calls.push("GET " + init.cache);
      if (calls.length === 2) throw new TypeError("lost GET");
      started.resolve();
      await hold.promise;
    }
    return route(init);
  }, undefined, "live");
  const copy = b.el("[data-insp-edit-copy]"), picker = b.el("[data-insp-copy-picker]");
  expect(copy.hidden).toBe(false);
  copy.click();
  expect(picker.hidden).toBe(false);
  b.pick(back, hide);
  const save = b.save();
  try {
    await Promise.race([started.promise, save]);
    expect(calls).toEqual(twice);
    expect(b.api.studio.sectionSaveBusy()).toBeTruthy();
    expect(b.warns()).toBe(true);
    expect(b.saved).not.toHaveBeenCalled();
    b.el("#lg-section-save").click();
    copy.click();
    expect(picker.hidden).toBe(true);
    b.el("[data-insp-copy-variants] button").click();
    await tick();
    expect(b.copies).toEqual([]);
    expect(calls).toEqual(twice);
  } finally {
    hold.resolve();
    await save;
  }
  complete(b);
  expect(calls).toEqual(twice);
});

it("8c both checks lost end this Save with the retry message and the draft", async () => {
  const b = await uncertain({ lostReads: 2 });
  b.pick(back, hide);
  await b.save();
  expect(b.el("#lg-section-error").hidden).toBe(false);
  expect(b.error()).toBe(unconfirmed);
  expect(b.requests).toEqual(twice);
  expect(b.row()).toEqual(hidden);
  pending(b);
  await b.save();
  expect(b.statuses).toEqual([]);
  complete(b);
});

for (const [label, readReply] of [
  ["malformed", () => Response.json({})],
  ["invalid screens", () => Response.json({ settings: { v: 1, screens: {} } })],
  ["refused", () => Response.json({}, { status: 403 })],
] as const) it("a " + label + " read cannot confirm clearing the last setting", async () => {
  await seed(hidden);
  const b = await uncertain({ delivered: false, readReply });
  b.pick(back, "Theme");
  await b.save();
  expect(b.requests).toEqual(checked);
  expect((await read()).screens).toEqual([hidden]);
  pending(b);
});

it("10 saves the headline once even when Flow needs another press", async () => {
  db.prepare("UPDATE leadgen_sections SET headline_text='Height', content_json=? WHERE id=1")
    .run(JSON.stringify({ components: [rating("one"), rating("two")] }));
  const b = await uncertain({ delivered: false, revision: (await patch({ method: "GET" })).headers.get("ETag")! });
  const title = b.el("#lg-section-headline");
  title.value = "New title";
  title.fire("input");
  b.pick(back, hide);
  await b.save();
  expect(b.patches).toEqual([200]);
  expect(b.requests).toEqual(checked);
  pending(b);
  await b.save();
  expect(b.patches).toEqual([200]);
  expect((await read()).screens).toEqual([hidden]);
  complete(b);
});

for (const lostReads of [0, 2]) it("12 refuses Back, only advances confirmed Logo, lost reads " + lostReads, async () => {
  const b = await uncertain({ lostReads });
  b.pick(back, hide);
  b.pick(logo, hide);
  await seed(arrow);
  await b.save();
  expect(b.requests).toEqual(lostReads ? twice : checked);
  expect(b.notice(back)).toBe(conflict);
  expect(b.notice(logo)).toBe("");
  expect(b.error()).toBe(lostReads ? unconfirmed : conflict);
  pending(b);
  b.pick(logo, "Theme");
  await b.save();
  expect((await read()).screens).toEqual([lostReads ? { ...arrow, logo: "hide" } : arrow]);
  expect(b.notice(back)).toBe(conflict);
  pending(b);
});

it("a refused Back stays refused even if the read happens to show Hide", async () => {
  const b = await uncertain({ afterPut: () => seed(both) });
  b.pick(back, hide);
  b.pick(logo, hide);
  await seed(arrow);
  await b.save();
  expect(b.requests).toEqual(checked);
  expect(b.notice(back)).toBe(conflict);
  pending(b);
  b.pick(back, "Theme");
  expect(b.dirty()).toEqual([]);
});

for (const equal of [false, true]) it("H+L finds only Hide, then Theme with Logo clears Hide, already equal " + equal, async () => {
  const b = await uncertain({ afterPut: () => seed(hidden) });
  b.pick(back, hide);
  b.pick(logo, hide);
  if (equal) await seed(hidden);
  await b.save();
  expect(b.requests).toEqual(checked);
  expect(b.row()).toEqual(both);
  pending(b);
  b.pick(back, "Theme");
  await b.save();
  expect((await read()).screens).toEqual([logoOnly]);
  complete(b);
});

it("13a lost 400 checks the missing screen without another write", async () => {
  const b = await uncertain();
  b.pick(back, hide);
  db.prepare("DELETE FROM leadgen_funnel_variant_sections WHERE section_id=1").run();
  await b.save();
  expect(b.results).toEqual([400]);
  expect(b.requests).toEqual(checked);
  pending(b);
  await b.save();
  expect(b.statuses).toEqual([400]);
  pending(b);
});

for (const same of [false, true]) it("14 queued Save uses the checked opening, same choice " + same, async () => {
  const b = await uncertain();
  b.pick(back, hide);
  const first = b.api.saveOwners();
  if (!same) b.pick(back, "Arrow only");
  const second = b.api.saveOwners();
  for (const result of await Promise.all([first, second])) expect(result.failed).toEqual([]);
  expect(b.requests).toEqual(same ? checked : [...checked, "GET undefined", "PUT"]);
  expect((await read()).screens).toEqual([same ? hidden : arrow]);
  expect(b.dirty()).toEqual([]);
});

it("two owners: Frame still saves after both Flow checks fail", async () => {
  const b = await uncertain({ lostReads: 2, mode: "frame" });
  b.pick(back, hide);
  b.api.populate("theme-frame", b.api.studio.state(), { owner: "section" });
  await tick();
  const margin = b.el('[data-insp-control="theme-frame/background/content-area/side-margin-on-phones"] input');
  margin.value = "23";
  margin.fire("input");
  margin.fire("change");
  await b.save();
  expect(b.frames).toMatchObject([{ mobile: { side_margin_px: 23 } }]);
  expect(b.requests).toEqual(twice);
  expect(b.error()).toBe(unconfirmed);
  pending(b);
});

it("a headline-only Save after lost inheritance cannot write the original panel's Hide over the copy's Arrow", async () => {
  db.prepare("INSERT INTO leadgen_funnels(id,public_id,quote_id,funnel_name,status) VALUES (1,'lgf_test',1,'Test','active')").run();
  db.prepare("INSERT INTO leadgen_auctions(id,public_id,quote_id,auction_name,auction_type,status) VALUES (1,'lga_test',1,'Test','dynamic','active')").run();
  db.prepare("INSERT INTO leadgen_funnel_variants(id,public_id,funnel_id,auction_id) VALUES (1,'lgv_test',1,1)").run();
  db.prepare("UPDATE leadgen_funnel_variant_sections SET quote_id=NULL, variant_id=1 WHERE section_id=1").run();
  db.prepare("UPDATE leadgen_sections SET headline_text='Height', content_json=? WHERE id=1")
    .run(JSON.stringify({ components: [rating("one"), rating("two")] }));
  await seed(hidden);
  const outage = { lostReads: 2, mode: "live" as const };
  const b = await uncertain(outage);
  expect(b.selected(back)).toBe(hide);
  await seed(arrow);
  b.el("[data-insp-edit-copy]").click();
  b.el("[data-insp-copy-variants] button").click();
  await vi.waitFor(() => expect(b.el("[data-insp-save-status]").textContent).toContain("Copy created"), { interval: 5 });
  expect(b.copies).toHaveLength(1);
  outage.lostReads = 0;
  const inherited = [arrow, { ...arrow, section: b.copies[0] }];
  expect((await read()).screens).toEqual(inherited);
  const title = b.el("#lg-section-headline");
  title.value = "Copy title";
  title.fire("input");
  await b.save();
  expect(b.patches).toEqual([200]);
  expect((await read()).screens).toEqual(inherited);
  expect(b.requests).toEqual(twice);
});

it("a 412 on the press after a checked Hide keeps the other window's Theme", async () => {
  const b = await uncertain({ during: page => page.pick(back, "Arrow only") });
  b.pick(back, hide);
  await b.save();
  expect(b.requests).toEqual(checked);
  pending(b);
  beforeWrite = vi.fn(() => {
    db.prepare("UPDATE leadgen_dyn_quote_settings SET json=? WHERE quote_id=1 AND area='flow'").run(JSON.stringify({ v: 1 }));
  });
  for (let i = 0; i < 2; i++) {
    await b.save();
    expect(beforeWrite).toHaveBeenCalledOnce();
    expect(b.statuses).toEqual([412]);
    expect(await read()).toEqual({ v: 1 });
    expect(b.notice(back)).toBe(conflict);
    expect(b.row()).toEqual(arrow);
    pending(b);
  }
});
});
