import { createContext, runInContext } from "node:vm";
import { expect, it, onTestFinished, vi } from "vitest";
import admin from "../src/admin/router";
import { motionThemeTab } from "../src/admin/leadgen/dynamic/l5/theme-tab";
import { DYN_SETTINGS_FIELDS_SCRIPT, THEME_MGR_SCRIPT } from "../src/admin/leadgen/ui-theme-manager";
import type { ThemeRecord } from "../src/public/leadgen/designs/theme";
import type { ThemeRecordDyn } from "../src/public/leadgen/designs/theme-dyn";
import { getThemeRecord, LEADGEN_THEMES_KV_KEY } from "../src/public/leadgen/designs/theme-store";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { createDb, env as sqliteEnv } from "./helpers/x06-a2-sqlite";

const theme: ThemeRecord = {
  id: "thm_motion-tab", name: "Motion tab",
  roles: {
    brand_primary: "#193A57", accent: "#F5C518", page_bg: "#F4F6F9", card: "#FFFFFF",
    text: "#1A1F36", success: "#0E7C3A", error: "#B23A2C",
  },
  typography: { headline_font: "Newsreader", body_font: "Inter", base_px: 16 },
  controls: { field_height: "medium", button_size: "m", corners: "rounded" },
};

it("labels all four radio groups and checks the defaults on a theme without motion settings", () => {
  const doc = miniDocument(motionThemeTab.render(theme));
  const groups = [
    ["Speed", "speed", ["calm", "normal", "quick"], ["Calm", "Normal", "Quick"], "normal"],
    ["Things enter by", "enter", ["fade_up", "slide", "pop", "none"], ["Fade up", "Slide", "Pop", "None"], "fade_up"],
    ["Screen change", "screen", ["fade", "slide", "none"], ["Fade", "Slide", "None"], "fade"],
    ["Selected answer", "selected", ["filled", "outline", "tick"], ["Filled", "Outline", "Tick"], "filled"],
  ] as const;
  const fieldsets = doc.querySelectorAll("fieldset");
  expect(fieldsets).toHaveLength(groups.length);
  groups.forEach(([legend, name, values, labels, checked], index) => {
    const group = fieldsets[index]!;
    expect(group.querySelector("legend")?.textContent).toBe(legend);
    const radios = group.querySelectorAll(`input[type="radio"][name="${name}"]`);
    expect(group.querySelectorAll(".lg-l5-segments label input")).toEqual(radios);
    expect(radios.map(input => input.value)).toEqual(values);
    expect(radios.map(input => input.closest("label")?.textContent.trim())).toEqual(labels);
    expect(radios.filter(input => input.checked).map(input => input.value)).toEqual([checked]);
  });
  const reduce = doc.querySelector('input[type="checkbox"][name="reduce"]')!;
  expect(reduce.closest("label")?.textContent.trim()).toBe('Respect "reduce motion" on phones');
  expect(reduce.closest(".lg-l5-switch")).not.toBeNull();
  expect(reduce.checked).toBe(true);
  expect(doc.querySelector('p[data-l5-error][role="alert"]')).toMatchObject({ hidden: true, textContent: "" });
  expect(doc.querySelector("[data-l5-button-selected]")?.getAttribute("data-l5-button-selected")).toBe("wash");
});

it.each([
  ["mark", undefined, "tick"], ["mark", "filled", "tick"], ["wash", "tick", "filled"],
  ["wash", "outline", "outline"], ["mark", "outline", "tick"],
] as const)("renders stored motion with Shapes %s and Motion %s as %s", (style, saved, expected) => {
  const motion = { speed: "calm", enter: "pop", screen: "none", reduce: false, selected: saved };
  const record = { ...theme, button_style: { selected: style }, dyn: { motion } };
  const doc = miniDocument(motionThemeTab.render(record));
  const checked = doc.querySelectorAll('input[type="radio"]').filter(input => input.checked);
  expect(checked.map(input => input.value)).toEqual(["calm", "pop", "none", expected]);
  expect(doc.querySelector('[name="reduce"]')?.checked).toBe(false);
  expect(doc.querySelector("[data-l5-button-selected]")?.getAttribute("data-l5-button-selected")).toBe(style);
});

