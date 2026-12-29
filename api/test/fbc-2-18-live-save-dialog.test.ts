// L2-18 (contract C23, fn-outline Section tab): a section shared by live funnels
// asks before Save. The question and both choices are the Save guard's (L1-29,
// ui-section-studio.ts installInspectorSaveGuard); the Outline's Section tab lists
// "Used in" from the same usage reply. Usage, duplicate and Save reach the real
// admin handlers on a quote whose three funnels are live.
import { runInNewContext } from "node:vm";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { SECTION_STUDIO_SCRIPT } from "../src/admin/leadgen/ui-section-studio";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import admin from "../src/admin/router";
import { miniDocument, MiniNode, type MiniEvent } from "./helpers/mini-dom";
import { addSite, createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const api = "/api/admin/leadgen";
type Entity = { id: number; public_id: string };
type Funnel = Entity & { funnel_name?: string; variants: Entity[] };
type Quote = Entity & { funnels: Funnel[] };
type Duplicate = Entity & { swapped: { variant_public_id: string; placements: number; rules: number } };
type Fetch = (path: string, init?: RequestInit) => Promise<Response>;
let db: SqliteDb;
let read: Fetch;

beforeAll(() => {
  // The legacy widget adapter replaces its mirrored inputs during real first paint.
  Object.assign(MiniNode.prototype, {
    replaceChild(this: MiniNode, next: MiniNode, old: MiniNode) {
      next.parentNode?.removeChild(next);
      const index = this.childNodes.indexOf(old);
      if (index < 0) throw new Error("Missing child");
      this.childNodes[index] = next;
      next.parentNode = this;
      old.parentNode = null;
      return old;
    },
    // Opening the Outline's settings view moves its panel header (engine.ts populate).
    insertBefore(this: MiniNode, next: MiniNode, ref: MiniNode | null) {
      if (!ref) return this.appendChild(next);
      next.parentNode?.removeChild(next);
      const index = this.childNodes.indexOf(ref);
      if (index < 0) throw new Error("Missing child");
      this.childNodes.splice(index, 0, next);
      next.parentNode = this;
      return next;
    },
  });
});
afterAll(() => {
  Reflect.deleteProperty(MiniNode.prototype, "replaceChild");
  Reflect.deleteProperty(MiniNode.prototype, "insertBefore");
});
beforeEach(() => {
  db = createDb();
  const bindings = env(db);
  Object.assign(bindings.MEDIA, { get: async () => null });
  read = async (path, init) => admin.request(path, init, bindings);
});
afterEach(() => { vi.restoreAllMocks(); db.close(); });

async function write<T = Entity>(path: string, body: unknown, method = "POST") {
  const res = await read(api + path, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const text = await res.text();
  expect(res.ok, path + " " + text.slice(0, 300)).toBe(true);
  return JSON.parse(text) as T;
}
function section(name: string) {
  return write("/sections", { section_name: name, headline_text: name, activity: "quote_funnel", vertical: "finance",
    content_json: { components: [{ type: "ContinueButton", question_id: "next", props: { label: "Continue" } }] } });
}
// One quote, three funnels, each funnel's own page carrying the section, the quote live on one site.
async function threeLiveFunnels() {
  addSite(db, "main", "Main", "finance");
  const intro = await section("Intro"), s = await section("Shared offer");
  const q = await write<Quote>("/quotes", { quote_name: "Cover", funnel_name: "Car", activity: "quote_funnel", verticals: ["finance"] });
  const funnels: Funnel[] = [{ ...q.funnels[0]!, funnel_name: "Car" }];
  for (const name of ["Home", "Life"]) funnels.push({ ...await write<Funnel>("/quotes/" + q.public_id + "/funnels", { funnel_name: name }), funnel_name: name });
  await write("/quotes/" + q.id + "/shared-page", { sections: [{ section_id: intro.id }] }, "PUT");
  for (const f of funnels) await write("/variants/" + f.variants[0]!.id, { sections: [{ section_id: s.id }] }, "PUT");
  await write("/quotes/" + q.id + "/activation/main", { enabled: true, slug: "cover-" + q.id }, "PUT");
  return { s, q, funnels };
}
function region(text: string, start: string, end: string) {
  const from = text.indexOf(start);
  const to = text.indexOf(end, from + start.length);
  if (from < 0 || to < 0) throw new Error("Missing Studio region " + start);
  return text.slice(from, to);
}

async function open(id: string, search: string) {
  const reply = await read("/admin/leadgen/sections/" + id + "/edit?inspector=2");
  expect(reply.status).toBe(200);
  const html = await reply.text();
  const outline = '<div data-studio-module-region="left" data-studio-module="outline">';
  const document = miniDocument("<body>" + region(html, '<div class="studio-topbar"', '<div class="builder-grid">') +
    '<div data-studio-maps-job-risk-banner hidden></div><div data-studio-maps-banner hidden></div>' +
    region(html, outline, "</section>") + "</section></div>" +
    region(html, "<div data-insp-legacy hidden>", '<div class="lg-insp" data-insp-root') +
    region(html, '<div class="lg-insp" data-insp-root', '<script type="application/json" id="lg-inspector-bootstrap">') +
    ["lg-inspector-bootstrap", "lg-section-data", "lg-studio-meta"].map(key => {
      const tag = '<script type="application/json" id="' + key + '">';
      return region(html, tag, "</script>") + "</script>";
    }).join("") + '<p id="lg-section-error" hidden></p></body>');
  // Design: approved prototype #v-studio, inspector of the picked "Section" (tools/p10/checklists/D-06-section-timing.json): the section's
  // own fields stand in Section › Content, inside the inspector; the always open "Section details" form is gone (PLAN-P07 WI-10a).
  for (const key of ["activity", "vertical", "headline", "subheadline"]) {
    expect(document.getElementById("lg-section-" + key)?.closest("[data-insp-tab]")?.getAttribute("data-insp-tab"), key + " stands in Section › Content").toBe("Content");
  }
  const save = document.getElementById("lg-section-save")!;
  // mini-dom bubbles only. A native target implements the Save guard's capture-phase cancellation.
  const clicks = new EventTarget();
  save.addEventListener = (type, fn, capture = false) => clicks.addEventListener(type, fn as unknown as EventListener, capture);
  save.click = () => {
    const event = new Event("click", { cancelable: true });
    if (!save.disabled) clicks.dispatchEvent(event);
    return event as unknown as MiniEvent;
  };
  const replies: { path: string; body: unknown }[] = [];
  const fetch = vi.fn(async (path: string, init?: RequestInit) => {
    const response = await read(path, init);
    if (init?.method && init.method !== "GET") replies.push({ path, body: await response.clone().json() });
    return response;
  });
  const location = { search, hash: "", href: "", reload: vi.fn() };
  const events = new EventTarget();
  const timer = vi.fn<(callback: () => void, ms: number) => void>();
  const window = { location, addEventListener: events.addEventListener.bind(events) };
  // The real island through first paint, then the real module mount (ui-section-studio.ts mountStudioModule).
  // FULL-X11: the page's widget chunk file (its own <script src>) runs first, as in the browser; it also fills
  // #lg-inspector-bootstrap, which the served page leaves empty.
  const chunkUrl = /<script src="(\/api\/admin\/leadgen\/inspector-widgets\.[0-9a-f]{8}\.js)"><\/script>/.exec(html)![1]!;
  const chunk = await read(chunkUrl);
  expect(chunk.status).toBe(200);
  const { ready, frame } = runInNewContext(await chunk.text() + "\n;" + region(SECTION_STUDIO_SCRIPT, "(function () {\n  var dataEl =", "  studioBooted = true;") +
    "studioBooted = true; mountStudioModule('outline');" +
    "return { ready: loadUsage(), frame: copyProviders.frame }; }());", {
    document, window, URL, URLSearchParams, fetch, crypto, TextEncoder, setTimeout: timer, clearTimeout: vi.fn(),
  }) as { ready: Promise<void>; frame: {
    read(): Promise<{ back: { label: string } }>;
    write(record: object, paths: string[]): Promise<void>;
  } };
  const el = (selector: string) => document.querySelector(selector)!;
  const field = (selector: string, value: string) => {
    const input = el(selector);
    input.value = value;
    input.fire("input");
  };
  const writes = () => fetch.mock.calls.filter(([, init]) => init?.method && init.method !== "GET")
    .map(([path, init]) => ({ path, method: init!.method, body: JSON.parse(String(init!.body)) as Record<string, unknown> }));
  // T118 counts distinct funnels, including multiple funnels in one quote.
  const usedInRows = (count: number) => {
    const chip = el("[data-studio-topbar]").querySelectorAll("button, summary").find(node => /^used in\b/i.test(node.textContent.trim()));
    expect(chip?.textContent.trim().toLowerCase(), "the usage chip in the top bar").toBe(count === 1 ? "used in 1 funnel" : `used in ${count} funnels`);
    chip!.click();
    return document.querySelectorAll("li").map(li => li.textContent).filter(text => / · (this funnel|live|not live)$/.test(text)).sort();
  };
  return { frame, events, timer, document, ready: ready.then(() => new Promise<void>(resolve => setImmediate(resolve))), save, fetch, location, el, field, writes, replies, usedInRows };
}

const sectionRow = (id: number) => db.prepare("SELECT * FROM leadgen_sections WHERE id=?").get(id);
const placedOn = (variantId: number) =>
  (db.prepare("SELECT section_id FROM leadgen_funnel_variant_sections WHERE variant_id=? ORDER BY position").all(variantId) as { section_id: number }[])
    .map(row => row.section_id);
const totalChanges = () => db.prepare("SELECT total_changes() AS n").get();

it("lists the three live funnels in Used in and asks before Save; Cancel writes nothing", async () => {
  const { s, q, funnels } = await threeLiveFunnels();
  const usage = await (await read(api + "/sections/" + s.public_id + "/usage")).json() as { live_funnels: number };
  expect(usage.live_funnels).toBe(3);
  const ui = await open(s.public_id, "?inspector=2&funnel=" + funnels[0]!.public_id + "&quote_id=" + q.public_id);
  await ui.ready;
  await vi.waitFor(() => expect(ui.usedInRows(3)).toEqual(["Car · this funnel", "Home · live", "Life · live"]));
  const notice = ui.el("[data-insp-live-notice]");
  expect(notice.hidden).toBe(false);
  expect(ui.el("[data-insp-live-text]").textContent).toBe("Used in 3 live funnels");
  expect(ui.el("[data-insp-edit-copy]").textContent).toBe("Edit a copy");
  const before = sectionRow(s.id), writesBefore = totalChanges();
  ui.fetch.mockClear();
  ui.field("#lg-section-headline", "Changed everywhere?");
  ui.save.click();
  // Save asks first, in the catalogue's words, and nothing has been sent.
  expect(ui.el("[data-insp-save-all]").hidden).toBe(false);
  expect(ui.el("[data-insp-save-all]").textContent).toBe("Save for all");
  const pending = ui.el("dialog.studio-confirm[open]");
  expect(pending.hidden).toBe(false);
  expect(pending.getAttribute("aria-label")).toBe("Save for every funnel?");
  expect(pending.querySelector("[data-insp-live-text]")!.textContent).toBe("Used in 3 live funnels");
  pending.querySelector("[data-insp-live-text]")!.click();
  for (const text of ["Save for all", "Car", "Home", "Life"]) expect(pending.textContent).toContain(text);
  expect(ui.el("[data-insp-save-cancel]").hidden).toBe(false);
  expect(ui.el("[data-insp-save-cancel]").textContent).toBe("Cancel");
  ui.el("[data-insp-save-cancel]").click();
  await new Promise<void>(resolve => setImmediate(resolve));
  expect(ui.el("dialog.studio-confirm")).toBeNull();
  expect(ui.el("[data-insp-save-all]")).toBeNull();
  expect(ui.el("[data-insp-save-cancel]").hidden).toBe(true);
  // Cancel from the copy picker closes it too.
  ui.el("[data-insp-edit-copy]").click();
  expect(ui.el("[data-insp-copy-picker]").hidden).toBe(false);
  ui.el("[data-insp-save-cancel]").click();
  expect(ui.el("[data-insp-copy-picker]").hidden).toBe(true);
  await new Promise<void>(resolve => setImmediate(resolve));
  expect(ui.writes()).toEqual([]);
  expect(ui.location.href).toBe("");
  expect((ui.el("#lg-section-headline") as unknown as { value: string }).value).toBe("Changed everywhere?");
  expect(sectionRow(s.id)).toEqual(before);
  expect(totalChanges()).toEqual(writesBefore);
}, 60_000);

it("Edit a copy saves the unsaved edits into the copy only, points only this funnel version at it, and leaves the original row byte-equal", async () => {
  const { s, q, funnels } = await threeLiveFunnels();
  const [car, home, life] = funnels.map(f => f.variants[0]!);
  const ui = await open(s.public_id, "?inspector=2&funnel=" + funnels[1]!.public_id + "&quote_id=" + q.public_id);
  await ui.ready;
  await vi.waitFor(() => expect(ui.usedInRows(3)).toEqual(["Car · live", "Home · this funnel", "Life · live"]));
  const before = sectionRow(s.id);
  ui.fetch.mockClear();
  ui.field("#lg-section-headline", "Only for Home");
  ui.save.click();
  expect(ui.el("dialog.studio-confirm[open]").hidden).toBe(false);
  ui.el("dialog.studio-confirm [data-insp-edit-copy]").click();
  await new Promise<void>(resolve => setImmediate(resolve));
  expect(ui.el("dialog.studio-confirm")).toBeNull();
  expect(ui.el("[data-insp-save-status]").hidden).toBe(true);
  const pick = ui.el("[data-insp-copy-variants]").children.find(button => button.textContent.includes(" · Home · "))!;
  pick.click();
  await vi.waitFor(() => expect(ui.location.href).toContain("/edit?"));
  const copy = ui.replies.find(reply => reply.path.endsWith("/duplicate"))!.body as Duplicate;
  expect(ui.writes()).toEqual([
    { method: "POST", path: api + "/sections/" + s.public_id + "/duplicate", body: { for_variant: home!.public_id } },
    { method: "PATCH", path: api + "/sections/" + copy.public_id, body: { headline_text: "Only for Home" } },
  ]);
  expect(db.prepare("SELECT headline_text FROM leadgen_sections WHERE id=?").get(copy.id)).toEqual({ headline_text: "Only for Home" });
  expect(copy.swapped.variant_public_id).toBe(home!.public_id);
  expect(copy.swapped.placements).toBeGreaterThanOrEqual(1);
  console.info("L2-18 swapped:", JSON.stringify(copy.swapped));
  expect(sectionRow(s.id)).toEqual(before);
  expect(placedOn(home!.id)).toEqual([copy.id]);
  expect(placedOn(car!.id)).toEqual([s.id]);
  expect(placedOn(life!.id)).toEqual([s.id]);
  expect(ui.location.href).toContain("/admin/leadgen/sections/" + copy.public_id + "/edit?");
}, 60_000);

it("shows no question when no funnel using the section is live", async () => {
  const s = await section("Draft only");
  const q = await write<Quote>("/quotes", { quote_name: "Draft", funnel_name: "Draft", activity: "quote_funnel", verticals: ["finance"] });
  await write("/variants/" + q.funnels[0]!.variants[0]!.id, { sections: [{ section_id: s.id }] }, "PUT");
  const ui = await open(s.public_id, "?inspector=2&quote_id=" + q.public_id);
  await ui.ready;
  await vi.waitFor(() => expect(ui.usedInRows(1)).toEqual(["Draft · not live"]));
  expect(ui.el("[data-insp-live-notice]").hidden).toBe(true);
  ui.fetch.mockClear();
  ui.field("#lg-section-headline", "Draft headline");
  ui.save.click();
  await vi.waitFor(() => expect(ui.save.disabled).toBe(false));
  expect(ui.writes()).toEqual([{ method: "PATCH", path: api + "/sections/" + s.public_id, body: { headline_text: "Draft headline" } }]);
}, 60_000);

async function chooseHome(ui: Awaited<ReturnType<typeof open>>) {
  ui.el("[data-insp-edit-copy]").click();
  ui.el("[data-insp-copy-variants]").children.find(button => button.textContent.includes(" · Home · "))!.click();
  await vi.waitFor(() => expect(ui.location.href, ui.el("[data-insp-save-status]").textContent).toContain("/edit?"));
  return ui.replies.find(reply => reply.path.endsWith("/duplicate"))!.body as Duplicate;
}

it("counts only the placed funnel when reopening a copy with inherited screen settings", async ({ onTestFinished }) => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  onTestFinished(() => { __resetDynamicRegistryForTests(); vi.unstubAllGlobals(); });
  const { s, q, funnels } = await threeLiveFunnels();
  await markNewerEngine(db);
  await write("/dyn/l12/flow?quote_id=" + q.public_id, { v: 1, screens: [{ section: s.public_id, report_name: "Offer" }] }, "PUT");
  const ui = await open(s.public_id, "?funnel=" + funnels[0]!.public_id);
  await ui.ready;
  const copy = await chooseHome(ui);
  const reopened = await open(copy.public_id, "?funnel=" + funnels[1]!.public_id);
  await reopened.ready;
  expect(reopened.el("[data-studio-usage]").textContent).toBe("Used in 1 funnel");
  expect(reopened.el("[data-insp-live-text]").textContent).toBe("Used in 1 live funnel");
}, 60_000);

it("copies stored screen entries before opening an untouched copy", async ({ onTestFinished }) => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  onTestFinished(() => { __resetDynamicRegistryForTests(); vi.unstubAllGlobals(); });
  const { s, q, funnels } = await threeLiveFunnels();
  await markNewerEngine(db);
  const screen = { section: s.public_id, logo_align: "left", report_name: "Offer", counter_number: 2 };
  await write("/dyn/l12/flow?quote_id=" + q.public_id, { v: 1, screens: [screen] }, "PUT");
  await write("/dyn/l6/progress?quote=" + q.id, { counter: { hide_on: [s.public_id] },
    sections: { hide_on: [], hide_unmapped: false, segments: [{ label: "Offer", screens: [s.public_id] }] } }, "PUT");
  const ui = await open(s.public_id, "?funnel=" + funnels[0]!.public_id);
  await ui.ready;
  const copy = await chooseHome(ui);
  const stored = (area: string) => JSON.parse((db.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id=? AND area=?")
    .get(q.id, area) as { json: string }).json);
  expect(stored("flow").screens).toEqual([screen, { ...screen, section: copy.public_id }]);
  expect(stored("progress").counter.hide_on).toEqual([s.public_id, copy.public_id]);
  expect(stored("progress").sections.segments[0].screens).toEqual([s.public_id, copy.public_id]);
  ui.timer.mock.calls.find(([, ms]) => ms === 4000)![0]();
  ui.field("#lg-section-headline", "For Home");
  ui.save.click();
  await vi.waitFor(() => expect(ui.el("dialog.studio-confirm[open]")).not.toBeNull());
  const pending = ui.el("dialog.studio-confirm[open]");
  expect(pending.getAttribute("aria-label")).toBe("Save for every funnel?");
  const usage = pending.querySelector("[data-insp-live-text]")!;
  expect(usage.textContent).toBe("Used in 1 live funnel");
  usage.click();
  expect(pending.textContent).toContain("Home");
  expect(pending.textContent).not.toMatch(/Car|Life/);
  expect(ui.writes().filter(write => write.method === "PATCH")).toEqual([]);
}, 60_000);

