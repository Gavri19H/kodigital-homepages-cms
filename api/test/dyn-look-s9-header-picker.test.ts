import { runInNewContext } from "node:vm";
import { expect, it, vi } from "vitest";
import { headerPartModule } from "../src/admin/leadgen/looks-header/slot-picker";
import admin from "../src/admin/router";
import { mintPublicId } from "../src/leadgen/ids";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { miniDocument } from "./helpers/mini-dom";
import { call, createDb, env } from "./helpers/x06-a2-sqlite";

const endpoint = "/api/admin/leadgen/dyn/header-area/settings?quote=1";
const header = { section: "lgs_header", slots: ["right", "left", "centre"] };
const child = { type: "TextBlock", props: { text: "Nested" } };
const parts = [
  { type: "TextBlock", props: { text: "First" } },
  { type: "Stack", children: [child] },
  { type: "TextBlock", props: { text: "Last" } },
];

function mount(fetch: (url: string, init: RequestInit) => Promise<Response>, quoteId: number | null = 1) {
  const state = { public_id: header.section, display_mode: "header", content: { components: [...parts] } };
  const html = headerPartModule.html({ sectionPublicId: state.public_id, quoteId, live: false });
  const root = miniDocument(`<div hidden>${html}</div>`).querySelector("div")!;
  const picker = root.querySelector("select")!;
  let selected: unknown = null;
  const events = new Map<string, () => void>();
  const studio = {
    state: () => state,
    selected: () => selected,
    on: (event: string, fn: () => void) => events.set(event, fn),
  };
  const inspector = {
    module(key: string, impl: { mount(host: typeof root, api: typeof studio): void }) {
      expect([key, headerPartModule.key, headerPartModule.region]).toEqual(["header-part", "header-part", "inspector"]);
      impl.mount(root, studio);
    },
  };
  runInNewContext(headerPartModule.script, { window: { __LG_INSPECTOR__: inspector }, fetch });
  return {
    state, root, picker,
    select(node: unknown) { selected = node; events.get("select")!(); },
    change() { events.get("change")!(); },
  };
}

it("follows the current selection during loading and reads the position again after a reorder", async () => {
  const fetch = vi.fn(async () => Response.json(header));
  const ui = mount(fetch);
  expect(ui.picker.querySelectorAll("option").map(option => option.value)).toEqual(["left", "centre", "right"]);
  ui.select(parts[0]);
  ui.select(parts[1]);
  await vi.waitFor(() => expect(ui.picker.disabled).toBe(false));
  expect(ui.root.hidden).toBe(false);
  expect(ui.picker.value).toBe("left");
  ui.select(parts[2]);
  expect(ui.picker.value).toBe("centre");
  ui.state.content.components.reverse();
  ui.change();
  expect(ui.picker.value).toBe("right");
  expect(fetch).toHaveBeenCalledExactlyOnceWith(endpoint, { method: "GET" });
});

it("saves just the selected position through the quote route, preserving even a newly edited neighbour", async () => {
  const db = createDb();
  try {
    db.prepare(`INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json, status)
      VALUES (1, ?, 'Test', 'quote_funnel', '[]', 'active')`).run(mintPublicId("quote", 1));
    db.prepare(`INSERT INTO leadgen_funnels (id, public_id, quote_id, funnel_name, status)
      VALUES (1, ?, 1, 'Test', 'active')`).run(mintPublicId("funnel", 1));
    db.prepare("INSERT INTO leadgen_funnel_variants (public_id, funnel_id) VALUES (?, 1)")
      .run(mintPublicId("funnel_variant", 1));
    await markNewerEngine(db, 1);
    db.prepare(`INSERT INTO leadgen_sections
      (public_id, section_name, activity, vertical, headline_text, content_json, display_mode, status)
      VALUES (?, 'Test', 'quote_funnel', 'home', 'Test', ?, 'header', 'active')`)
      .run(header.section, JSON.stringify({ components: parts }));
    expect((await call(db, "PUT", endpoint, header)).status).toBe(200);
    const ui = mount(async (url, init) => admin.request(url, init, env(db)));
    ui.select(parts[1]);
    await vi.waitFor(() => expect(ui.picker.value).toBe("left"));
    const otherEdit = { section: header.section, slots: ["left", "left", "centre"] };
    expect((await call(db, "PUT", endpoint, otherEdit)).status).toBe(200);
    ui.picker.value = "right";
    ui.picker.fire("change");
    expect(ui.picker.disabled).toBe(true);
    ui.select(parts[2]);
    await vi.waitFor(() => expect(ui.picker.disabled).toBe(false));
    expect(ui.picker.value).toBe("centre");
    expect(await call(db, "GET", endpoint)).toEqual({
      status: 200, json: { section: header.section, slots: ["left", "right", "centre"] },
    });
    ui.select(parts[1]);
    expect(ui.picker.value).toBe("right");

    db.prepare("UPDATE leadgen_sections SET status = 'archived' WHERE public_id = ?").run(header.section);
    ui.picker.value = "centre";
    ui.picker.fire("change");
    await vi.waitFor(() => expect(ui.picker.disabled).toBe(false));
    expect(ui.picker.value).toBe("right");
    expect(ui.root.querySelector('[role="status"]')!.textContent).toContain("Check the header settings.");
  } finally {
    db.close();
  }
});

it("stays hidden without a selected top-level header part in the opened quote", async () => {
  const fetch = vi.fn(async () => Response.json(header));
  const ui = mount(fetch);
  expect(ui.root.hidden).toBe(true);
  ui.select(child);
  expect(ui.root.hidden).toBe(true);
  ui.state.display_mode = "screen";
  ui.select(parts[0]);
  expect(ui.root.hidden).toBe(true);
  const unscoped = mount(fetch, null);
  unscoped.select(parts[0]);
  expect(unscoped.root.hidden).toBe(true);
  expect(fetch).not.toHaveBeenCalled();
  ui.state.display_mode = "header";
  ui.change();
  await vi.waitFor(() => expect(ui.picker.disabled).toBe(false));
  ui.select(null);
  expect(ui.root.hidden).toBe(true);
  ui.state.public_id = "lgs_other";
  ui.select(parts[0]);
  expect(ui.root.hidden).toBe(true);
  ui.picker.fire("change");
  expect(fetch).toHaveBeenCalledTimes(1);
});
