// FULL-U1 (sweep B2): "Whole funnel look › Use for whole funnel" on a Button is never a refused write. (i) A funnel that
// uses a saved theme (theme_json {"theme_id"} alone — funnel 41 of the committed snapshot fixture, quote 16) takes the
// default in its own theme_json, beside theme_id (S0 row 896); the saved theme, which other funnels may use, stays as it is.
// (ii) A Button look the funnel default cannot store (Text link) is not sent; the reason is shown where it was pressed.
// Driven through the real inspector client and Studio records scripts on the real stored part (Walk 13's button).
import { readFileSync } from "node:fs";
import { setImmediate as nextTurn } from "node:timers/promises";
import { createContext, Script } from "node:vm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { entryForNode, inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { studioRecordsScript } from "../src/admin/leadgen/inspector/studio-records";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { validateTheme, withoutFunnelOwnValues } from "../src/public/leadgen/designs/theme";
import { lookQuestion } from "./helpers/funnel-look-question";
import { miniDocument } from "./helpers/mini-dom";

type Part = LeadgenComponentNode;
type Client = {
  studio?: { on: () => void; selected(): Part; state(): unknown };
  select(part: Part | null): void;
  collect(part: Part): { changed: boolean; record: Part };
  changes(): { path: string }[];
};
const SNAP = new URL("./fixtures/prod-config-fixture/", import.meta.url);
const read = <T>(name: string): T => JSON.parse(readFileSync(new URL(name, SNAP), "utf8"));
const sections = read<{ public_id: string; content_json: string }[]>("leadgen_sections.json");
const funnels = read<{ id: number; public_id: string; quote_id: number; theme_json: string | null }[]>("leadgen_funnels.json");
const themes = read<Record<string, Record<string, unknown>>>("kv/lg-funnel-themes.json");
const useLook = "Use for whole funnel";

function page(options: { look: string; colours?: boolean; theme?: "saved" | "gone" | "inline"; otherFunnels?: number;
  confirmed?: boolean }) {
  const section = sections.find(row => row.public_id === "lgs_01M99DK0D4WYCZG2FNCPZHWEQ2")!;
  const part: Part = JSON.parse(section.content_json).components[3];
  expect(entryForNode(part)).toBe("part-button");
  const funnel = funnels.find(row => row.id === 41)!;
  expect(funnel.theme_json).toBe('{"theme_id":"thm_new-theme-2"}');
  const themeRef: Record<string, unknown> = options.theme === "inline" ? {} : JSON.parse(funnel.theme_json!);
  let record = structuredClone(themes["thm_new-theme-2"]!);
  const requests: { method: string; url: string; body?: unknown }[] = [];
  const base = "/api/admin/leadgen";
  const funnelUrl = base + "/funnels/" + funnel.public_id;
  const themeUrl = base + "/themes/thm_new-theme-2";
  async function fetch(path: string, init: RequestInit = {}) {
    const method = init.method || "GET";
    const body = typeof init.body === "string" ? JSON.parse(init.body) : undefined;
    requests.push({ method, url: path, body });
    if (path === funnelUrl && method === "GET") return Response.json({ ...funnel, theme_json: themeRef });
    if (path === funnelUrl + "/engine") return Response.json({ dyn_engine: true });
    if (path === funnelUrl + "/theme" && method === "GET") return Response.json({ theme: themeRef, effective_tokens: {}, problems: [] });
    if (path === funnelUrl + "/theme" && method === "PUT") {
      // The real PUT gate (frame-handlers.ts putFunnelThemeHandler → validateTheme).
      const accepted = validateTheme(withoutFunnelOwnValues(body.theme_json));
      if (!accepted.theme) return Response.json({ error: "Validation failed", problems: accepted.problems }, { status: 400 });
      return Response.json({ theme: accepted.theme, effective_tokens: {}, problems: [] });
    }
    if (path === themeUrl && options.theme === "gone") return Response.json({ error: "Not Found" }, { status: 404 });
    if (path === themeUrl && method === "GET") return Response.json({ item: record });
    if (path === themeUrl + "/funnels") {
      const items = [{ public_id: funnel.public_id, funnel_name: "Walk challenge (CMS build)" }];
      for (let i = 0; i < (options.otherFunnels ?? 0); i++) items.push({ public_id: "lgf_other" + i, funnel_name: "Other " + i });
      return Response.json({ items });
    }
    if (path === themeUrl && method === "PATCH") {
      // themes-handlers.ts mergeThemeBody: each named group merged over the stored one.
      for (const [group, value] of Object.entries(body)) {
        record[group] = { ...(record[group] as object | undefined), ...(value as object) };
      }
      return Response.json({ item: record });
    }
    throw new Error("Unexpected request " + method + " " + path);
  }
  const document = miniDocument(renderInspectorV2({ live: true, quoteId: funnel.quote_id, sectionPublicId: section.public_id },
    { entries: ["part-button"] }));
  const confirm = vi.fn((_question?: string) => options.confirmed ?? true);
  const messages: string[] = [];
  const notify = (message: string) => { messages.push(message); };
  const tree = { public_id: section.public_id, content: { components: [part] }, answer_maps: [] };
  const window = { addEventListener() {}, __studio: lookQuestion(confirm), location: { search: "?inspector=2&funnel=" + funnel.public_id }, confirm, alert: notify } as
    { addEventListener(): void; __studio: ReturnType<typeof lookQuestion>; location: { search: string }; confirm: typeof confirm; alert: typeof notify; __LG_INSPECTOR__: Client };
  const context = createContext({ document, window, URLSearchParams, setTimeout, clearTimeout, fetch, confirm, alert: notify, showRefusal: notify,
    selectedNode: () => part, markDirty: vi.fn() });
  new Script(inspectorClientScript()).runInContext(context);
  const client = window.__LG_INSPECTOR__;
  new Script(studioRecordsScript()).runInContext(context);
  client.studio = { on: vi.fn(), selected: () => part, state: () => tree };
  client.select(part);
  const panel = document.querySelector('[data-insp-entry="part-button"]')!;
  panel.querySelector('[data-insp-tab-btn="Style"]')!.click();
  const field = (path: string) => panel.querySelector(`[data-insp-control="part-button/${path}"]`)!;
  field("style/look").querySelectorAll("[data-insp-option]").find(option => option.getAttribute("data-insp-option") === options.look)!.click();
  if (options.colours) {
    const colour = field("style/colour").querySelector("select")!;
    colour.value = "accent";
    colour.fire("change");
  }
  const button = panel.querySelectorAll("button").find(el => el.textContent === useLook)!;
  const writes = () => requests.filter(call => call.method !== "GET");
  const feedback = () => [...messages, document.querySelector("[data-insp-root]")!.textContent].join("\n");
  return { button, writes, feedback, confirm, record: () => record, client, part, themeUrl, funnelUrl };
}

