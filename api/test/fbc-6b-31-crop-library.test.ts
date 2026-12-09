import { runInNewContext } from "node:vm";
import { afterEach, beforeAll, expect, it, onTestFinished, vi } from "vitest";
import { collect, load, touch } from "../src/admin/leadgen/inspector/binder";
import { spec } from "../src/admin/leadgen/inspector/spec/screens-pictures";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/widgets";
import { renderAiPictures } from "../src/admin/leadgen/inspector/widgets/ai-pictures";
import { pictureSizeFindings, type MediaCrudRow } from "../src/admin/media-crud-handlers";
import admin from "../src/admin/router";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { toPublicComponent } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { KEYS_6B } from "../src/public/leadgen/dynamic/keys/6b";
import * as l2 from "../src/public/leadgen/dynamic/l2";
import { groups } from "../src/public/leadgen/dynamic/l2/media";
import { registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { withPlainMediaUrls } from "../src/public/templates/responsive-img";
import { miniDocument, type MiniEvent, type MiniNode } from "./helpers/mini-dom";
import { addSite, createDb, hasSqlite, makeEnv } from "./helpers/x06-ai-kit";

const design = getFunnelDesign();
const group = groups.find(option => option.key === "picture")!;
const control = "fn-ai-pictures/size-and-crop/crop-to-the-box";
const anchor = Object.keys(spec.bindings)[0]!;
const widget = inspectorWidgets().find(item => item.id === "ai-pictures")!;
const source = widget.source;
const keyRow = { id: "K6b-42", record: "part", path: "props.dyn.picture.crop_to",
  type: "enum: face / centre / top", owner: "6b", status: "new", drawnStart: "Keep the face in frame", backs: [control] };
const media = "uploads/walk outside.png";
function imagePart(picture?: Record<string, unknown>, key = media) {
  return { type: "ImageBlock" as const, question_id: "walker",
    props: { source: "media", logoMediaId: key, alt: "A walker", ...(picture && { dyn: { picture } }) } };
}
type Part = { type: string; question_id: string; props?: Record<string, unknown>; layout?: { width: { custom_px: number } };
  choices?: { value: string; imageMediaId: string }[] };

// The same widget also mounts in the Studio's shared picker. Passing a slot
// runs its registered collect against the inspector's real touched-path binder.
function editor(part: Part, fetch: (url: string) => Promise<Response>, row?: number, shared = false, screenIndex = 0) {
  if (source.kind !== "script") throw new Error("Missing ai-pictures script");
  const id = shared ? "lg-media-picker" : "slot";
  const doc = miniDocument(`<iframe id="lg-studio-canvas-frame"></iframe><input data-frame-pick-site value="walks">
    <div id="${id}" data-insp-widget-slot="ai-pictures">${shared ? renderAiPictures() : source.html()}
    <button id="lg-media-picker-close">Close</button></div>`);
  const canvas = miniDocument(`<section data-lg-section data-lg-index="${screenIndex}">
    <div data-component-type="${part.type}" data-question-id="${part.question_id}"></div></section>`);
  Object.assign(canvas.querySelector("[data-component-type]")!, { getBoundingClientRect: () => ({ left: 0, top: 0, width: 300, height: 300 }) });
  Object.assign(doc.getElementById("lg-studio-canvas-frame")!, { contentDocument: canvas });
  const root = doc.getElementById(id)!, initial = structuredClone(part);
  const state = load(initial, { live: true });
  const onInput = vi.fn((id: string) => touch(state, id));
  const studio = { selected: () => part, afterModelChange: vi.fn() };
  const register = vi.fn();
  runInNewContext(source.script, { document: doc, window: { __LG_INSPECTOR__: { widget: register, onInput, studio } },
    mediaSrc: (key: string) => "/media/" + key, fetch });
  const client = register.mock.calls[0]![1], ctx = { owner: "part", live: true, controlId: anchor, row };
  if (!shared) client.mount(root, ctx);
  client.populate(part, root, ctx);
  function save() {
    return collect(state, spec.bindings, () => { throw new Error("Unexpected scalar"); },
      (_id, scratch) => client.collect(scratch, root, ctx));
  }
  return { root, initial, onInput, studio, save, field: (s: string) => root.querySelector(s)!,
    tab: (index: number) => root.querySelectorAll('[role="tab"]')[index]!.click() };
}

beforeAll(() => registerDynamicLanes([l2]));
afterEach(() => vi.unstubAllGlobals());

it("draws the crop choices, hand picker and checks in Size and crop", () => {
  const panel = miniDocument(renderAiPictures()).getElementById("lg-pictures-panel-2")!;
  expect(panel.textContent).toContain("Crop to the box");
  expect(panel.querySelectorAll("button").map(button => button.textContent)).toEqual(expect.arrayContaining([
    "Keep the face in frame", "Centre", "Top", "Crop by hand",
  ]));
  expect(panel.querySelector('[aria-label="Checks"]')).toBeTruthy();
  for (const label of ["Smaller than its box", "Over 10 MB", "First screen over 400 KB", "Wider than its box"]) {
    expect(panel.textContent).toContain(label);
  }
});

it("labels the Media search and the Library list in Upload and library", () => {
  const panel = miniDocument(renderAiPictures()).getElementById("lg-pictures-panel-3")!;
  expect(panel.querySelector('input[type="search"]')?.getAttribute("placeholder")).toBe("Name or description");
  expect(panel.textContent).toContain("Search the library (same search as the CMS Media page)");
  expect(panel.querySelector('[aria-label="Library"]')).toBeTruthy();
});

it("binds all five controls and registers the exact K6b-42 contract", () => {
  expect(KEYS_6B.find(key => key.id === "K6b-42")).toEqual(keyRow);
  expect(spec.pending).toEqual([]);
  expect(spec.bindings[anchor]).toMatchObject({ kind: "widget", owns: widget.owns, covers: expect.arrayContaining([
    control, "fn-ai-pictures/size-and-crop/btns-3", "fn-ai-pictures/size-and-crop/checks",
    "fn-ai-pictures/upload-and-library/library", "fn-ai-pictures/upload-and-library/search-the-library-same-search-as-the-cms-media-page",
  ]) });
});

const unavailable = async () => Response.json({}, { status: 404 });

it("keeps untouched and cancelled edits out of the draft and collects only the Top setting", () => {
  const part = imagePart({ shadow: "soft", crop: { focus: { x: 0.3, y: 0.9 } } });
  const ui = editor(part, unavailable);
  ui.tab(2);
  const hand = ui.field("[data-crop-hand]"), surface = ui.field("[data-focus-surface]");
  hand.click();
  surface.fire("keydown", { key: "ArrowLeft" });
  ui.field("[data-focus-cancel]").click();
  expect(ui.onInput).not.toHaveBeenCalled();
  expect(ui.save()).toMatchObject({ changed: false, record: part, paths: [] });
  ui.field('[data-crop-to="top"]').click();
  const expected = imagePart({ ...part.props.dyn!.picture, crop_to: "top" });
  expect(ui.save()).toMatchObject({ record: expected, changed: true, paths: ["props.dyn.picture.crop_to"] });
  expect(part).toEqual(ui.initial);
});

it("collects a clamped hand focus from a drag and five-percent arrow steps", () => {
  const rectangle = { x: 0.1, y: 0.2, w: 0.7, h: 0.6 };
  const ui = editor(imagePart({ crop: rectangle, edge_to_edge: true }), unavailable);
  ui.tab(2);
  ui.field("[data-crop-hand]").click();
  const surface = ui.field("[data-focus-surface]");
  surface.fire("pointerdown", { pointerId: 1, clientX: 5, clientY: 2 } as Partial<MiniEvent>);
  surface.fire("pointermove", { pointerId: 1, clientX: 75, clientY: 40 } as Partial<MiniEvent>);
  surface.fire("pointerup");
  surface.fire("keydown", { key: "ArrowRight" });
  surface.fire("keydown", { key: "ArrowUp" });
  ui.field("[data-focus-done]").click();
  expect(ui.save()).toMatchObject({ paths: ["props.dyn.picture.crop.focus"], record: imagePart({
    crop: { ...rectangle, focus: { x: 0.8, y: 0.95 } }, edge_to_edge: true,
  }) });
});

it("keeps unknown choices on open and commits a hand pick only on Done in the shared Studio dialog", () => {
  const part = imagePart({ crop_to: "archived" });
  const ui = editor(part, unavailable, undefined, true);
  ui.tab(2);
  expect(ui.field("[data-crop-custom]").hidden).toBe(false);
  const hand = ui.field("[data-crop-hand]");
  hand.click();
  ui.field("[data-focus-done]").click();
  expect(ui.studio.afterModelChange).not.toHaveBeenCalled();
  expect(part).toEqual(ui.initial);
  hand.click();
  ui.field("[data-focus-surface]").fire("click", { clientX: 20, clientY: 5 } as Partial<MiniEvent>);
  ui.field("[data-focus-done]").click();
  expect(part).toEqual(imagePart({ crop: { focus: { x: 0.2, y: 0.25 } } }));
  expect(ui.studio.afterModelChange).toHaveBeenCalledTimes(1);
  ui.field("#lg-media-picker-close").click();
  expect(ui.save().record).toEqual(part);
});

it.skipIf(!hasSqlite)("reads the uploaded PNG, box findings and per-section usage through the real CMS routes", async () => {
  const db = createDb();
  onTestFinished(() => db.close());
  addSite(db, "walks", "Walks", "finance");
  const env = makeEnv(db);
  // Complete 400 × 3000 monochrome PNG used in the cropRequest upload proof.
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAZAAAAu4AQAAAADnS9N0AAAAqklEQVR42u3BAQ0AAADCoPdP7ewB" +
    "FAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA" +
    "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA" +
    "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA3VcYAAQOJ9AEAAAAASUVORK5CYII=", "base64");
  const form = new FormData();
  form.set("file", new File([png], "MoonWalk.png", { type: "image/png" }));
  form.set("site_id", "walks");
  form.set("box_width", "300");
  form.set("first_screen", "1");
  const upload = await admin.request("/api/admin/media/upload", { method: "POST", body: form }, env);
  expect(upload.status).toBe(201);
  const { item, checks } = await upload.json() as { item: MediaCrudRow; checks: unknown[] };
  expect(item).toMatchObject({ width: 400, height: 3000, size_bytes: png.length });
  expect(checks).toEqual(pictureSizeFindings(item, { width: 300, firstScreen: true }));
  const insert = db.prepare("INSERT INTO media (filename, storage_key, mime_type, alt_text) VALUES (?, ?, 'image/png', ?)");
  insert.run("Sky.png", "walk-in-key.png", "Walking in the sky");
  insert.run("walking.png", "other.png", "A trail");
  db.prepare(`INSERT INTO leadgen_sections (public_id, section_name, activity, vertical, headline_text, content_json)
    VALUES ('lgs_walk', 'Walk', 'quote_funnel', 'finance', 'Walk', ?)`).run(JSON.stringify({ components: [imagePart(undefined, item.storage_key)] }));
  const fetch = vi.fn(async (url: string) => admin.request(url, {}, env));
  const ui = editor(imagePart(undefined, item.storage_key), fetch);
  ui.tab(2);
  await vi.waitFor(() => expect(ui.field("[data-picture-summary]").textContent).toContain("400 × 3000 px"));
  expect(ui.field("[data-picture-summary]").textContent).toContain("300 × 300 px");
  expect(ui.field("[data-picture-summary]").textContent).toContain(png.length + " bytes");
  expect(ui.field('[aria-label="Checks"]').textContent.replace(/\s+/g, " ")).toMatch(/Smaller than its box — OK.*Over 10 MB — OK.*First screen over 400 KB — OK.*Wider than its box — never: shrinks to fit/);
  ui.tab(3);
  const search = ui.field("#lg-picture-search");
  search.value = "wAlK";
  search.fire("input");
  const list = ui.field('[aria-label="Library"]');
  await vi.waitFor(() => expect(list.textContent).toContain("MoonWalk.png — used in 1 place"));
  expect(list.querySelectorAll("button").map(el => el.textContent).sort()).toEqual([
    "MoonWalk.png — used in 1 place", "walking.png — used in 0 places",
  ]);
  expect(fetch.mock.calls.filter(([url]) => /\/media\/\d+\?/.test(url))).toHaveLength(2);
  expect(fetch.mock.calls.every(([url]) => url.includes("site_id=walks"))).toBe(true);
  expect(ui.save().changed).toBe(false);
  const grid = editor({ type: "ImageCardAnswerGrid", question_id: "answers",
    choices: [{ value: "walk", imageMediaId: item.storage_key }], layout: { width: { custom_px: 300 } } }, fetch, 0);
  grid.tab(2);
  await vi.waitFor(() => expect(grid.field('[data-picture-check="smaller_than_box"]').textContent).toBe("warning"));
  expect(grid.field("[data-crop-reason]").hidden).toBe(false);
  expect(grid.field("[data-crop-hand]").disabled).toBe(true);
  expect(grid.field("[data-crop-to]").disabled).toBe(true);
});

