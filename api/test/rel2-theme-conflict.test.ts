import { setImmediate as nextTurn } from "node:timers/promises";
import { runInNewContext } from "node:vm";
import { expect, it } from "vitest";
import { renderScreenHost, savedThemeProviderScript, screenHostScript } from "../src/admin/leadgen/inspector/screen-host";
import { themeScreenClientScript } from "../src/admin/leadgen/inspector/spec/screens-theme";
import { CHANGED_ELSEWHERE } from "../src/admin/leadgen/save-fetch";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { miniDocument } from "./helpers/mini-dom";

it("shows the saved theme conflict when another window edited the same setting", async () => {
  ensureDynamicRegistered();
  const document = miniDocument(renderScreenHost({ live: false, sectionPublicId: null, quoteId: null, themeId: "demo" }, ["theme-fonts"]));
  const window = { addEventListener() {}, location: { hash: "", search: "" }, __LG_THEME_FUNNELS__: [] };
  const item = { id: "demo", name: "Demo", typography: { size: "m" } };
  const methods: string[] = [];
  const fetch = async (_url: string, init?: RequestInit) => {
    methods.push(init?.method || "GET");
    return Response.json({ item });
  };
  runInNewContext([themeScreenClientScript("theme"), savedThemeProviderScript("demo"), screenHostScript(false)].join("\n;\n"),
    { window, document, fetch, URLSearchParams, setTimeout, clearTimeout });
  await nextTurn();
  const sizes = document.querySelector('[data-insp-control="theme-fonts/sizes/body-text-size"]')!;
  sizes.querySelector('[data-insp-option="Large"]')!.click();
  item.typography.size = "s";
  document.querySelector("[data-insp-host-save]")!.click();
  await nextTurn();
  expect(methods).toEqual(["GET", "GET"]);
  const status = document.querySelector("[data-insp-host-status]")!;
  expect(status.hidden).toBe(false);
  expect(status.textContent).toBe(CHANGED_ELSEWHERE);
});
