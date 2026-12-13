import { setImmediate as nextTurn } from "node:timers/promises";
import { runInNewContext } from "node:vm";
import { afterAll, beforeAll, expect, it, onTestFinished, vi } from "vitest";
import admin from "../src/admin/router";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { renderControl } from "../src/admin/leadgen/inspector/render";
import { PENDING_CONTROLS } from "../src/admin/leadgen/inspector/spec/pending";
import { FUNNEL_DEFAULT_TARGETS, spec } from "../src/admin/leadgen/inspector/spec/screens-theme";
import { THEME_MGR_SCRIPT } from "../src/admin/leadgen/ui-theme-manager";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { validateTheme, type ThemeRecord } from "../src/public/leadgen/designs/theme";
import type { ThemeRecordDyn } from "../src/public/leadgen/designs/theme-dyn";
import { getThemeRecord, LEADGEN_THEMES_KV_KEY } from "../src/public/leadgen/designs/theme-store";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { motionThemeCssVars } from "../src/public/leadgen/dynamic/l5/theme-motion";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { createDb, env as sqliteEnv } from "./helpers/x06-a2-sqlite";

const theme: ThemeRecord = {
  id: "thm_part_defaults", name: "Part defaults",
  roles: {
    brand_primary: "#193A57", accent: "#F5C518", page_bg: "#F4F6F9", card: "#FFFFFF",
    text: "#1A1F36", success: "#0E7C3A", error: "#B23A2C",
  },
  typography: { headline_font: "Newsreader", body_font: "Inter", base_px: 16 },
  controls: { field_height: "medium", button_size: "m", corners: "rounded" },
};

beforeAll(() => vi.stubGlobal("__LG_DYN_LANES_OFF__", false));
afterAll(() => {
  __resetDynamicRegistryForTests();
  vi.unstubAllGlobals();
});

async function openEditor(record: ThemeRecord & ThemeRecordDyn = theme) {
  const db = createDb();
  onTestFinished(() => db.close());
  const { kv } = makeKvStub();
  const env = { ...sqliteEnv(db), CACHE: kv };
  await kv.put(LEADGEN_THEMES_KV_KEY, JSON.stringify({ [record.id]: record }));
  async function readPage() {
    const page = await admin.request("/admin/leadgen/themes?inspector=1&theme=" + record.id, {}, env);
    expect(page.status).toBe(200);
    return miniDocument(await page.text());
  }
  const document = await readPage();
  const script = document.querySelectorAll("script").map(node => node.textContent).find(body => body.includes(THEME_MGR_SCRIPT))!;
  const fetch = vi.fn((url: string, init: RequestInit) => admin.request(url, init, env));
  const reload = vi.fn();
  const matchMedia = vi.fn((_query: string) => ({ matches: false }));
  // Mini DOM bubbles only. Dispatch the document's submit capture before the form listener.
  const capture = document.createElement("div");
  const listen = document.addEventListener.bind(document);
  document.addEventListener = (type, listener, useCapture?: boolean) => {
    if (useCapture && type === "submit") capture.addEventListener(type, listener);
    else listen(type, listener);
  };
  runInNewContext(script.slice(script.indexOf(THEME_MGR_SCRIPT)), {
    document, fetch, window: { location: { hash: "", reload }, matchMedia },
  });
  function submit(form: MiniNode) {
    if (!capture.fire("submit", { target: form }).defaultPrevented) form.fire("submit");
  }
  const motion = document.querySelector('form[data-tm-dyn="motion"]')!;
  const patches = () => fetch.mock.calls.filter(([, init]) => init.method === "PATCH").map(([, init]) => JSON.parse(String(init.body)));
  return { document, readPage, motion, submit, patches, fetch, kv, reload, matchMedia };
}

function choose(form: MiniNode, name: string, value: string) {
  for (const input of form.querySelectorAll(`input[name="${name}"]`)) input.checked = input.value === value;
}

