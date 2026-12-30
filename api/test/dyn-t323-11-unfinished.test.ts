import { setImmediate as tick } from "node:timers/promises";
import { createContext, Script } from "node:vm";
import { expect, it } from "vitest";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { studioRecordsScript } from "../src/admin/leadgen/inspector/studio-records";
import { screenBackgroundCss } from "../src/admin/leadgen/studio/screen-background";
import { flowArea, type L12PublicSettings, type L12Screen, type L12Settings } from "../src/public/leadgen/dynamic/l12/area";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

const id = "lgs_middle", owner = "quote-area:flow";
const colour = "A theme colour", image = "An image";
const accent = { background: "role", background_role: "accent" } as const;
const picture = { background: "image", background_media: "2026/12/cover.webp" } as const;
const hidden = { header: "hide" } as const;
function flow(look: Partial<L12Screen>): L12Settings {
  return { v: 1, remember: { days: 5 }, screens: [
    { section: id, counter_number: 7, ...look }, { section: "lgs_next", logo: "hide" },
  ] };
}

type Client = {
  studio: {
    state(): { public_id: string };
    on(event: string, listener: () => void): void;
    openMediaPicker(target: { input: MiniNode; onpick(): void }): void;
  };
  populate(entry: string, record: object, target: { owner: string }): void;
  on(event: "changes", fn: () => void): void;
  drawnOwner(name: string): { record: L12Settings } | undefined;
  collectOwners(): unknown[];
  saveOwners(): Promise<unknown>;
};

// Real rendered controls, bubbling input, inspector and Studio provider. Only the
// media dialog and HTTP transport are local stand-ins. Keep each complete PUT.
async function open(initial: L12Settings = { v: 1 }, entry = "screen-settings") {
  const document = miniDocument(renderInspectorV2({ quoteId: 1, sectionPublicId: id, live: false }, { entries: [entry] }));
  const location = { search: "" };
  const window = { location } as { location: typeof location; __LG_INSPECTOR__: Client };
  let stored = initial;
  const writes: L12Settings[] = [];
  async function fetch(url: string, init: RequestInit = {}) {
    switch (url) {
      case "/api/admin/leadgen/quotes/1/funnels":
        return Response.json({ items: [{ public_id: "lgf_example", quote_id: 1 }] });
      case "/api/admin/leadgen/dyn/l6/progress?quote=1":
        return Response.json({ settings: {}, screens: [] });
      case "/api/admin/leadgen/dyn/l12/flow?quote_id=1":
        if (init.method === "PUT") {
          stored = JSON.parse(String(init.body));
          writes.push(stored);
        }
        return Response.json({ settings: stored, screens: [], rule_fields: [] });
      default: throw new Error("Unexpected request " + url);
    }
  }
  const context = createContext({ window, document, location, fetch, URLSearchParams, Event });
  new Script(inspectorClientScript()).runInContext(context);
  const client = window.__LG_INSPECTOR__, section = { public_id: id };
  client.studio = {
    state: () => section,
    on() {}, // No Studio part edits in this fixture.
    openMediaPicker(target) { target.input.value = picture.background_media; target.onpick(); },
  };
  new Script(studioRecordsScript()).runInContext(context);
  let drawn: L12Settings | undefined;
  client.on("changes", () => { drawn = client.drawnOwner(owner)?.record; });
  client.populate(entry, section, { owner: "section" });
  await tick();

  const field = (key: string) => document.querySelector(`[data-insp-control="screen-settings/look/${key}"]`)!;
  const bg = (selector: string) => field("background").querySelector(selector)!;
  function pick(label: string) {
    bg(`[data-insp-option="${label}"]`).click();
    expect(bg(`[data-insp-option="${label}"]`).getAttribute("aria-pressed")).toBe("true");
  }
  function role(value: string) {
    const select = bg('[name="background_role"]');
    select.value = value;
    select.fire("change");
  }
  function hex(value: string) {
    // mini-dom's bubbling equivalent of the palette's native change event.
    const select = bg('[name="background_role"]');
    Object.assign(select, { dispatchEvent: (event: Event) => select.fire(event.type) });
    const input = bg("[data-insp-hex]");
    input.value = value;
    input.fire("input");
  }
  function draft() {
    return structuredClone({ canvas: drawn, panel: client.collectOwners() });
  }
  async function save(expected: L12Settings, changed = true) {
    const before = draft();
    const report = await client.saveOwners();
    expect({ ...before, report: structuredClone(report), writes, stored }).toStrictEqual({
      canvas: changed ? expected : undefined,
      panel: changed ? [{ owner, record: expected, changed: true, paths: ["screens"] }] : [],
      report: { saved: changed ? [owner] : [], failed: [] },
      writes: changed ? [expected] : [], stored: expected,
    });
    expect(flowArea.validate(stored)).toEqual([]);
  }
  return {
    pick, role, hex, save, draft,
    hide: () => field("header").querySelector('[data-insp-option="Hide on this screen"]')!.click(),
    chooseImage: () => bg("[data-flow-pick]").click(),
    css: () => screenBackgroundCss(flowArea.project(drawn ?? stored) as L12PublicSettings),
  };
}