async function openEditor(record: ThemeRecord & ThemeRecordDyn = theme) {
  const db = createDb();
  onTestFinished(() => db.close());
  const { kv } = makeKvStub();
  const bindings = { ...sqliteEnv(db), CACHE: kv };
  await kv.put(LEADGEN_THEMES_KV_KEY, JSON.stringify({ [record.id]: record }));
  const page = await admin.request("/admin/leadgen/themes?inspector=1&theme=" + record.id, {}, bindings);
  expect(page.status).toBe(200);
  const document = miniDocument(await page.text());
  const form = document.querySelector('form[data-tm-dyn="motion"]')!;
  const fetch = vi.fn(async (url: string, init: RequestInit) => admin.request(url, init, bindings));
  const reload = vi.fn();
  const context = createContext({ document, form, fetch, window: { location: { hash: "", reload } } });

  // mini-dom only bubbles. Hold the document capture listener so each test can
  // dispatch it before the manager's real submit listener on the form.
  const listeners = vi.spyOn(document, "addEventListener").mockImplementation(() => {});
  const script = document.querySelectorAll("script").map(node => node.textContent).find(body => body.includes(THEME_MGR_SCRIPT))!;
  runInContext(script.slice(script.indexOf(THEME_MGR_SCRIPT)), context);
  const capture = listeners.mock.calls.find(([type]) => type === "submit");
  expect(capture).toEqual(["submit", expect.any(Function), true]);
  function captureSubmit(target = form) {
    const event = { target, type: "submit", defaultPrevented: false, preventDefault: vi.fn(), stopPropagation: vi.fn() };
    capture![1](event);
    return event;
  }
  return { document, form, fetch, reload, kv, context, captureSubmit };
}

function choose(form: MiniNode, name: string, value: string): void {
  for (const radio of form.querySelectorAll(`input[type="radio"][name="${name}"]`)) radio.checked = radio.value === value;
}

it("serves Motion as a theme tab with its own settings form and Save button", async () => {
  const { document, form } = await openEditor();
  const tabs = document.querySelectorAll('[role="tab"][data-tm-tab="motion"]');
  expect(tabs.map(tab => tab.textContent)).toEqual(["Motion"]);
  const panel = document.getElementById(tabs[0]!.getAttribute("aria-controls")!)!;
  expect(panel.querySelectorAll('form[data-tm-dyn="motion"]')).toEqual([form]);
  expect(form.getAttribute("data-theme-id")).toBe(theme.id);
  expect(form.querySelector('button[type="submit"]')?.textContent).toBe("Save");
  tabs[0]!.click();
  expect(panel.hidden).toBe(false);
});