it("changes Speed alone through the Motion form and the real theme PATCH", async () => {
  const record = { ...theme, dyn: { motion: { speed: "calm", enter: "slide", reduce: false }, toast: { style: "solid" } } };
  const { motion, submit, patches, fetch, kv } = await openEditor(record);
  choose(motion, "speed", "quick");
  submit(motion);
  const saved = { speed: "quick", enter: "slide", reduce: false };
  await vi.waitFor(() => expect(JSON.parse(motion.getAttribute("data-dyn-values")!)).toEqual(saved));
  expect(patches()).toEqual([{ dyn: { motion: saved } }]);
  expect(await getThemeRecord(kv, theme.id)).toEqual({ ...record, dyn: { ...record.dyn, motion: saved } });
  fetch.mockClear();
  submit(motion);
  await nextTurn();
  expect(fetch).not.toHaveBeenCalled();
});

it("opens and saves every untouched dyn form on a theme without motion or exact sizes", async () => {
  const { document, motion, submit, fetch, kv } = await openEditor();
  choose(motion, "speed", "quick");
  choose(motion, "speed", "normal");
  for (const form of document.querySelectorAll("form[data-tm-dyn]")) submit(form);
  await nextTurn();
  expect(fetch).not.toHaveBeenCalled();
  expect(await kv.get(LEADGEN_THEMES_KV_KEY)).toBe(JSON.stringify({ [theme.id]: theme }));
});

it("saves a pop-up shadow while preserving its stored corner and absent controls", async () => {
  const record = { ...theme, dyn: { popups: { corner: "large" } } };
  const { document, submit, patches, kv } = await openEditor(record);
  const form = document.querySelector('form[data-tm-dyn="popups"]')!;
  choose(form, "shadow", "strong");
  submit(form);
  const dyn = { popups: { corner: "large", shadow: "strong" } };
  await vi.waitFor(() => expect(JSON.parse(form.getAttribute("data-dyn-values")!)).toEqual(dyn.popups));
  expect(patches()).toEqual([{ dyn }]);
  expect(await getThemeRecord(kv, theme.id)).toEqual({ ...theme, dyn });
});

it("saves the edited Card look controls and reopens with the absent picture default", async () => {
  const { document, readPage, submit, patches, kv } = await openEditor();
  const form = document.querySelector('form[data-tm-dyn="card_look"]')!;
  choose(form, "label", "band");
  form.querySelector('select[name="selected_band"]')!.value = "accent";
  form.querySelector('[name="selected_tick"]')!.checked = true;
  submit(form);
  const dyn = { card_look: { label: "band", selected_band: "accent", selected_tick: true } };
  await vi.waitFor(() => expect(JSON.parse(form.getAttribute("data-dyn-values")!)).toEqual(dyn.card_look));
  expect(patches()).toEqual([{ dyn }]);
  const stored = await getThemeRecord(kv, theme.id);
  expect(stored).toEqual({ ...theme, dyn });
  const reopened = (await readPage()).querySelector('form[data-tm-dyn="card_look"]')!;
  expect(reopened.querySelector('input[name="picture"][value="square"]')!.checked).toBe(true);
  expect(reopened.querySelector('input[name="label"][value="band"]')!.checked).toBe(true);
});

it("keeps the radio updated by Shapes out of an untouched Motion save", async () => {
  const { document, motion, submit, fetch, kv } = await openEditor();
  document.querySelector('[data-tm-seg][data-group="selected"][data-value="mark"]')!.click();
  await vi.waitFor(() => expect(motion.querySelector('input[value="tick"]')!.checked).toBe(true));
  fetch.mockClear();
  submit(motion);
  await nextTurn();
  expect(fetch).not.toHaveBeenCalled();
  expect(await getThemeRecord(kv, theme.id)).toEqual({ ...theme, button_style: { selected: "mark" } });
});

