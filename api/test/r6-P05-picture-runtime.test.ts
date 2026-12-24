import { Script } from "node:vm";
import { Hono } from "hono";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { renderInspectorV2, inspectorClientScript } from "../src/admin/leadgen/inspector/engine";
import { renderAiPictures } from "../src/admin/leadgen/inspector/widgets/ai-pictures";
import { handleAdminAiImage } from "../src/admin/ai-image";
import { listPresets } from "../src/admin/ai-presets";
import { uploadMediaHandler } from "../src/admin/media-crud-handlers";
import type { Env } from "../src/env";
import { renderComponent, renderSectionComponents } from "../src/public/leadgen/components/presets";
import { toPublicComponent } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { dynOptionGroups } from "../src/public/leadgen/dynamic/registry";
import { withPlainMediaUrls } from "../src/public/templates/responsive-img";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { addSite, createDb, hasSqlite, makeEnv } from "./helpers/x06-ai-kit";

vi.hoisted(() => vi.stubGlobal("__LG_DYN_LANES_OFF__", false));
afterAll(() => vi.unstubAllGlobals());
beforeAll(() => ensureDynamicRegistered());
// Walk 38 paywall, snapshot-3 section 82. Its source media belongs to this node.
const image = { type: "ImageBlock" as const, question_id: "q_mxehnlv2_hnsd", props: {
  logoMediaId: "2026/12/07/6cfd8786-2445-4d26-bd98-12d1fc7d8fe1.png", alt: "Your body now",
} };
const section = "lgs_01M99E0ZY56BKHT7B44JAP2DJN";
it("projects manual playback only when set, and gives the canvas a playable file with its own poster", () => {
  const group = dynOptionGroups().find(def => def.key === "picture_playback");
  expect(group?.packs).toEqual(["r6-p05-picture"]);
  expect(toPublicComponent(image).dyn).toBeUndefined();
  const node = { ...image, props: { ...image.props, dyn: { media: { kind: "video", video: "walk.mp4" }, picture_playback: false } } };
  expect(toPublicComponent(node).dyn?.picture_playback).toEqual({ manual: true });
  const visitor = renderComponent(node, getFunnelDesign());
  expect(visitor).toContain("data-p05-manual");
  const preview = miniDocument(withPlainMediaUrls(() => renderComponent(node, getFunnelDesign())));
  const video = preview.querySelector('video[controls]');
  expect(video?.getAttribute('src')).toBe('/media/walk.mp4');
  expect(video?.getAttribute('poster')).toBe('/media/' + image.props.logoMediaId);
  const moving = { ...node, props: { ...node.props, dyn: { media: { kind: "moving" }, picture_playback: false } } };
  const still = miniDocument(withPlainMediaUrls(() => renderComponent(moving, getFunnelDesign()))).querySelector('details[data-p05-manual-moving]');
  expect(still?.getAttribute('open')).toBeNull();
  expect(still?.querySelector('summary')?.textContent).toBe('Play moving picture');
});

