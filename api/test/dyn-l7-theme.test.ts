import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { THEME_MGR_SCRIPT } from "../src/admin/leadgen/ui-theme-manager";
import type { ThemeRecord } from "../src/public/leadgen/designs/theme";
import { dynThemeCss } from "../src/public/leadgen/designs/theme-dyn";
import { getThemeRecord } from "../src/public/leadgen/designs/theme-store";
import { popupsThemeGroup } from "../src/public/leadgen/dynamic/l7/theme-popups";
import { buildEnv, makeFakeDb } from "./helpers/admin-test-kit";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { miniDocument, type MiniDocument, type MiniNode } from "./helpers/mini-dom";

const defaults = { shape: "card", corner: "large", shadow: "soft", backdrop: 60, toast_seconds: 4 };
const defaultVars = {
  "--lg-dyn-popups-shape": "card",
  "--lg-dyn-popups-corner": "large",
  "--lg-dyn-popups-shadow": "soft",
  "--lg-dyn-popups-backdrop": "60",
  "--lg-dyn-popups-toast-seconds": "4",
};

describe("pop-up theme settings", () => {
  it.each([
    {}, defaults, { shape: "sheet" }, { shape: "sheet_card" }, { shape: "toast", corner: "none", shadow: "strong", backdrop: 0 },
    { corner: "small", shadow: "none", backdrop: 90, toast_seconds: 2 },
    { corner: "medium", backdrop: 37, toast_seconds: 10 }, { toast_seconds: 2.5 },
  ])("accepts %j", settings => {
    expect(popupsThemeGroup.validate(settings)).toEqual([]);
  });

  it("reports a group error for inputs other than a settings object", () => {
    for (const invalid of [null, [], "toast", 0]) {
      expect(popupsThemeGroup.validate(invalid)).toEqual([{ path: "", code: expect.any(String), message: expect.any(String) }]);
    }
  });

  it.each([
    ["shape", ["centre", 0]], ["corner", ["square", null]], ["shadow", ["large", false]],
    ["backdrop", [-1, 91, 2.5, "60", NaN]], ["toast_seconds", [1.9, 10.1, "4", NaN]],
    ["duration", [4]], ["constructor", ["card"]],
  ] as const)("reports the field for invalid %s values", (key, values) => {
    for (const value of values) {
      expect(popupsThemeGroup.validate({ [key]: value })).toEqual([
        { path: key, code: expect.any(String), message: expect.any(String) },
      ]);
    }
  });

  it("exposes the five defaults and authored overrides as raw CSS values", () => {
    expect(popupsThemeGroup.defaults).toEqual(defaults);
    expect(popupsThemeGroup.cssVars(popupsThemeGroup.defaults)).toEqual(defaultVars);
    expect(popupsThemeGroup.cssVars({ shape: "toast", corner: "none", shadow: "strong", backdrop: 0, toast_seconds: 2.5 }))
      .toEqual({
        "--lg-dyn-popups-shape": "toast", "--lg-dyn-popups-corner": "none", "--lg-dyn-popups-shadow": "strong",
        "--lg-dyn-popups-backdrop": "0", "--lg-dyn-popups-toast-seconds": "2.5",
      });
  });
});

const theme: ThemeRecord = {
  id: "thm_navy", name: "Navy",
  roles: {
    brand_primary: "#1B3A5C", accent: "#F5C518", page_bg: "#F4F6F9", card: "#FFFFFF",
    text: "#1A1F36", success: "#0E7C3A", error: "#B23A2C",
  },
  typography: { headline_font: "Newsreader", body_font: "Inter", base_px: 16 },
  controls: { field_height: "medium", button_size: "m", corners: "rounded" },
};

async function createTheme() {
  const { kv } = makeKvStub();
  const env = buildEnv(makeFakeDb().db, kv);
  const themesUrl = "/api/admin/leadgen/themes";
  function write(url: string, method: string, body: unknown) {
    return admin.request(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }, env);
  }
  const created = await write(themesUrl, "POST", theme);
  expect(created.status).toBe(201);
  return {
    env,
    stored: () => getThemeRecord(kv, theme.id),
    patch: (popups: Record<string, unknown>) => write(themesUrl + "/" + theme.id, "PATCH", { dyn: { popups } }),
    async open() {
      const response = await admin.request("/admin/leadgen/themes?inspector=1&theme=" + theme.id, {}, env);
      expect(response.status).toBe(200);
      const document = miniDocument(await response.text());
      const form = document.querySelector('#tm-panel-popups form[data-tm-dyn="popups"]')!;
      expect(form).not.toBeNull();
      return { document, form };
    },
  };
}

