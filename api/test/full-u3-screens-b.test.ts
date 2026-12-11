// FULL-U3: the screens-sweep blockers SB-6 and SB-7 (review/SWEEP/blockers-screens-B.md).
import { setImmediate as nextTurn } from "node:timers/promises";
import { Script } from "node:vm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { themeScreenClientScript } from "../src/admin/leadgen/inspector/spec/screens-theme";
import type { ProgressSettings } from "../src/public/leadgen/dynamic/l6/progress-area";
import { MiniNode, miniDocument } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => vi.unstubAllGlobals());

// The standalone theme screens (themes page): mini-dom, the real theme script and widgets.
interface Client {
  records(name: string, provider: { read(): unknown; write(record: object, paths: string[]): unknown }): void;
  populate(screen: string, record: object, target: { owner: string }): void;
  collectOwners(): { owner: string; record: Record<string, unknown>; paths: string[] }[];
  saveOwners(): Promise<{ saved: string[]; failed: { owner: string; message: string }[] }>;
}
interface Groups { _groups: Record<string, { collect(record: object): void }> }
beforeAll(() => {
  // mini-dom fires its own bubbling events; the browser path uses dispatchEvent (fbc-8b-18-bind-frame.test.ts).
  Object.defineProperty(MiniNode.prototype, "dispatchEvent", {
    configurable: true, value(this: MiniNode, event: Event) { return !this.fire(event.type).defaultPrevented; },
  });
});
afterAll(() => Reflect.deleteProperty(MiniNode.prototype, "dispatchEvent"));

function themeScreens(entries: string[]) {
  const document = miniDocument('<html><head></head><body><div id="lg-quote-editor">' +
    renderInspectorV2({ live: true, sectionPublicId: null, quoteId: 16 }, { entries }) + "</div></body></html>");
  const window = { location: { hash: "" }, addEventListener() {}, setTimeout: () => 1, clearTimeout() {} };
  new Script(themeScreenClientScript("theme")).runInNewContext({ document, window, Event, FormData, setTimeout: window.setTimeout });
  const client = (window as typeof window & { __LG_INSPECTOR__: Client }).__LG_INSPECTOR__;
  const field = (id: string) => document.querySelector(`[data-insp-control="${id}"]`)!;
  return { document, window: window as typeof window & { __LG_STUDIO_DYN__: Groups }, client, field };
}

describe("SB-6 Theme · Page frame › Back button › Where: the frame record loads after the panel opens", () => {
  it("shows the stored position, and opening is no change", async () => {
    const where = "theme-frame/background/back-button/where";
    for (const [position, label] of [["in_card", "Inside the card"], ["beside_progress", "Beside the progress"]]) {
      const ui = themeScreens(["theme-frame"]);
      let resolve!: (record: object) => void;
      ui.client.records("frame", { read: () => new Promise(done => { resolve = done; }), write: vi.fn() });
      ui.client.records("theme", { read: () => ({}), write: vi.fn() });
      ui.client.populate("theme-frame", {}, { owner: "theme" });
      resolve({ back: { style: "button", position, label: "Back" } });
      await nextTurn();
      expect(ui.field(where).querySelectorAll('[aria-pressed="true"]').map(node => node.textContent.trim())).toEqual([label]);
      expect(ui.client.collectOwners()).toEqual([]);
    }
  });
});

describe("SB-7 a half-filled edit never throws out of the page", () => {
  it("collectOwners skips an owner whose draft cannot be read yet; Save reports it", async () => {
    const ui = themeScreens(["theme-progress"]);
    const settings: ProgressSettings = {
      sections: { segments: [{ label: "About you", screens: ["one"] }], hide_on: [], hide_unmapped: true },
    };
    const write = vi.fn();
    ui.client.records("quote-area:progress", { read: () => settings, write });
    ui.client.populate("theme-progress", {}, { owner: "frame" });
    const input = (id: string) => ui.field(id).querySelector("[data-insp-input]")!;
    const hide = input("theme-progress/style/hide-on-screens-that-are-in-no-step");
    hide.checked = false;
    hide.fire("change");
    expect(ui.client.collectOwners()).toMatchObject([{ owner: "quote-area:progress", paths: ["sections.hide_unmapped"] }]);
    // The group's next read fails as a half-filled row does (adapter.ts saveError turns it into InspectorSaveError).
    ui.window.__LG_STUDIO_DYN__._groups.theme_progress_sections!.collect = () => { throw new Error("Choose a screen first."); };
    const count = input("theme-progress/style/count-the-current-screen-as-done");
    count.checked = true;
    count.fire("change");
    expect(() => ui.client.collectOwners()).not.toThrow();
    expect(ui.client.collectOwners()).toEqual([]);
    const report = await ui.client.saveOwners();
    expect(report.saved).toEqual([]);
    expect(report.failed).toMatchObject([{ owner: "quote-area:progress" }]);
    expect(write).not.toHaveBeenCalled();
  });
});