it("replays a pending Car frame edit on Home's own frame after choosing Home", async () => {
  const { s, funnels } = await threeLiveFunnels();
  const path = (i: number) => "/funnels/" + funnels[i]!.public_id + "/frame";
  for (const i of [0, 1]) await write(path(i), { frame_config_json: { version: 1, template: "header-footer",
    back: { style: "text", position: "in_card", label: "Before", history_fallback: false }, section_slot: { card: "card" }, mobile: { side_margin_px: 8 + i } } }, "PUT");
  const ui = await open(s.public_id, "?funnel=" + funnels[0]!.public_id);
  await ui.ready;
  const draft = await ui.frame.read();
  draft.back.label = "After";
  await chooseHome(ui);
  await ui.frame.write(draft, ["back.label"]);
  expect(ui.writes().filter(w => w.method === "PUT")).toMatchObject([{ path: api + path(1),
    body: { frame_config_json: { back: { label: "After" }, mobile: { side_margin_px: 9 } } } }]);
}, 60_000);

it("lets Escape through and releases the page with a copy link when navigation stalls", async () => {
  const { s, funnels } = await threeLiveFunnels();
  const ui = await open(s.public_id, "?funnel=" + funnels[0]!.public_id);
  await ui.ready;
  ui.field("#lg-section-headline", "Keep this");
  const copy = await chooseHome(ui);
  expect(ui.document.body).toHaveProperty("inert", true);
  const key = vi.fn();
  ui.events.addEventListener("keydown", key);
  ui.events.dispatchEvent(Object.assign(new Event("keydown"), { key: "Escape" }));
  expect(key).toHaveBeenCalledOnce();
  ui.timer.mock.calls.find(([, ms]) => ms === 4000)![0]();
  expect(ui.document.body).toHaveProperty("inert", false);
  await vi.waitFor(() => expect(ui.el("[data-insp-save-status] a")).toHaveProperty("href", ui.location.href));
  expect(ui.location.href).toContain(copy.public_id);
  expect(ui.el("#lg-section-headline").value).toBe("Keep this");
  expect(ui.writes().filter(w => w.method === "POST")).toHaveLength(1);
}, 60_000);
