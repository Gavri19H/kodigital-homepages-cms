import { existsSync, readFileSync } from "node:fs";
import { Script } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { PENDING_CONTROLS } from "../src/admin/leadgen/inspector/spec/pending";
import { spec, themeScreenClientScript } from "../src/admin/leadgen/inspector/spec/screens-theme";
import { validateFrameConfig, type StoredFrameConfig } from "../src/public/leadgen/designs/frames";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

vi.hoisted(() => vi.stubGlobal("__LG_DYN_LANES_OFF__", false));
afterAll(() => vi.unstubAllGlobals());

// Walk (funnel 41, quote 16) and walk-fit (funnel 42, quote 17) as stored in production snapshot 3.
const WALK_FRAMES: Record<number, string> = {
  41: '{"progress":{"style":"dyn_sections","position":"top","align":"center","sticky":true},"template":"centered","version":1,"footer":{"enabled":false,"blocks":[]},"background":{"role":"page_background","style":"flat"},"header":{"enabled":false},"back":{"style":"round_icon","position":"beside_progress"}}',
  42: '{"header":{"logo_source":"site","logo_size":"m","logo_align":"center"},"template":"centered","version":1,"back":{"style":"round_icon","position":"beside_progress"},"progress":{"style":"dyn_counter","position":"top"},"footer":{"enabled":false,"blocks":[]}}',
};
const snapshot = new URL("../../../kodigital-homepages-cms-dynfunnel-evidence/F/prod-snapshot-3/leadgen_funnels.json", import.meta.url);
const frames = Object.entries(WALK_FRAMES).map(([id, text]) => ({ id: Number(id), text }));

const screen = "theme-frame";
const look = "background/back-button/look";
const where = "background/back-button/where";
const footer = "footer/show-the-footer";
const rows = [look, where, footer].map(suffix => screen + "/" + suffix);

interface Client {
  populate(entry: string, record: object, target: { owner: "frame" }): void;
  collect<T>(record: T): { changed: boolean; record: T };
  collectOwners(): unknown[];
  changes(): { path: string }[];
}
let html: string;
let script: Script;
beforeAll(() => {
  html = renderInspectorV2({ live: true, sectionPublicId: null, quoteId: null }, { entries: [screen] });
  script = new Script(themeScreenClientScript("funnel-theme"));
  Object.defineProperty(MiniNode.prototype, "dispatchEvent", {
    configurable: true, value(this: MiniNode, event: Event) { return !this.fire(event.type).defaultPrevented; },
  });
});
afterAll(() => Reflect.deleteProperty(MiniNode.prototype, "dispatchEvent"));

function inspector() {
  const document = miniDocument('<html><head></head><body><div id="lg-quote-editor"><select id="lg-site-select"><option value="demo">Demo</option></select>' + html + "</div></body></html>");
  const window = { confirm: () => true, location: { hash: "" }, addEventListener() {}, setTimeout: () => 1, clearTimeout() {} };
  script.runInNewContext({ document, window, Event, FormData, setTimeout: window.setTimeout });
  const client = (window as typeof window & { __LG_INSPECTOR__: Client }).__LG_INSPECTOR__;
  const field = (suffix: string) => document.querySelector('[data-insp-control="' + screen + "/" + suffix + '"]')!;
  return {
    client, field,
    input: (suffix: string) => field(suffix).querySelector("[data-insp-input]")!,
    pressed: (suffix: string) => field(suffix).querySelector('[aria-pressed="true"]')?.textContent,
    press(suffix: string, caption: string) {
      const button = field(suffix).querySelectorAll("button").find(node => node.textContent === caption)!;
      expect(button, suffix + " / " + caption).toBeDefined();
      expect(button.disabled, caption).toBe(false);
      button.click();
    },
    paths: () => client.changes().map(row => row.path),
  };
}
function valid(record: StoredFrameConfig) {
  const { config, problems } = validateFrameConfig(structuredClone(record));
  expect(problems.filter(p => p.severity === "error")).toEqual([]);
  expect(config).not.toBeNull();
}

it("binds the walk frame rows (back look, back position, footer on/off) and none is pending", () => {
  for (const id of rows) {
    expect(spec.bindings[id], id).toBeDefined();
    expect(spec.pending, id).not.toContain(id);
    expect(Object.keys(PENDING_CONTROLS), id).not.toContain(id);
  }
});

it("the inline walk frames equal production snapshot 3", () => {
  if (!existsSync(snapshot) && process.env.REQUIRE_LIVE_COPY !== "1") return;
  const rows: { id: string | number; frame_config_json: string }[] = JSON.parse(readFileSync(snapshot, "utf8"));
  for (const { id, text } of frames) expect(rows.find(row => Number(row.id) === id)?.frame_config_json, "F" + id).toBe(text);
});

it.each(frames)("funnel $id: opens on the stored look, writes nothing untouched, each edit writes only its own path", ({ text }) => {
  const record: StoredFrameConfig = JSON.parse(text);
  const ui = inspector();
  ui.client.populate(screen, record, { owner: "frame" });
  expect(ui.pressed(look)).toBe("Round icon");
  expect(ui.pressed(where)).toBe("Beside the progress");
  expect(ui.input(footer).checked).toBe(false);
  const untouched = ui.client.collect(record);
  expect(untouched.changed).toBe(false);
  expect(JSON.stringify(untouched.record)).toBe(text);
  expect(ui.client.changes()).toEqual([]);
  expect(ui.client.collectOwners()).toEqual([]);

  type Ui = ReturnType<typeof inspector>;
  const edits: [string, (one: Ui) => void, string, (r: StoredFrameConfig) => StoredFrameConfig][] = [
    [look, one => one.press(look, "Arrow + text"), "back.style", r => ({ ...r, back: { ...r.back, style: "icon_text" } })],
    [where, one => one.press(where, "Below the card"), "back.position", r => ({ ...r, back: { ...r.back, position: "below_card" } })],
    [footer, one => { one.input(footer).checked = true; one.input(footer).fire("change"); }, "footer.enabled",
      r => ({ ...r, footer: { ...r.footer, enabled: true } })],
  ];
  for (const [suffix, touch, path, expected] of edits) {
    const one = inspector();
    one.client.populate(screen, record, { owner: "frame" });
    touch(one);
    const result = one.client.collect(record);
    expect(result.changed, suffix).toBe(true);
    expect(one.paths(), suffix).toEqual([path]);
    expect(JSON.stringify(result.record), suffix).toBe(JSON.stringify(expected(record)));
    expect(JSON.stringify(record)).toBe(text);
    valid(result.record);
  }
});
