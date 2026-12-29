import type { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { afterAll, expect, it, vi } from "vitest";
import { snapshotToSql } from "../scripts/dyn-guard/seed-sql";
import * as engine from "../src/admin/leadgen/inspector/engine";
import type { LeadgenSectionContent } from "../src/public/leadgen/components/content-schema";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import admin from "../src/admin/router";
import { createDb, env, page, type SqliteDb } from "./helpers/x06-a2-sqlite";
import { servedWidgetChunk } from "./helpers/studio-widget-chunk";

// Slow on purpose: these cases need more than the 5 s a run without CI gives (S0, REQUESTS line 2602).
vi.setConfig({ testTimeout: 60_000 });

vi.hoisted(() => vi.stubGlobal("__LG_DYN_LANES_OFF__", false));
afterAll(() => vi.unstubAllGlobals());

const sql = snapshotToSql(fileURLToPath(new URL("./fixtures/prod-config-fixture/", import.meta.url)));
const render = engine.renderInspectorV2;
const media = "style/pictures-and-icons-on-the-answers/";

// Run the served inspector and widget chunk against the actual section route, with only
// the panel under test mounted. Mini DOM proves persistence independently of layout.
// CR-S2-20: the Studio's part save sends its "saved from the view" signal as a request header (X-Lg-Look-Read-Back),
// so the fake fetch passes the request's headers on (the shared call() helper sends none).
async function callWithHeaders(db: SqliteDb, method: string, url: string, init?: RequestInit) {
  const headers = new Headers(init?.headers);
  headers.set("content-type", "application/json");
  const res = await admin.request(url, { method, headers, body: init?.body ?? undefined }, env(db));
  return { status: res.status, json: (await res.json()) as Record<string, unknown> };
}

async function roundTrip(id: number, entry: string, edit: (panel: Panel) => void, saved: object,
  check: (panel: Panel) => void, reset?: (panel: Panel) => void) {
  const db = createDb() as SqliteDb & Pick<DatabaseSync, "exec">;
  const pending = new Set<Promise<unknown>>();
  try {
    db.exec(sql);
    const read = () => db.prepare("SELECT public_id,content_json FROM leadgen_sections WHERE id=?").get(id) as {
      public_id: string; content_json: string;
    };
    const original = read();
    const section = "/api/admin/leadgen/sections/" + original.public_id;
    const part = () => (JSON.parse(read().content_json) as LeadgenSectionContent).components.find(node =>
      entry === "part-date" ? node.type === "DateQuestion" : node.internal_field)!;
    const patches: number[] = [];
    const request = (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      const result = callWithHeaders(db, method, url, init).then(response => {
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
      select(part().question_id);
      const save = document.getElementById("lg-section-save")!;
      const writes = db.prepare("SELECT total_changes() AS writes");
      const before = writes.get();
      expect(save.disabled).toBe(true);
      save.click();
      await new Promise(resolve => setImmediate(resolve));
      expect(writes.get()).toEqual(before);
      return { panel: panelOf(document, entry), save, confirm: () => document.querySelector("dialog.studio-confirm[open] [data-insp-save-all]") };
    };
    const first = await open();
    const initialPart = part();
    expect(read()).toEqual(original);
    expect(patches).toEqual([]);
    const saveEdit = async ({ panel, save, confirm }: typeof first, change: (ui: Panel) => void) => {
      const count = patches.length;
      change(panel);
      save.click();
      await vi.waitFor(() => expect(patches.length > count || confirm()?.hidden === false).toBeTruthy());
      if (patches.length === count) confirm()!.click();
      await vi.waitFor(() => expect(patches).toEqual(Array(count + 1).fill(200)));
    };
    await saveEdit(first, edit);
    expect(part()).toMatchObject(saved);
    const reopened = await open();
    check(reopened.panel);
    expect(patches).toEqual([200]);
    if (reset) {
      await saveEdit(reopened, reset);
      expect(part()).toEqual(initialPart);
    }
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
  const input = (path: string) => field(path).querySelector("input")!;
  const number = (path: string, value: string) => {
    const box = input(path);
    box.value = value;
    box.fire("input");
    box.fire("change");
  };
  const right = () => field(media + "place").querySelector('[data-l2="media-place"][value="right"]')!;
  const colour = (path: string, value: string) => {
    const select = field(path).querySelector("select")!;
    select.value = value;
    select.fire("change");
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
      expect(picker.querySelectorAll("option").some(o => o.value === "signal-" + (i + 1))).toBe(true);
      picker.value = "signal-" + (i + 1);
      picker.fire("change");
    }
  };
  return { field, option, input, number, right, colour, levels };
}

it("A7 A8 Walk Icon cards save explicit edge, height and Filled and reload without writes", async () => {
  await roundTrip(83, "part-choice", ui => {
    ui.option("style/answer-height", "Large").click();
    ui.option("style/border", "None").click();
    ui.option("style/card-shadow", "Soft").click();
    ui.option("style/picked-answer-looks", "Filled").click();
    ui.colour("style/picked-answer-colour", "accent");
  }, { design_overrides: { size: { height: "large" } }, look: { answer_card: { "box.border.style": "none", "box.shadow.x": 0, "box.shadow.y": 2,
    "box.shadow.blur": 10, "box.shadow.spread": 0, "box.shadow.colour": "#1C2F4D1F", "state.picked.fill": "accent",
    "state.picked.marker": "fill" } } }, ui => {
    expect(ui.option("style/border", "None").getAttribute("aria-pressed")).toBe("true");
    expect(ui.option("style/picked-answer-looks", "Filled").getAttribute("aria-pressed")).toBe("true");
  });
});

it("A6 Walk 04 can change the right picture from its Large default to Medium without a second Place edit", async () => {
  await roundTrip(85, "part-picture-answers", ui => {
    ui.option("style/look", "Picture on the right").click();
    expect(ui.option(media + "size", "Large").getAttribute("aria-pressed")).toBe("true");
    ui.option(media + "size", "Medium").click();
  }, { props: { dyn: { choice_look: { look: "picture_right" }, answer_media: { place: "right", size: "m" } } } },
  ui => expect(ui.option(media + "size", "Medium").getAttribute("aria-pressed")).toBe("true"));
});

it("A6 A8 Walk 04 saves a rising photo with Outline and reopens both selections", async () => {
  await roundTrip(85, "part-picture-answers", ui => {
    ui.option("style/look", "Round photo rising above").click();
    ui.option("style/picked-answer-looks", "Outline").click();
  }, { look: { answer_card: { "state.picked.marker": "outline" } }, props: { dyn: { answer_style: { look: "round_pop" } } } }, ui => {
    expect(ui.option("style/look", "Round photo rising above").getAttribute("aria-pressed")).toBe("true");
    expect(ui.option("style/picked-answer-looks", "Outline").getAttribute("aria-pressed")).toBe("true");
  });
});

it("A6 WF body type saves right-side pictures with edge bleed and reloads the radios", async () => {
  await roundTrip(130, "part-picture-answers", ui => {
    ui.option("style/look", "Picture on the right").click();
    ui.right().checked = true;
    ui.right().fire("change");
    ui.option(media + "size", "Extra large").click();
    const edge = ui.input(media + "picture-reaches-the-card-edge");
    edge.checked = true;
    edge.fire("change");
  }, { props: { dyn: { choice_look: { look: "picture_right" }, answer_media: { place: "right", size: "xl", bleed: true } } } },
  ui => expect(ui.right().checked).toBe(true));
});

it("A13 Walk height saves Underline instead of Big number and reopens the unit controls", async () => {
  await roundTrip(71, "part-number", ui => {
    ui.option("style/look", "Underline").click();
    ui.number("style/underline-weight", "3");
    ui.colour("style/underline-colour", "brand_primary");
    ui.colour("style/unit-label-colour", "text_muted");
    ui.option("style/more-style/alignment", "Centre").click();
    ui.option("style/unit-label-position", "Beside").click();
    ui.number("style/unit-label-size", "20");
    ui.option("style/width", "Small").click();
  }, { design_overrides: { size: { width: "s" } }, layout: { align: "center" }, props: { dyn: { field_appearance: { look: "underline", underline_weight: 3,
    underline_colour: "brand_primary", unit_position: "beside", unit_size: 20, unit_colour: "text_muted" } } } },
  ui => {
    expect(ui.input("style/unit-label-size").value).toBe("20");
    expect(ui.option("style/width", "Small").getAttribute("aria-pressed")).toBe("true");
  });
});

it("WF 35 opts into the live value and can remove it without changing the saved height question", async () => {
  const field = "style/show-live-value-above-the-number-field";
  const toggle = (ui: Panel) => {
    const box = ui.input(field);
    box.checked = !box.checked;
    box.fire("change");
  };
  await roundTrip(127, "part-number", ui => {
    expect(ui.input(field).checked).toBe(false);
    toggle(ui);
  }, { props: { dyn: { live_value: true, units: { pair: "cm_ftin", start: "a" } } } },
  ui => expect(ui.input(field).checked).toBe(true), toggle);
});

it("saves and clears live number typography and spacing without changing the unit conversion", async () => {
  const rows = [["live-value-size", "41"], ["space-above-live-value", "0"], ["space-below-live-value", "12"]] as const;
  await roundTrip(127, "part-number", ui => {
    for (const [key, value] of rows) ui.number("style/" + key, value);
    ui.colour("style/live-value-colour", "accent");
  }, { props: { dyn: { field_appearance: { live_value_colour: "accent", live_value_size: 41,
    live_value_above: 0, live_value_below: 12 } } } }, ui => {
    for (const [key, value] of rows) expect(ui.input("style/" + key).value).toBe(value);
  }, ui => {
    for (const [key] of rows) ui.number("style/" + key, "");
    const field = ui.field("style/live-value-colour");
    expect(field.querySelectorAll("option").some(o => o.value === "Theme: Muted text")).toBe(true);
    ui.colour("style/live-value-colour", "Theme: Muted text");
  });
});

it("A14 Walk year saves and reloads large bold box text", async () => {
  await roundTrip(78, "part-dropdown", ui => {
    ui.option("style/look", "Box with arrow").click();
    ui.number("style/box-text-size", "28");
    ui.colour("style/box-fill", "surface_wash");
    ui.option("style/box-text-weight", "Bold").click();
    ui.option("style/box-height", "Large").click();
    ui.option("style/width", "Medium").click();
    ui.option("style/corners", "Rounded").click();
  }, { design_overrides: { size: { width: "m", height: "large" }, corners: "rounded" },
    props: { dyn: { field_appearance: { box_fill: "surface_wash", text_size: 28, text_weight: 700 } } } },
  ui => {
    expect(ui.option("style/look", "Box with arrow").getAttribute("aria-pressed")).toBe("true");
    expect(ui.input("style/box-text-size").value).toBe("28");
    expect(ui.option("style/width", "Medium").getAttribute("aria-pressed")).toBe("true");
    expect(ui.option("style/corners", "Rounded").getAttribute("aria-pressed")).toBe("true");
  });
});

it("A15 Walk date saves only a week offset and shows it again on reload", async () => {
  const path = "content/default-date-from-today";
  await roundTrip(79, "part-date", ui => ui.number(path, "12"), { props: { dyn: { date_look: { default_weeks: 12 } } } },
    ui => expect(ui.input(path).value).toBe("12"), ui => ui.number(path, ""));
});

it("A7 reverting the last card edge setting removes its group and preserves other options", async () => {
  const border = "style/border";
  await roundTrip(83, "part-choice", ui => ui.option(border, "None").click(),
    { look: { answer_card: { "box.border.style": "none" } } },
    ui => expect(ui.option(border, "None").getAttribute("aria-pressed")).toBe("true"),
    ui => ui.option(border, "Theme").click());
});

it("A6 A7 Walk 01 retains the emoji when switching to circles and saving circle size and side", async () => {
  await roundTrip(84, "part-choice", ui => {
    ui.option("style/look", "List with circles").click();
    ui.number("style/circle-size", "26");
    ui.option("style/circle-side", "Right").click();
  }, { type: "IconCardAnswerGrid", look: { answer_card: { "place.variant": "list" } }, props: { dyn: { answer_media: { place: "left", size: "m" },
    choice_look: { circle_side: "right", circle_size: 26 } } },
    choices: expect.arrayContaining([expect.objectContaining({ value: "community", icon: "🤝" })]) },
  ui => expect(ui.input("style/circle-size").value).toBe("26"));
});

it("A6 WF level offers Place and small lines after switching to Icon cards", async () => {
  const path = "style/show-each-answer-s-small-line-under-its-label";
  await roundTrip(124, "part-choice", ui => {
    ui.option("style/look", "Icon cards").click();
    expect(ui.input(path).checked).toBe(true);
    ui.right().checked = true;
    ui.right().fire("change");
    ui.option(media + "size", "Large").click();
    ui.levels();
  }, { type: "IconCardAnswerGrid", choices: [{ icon: "signal-1" }, { icon: "signal-2" }, { icon: "signal-3" }], props: { dyn: { answer_media: { place: "right", size: "l" } } } },
  ui => {
    expect(ui.input(path).checked).toBe(true);
    expect(ui.right().checked).toBe(true);
  });
});


it("A6 Walk 17 keeps an authored small line when changing Buttons to Icon cards", async () => {
  await roundTrip(79, "part-choice", ui => ui.option("style/look", "Icon cards").click(),
    { type: "IconCardAnswerGrid", props: { dyn: { choice_look: { label: "hidden" } } } },
    ui => expect(ui.input("style/show-each-answer-s-small-line-under-its-label").checked).toBe(true));
});

it("A7 Walk 01 sets and clears a 16px corner radius without changing other choice settings", async () => {
  const path = "style/corner-radius";
  await roundTrip(84, "part-choice", ui => ui.number(path, "16"),
    { look: { answer_card: { "box.corners.all": 16 } } },
    ui => expect(ui.input(path).value).toBe("16"), ui => ui.number(path, ""));
});