it.skipIf(!hasSqlite)("passes count, shape and saved style to the real CMS generator and applies one reviewed picture", async () => {
  const db = createDb(), env = makeEnv(db);
  addSite(db, 'picture-site', 'Walking site', 'finance');
  const style = db.prepare("INSERT INTO prompt_presets (slug, name, category, prompt_template) VALUES ('daylight', 'Daylight', 'image', 'Soft daylight for {{description}}')").run();
  const presetId = String(style.lastInsertRowid);
  const admin = new Hono<{ Bindings: Env }>()
    .get('/api/admin/ai/presets', listPresets).post('/api/admin/ai/image', handleAdminAiImage)
    .post('/api/admin/media/upload', uploadMediaHandler);
  const original = 'iVBORw0KGgoAAAANSUhEUgAAAAYAAAAJCAIAAACe+MrKAAAAEUlEQVR4nGP4vyoUDTEMUiEAFJFrlU3DCIEAAAAASUVORK5CYII=';
  const cropped = 'iVBORw0KGgoAAAANSUhEUgAAAAYAAAAICAIAAABVpBlvAAAAEUlEQVR4nGP4vyoUDTEMBiEAhZxfoQ3j1/UAAAAASUVORK5CYII=';
  const upstream = vi.spyOn(globalThis, "fetch").mockImplementation(async url => {
    if (!String(url).includes('/v1/images/generations')) throw new Error("Unexpected external request");
    return Response.json({ data: [{ b64_json: original }] });
  });
  try {
    const node = { ...image, props: { ...image.props, dyn: { picture_ai: { make: 'set', count: 2, shape: 'tall_3_4' } } } };
    const html = renderInspectorV2({ quoteId: 16, sectionPublicId: section, live: true }, { entries: ['part-picture'] });
    const document = miniDocument(html + `<input data-frame-pick-site value="picture-site"><div id="lg-media-picker" data-insp-widget-slot="ai-pictures" data-ai-image-available="true">${renderAiPictures(true)}<button id="lg-media-picker-close">Close</button></div>`);
    const create = document.createElement.bind(document), drawImage = vi.fn();
    document.createElement = tag => tag === "canvas" ? Object.assign(create(tag), {
      getContext: () => ({ drawImage }),
      toBlob: (cb: (blob: Blob) => void) => cb(new Blob([Buffer.from(cropped, 'base64')], { type: 'image/png' })),
    }) : create(tag);
    const bitmap = { width: 6, height: 9, close: vi.fn() };
    const group = document.getElementById('lg-media-picker')!;
    const applied = vi.fn();
    const requests: { shape?: string; set?: { kind: string; count: number; index: number; variant: string; id: string }; presetId?: string }[] = [];
    const fetch = async (url: string, opts: RequestInit) => {
      if (url.includes('condition-choices')) return Response.json({ choices: {} });
      if (url.includes('leadgen/dyn/variables')) return Response.json({ groups: [] });
      if (url.startsWith('/media/ai/admin/')) return new Response(Buffer.from(original, 'base64'));
      if (url === '/api/admin/ai/image') requests.push(JSON.parse(String(opts.body)));
      return admin.request(url, opts, env);
    };
    // The Studio passes the input to the shared dialog before calling openAiPictures(true).
    const script = new Script('var mediaPickTarget = null;\n' + inspectorClientScript() + '\n({api:window.__LG_INSPECTOR__,open:function(input){mediaPickTarget={input:input};document.getElementById("lg-media-picker").openAiPictures(true)}})');
    const { api, open } = script.runInNewContext({ document, window: {}, Event, URL, crypto, fetch, FormData,
      createImageBitmap: async () => bitmap, mediaSrc: (key: string) => '/media/' + key, selectedNode: () => node });
    api.studio = { state: () => ({ public_id: section, content: { components: [node] } }), selected: () => node, on() {}, applyMediaPick: applied };
    api.select(node);
    open(document.querySelector('[data-insp-media-key]'));
    const generator = group.querySelector('[data-p05-picture-generator]');
    expect(generator).toBeTruthy();
    expect(generator!.textContent).toContain('2 pictures, same person and style · Tall 3:4');
    const prompt = generator!.querySelector('textarea')!, button = generator!.querySelector('[data-p05-generate]')!;
    prompt.value = 'A walker in daylight'; prompt.fire('input');
    await vi.waitFor(() => expect(generator!.querySelector('select')?.textContent).toContain('Daylight'), { timeout: 8000 });
    const stylePicker = generator!.querySelector('select')!;
    stylePicker.value = presetId; stylePicker.fire('change');
    await vi.waitFor(() => expect(button.disabled).toBe(false), { timeout: 8000 });
    button.click();
    const useButton = (): MiniNode | undefined => group.querySelectorAll('button').find(el => el.textContent === 'Use picture 2');
    await vi.waitFor(() => expect(useButton()).toBeDefined(), { timeout: 8000 });
    const calls = requests.filter(request => request.set);
    expect(calls.map(call => [call.set!.kind, call.set!.count, call.set!.index, call.set!.variant, call.shape, call.presetId])).toEqual([
      ['picture', 2, 0, 'picture 1, same person and style', 'tall_3_4', presetId],
      ['picture', 2, 1, 'picture 2, same person and style', 'tall_3_4', presetId],
    ]);
    expect(calls[0]!.set!.id).toBe(calls[1]!.set!.id);
    const media = db.prepare('SELECT storage_key FROM media ORDER BY id').all() as { storage_key: string }[];
    expect(media).toHaveLength(2); expect(applied).not.toHaveBeenCalled();
    useButton()!.click();
    await vi.waitFor(() => expect(applied).toHaveBeenCalledTimes(1), { timeout: 8000 });
    expect(drawImage).toHaveBeenCalledWith(bitmap, 0, 0, 6, 8, 0, 0, 6, 8);
    const picked = db.prepare('SELECT storage_key, width, height FROM media ORDER BY id DESC LIMIT 1').get() as { storage_key: string; width: number; height: number };
    expect(picked).toMatchObject({ width: 6, height: 8 });
    expect(applied).toHaveBeenCalledWith(picked.storage_key);
  } finally { upstream.mockRestore(); db.close(); }
}, 30_000);

it("shows the selected site logo and measured height in each full-editor render while preserving the classic picture", () => {
  const node = { ...image, props: { ...image.props, source: "auto_logo" }, design_overrides: { size: { height: { custom_px: 252 } } } };
  const context = { headline_text: "", subheadline_text: null, picture_branding: { logo_url: "/media/brand.png", site_name: "Walking" } };
  const render = () => renderSectionComponents([node], getFunnelDesign(), context);
  for (const html of [render(), withPlainMediaUrls(render)]) {
    expect(html).toContain("/media/brand.png");
    expect(html).toContain("height:252px");
    expect(html).not.toContain('data-placeholder="true"');
  }
  // Without the site's logo the box is for the editor only (O28).
  expect(renderComponent(node, getFunnelDesign())).toBe("");
  expect(withPlainMediaUrls(() => renderComponent(node, getFunnelDesign()))).toContain('data-placeholder="true"');
  const movie = { ...image, props: { ...image.props, dyn: { media: { kind: "video", video: "walk.mp4" } } } };
  expect(withPlainMediaUrls(() => renderSectionComponents([movie], getFunnelDesign(), context))).toContain('src="/media/walk.mp4"');
});