it("keeps the Motion script within the theme manager's ES5 syntax rules", () => {
  expect(motionThemeTab.script).not.toMatch(/`|=>|\b(?:const|let|async|await)\b|\.\.\.|\?\./);
});

it.each([
  ["wash", "tick", "mark"], ["mark", "filled", "wash"], ["mark", "outline", "wash"],
] as const)("changes %s to %s in one PATCH with the manager's field values", async (before, answer, after) => {
  const record = { ...theme, button_style: { selected: before, layout: "list" as const },
    dyn: { motion: { speed: "calm", enter: "slide", reduce: true } } };
  const { form, fetch, reload, kv, context, captureSubmit } = await openEditor(record);
  choose(form, "selected", answer);
  choose(form, "speed", "quick");
  form.querySelector('[name="reduce"]')!.checked = false;
  const managerSettings = runInContext(DYN_SETTINGS_FIELDS_SCRIPT + "\nreadDynSettings(form)", context);
  const event = captureSubmit();
  expect(event.preventDefault).toHaveBeenCalledOnce();
  expect(event.stopPropagation).toHaveBeenCalledOnce();
  await vi.waitFor(() => expect(fetch.mock.calls.map(([, init]) => init.method)).toEqual(["PATCH", "POST"]));
  expect(reload).not.toHaveBeenCalled(); // L8b-01: no reload after theme save (contract C6, L8b-23)
  const [url, init] = fetch.mock.calls[0]!;
  const body = JSON.parse(String(init.body));
  expect([url, init.method, body]).toEqual(["/api/admin/leadgen/themes/" + theme.id, "PATCH", {
    // contract §5 "Theme controls write only what you touch", L8b-07 (standing ruling 1)
    dyn: { motion: { speed: "quick", enter: "slide", selected: answer, reduce: false } },
    button_style: { selected: after },
  }]);
  // contract §5 "Theme controls write only what you touch", L8b-07 (standing ruling 1)
  expect(body.dyn.motion).toEqual({
    ...record.dyn.motion, speed: managerSettings.speed, selected: managerSettings.selected, reduce: managerSettings.reduce,
  });
  expect(await getThemeRecord(kv, theme.id)).toEqual({
    ...record, dyn: body.dyn, button_style: { selected: after, layout: "list" },
  });
});

it("lets the manager save Outline on a wash theme", async () => {
  const { form, fetch, reload, captureSubmit, kv } = await openEditor({ ...theme, button_style: { selected: "wash" } });
  choose(form, "selected", "outline");
  const event = captureSubmit();
  expect(event.preventDefault).not.toHaveBeenCalled();
  expect(event.stopPropagation).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
  form.fire("submit");
  await vi.waitFor(() => expect(fetch.mock.calls.map(([, init]) => init.method)).toEqual(["PATCH", "POST"]));
  expect(reload).not.toHaveBeenCalled(); // L8b-01: no reload after theme save (contract C6, L8b-23)
  const [url, init] = fetch.mock.calls[0]!;
  expect([url, init.method, JSON.parse(String(init.body))]).toEqual(["/api/admin/leadgen/themes/" + theme.id, "PATCH", {
    // contract §5 "Theme controls write only what you touch", L8b-07 (standing ruling 1)
    dyn: { motion: { selected: "outline" } },
  }]);
  expect(await getThemeRecord(kv, theme.id)).toMatchObject({ button_style: { selected: "wash" }, dyn: { motion: { selected: "outline" } } });
});

it("shows Tick after Shapes changes a saved Outline theme to Mark", async () => {
  const { document, kv, reload } = await openEditor({
    ...theme, button_style: { selected: "wash" }, dyn: { motion: { selected: "outline" } },
  });
  document.querySelector('[data-tm-seg][data-group="selected"][data-value="mark"]')!.click();
  await vi.waitFor(() => expect(document.querySelector('[data-l5-button-selected] input[value="tick"]')!.checked).toBe(true));
  expect(reload).not.toHaveBeenCalled(); // L8b-01: no reload after theme save (contract C6, L8b-23)
  const saved = await getThemeRecord(kv, theme.id);
  expect(saved).toMatchObject({ button_style: { selected: "mark" }, dyn: { motion: { selected: "outline" } } });
  const tab = miniDocument(motionThemeTab.render(saved!));
  expect(tab.querySelectorAll('input[name="selected"]').filter(input => input.checked).map(input => input.value)).toEqual(["tick"]);
});

it("leaves other forms alone and shows the response error when a Motion save fails", async () => {
  const { document, form, fetch, reload, captureSubmit } = await openEditor();
  const other = document.createElement("form");
  other.setAttribute("data-tm-dyn", "popups");
  const event = captureSubmit(other);
  expect(event.preventDefault).not.toHaveBeenCalled();
  expect(event.stopPropagation).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();

  fetch.mockResolvedValueOnce(Response.json({ error: "Please try saving again." }, { status: 503 }));
  choose(form, "selected", "tick");
  captureSubmit();
  const alert = form.querySelector("[data-l5-error]")!;
  await vi.waitFor(() => expect(alert.hidden).toBe(false));
  expect(alert.textContent).toBe("Please try saving again.");
  expect(reload).not.toHaveBeenCalled();
});
