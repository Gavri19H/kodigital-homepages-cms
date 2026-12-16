import type { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { afterAll, expect, it, vi } from "vitest";
import { snapshotToSql } from "../scripts/dyn-guard/seed-sql";
import * as engine from "../src/admin/leadgen/inspector/engine";
import { themeScreenClientScript } from "../src/admin/leadgen/inspector/spec/screens-theme";
import { KEYS_FB3_INPUTS } from "../src/public/leadgen/dynamic/keys/fb3-inputs";
import type { ThemeRecord } from "../src/public/leadgen/designs/theme";
import themes from "./fixtures/prod-config-fixture/kv/lg-funnel-themes.json";
import type { LeadgenSectionContent } from "../src/public/leadgen/components/content-schema";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { call, createDb, env, page, type SqliteDb } from "./helpers/x06-a2-sqlite";
import { servedWidgetChunk } from "./helpers/studio-widget-chunk";

vi.hoisted(() => vi.stubGlobal("__LG_DYN_LANES_OFF__", false));
afterAll(() => vi.unstubAllGlobals());

const sql = snapshotToSql(fileURLToPath(new URL("./fixtures/prod-config-fixture/", import.meta.url)));
const render = engine.renderInspectorV2;

// Run the served inspector and widget chunk against the actual section route, with only
// the panel under test mounted. Mini DOM proves persistence independently of layout.
async function roundTrip(id: number, entry: string, edit: (panel: Panel) => void, saved: object,
  check: (panel: Panel) => void, dyn?: object) {
  const db = createDb() as SqliteDb & Pick<DatabaseSync, "exec">;
  const pending = new Set<Promise<unknown>>();
  try {
    db.exec(sql);
    const read = () => db.prepare("SELECT public_id,content_json,dyn_json FROM leadgen_sections WHERE id=?").get(id) as {
      public_id: string; content_json: string; dyn_json: string;
    };
    const original = read();
    const section = "/api/admin/leadgen/sections/" + original.public_id;
    const part = () => (JSON.parse(read().content_json) as LeadgenSectionContent).components.find(node =>
      entry === "screen-settings" || (entry === "part-button" ? node.type === "ContinueButton" : node.internal_field))!;
    const patches: number[] = [];
    const request = (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      const result = call(db, method, url, init?.body && JSON.parse(String(init.body))).then(response => {
        if (method === "PATCH") {
          expect(url).toBe(section);
          patches.push(response.status);
        }
        return Response.json(response.json, { status: response.status });
      });
      pending.add(result);
      return result.finally(() => pending.delete(result));
    };
    const open = async () => {
      const search = "?inspector=2";
      const spy = vi.spyOn(engine, "renderInspectorV2").mockImplementation(ctx => render(ctx, { entries: id === 124 ? [entry, "part-answers-table"] : [entry] }));
      const html = await page(db, "/admin/leadgen/sections/" + original.public_id + "/edit" + search).finally(() => spy.mockRestore());
      const document = miniDocument(html);
      const table = document.querySelector('[data-insp-entry="part-answers-table"]');
      if (table) Object.assign(table, { insertBefore(child: MiniNode, sibling: MiniNode | null) {
        if (!sibling) return table.appendChild(child);
        child.parentNode?.removeChild(child);
        table.childNodes.splice(table.childNodes.indexOf(sibling), 0, child);
        child.parentNode = table;
        return child;
      } });
      const chunk = await servedWidgetChunk(document, env(db));
      const script = document.querySelectorAll("script").at(-1)!.textContent;
      const start = script.indexOf("(function () {\n  var dataEl = document.getElementById('lg-section-data')");
      const end = script.indexOf("  // --- first paint", start);
      expect(start).toBeGreaterThanOrEqual(0);
      const select = runInNewContext(chunk + "\n" + script.slice(start, end) + `
        walkTree(state.content.components, 1, snapshotProviderValues);
        historyReset(); return selectComponent;
      }());`, {
        document, fetch: request, URL, URLSearchParams, setTimeout() {}, clearTimeout() {},
        window: { location: { search, href: "https://studio.test/" + search }, addEventListener() {} },
      });
      if (entry === "screen-settings") document.querySelector('[data-insp-screen="screen-settings"]')!.click();
      else select(part().question_id);
      const save = document.getElementById("lg-section-save")!;
      const writes = db.prepare("SELECT total_changes() AS writes");
      const before = writes.get();
      expect(save.disabled).toBe(true);
      save.click();
      await new Promise(resolve => setImmediate(resolve));
      expect(writes.get()).toEqual(before);
      return { panel: panelOf(document, entry), save, confirm: document.querySelector("[data-insp-save-all]")! };
    };
    const first = await open();
    expect(read()).toEqual(original);
    expect(patches).toEqual([]);
    const saveEdit = async ({ panel, save, confirm }: typeof first, change: (ui: Panel) => void) => {
      const count = patches.length;
      change(panel);
      save.click();
      await vi.waitFor(() => expect(patches.length > count || !confirm.hidden).toBeTruthy());
      if (patches.length === count) confirm.click();
      await vi.waitFor(() => expect(patches).toEqual(Array(count + 1).fill(200)));
    };
    await saveEdit(first, edit);
    expect(part()).toMatchObject(saved);
    if (dyn) expect(JSON.parse(read().dyn_json)).toMatchObject(dyn);
    const reopened = await open();
    check(reopened.panel);
    expect(patches).toEqual([200]);
  } finally {
    do {
      await Promise.allSettled(pending);
      await new Promise(resolve => setImmediate(resolve));
    } while (pending.size);
    db.close();
  }
}

type Panel = ReturnType<typeof panelOf>;
function panelOf(document: ReturnType<typeof miniDocument>, entry: string) {
  const field = (path: string) => {
    const control = document.querySelector(`[data-insp-control="${entry}/${path}"]`)!;
    expect(control, path).toBeTruthy();
    expect(control.hasAttribute("data-insp-pending"), path).toBe(false);
    expect(control.hidden, path).toBe(false);
    return control;
  };
  const option = (path: string, name: string) => field(path).querySelector(`[data-insp-option="${name}"]`)!;
  const input = (path: string) => {
    const [row, key] = path.split("#");
    const host = field(row!);
    if (!key) return host.querySelector("input")!;
    return host.querySelector('[data-inline-key="' + key + '"]')!;
  };
  const enter = (path: string, value: string) => {
    if (!input(path) && path.includes("#")) field(path.split("#")[0]!).querySelector("[data-exact-custom]")!.click();
    const box = input(path);
    box.value = value;
    box.fire("input");
    box.fire("change");
  };
  const colour = (path: string, value: string) => {
    const code = path === "style/border" ? field(path).querySelector('[type="color"]')! : field(path).querySelector("[data-insp-hex]")!;
    code.value = value;
    code.fire("change");
  };
  const levels = () => {
    document.querySelector(`[data-insp-entry="${entry}"] [data-insp-view="part-answers-table"]`)!.click();
    const table = document.querySelector('[data-insp-entry="part-answers-table"]')!;
    const rows = table.querySelectorAll("[data-inspector-choices] [data-choice-row]");
    expect(rows.length).toBe(3);
    for (let i = 0; i < rows.length; i++) {
      // Applying a row edit repaints the table. Click the current row, as a browser would.
      table.querySelectorAll("[data-inspector-choices] [data-choice-row]")[i]!.click();
      const detail = table.querySelector('[data-insp-control="part-answers-table/content/answer-details-open-a-row/picture-or-icon"]')!;
      detail.querySelector('[data-insp-option="Icon"]')!.click();
      const picker = detail.querySelector('select[aria-label="Choose icon"]')!;
      expect(picker.querySelectorAll("option").some(o => o.value === "signal-5-" + (2 * i + 1))).toBe(true);
      picker.value = "signal-5-" + (2 * i + 1);
      picker.fire("change");
    }
  };
  return { field, option, input, enter, colour, levels };
}

it("P4.27-colour P4.28 P4.29 saves five-bar icons with separate ink and no type change", async () => {
  await roundTrip(124, "part-choice", ui => {
    ui.option("style/look", "Picture on the right").click();
    ui.enter("style/answer-height#minHeight", "84");
    ui.colour("style/more-style/icon-colour", "#DC4B4B");
    ui.levels();
  }, {
    type: "ButtonAnswerGroup", design_overrides: { iconColor: "own_dc4b4b" },
    props: { dyn: { choice_look: { look: "picture_right", min_height: 84 }, answer_media: { items: {
      beginner: { kind: "icon", icon: "signal-5-1" }, intermediate: { kind: "icon", icon: "signal-5-3" },
      advanced: { kind: "icon", icon: "signal-5-5" },
    } } } },
  }, ui => {
    expect(ui.input("style/answer-height#minHeight").value).toBe("84");
    expect(ui.field("style/more-style/icon-colour").querySelector("select")!.value).toBe("own_dc4b4b");
  });
});

it("P2.27 saves independent sizes without replacing the reward images", async () => {
  await roundTrip(80, "part-picture-answers", ui => {
    ui.option("style/look", "Picture on the right").click();
    ui.enter("style/answer-height#minHeight", "72");
    ui.enter("style/pictures-and-icons-on-the-answers/size#width", "72");
    ui.enter("style/pictures-and-icons-on-the-answers/size#height", "56");
  }, { props: { dyn: { choice_look: { min_height: 72, picture_width: 72, picture_height: 56 } } } }, ui => {
    expect(ui.input("style/pictures-and-icons-on-the-answers/size#height").value).toBe("56");
    expect(ui.input("style/pictures-and-icons-on-the-answers/size#width").value).toBe("72");
  });
});

it("P4.24 saves a 44 px minimum on the Walk-fit multi-select", async () => {
  await roundTrip(97, "part-multi-select", ui => ui.enter("style/answer-height#minHeight", "44"),
    { props: { dyn: { choice_look: { min_height: 44 } } } }, ui => expect(ui.input("style/answer-height#minHeight").value).toBe("44"));
});

it("P1.47 saves the short ft label and switch styling without replacing the real pair", async () => {
  await roundTrip(71, "part-number", ui => {
    ui.enter("style/second-unit-switch-label", "ft");
    ui.option("style/switch-text-weight", "Bold").click();
    ui.enter("style/switch-text-size", "13");
    ui.colour("style/switch-background", "#F0F4F8");
  }, { props: { dyn: { units: { pair: "cm_ftin", start: "b", switch_label_b: "ft" },
    field_appearance: { switch_fill: "own_f0f4f8", switch_weight: 700, switch_size: 13 } } } },
  ui => expect(ui.input("style/second-unit-switch-label").value).toBe("ft"));
});

it("P4.39 keeps the cm key when editing display order and input mode", async () => {
  await roundTrip(127, "part-number", ui => {
    ui.option("style/switch-order", "Second unit on the left").click();
    ui.option("style/height-in-the-second-unit", "Inches only").click();
    ui.colour("style/selected-unit-background", "#DC4B4B");
  }, { props: { dyn: { units: { pair: "cm_ftin", start: "a", height_input: "inches", switch_order: "ba" },
    field_appearance: { switch_active: "own_dc4b4b" } } } },
  ui => expect(ui.option("style/switch-order", "Second unit on the left").getAttribute("aria-pressed")).toBe("true"));
});

it("P2.33 saves an exact box and native email label", async () => {
  await roundTrip(99, "part-email", ui => {
    ui.enter("style/box-height#height", "56");
    ui.enter("style/corners#corners", "14");
    ui.enter("style/border-width", "2");
    ui.enter("style/border#alpha", "10");
    ui.enter("style/label-size", "13");
    ui.option("style/label-weight", "Semi-bold").click();
    ui.colour("style/border", "#0F1F3D");
    ui.colour("style/box-fill", "#FFFFFF");
    const link = ui.input("style/link-the-label-to-the-email-box");
    link.checked = true;
    link.fire("change");
  }, { props: { dyn: { label_for_input: true, field_appearance: {
    box_fill: "own_ffffff", box_height: 56, box_radius: 14, border_width: 2, border_opacity: 10, border_colour: "own_0f1f3d",
    label_size: 13, label_weight: 600,
  } } } }, ui => expect(ui.input("style/link-the-label-to-the-email-box").checked).toBe(true));
});

it("P2.60 saves the individual account field styling", async () => {
  await roundTrip(100, "part-free-text", ui => {
    ui.enter("style/corners#corners", "12");
    ui.colour("style/box-fill", "#F3F4F6");
  }, { props: { dyn: { field_appearance: { box_fill: "own_f3f4f6", box_radius: 12 } } } },
  ui => expect(ui.input("style/corners#corners").value).toBe("12"));
});

it("P1.45 P4.15 stores the wait on the section and the disabled colour on the Button", async () => {
  await roundTrip(127, "part-button", ui => {
    ui.enter("action/wait-after-the-button-appears", "0.6");
    ui.colour("style/disabled-fill", "#F9B3B0");
  }, { props: { dyn: { button_look: { disabled_fill: "own_f9b3b0" } } } },
  ui => expect(ui.input("action/wait-after-the-button-appears").value).toBe("0.6"), { continue_delay_s: 0.6 });
});

it("P3.24 saves the font and three durations only on the P1 pop-up and reloads them", async () => {
  await roundTrip(103, "screen-settings", ui => {
    ui.option("look/sheet-font", "Lexend").click();
    ui.enter("look/backdrop-fade", "200");
    ui.enter("look/sheet-slides-up", "350");
    ui.enter("look/sheet-slides-down", "280");
  }, {}, ui => {
    expect(ui.input("look/sheet-slides-down").value).toBe("280");
    expect(ui.option("look/sheet-font", "Lexend").getAttribute("aria-pressed")).toBe("true");
  }, { popup_sheet: { font: "lexend", enter_ms: 350, exit_ms: 280, backdrop_ms: 200 } });
});

it("P3.24 round trips the optional sheet defaults from Theme > Pop-up frame", () => {
  const document = miniDocument(engine.renderInspectorV2({ live: true, sectionPublicId: null, quoteId: null }, { entries: ["theme-popups"] }));
  const client = runInNewContext(themeScreenClientScript("theme") + "\nwindow.__LG_INSPECTOR__", { document, window: {}, Event, FormData });
  const stored = (themes as unknown as Record<string, ThemeRecord>)["thm_new-theme-3"]!;
  const open = (record: ThemeRecord) => {
    client.populate("theme-popups", record, { owner: "theme" });
    expect(client.collect(record)).toEqual({ changed: false, record });
  };
  const control = (id: string) => document.querySelector('[data-insp-control="theme-popups/pop-up-frame/' + id + '"]')!;
  open(stored);
  const font = control("sheet-font").querySelector('[data-insp-option="Lexend"]')!;
  font.click();
  const times = { "backdrop-fade": "0", "sheet-slides-up": "350", "sheet-slides-down": "280" };
  for (const [id, time] of Object.entries(times)) {
    const input = control(id).querySelector("input")!;
    input.value = time;
    input.fire("input");
  }
  const saved = client.collect(stored).record;
  expect(saved.dyn.popups).toMatchObject({ font: "lexend", backdrop_ms: 0, enter_ms: 350, exit_ms: 280 });
  open(saved);
  expect(font.getAttribute("aria-pressed")).toBe("true");
  for (const [id, time] of Object.entries(times)) expect(control(id).querySelector("input")!.value).toBe(time);
});

it("P4.07 reopens Same as headings and can switch back to a fixed family", () => {
  const document = miniDocument(engine.renderInspectorV2({ live: true, sectionPublicId: null, quoteId: null }, { entries: ["theme-fonts"] }));
  const client = runInNewContext(themeScreenClientScript("theme") + "\nwindow.__LG_INSPECTOR__", { document, window: {}, Event, FormData });
  const stored = (themes as unknown as Record<string, ThemeRecord>)["thm_new-theme-3"]!;
  const open = (value: ThemeRecord) => {
    client.populate("theme-fonts", value, { owner: "theme" });
    expect(client.collect(value)).toEqual({ changed: false, record: value });
  };
  const body = document.querySelector('[data-insp-control="theme-fonts/fonts/body-font"] select')!;
  const heading = document.querySelector('[data-insp-control="theme-fonts/fonts/all-heading-fonts"] select')!;
  open(stored);
  body.value = "same_as_headings";
  body.fire("change");
  const linked = client.collect(stored).record;
  expect(linked.typography).toMatchObject({ body_follows_heading: true, body_font: stored.typography.body_font });
  open(linked);
  expect(body.value).toBe("same_as_headings");
  heading.value = "Roboto";
  heading.fire("change");
  expect(body.style.fontFamily).toContain("Roboto");
  const changed = client.collect(linked).record;
  open(changed);
  body.value = "Lexend";
  body.fire("change");
  const explicit = client.collect(changed).record;
  expect(explicit.typography.body_follows_heading).toBeUndefined();
  expect(explicit.typography.body_font).toBe("Lexend");
  open(explicit);
});

it("registers only optional paths with real catalogue controls for V1", () => {
  const ids = new Set(engine.allControlsOf(["part-number", "part-choice", "part-multi-select", "part-picture-answers", "part-button",
    "part-email", "part-free-text", "screen-settings", "section-settings", "theme-fonts"]));
  expect(new Set(KEYS_FB3_INPUTS.map(key => key.id)).size).toBe(KEYS_FB3_INPUTS.length);
  for (const key of KEYS_FB3_INPUTS) {
    expect(key.drawnStart).toBeUndefined();
    for (const control of key.backs) expect(ids.has(control), control).toBe(true);
  }
});