function choose(form: MiniNode, name: string, value: string) {
  const radios = form.querySelectorAll(`input[type="radio"][name="${name}"]`);
  const selected = radios.find(radio => radio.value === value)!;
  for (const radio of radios) radio.checked = radio === selected;
  selected.fire("input");
  selected.fire("change");
}

function startManager(document: MiniDocument, env: ReturnType<typeof buildEnv>) {
  const script = document.querySelectorAll("script").find(el => el.textContent.includes(THEME_MGR_SCRIPT))!.textContent;
  const reload = vi.fn();
  runInNewContext(script.slice(script.indexOf(THEME_MGR_SCRIPT)), {
    document, window: { location: { hash: "", reload }, addEventListener: vi.fn() }, setTimeout,
    fetch: (url: string, init: RequestInit) => admin.request(url, init, env),
  });
  return reload;
}

it("stores only the PATCHed shape, merges the CSS defaults and reopens with Bottom sheet checked", async () => {
  const manager = await createTheme();
  expect((await manager.patch({ shape: "sheet" })).status).toBe(200);
  const stored = await manager.stored();
  expect(stored).toEqual({ ...theme, dyn: { popups: { shape: "sheet" } } });
  const css = dynThemeCss(stored);
  for (const [name, value] of Object.entries({ ...defaultVars, "--lg-dyn-popups-shape": "sheet" })) {
    expect(css).toMatch(new RegExp(`[;{]${name}:${value}[;}]`));
  }
  const { document, form } = await manager.open();
  expect(document.getElementById("tm-tab-popups")?.textContent).toBe("Pop-ups");
  expect(form.querySelector("[data-l7-popup-preview]")?.getAttribute("data-shape")).toBe("sheet");
  const radioLabels = form.querySelectorAll('input[type="radio"]').map(radio => radio.closest("label")?.textContent.trim());
  expect(radioLabels).toEqual([
    "Bottom sheet", "Centre card", "Small toast", "Sheet on phones, centre card on wider screens", "Square", "Small", "Medium", "Large", "None", "Soft", "Strong",
  ]);
  for (const [name, value] of Object.entries({ shape: "sheet", corner: "large", shadow: "soft" })) {
    const checked = form.querySelectorAll(`input[type="radio"][name="${name}"]`).filter(input => input.checked);
    expect(checked.map(input => input.value)).toEqual([value]);
  }
  expect(form.querySelector('input[type="range"][name="backdrop"][min="0"][max="90"][step="5"]')?.value).toBe("60");
  expect(form.querySelector('input[type="number"][name="toast_seconds"][min="2"][max="10"]')?.value).toBe("4");
  expect(form.textContent).toContain("Small toasts close by themselves after this time");
  expect(form.querySelectorAll('button[type="submit"]').map(button => button.textContent)).toEqual(["Save"]);
});

it("rejects a bad PATCH with field errors and preserves the saved theme", async () => {
  const manager = await createTheme();
  const response = await manager.patch({ shape: "sheet", corner: "pointed", backdrop: 95, delay: 4 });
  expect(response.status).toBe(400);
  expect(await response.json()).toMatchObject({ fields: {
    "dyn.popups.corner": expect.any(String), "dyn.popups.backdrop": expect.any(String), "dyn.popups.delay": expect.any(String),
  } });
  expect(await manager.stored()).toEqual(theme);
});