it("sends the linked button style alone when the stored Motion group already matches", async () => {
  const record = { ...theme, dyn: { motion: { selected: "outline" } }, button_style: { selected: "mark" as const } };
  const { motion, submit, patches, kv } = await openEditor(record);
  expect(motion.querySelector('input[value="tick"]')!.checked).toBe(true);
  choose(motion, "selected", "outline");
  submit(motion);
  await vi.waitFor(() => expect(motion.querySelector("[data-l5-button-selected]")!.getAttribute("data-l5-button-selected")).toBe("wash"));
  expect(patches()).toEqual([{ button_style: { selected: "wash" } }]);
  expect(await getThemeRecord(kv, theme.id)).toEqual({ ...record, button_style: { selected: "wash" } });
});

it("retries the same Motion edit after a failed PATCH", async () => {
  const { motion, document, submit, fetch, patches, kv } = await openEditor();
  fetch.mockResolvedValueOnce(Response.json({ error: "Save failed" }, { status: 503 }));
  choose(motion, "speed", "quick");
  submit(motion);
  await vi.waitFor(() => expect(document.getElementById("tm-error")?.textContent).toBe("Save failed"));
  expect(await getThemeRecord(kv, theme.id)).toEqual(theme);
  submit(motion);
  const dyn = { motion: { speed: "quick" } };
  await vi.waitFor(() => expect(JSON.parse(motion.getAttribute("data-dyn-values")!)).toEqual(dyn.motion));
  expect(patches()).toEqual([{ dyn }, { dyn }]);
  expect(await getThemeRecord(kv, theme.id)).toEqual({ ...theme, dyn });
});

it("keeps a second submitted edit while the first save is in flight", async () => {
  const record = { ...theme, dyn: { motion: { speed: "calm" } } };
  const { motion, submit, fetch, patches, kv } = await openEditor(record);
  const request = fetch.getMockImplementation()!;
  let release!: () => void;
  const hold = new Promise<void>(resolve => { release = resolve; });
  fetch.mockImplementationOnce(async (url, init) => { await hold; return request(url, init); });
  choose(motion, "speed", "quick");
  submit(motion);
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
  choose(motion, "speed", "calm");
  choose(motion, "enter", "pop");
  submit(motion);
  release();
  const saved = { speed: "calm", enter: "pop" };
  await vi.waitFor(() => expect(JSON.parse(motion.getAttribute("data-dyn-values")!)).toEqual(saved));
  expect(patches()).toEqual([{ dyn: { motion: { speed: "quick" } } }, { dyn: { motion: saved } }]);
  expect(await getThemeRecord(kv, theme.id)).toEqual({ ...theme, dyn: { motion: saved } });
});

it("replays unsaved screen and entrance settings on the rendered sample and respects reduced motion", async () => {
  const { document, motion, fetch, kv, reload, matchMedia } = await openEditor();
  const frame = document.querySelector(".tm-canvas-frame")!;
  const sample = miniDocument(frame.getAttribute("srcdoc")!);
  Object.assign(frame, { contentDocument: sample });
  const screen = sample.querySelector("[data-lg-section]")!;
  const parts = screen.querySelectorAll("[data-component-type]");
  expect(parts.length).toBeGreaterThan(0);
  const cancel = vi.fn();
  const animate = vi.fn(() => ({ cancel }));
  for (const node of [screen, ...parts]) Object.assign(node, { animate });
  choose(motion, "speed", "quick");
  choose(motion, "enter", "pop");
  choose(motion, "screen", "slide");
  const vars = motionThemeCssVars({ speed: "quick", enter: "pop", screen: "slide" });
  const timing = { duration: parseInt(vars["--lg-dyn-motion-ms"]!, 10), easing: vars["--lg-dyn-motion-ease"] };
  const button = motion.querySelector('button[type="button"][data-l5-replay]')!;
  expect(button.textContent).toBe("▶ Replay on the sample");
  button.click();
  expect(animate.mock.contexts).toEqual([screen, ...parts]);
  for (const [i, node] of [screen, ...parts].entries()) {
    const from = vars[node === screen ? "--lg-dyn-motion-screen-from" : "--lg-dyn-motion-from"];
    expect(animate).toHaveBeenNthCalledWith(i + 1, [{ opacity: 0, transform: from }, { opacity: 1, transform: "none" }], timing);
  }
  matchMedia.mockReturnValue({ matches: true });
  animate.mockClear();
  button.click();
  expect(matchMedia).toHaveBeenCalledWith("(prefers-reduced-motion: reduce)");
  expect(cancel).toHaveBeenCalledTimes(parts.length + 1);
  expect(animate).not.toHaveBeenCalled();
  motion.querySelector('[name="reduce"]')!.checked = false;
  choose(motion, "screen", "none");
  button.click();
  expect(animate.mock.contexts).toEqual(parts);
  choose(motion, "enter", "none");
  animate.mockClear();
  button.click();
  expect(animate).not.toHaveBeenCalled();
  await nextTurn();
  expect(fetch).not.toHaveBeenCalled();
  expect(reload).not.toHaveBeenCalled();
  expect(await getThemeRecord(kv, theme.id)).toEqual(theme);
});