it.skipIf(!hasSqlite)("checks older library media, including numeric references, the upload limit and the first screen", async () => {
  const db = createDb();
  onTestFinished(() => db.close());
  const env = makeEnv(db, false);
  const bytes = 10 * 1024 * 1024 + 1;
  const item = db.prepare(`INSERT INTO media (filename, storage_key, mime_type, width, height, size_bytes)
    VALUES ('old.png', 'old/logo.png', 'image/png', 200, 300, ?) RETURNING id`).get(bytes) as { id: number };
  db.prepare(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<201)
    INSERT INTO media (filename, storage_key, mime_type) SELECT 'other.png', 'other/' || i, 'image/png' FROM n`).run();
  const fetch = vi.fn(async (url: string) => admin.request(url, {}, env));
  const list = await (await fetch("/api/admin/media")).json() as { media: MediaCrudRow[] };
  expect(list.media.some(row => row.id === item.id)).toBe(false);
  for (const screen of [0, 1]) {
    const part = { type: "HeaderLogo", question_id: "logo", props: { logoMediaId: String(item.id) } };
    const ui = editor(part, fetch, undefined, false, screen);
    ui.tab(2);
    await vi.waitFor(() => expect(ui.field('[data-picture-check="upload"]').textContent).toBe("refused"));
    expect(ui.field('[data-picture-check="first_screen_heavy"]').textContent).toBe(screen === 0 ? "warning" : "Not on the first screen");
    expect(ui.field("[data-crop-reason]").textContent).toBe("Cropping is set on a Picture part.");
    expect(ui.field("[data-crop-hand]").disabled).toBe(true);
    expect(ui.save().changed).toBe(false);
  }
});

it("limits usage requests to the visible page, caches counts and failures, and ignores old search results", async () => {
  const rows = Array.from({ length: 50 }, (_, index) => ({ id: index + 1, storage_key: "pics/" + index, filename: "walk-" + index }));
  const pending = new Map<number, (r: Response) => void>();
  const fetch = vi.fn(async (url: string) => {
    if (!url.includes("/media/")) return Response.json({ media: rows });
    const id = Number(url.match(/\/media\/(\d+)/)?.[1]);
    return new Promise<Response>(resolve => pending.set(id, resolve));
  });
  const ui = editor(imagePart(), fetch);
  ui.tab(3);
  ui.field("[data-picture-library]").click();
  await vi.waitFor(() => expect(pending.size).toBe(24));
  ui.field("[data-library-next]").click();
  expect(ui.field('[aria-label="Library"]').querySelectorAll("button")).toHaveLength(24);
  const search = ui.field("#lg-picture-search");
  search.value = "walk-49";
  search.fire("input");
  expect(fetch).toHaveBeenCalledTimes(25);
  for (const resolve of pending.values()) resolve(Response.json({ used_in: 7 }));
  await vi.waitFor(() => expect(pending.has(50)).toBe(true));
  pending.get(50)!(Response.json({}, { status: 503 }));
  await vi.waitFor(() => expect(ui.field('[aria-label="Library"]').textContent).toBe("walk-49"));
  search.value = "";
  search.fire("input");
  await vi.waitFor(() => expect(ui.field('[aria-label="Library"]').textContent).toContain("walk-0 — used in 7 places"));
  search.value = "walk-49";
  search.fire("input");
  await Promise.resolve();
  expect(fetch).toHaveBeenCalledTimes(26);
});

it.each(["face", "centre", "top"])("validates and serves %s in every initial candidate without a hydration request", async crop_to => {
  const node = imagePart({ crop_to });
  expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
  expect(toPublicComponent(node).dyn?.picture).toEqual({ crop_to });
  const gravity = crop_to === "centre" ? "(x=0.5,y=0.5)" : crop_to;
  const html = renderComponent(node, design);
  const doc = miniDocument(`<html><head></head><body>${html}</body></html>`);
  vi.stubGlobal("document", doc);
  const box = doc.querySelector(".lg-image-block")!, img = box.querySelector("img")!;
  for (const width of [640, 960, 1280]) {
    const url = `/cdn-cgi/image/width=${width},height=${width},fit=crop,gravity=${gravity},format=auto,quality=75/media/uploads/walk%20outside.png`;
    expect(img.getAttribute("srcset")).toContain(url + " " + width + "w");
    if (width === 1280) expect(img.getAttribute("src")).toBe(url);
  }
  expect(html).not.toContain("fit=scale-down");
  const position = crop_to === "top" ? "50% 0" : "50% 50%";
  expect(box.getAttribute("style")).toContain("--lg-picture-focus:" + position);
  const set = vi.spyOn(img, "setAttribute");
  Object.assign(box.style, { setProperty: (key: string, value: string) => { box.style[key] = value; } });
  const { pictureHooks } = await vi.importActual<{ pictureHooks: { decorateComponent(c: object, h: MiniNode): void } }>(
    "../src/public/leadgen/dynamic/l3/client/picture");
  pictureHooks.decorateComponent(toPublicComponent(node), box);
  expect(doc.head?.textContent).toContain("object-position:var(--lg-picture-focus)");
  expect(box.style["--lg-picture-focus"]).toBe(position);
  expect(set).not.toHaveBeenCalled();
});

it("projects cropped answer variants and the auto-logo source while respecting plain-media previews", () => {
  const node = imagePart({ crop_to: "face", picture_changes: true, per_answer: [
    { answer: "answer:walk", value: "yes", media: "answers/yes.png", alt: "Walking" },
  ] });
  const logo = { ...node, props: { ...node.props, source: "auto_logo", logoUrl: "logos/walk.png" } };
  const html = renderComponent(logo, design);
  expect(html).toContain("fit=crop,gravity=face,format=auto,quality=75/media/logos/walk.png");
  expect(html).not.toContain("fit=scale-down");
  const projected = toPublicComponent(node).dyn?.picture as { per_answer: { src: string; srcset: string }[] };
  expect(projected.per_answer[0]!.src).toContain("fit=crop,gravity=face");
  expect(projected.per_answer[0]!.srcset.match(/gravity=face/g)).toHaveLength(3);
  expect(withPlainMediaUrls(() => renderComponent(node, design))).not.toMatch(/srcset=|cdn-cgi/);
});

it("uses the authored box dimensions, the saved rectangle and the selected preset over a previous hand focus", () => {
  const node = { ...imagePart({ crop_to: "face", crop: { focus: { x: 0.1, y: 0.8 } } }),
    layout: { width: { custom_px: 300 } }, design_overrides: { size: { height: { custom_px: 160 } } } };
  const image = miniDocument(renderComponent(node, design)).querySelector("img")!;
  expect(image.getAttribute("srcset")).toContain("width=300,height=160,fit=crop,gravity=face");
  expect(image.getAttribute("src")).toContain("width=600,height=320,fit=crop,gravity=face");
  const crop = { x: 0, y: 0, w: 0.75, h: 0.5 };
  const rectangle = { ...imagePart({ crop_to: "top", crop }), layout: node.layout,
    logoDimensions: { ["/media/" + media]: { width: 1200, height: 900 } } };
  expect(renderComponent(rectangle, design)).toContain("width=300,height=150,fit=crop,gravity=top");
});

it("rejects unknown presets, serves a manual point and leaves an unconfigured visitor DOM identical", async () => {
  expect(group.validate({ crop_to: "unknown" }, imagePart())).toEqual([
    expect.objectContaining({ path: "crop_to", message: "Choose Keep the face in frame, Centre or Top." }),
  ]);
  expect(group.project({ crop_to: "unknown" }, imagePart())).toBeUndefined();
  expect(renderComponent(imagePart({ crop: { focus: { x: 0.25, y: 0.75 } } }), design)).toContain("fit=crop,gravity=(x=0.25,y=0.75)");
  const node = imagePart(), html = renderComponent(node, design);
  expect(html).toContain("width=1280,fit=scale-down,format=auto,quality=75/media/uploads/walk%20outside.png");
  const doc = miniDocument(`<html><head></head><body>${html}</body></html>`);
  vi.stubGlobal("document", doc);
  const original = doc.root.innerHTML;
  const { pictureHooks } = await vi.importActual<{ pictureHooks: { decorateComponent(c: object, h: MiniNode): void } }>(
    "../src/public/leadgen/dynamic/l3/client/picture");
  pictureHooks.decorateComponent(toPublicComponent(node), doc.querySelector(".lg-image-block")!);
  expect(doc.root.innerHTML).toBe(original);
});