describe("FULL-U1 B2 — Use this look for every Button is never a refused write", () => {
  beforeAll(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
  afterAll(() => { vi.unstubAllGlobals(); });

  it("(i) a funnel on a saved theme: the default goes to this funnel, beside its theme_id; the saved theme is not written", async () => {
    const ui = page({ look: "Outline", colours: true, theme: "saved" });
    const before = structuredClone(ui.record());
    ui.button.click();
    await nextTurn(); await nextTurn(); await nextTurn();
    expect(ui.confirm).toHaveBeenCalledOnce();
    // Only the values that change stand beside theme_id; every other value still comes from the saved theme (S0 row 896).
    expect(ui.writes()).toEqual([{ method: "PUT", url: ui.funnelUrl + "/theme", body: { theme_json: {
      ...JSON.parse(funnels.find(row => row.id === 41)!.theme_json!), button_style: { fill: "outline" }, button_defaults: { background_role: "accent" },
    } } }]);
    expect(ui.record()).toEqual(before);
    expect(ui.feedback()).toContain("Saved as the funnel default.");
  });

  it("(i) the saved theme is shared: one question, about this funnel; declined → nothing written, accepted → only this funnel", async () => {
    for (const confirmed of [false, true]) {
      const ui = page({ look: "Soft", theme: "saved", otherFunnels: 1, confirmed });
      ui.button.click();
      await nextTurn(); await nextTurn(); await nextTurn();
      expect(ui.confirm.mock.calls.map(call => call[0])).toEqual([expect.stringMatching(/^Use this look for every button in this funnel\?/)]);
      expect(ui.writes().map(call => call.method + " " + call.url)).toEqual(confirmed ? ["PUT " + ui.funnelUrl + "/theme"] : []);
      expect(ui.feedback().includes("Saved as the funnel default.")).toBe(confirmed);
    }
  });

  it("(i) a saved theme deleted since: the funnel's own theme replaces the dangling reference", async () => {
    const ui = page({ look: "Outline", theme: "gone" });
    ui.button.click();
    await nextTurn(); await nextTurn(); await nextTurn();
    expect(ui.writes()).toEqual([{ method: "PUT", url: ui.funnelUrl + "/theme",
      body: { theme_json: { button_defaults: { fill: "outline" } } } }]);
  });

  it("(ii) Text link — a look the funnel default cannot store — is not sent; the reason shows where it was pressed", async () => {
    for (const theme of ["saved", "inline"] as const) {
      const ui = page({ look: "Text link", theme });
      ui.button.click();
      await nextTurn(); await nextTurn();
      expect(ui.confirm).not.toHaveBeenCalled();
      expect(ui.writes()).toEqual([]);
      expect(ui.feedback()).toContain("A text link can't be the look for every button: the funnel default is Filled, Outline or Soft.");
      expect(ui.client.changes().map(change => change.path)).toEqual(["props.dyn.button_look.look"]);
    }
  });

  it("(ii) every other Button look is storable on an inline theme (accepted by the real theme gate)", async () => {
    for (const [look, fill] of [["Filled", "fill"], ["Outline", "outline"], ["Soft", "soft"]] as const) {
      const ui = page({ look, theme: "inline" });
      ui.button.click();
      await nextTurn(); await nextTurn();
      const put = ui.writes().find(call => call.method === "PUT")!;
      expect((put.body as { theme_json: { button_defaults: { fill: string } } }).theme_json.button_defaults.fill).toBe(fill);
      expect(ui.feedback()).toContain("Saved as the funnel default.");
    }
  });
});