it("previews the theme-coloured backdrop on cards and sheets and omits it on Small toast", async () => {
  const manager = await createTheme();
  expect((await manager.patch({ shape: "toast", backdrop: 75 })).status).toBe(200);
  const { document, form } = await manager.open();
  const preview = form.querySelector("[data-l7-popup-preview]")!;
  expect(preview.getAttribute("data-shape")).toBe("toast");
  expect(preview.closest("figure")?.getAttribute("style")).toContain(`--lg-dyn-role-text_primary:${theme.roles.text}`);
  const backdropRules = form.querySelector("style")!.textContent.split("}").filter(rule => rule.includes("::before"));
  expect(backdropRules).toHaveLength(1);
  expect(backdropRules[0]).toContain('[data-l7-popup-preview]:not([data-shape="toast"])::before');
  expect(backdropRules[0]).toContain("color-mix(in srgb, var(--lg-dyn-role-text_primary, black) var(--l7-preview-backdrop), transparent)");

  startManager(document, manager.env);
  for (const shape of ["sheet", "card", "toast"]) {
    choose(form, "shape", shape);
    expect(preview.getAttribute("data-shape")).toBe(shape);
    expect(preview.getAttribute("style")).toContain("--l7-preview-backdrop:75%");
  }
});

it("previews edits locally and saves the named controls through the existing theme form", async () => {
  const manager = await createTheme();
  const { document, form } = await manager.open();
  const reload = startManager(document, manager.env);
  const preview = form.querySelector("[data-l7-popup-preview]")!;
  const percent = form.querySelector("[data-l7-backdrop-percent]")!;
  expect(preview.getAttribute("data-shape")).toBe("card");
  expect(percent.textContent).toBe("60%");
  for (const [name, value] of Object.entries({ shape: "toast", corner: "small", shadow: "strong" })) {
    choose(form, name, value);
    expect(preview.getAttribute(`data-${name}`)).toBe(value);
  }
  const backdrop = form.querySelector('[name="backdrop"]')!;
  backdrop.value = "0";
  backdrop.fire("input");
  expect(percent.textContent).toBe("0%");
  expect(backdrop.getAttribute("aria-valuetext")).toBe("0%");
  expect(preview.getAttribute("style")).toContain("--l7-preview-backdrop:0%");
  form.querySelector('[name="toast_seconds"]')!.value = "7.5";
  expect(await manager.stored()).toEqual(theme);
  form.fire("submit");
  await vi.waitFor(() => expect(JSON.parse(form.getAttribute("data-dyn-values")!).shape).toBe("toast"));
  expect(reload).not.toHaveBeenCalled(); // L8b-01: no reload after theme save (contract C6, L8b-23)
  expect(await manager.stored()).toEqual({
    ...theme, dyn: { popups: { shape: "toast", corner: "small", shadow: "strong", backdrop: 0, toast_seconds: 7.5 } },
  });
  expect((await manager.open()).form.querySelector('[name="backdrop"]')?.value).toBe("0");
});

it("keeps a saved backdrop between slider steps until the slider is edited", async () => {
  const manager = await createTheme();
  expect((await manager.patch({ backdrop: 37 })).status).toBe(200);
  const { document, form } = await manager.open();
  const backdrop = form.querySelector('input[name="backdrop"]')!;
  expect(backdrop.getAttribute("value")).toBe("37");
  expect(backdrop.getAttribute("aria-valuetext")).toBe("37%");
  expect(form.querySelector("[data-l7-backdrop-percent]")?.textContent).toBe("37%");

  // Mini DOM leaves ranges unsnapped and dispatches listeners in insertion
  // order. Model the native range value and the capture-before-bubble order.
  backdrop.value = "35";
  const listen = form.addEventListener.bind(form);
  form.addEventListener = (event, listener, capture?: boolean) => {
    if (capture) form.listeners.set(event, [listener, ...(form.listeners.get(event) ?? [])]);
    else listen(event, listener);
  };
  const reload = startManager(document, manager.env);
  choose(form, "shape", "sheet");
  form.fire("submit");
  await vi.waitFor(() => expect(JSON.parse(form.getAttribute("data-dyn-values")!).shape).toBe("sheet"));
  expect(reload).not.toHaveBeenCalled(); // L8b-01: no reload after theme save (contract C6, L8b-23)
  expect(await manager.stored()).toMatchObject({ dyn: { popups: { shape: "sheet", backdrop: 37 } } });
  expect(backdrop.getAttribute("name")).toBe("backdrop");

  backdrop.value = "40";
  backdrop.fire("input");
  form.fire("submit");
  await vi.waitFor(() => expect(JSON.parse(form.getAttribute("data-dyn-values")!).backdrop).toBe(40));
  expect(reload).not.toHaveBeenCalled(); // L8b-01: no reload after theme save (contract C6, L8b-23)
  expect(await manager.stored()).toMatchObject({ dyn: { popups: { backdrop: 40 } } });
});
