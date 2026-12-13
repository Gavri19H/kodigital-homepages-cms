import { runInNewContext } from "node:vm";
import { expect, it, onTestFinished, vi } from "vitest";
import { dynThemeTabs, registerDynThemeTab } from "../src/admin/leadgen/dynamic/slots";
import { THEME_MGR_SCRIPT } from "../src/admin/leadgen/ui-theme-manager";
import admin from "../src/admin/router";
import type { Env } from "../src/env";
import type { ThemeRecord } from "../src/public/leadgen/designs/theme";
import type { ThemeRecordDyn } from "../src/public/leadgen/designs/theme-dyn";
import { getThemeRecord, LEADGEN_THEMES_KV_KEY } from "../src/public/leadgen/designs/theme-store";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { createDb, env as sqliteEnv } from "./helpers/x06-a2-sqlite";

const theme: ThemeRecord = {
  id: "thm_looks", name: "Looks",
  roles: {
    brand_primary: "#193A57", accent: "#F5C518", page_bg: "#F4F6F9", card: "#FFFFFF",
    text: "#1A1F36", success: "#0E7C3A", error: "#B23A2C",
  },
  typography: { headline_font: "Newsreader", body_font: "Inter", base_px: 16 },
  controls: { field_height: "medium", button_size: "m", corners: "rounded" },
};

async function themeEnv(dyn?: ThemeRecordDyn["dyn"]) {
  const db = createDb();
  onTestFinished(() => db.close());
  const { kv } = makeKvStub();
  await kv.put(LEADGEN_THEMES_KV_KEY, JSON.stringify({ [theme.id]: { ...theme, dyn } }));
  return { ...sqliteEnv(db), CACHE: kv };
}

async function openEditor(env: Env) {
  const page = await admin.request("/admin/leadgen/themes?inspector=1&theme=" + theme.id, {}, env);
  expect(page.status).toBe(200);
  const document = miniDocument(await page.text());
  const toast = document.querySelector('#tm-panel-popups form[data-tm-dyn="toast"]')!;
  const numberLook = document.querySelector('#tm-panel-shapes form[data-tm-dyn="number_look"]')!;
  expect(toast).not.toBeNull();
  expect(numberLook).not.toBeNull();
  return { document, toast, numberLook };
}

function choices(form: MiniNode, name: string) {
  return form.querySelectorAll(`input[type="radio"][name="${name}"]`).map(input =>
    [input.value, input.closest("label")?.textContent.trim()]);
}

function checked(form: MiniNode) {
  return form.querySelectorAll('input[type="radio"]').filter(input => input.checked)
    .map(input => [input.getAttribute("name"), input.value]);
}

it("shows the stored looks in Pop-ups and Shapes with the operator's labels", async () => {
  const env = await themeEnv({ toast: { style: "outline", corner: "pill", place: "bottom" }, number_look: { look: "big" } });
  const { toast, numberLook } = await openEditor(env);
  expect(toast.querySelector("h3")?.textContent).toBe("Short messages");
  expect(toast.textContent.match(/Short messages/g)).toHaveLength(1);
  expect(toast.querySelectorAll("fieldset legend").map(el => el.textContent)).toEqual(["Style", "Corners", "Position"]);
  expect(toast.querySelector("p")?.textContent).toBe("Used for messages after an answer");
  expect(numberLook.querySelector("fieldset legend")?.textContent).toBe("Number answers");
  for (const form of [toast, numberLook]) {
    expect(form.querySelectorAll(".lg-l5-segments label input")).toEqual(form.querySelectorAll('input[type="radio"]'));
    expect(form.getAttribute("data-theme-id")).toBe(theme.id);
    expect(form.querySelector('button[type="submit"]')?.textContent).toBe("Save");
  }
  expect(choices(toast, "style")).toEqual([["soft", "Soft"], ["solid", "Solid"], ["outline", "Outline"]]);
  expect(choices(toast, "corner")).toEqual([["rounded", "Rounded"], ["pill", "Pill"], ["square", "Square"]]);
  expect(choices(toast, "place")).toEqual([
    ["inline", "Under the answers"], ["top", "Top of the screen"], ["bottom", "Bottom of the screen"],
  ]);
  expect(choices(numberLook, "look")).toEqual([["field", "Field"], ["big", "Big number"]]);
  expect(checked(toast)).toEqual([["style", "outline"], ["corner", "pill"], ["place", "bottom"]]);
  expect(checked(numberLook)).toEqual([["look", "big"]]);
});