it("draws Replay under Motion and keeps the bound Shapes controls out of pending", () => {
  const entry = CATALOGUE.find(item => item.id === "part-defaults")!;
  const replay = entry.controls.find(control => control.options?.some(option => option.label === "▶ Replay on the sample"))!;
  const binding = spec.bindings[replay.id];
  expect(binding).toEqual({ kind: "action", action: "replay-motion" });
  expect(miniDocument(renderControl(replay, binding)).querySelector('button[data-insp-action="replay-motion"]')?.textContent)
    .toBe("▶ Replay on the sample");
  expect(spec.pending).not.toContain(replay.id);
  expect(PENDING_CONTROLS[replay.id]).toBeUndefined();
  // contract part-defaults/shapes, L8b-07b
  for (const name of ["corners", "corners-exact-the-same-stored-corner-as-corners-above-in-px", "borders"]) {
    const id = "part-defaults/shapes/" + name;
    expect(spec.pending).not.toContain(id);
    expect(spec.pendingReasons?.[id]).toBeUndefined();
  }
});

it.each([
  {
    entry: "part-button",
    part: { type: "ContinueButton", question_id: "next", props: { dyn: { button_look: { look: "outline" } } },
      design_overrides: { buttonBackground: "accent", buttonText: "button_primary_text" } },
    expected: { button_defaults: { fill: "outline", background_role: "accent", text_role: "button_primary_text" } },
  },
  {
    entry: "part-card",
    part: { type: "CardPanel", question_id: "card", props: { radius: "xl", shadow: "sm", dyn: { card_colour: { colour: "surface_wash" } } },
      children: [{ type: "TextBlock", question_id: "label", props: { text: "Sample" } }] },
    expected: { card_defaults: { background_role: "surface_wash", radius: "xl", shadow: "sm" } },
  },
])("copies $entry values to paths accepted by the real inline theme validator", ({ entry, part, expected }) => {
  ensureDynamicRegistered();
  expect(validateSectionContent({ components: [part] }).errors).toEqual([]);
  const inline: Record<string, Record<string, unknown>> = {};
  for (const { from, path, existing } of FUNNEL_DEFAULT_TARGETS[entry]!) {
    const value = from.split(".").reduce<unknown>((node, key) => (node as Record<string, unknown>)?.[key], part);
    expect(value, from).toBeDefined();
    const [group, key] = path.split(".") as [string, string];
    (inline[group] ??= {})[key] = value;
    expect(existing).toMatch(/^api\/src\/public\/leadgen\/designs\/theme\.ts:\d+$/);
  }
  expect(inline).toEqual(expected);
  expect(validateTheme(inline)).toEqual({ theme: inline, problems: [] });
});