it("keeps a new Accent and hidden Header on a screen with no stored row", async () => {
  const ui = await open();
  ui.hide();
  ui.pick(colour);
  ui.role("accent");
  expect(ui.css()).toContain("var(--lg-dyn-role-accent)");
  ui.pick(image);
  const waiting = ui.css();
  await ui.save({ v: 1, screens: [{ section: id, ...hidden, ...accent }] });
  expect(waiting).toContain("var(--lg-dyn-role-accent)");
});

it("keeps a saved colour, then keeps the next complete colour instead of reverting", async () => {
  const ui = await open(flow(accent));
  ui.pick(image);
  await ui.save(flow(accent), false);
  ui.pick(colour);
  ui.role("success");
  ui.pick(image);
  await ui.save(flow({ background: "role", background_role: "success" }));
});

it("retains an off-theme hex pick through Section > Screen look", async () => {
  const ui = await open(flow({}), "section-settings");
  ui.pick(colour);
  ui.hex("#AbC123");
  expect(ui.css()).toContain("#abc123");
  ui.pick(image);
  await ui.save(flow({ background: "role", background_role: "own_abc123" }));
});

it("keeps an explicit Theme reset even when it removes the last screen row", async () => {
  const ui = await open({ v: 1, screens: [{ section: id, ...accent }] });
  ui.pick("Theme");
  ui.pick(image);
  await ui.save({ v: 1 });
});

it("keeps Theme when returning from a saved picture to an empty colour list", async () => {
  const ui = await open(flow(picture));
  ui.pick("Theme");
  ui.pick(colour);
  await ui.save(flow({}));
});

it("keeps the last picked role when the select goes back to Choose a colour", async () => {
  const ui = await open();
  ui.pick(colour);
  ui.role("accent");
  ui.role("");
  await ui.save({ v: 1, screens: [{ section: id, ...accent }] });
});

it("keeps the picked picture when the colour list is still empty", async () => {
  const ui = await open(flow({}));
  ui.pick(image);
  ui.chooseImage();
  expect(ui.css()).toContain("/media/" + picture.background_media);
  ui.pick(colour);
  await ui.save(flow(picture));
});

it("saves just the Header beside a saved image while a colour is pending", async () => {
  const ui = await open(flow(picture));
  ui.hide();
  ui.pick(colour);
  await ui.save(flow({ ...picture, ...hidden }));
});

it("sends no write or refusal for either unfinished choice alone", async () => {
  const ui = await open();
  ui.pick(image);
  await ui.save({ v: 1 }, false);
  ui.pick(colour);
  await ui.save({ v: 1 }, false);
});

it("replaces the complete colour only when the picker returns a picture", async () => {
  const ui = await open(flow({ background: "role", background_role: "success" }));
  ui.role("accent");
  const complete = ui.draft();
  ui.pick(image);
  const pending = ui.draft();
  ui.chooseImage();
  await ui.save(flow(picture));
  expect(pending).toStrictEqual(complete);
});