it("checks the defaults on an existing theme and reloads Solid after a partial toast PATCH", async () => {
  const env = await themeEnv();
  const before = await openEditor(env);
  expect(checked(before.toast)).toEqual([["style", "soft"], ["corner", "rounded"], ["place", "inline"]]);
  expect(checked(before.numberLook)).toEqual([["look", "field"]]);
  expect(await getThemeRecord(env.CACHE, theme.id)).toEqual(theme);

  const dyn = { toast: { style: "solid" } };
  const response = await admin.request("/api/admin/leadgen/themes/" + theme.id, {
    method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ dyn }),
  }, env);
  expect(response.status).toBe(200);
  expect(await getThemeRecord(env.CACHE, theme.id)).toEqual({ ...theme, dyn });
  const after = await openEditor(env);
  expect(checked(after.toast)).toEqual([["style", "solid"], ["corner", "rounded"], ["place", "inline"]]);
  expect(checked(after.numberLook)).toEqual([["look", "field"]]);
});

it("saves Big number through the Shapes form independently of the toast settings", async () => {
  const toast = { style: "outline", place: "top" };
  const env = await themeEnv({ toast });
  const { document, numberLook } = await openEditor(env);
  const reload = vi.fn();
  runInNewContext(THEME_MGR_SCRIPT, {
    document, window: { location: { hash: "", reload } },
    fetch: (url: string, init: RequestInit) => admin.request(url, init, env),
  });
  for (const input of numberLook.querySelectorAll('input[name="look"]')) input.checked = input.value === "big";
  numberLook.fire("submit");
  await vi.waitFor(() => expect(JSON.parse(numberLook.getAttribute("data-dyn-values")!).look).toBe("big"));
  expect(reload).not.toHaveBeenCalled(); // L8b-01: no reload after theme save (contract C6, L8b-23)
  expect(await getThemeRecord(env.CACHE, theme.id)).toEqual({ ...theme, dyn: { toast, number_look: { look: "big" } } });
  expect(checked((await openEditor(env)).numberLook)).toEqual([["look", "big"]]);
});

it("shares one Pop-ups tab with the pop-up form and only lists supported tabs once", async () => {
  ensureDynamicRegistered();
  if (!dynThemeTabs().some(tab => tab.lane === "l7" && tab.key === "popups")) {
    // Exercise coexistence on the L5 branch until L7 supplies its own tab.
    onTestFinished(__resetDynamicRegistryForTests);
    registerDynThemeTab({ lane: "l7", key: "popups", label: "Pop-ups", render: () => "" });
  }
  const { document } = await openEditor(await themeEnv());
  const forms = document.querySelectorAll("#tm-panel-popups form[data-tm-dyn]");
  expect(forms.map(form => form.getAttribute("data-tm-dyn"))).toEqual(expect.arrayContaining(["toast", "popups"]));

  const tabs = document.querySelectorAll('[role="tablist"] [role="tab"]').map(tab => tab.textContent.trim());
  expect(tabs).toEqual(expect.arrayContaining(["Colours", "Type", "Shapes", "Motion", "Pop-ups"]));
  const allowed = ["Colours", "Type", "Shapes", "Motion", "Pop-ups", "Visuals", "Checkout"];
  for (const label of tabs) expect(allowed).toContain(label);
  expect(new Set(tabs).size).toBe(tabs.length);
});
