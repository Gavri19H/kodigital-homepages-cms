import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { renderTemplatesTabPanel } from "../src/admin/leadgen/quotes-tabs/templates";
import { mintPublicId } from "../src/leadgen/ids";
import { buildPublicConfig } from "../src/public/leadgen/config-dto";
import { renderQuoteFrame } from "../src/public/leadgen/designs/frame";
import { effectiveFrame, validateFrameConfig } from "../src/public/leadgen/designs/frames";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { resolveTokens } from "../src/public/leadgen/designs/theme";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { progressArea, type ProgressSettings } from "../src/public/leadgen/dynamic/l6/progress-area";
import { packsFor } from "../src/public/leadgen/dynamic/registry";
import * as invalidation from "../src/public/leadgen/invalidate";
import { resolveActivatedFunnelByVariant } from "../src/public/leadgen/resolver";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const endpoint = "/api/admin/leadgen/dyn/l6/progress";
const quoteId = mintPublicId("quote");
const otherQuoteId = mintPublicId("quote");
const variantId = mintPublicId("funnel_variant");
const welcome = mintPublicId("section");
const about = mintPublicId("section");
const plan = mintPublicId("section");
const popup = mintPublicId("section");
const foreign = mintPublicId("section");
const screenIds = [welcome, about, plan];
const screenNames = ["Welcome", "About <you>", "Your plan"];
const sections = { segments: [{ label: "About you", screens: [about] }], hide_on: [welcome], hide_unmapped: true };
const defaultSections = {
  segments: [{ label: "Progress", screens: screenIds }], hide_on: [], hide_unmapped: false, count_current: false,
};

function seed(db: SqliteDb) {
  const quote = db.prepare(`INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json, status)
    VALUES (?, ?, 'Walk', 'quote_funnel', '[]', 'active')`);
  quote.run(17, quoteId);
  quote.run(18, otherQuoteId);
  db.prepare(`INSERT INTO leadgen_funnels (id, public_id, quote_id, funnel_name, status)
    VALUES (8, ?, 17, 'Walk', 'active')`).run(mintPublicId("funnel"));
  db.prepare("INSERT INTO leadgen_funnel_variants (id, public_id, funnel_id) VALUES (9, ?, 8)").run(variantId);

  const section = db.prepare(`INSERT INTO leadgen_sections
    (id, public_id, section_name, activity, vertical, headline_text, content_json, display_mode)
    VALUES (?, ?, ?, 'quote_funnel', 'life', 'Heading', '{"components":[]}', ?)`);
  section.run(1, welcome, screenNames[0], null);
  section.run(2, about, screenNames[1], "screen");
  section.run(3, plan, screenNames[2], null);
  section.run(4, popup, "Help pop-up", "popup");
  section.run(5, foreign, "Other quote only", null);
  const page = db.prepare("INSERT INTO leadgen_funnel_pages (id, public_id, variant_id, position) VALUES (?, ?, 9, ?)");
  const slot = db.prepare("INSERT INTO leadgen_funnel_page_slots (id, page_id, position) VALUES (?, ?, 0)");
  page.run(10, mintPublicId("funnel_page"), 4);
  page.run(11, mintPublicId("funnel_page"), 9);
  slot.run(20, 10);
  slot.run(21, 11);
  const place = db.prepare(`INSERT INTO leadgen_funnel_variant_sections
    (quote_id, variant_id, section_id, position, page_id, slot_id) VALUES (?, ?, ?, ?, ?, ?)`);
  place.run(17, null, 1, 0, null, null);
  place.run(17, null, 4, 1, null, null);
  // The operator moved the About page ahead of Plan. The placement IDs/positions still reflect insertion order.
  place.run(null, 9, 3, 0, 11, 21);
  place.run(null, 9, 2, 1, 10, 20);
  place.run(null, 9, 4, 2, null, null);
  place.run(null, 9, 1, 3, null, null);
  place.run(18, null, 5, 0, null, null);
}

let sqlite: SqliteDb;
let bindings: ReturnType<typeof env>;
beforeEach(() => {
  sqlite = createDb("0084");
  seed(sqlite);
  bindings = env(sqlite);
});
afterEach(() => {
  vi.restoreAllMocks();
  sqlite.close();
});

function url(quote: string | number = quoteId) {
  return endpoint + "?quote=" + encodeURIComponent(quote);
}

function put(body: unknown, quote: string | number = quoteId, ifMatch?: string) {
  return admin.request(url(quote), {
    method: "PUT", headers: { "Content-Type": "application/json", ...(ifMatch && { "If-Match": ifMatch }) }, body: JSON.stringify(body),
  }, bindings);
}

async function read(quote: string | number = quoteId) {
  const response = await admin.request(url(quote), {}, bindings);
  expect(response.status).toBe(200);
  return await response.json() as {
    screens: { section_public_id: string; name: string; position: number }[];
    settings: ProgressSettings | null;
  };
}

describe("quote progress settings", () => {
  it("resolves numeric and public IDs, listing unique screens in shared then variant page order without pop-ups", async () => {
    const expected = screenIds.map((id, index) => ({ section_public_id: id, name: screenNames[index], position: [0, 4, 9][index] }));
    expect(await read()).toEqual({ screens: expected, settings: null });
    expect(await read(17)).toEqual({ screens: expected, settings: null });
    expect((await read(otherQuoteId)).screens.map(row => row.section_public_id)).toEqual([foreign]);
  });

  it("returns a plain explanation for a missing or unknown quote", async () => {
    for (const id of ["", "no-such-quote", mintPublicId("quote"), 99]) {
      for (const response of [await admin.request(url(id), {}, bindings), await put({ counter: { hide_on: [] } }, id)]) {
        expect(response.status).toBe(404);
        // contract C28, L10-02f
        expect(await response.json()).toMatchObject({ error: "Funnel not found" });
      }
    }
  });

  it.each([
    ["no JSON", '{"counter":'], ["another shape", '["counter"]'],
    ["one bad value", JSON.stringify({ counter: { hide_on: [], total: -1 }, sections })],
  ])("a stored record that can't be read (%s) is named and never replaced", async (_name, json) => {
    sqlite.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (17, 'progress', ?)").run(json);
    const answers = [await admin.request(url(), {}, bindings)];
    for (const tag of [undefined, "*"]) answers.push(await put({ counter: { hide_on: [welcome] } }, quoteId, tag));
    for (const answer of answers) {
      expect(answer.status).toBe(409);
      expect(await answer.json()).toEqual({ error: "The stored progress settings of this funnel can't be read. They stay as they are, and nothing can be saved over them here." });
    }
    expect(sqlite.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id = 17 AND area = 'progress'").get()).toEqual({ json });
  });

  it("keeps screens from another quote and pop-ups out of both hidden lists and segment assignments", async () => {
    for (const id of [foreign, popup]) {
      for (const body of [
        { sections: { ...sections, segments: [{ label: "About", screens: [id] }] } },
        { sections: { ...sections, hide_on: [id] } }, { counter: { hide_on: [id] } },
      ]) {
        const response = await put(body);
        expect(response.status).toBe(400);
        expect(await response.json()).toMatchObject({ error: expect.any(String), issues: [expect.objectContaining({ message: expect.stringMatching(/screen/i) })] });
      }
    }
    expect((await read()).settings).toBeNull();
  });

  it("rejects the same screen in two segments and keeps the previous save", async () => {
    const original = { counter: { hide_on: [plan] } };
    expect((await put(original)).status).toBe(200);
    const response = await put({ sections: {
      ...sections, segments: [{ label: "First", screens: [about] }, { label: "Second", screens: [about] }],
    } });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: expect.any(String), issues: [expect.objectContaining({ message: expect.stringMatching(/screen/i) })] });
    expect((await read()).settings).toEqual(original);
  });

  it("accepts 1–8 segments and 1–40 character labels, and reports invalid settings", () => {
    function withLabels(...labels: string[]) {
      return { sections: { ...sections, segments: labels.map(label => ({ label, screens: [] })) } };
    }
    expect(progressArea.validate(withLabels("A"))).toEqual([]);
    expect(progressArea.validate(withLabels(...Array(8).fill("A".repeat(40))))).toEqual([]);
    for (const value of [
      withLabels(), withLabels(...Array(9).fill("A")), withLabels(" "), withLabels("A".repeat(41)),
      { sections: { ...sections, count_current: "yes" } }, { counter: { hide_on: "a screen" } },
    ]) {
      expect(progressArea.validate(value).length).toBeGreaterThan(0);
    }
  });

  it("upserts one row per quote, replaces omitted settings, and accepts the existing seed without count_current", async () => {
    const other = { counter: { hide_on: [foreign] } };
    expect((await put(other, otherQuoteId)).status).toBe(200);
    const saved = await put({ sections, counter: { hide_on: [] } });
    expect(saved.status).toBe(200);
    const first = await saved.json() as ProgressSettings;
    expect(first).toMatchObject({ sections, counter: { hide_on: [] } });
    expect(first.sections?.count_current ?? false).toBe(false);
    expect((await read(17)).settings).toEqual(first);
    const replacement = { counter: { hide_on: [welcome] } };
    const again = await put(replacement, 17);
    expect(again.status).toBe(200);
    expect(await again.json()).toEqual(replacement);
    expect((await read()).settings).toEqual(replacement);
    expect(sqlite.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id = ? AND area = 'progress'").all(17))
      .toEqual([{ json: JSON.stringify(replacement) }]);
    expect((await read(otherQuoteId)).settings).toEqual(other);
  });

  it("accepts only one of two concurrent writes using the same saved settings revision", async () => {
    expect((await put({ counter: { hide_on: [] } })).status).toBe(200);
    const tag = (await admin.request(url(), {}, bindings)).headers.get("ETag");
    expect(tag).toBeTruthy();
    const candidates = [
      { sections: { ...sections, count_current: false }, counter: { hide_on: [welcome] } },
      { sections: { ...sections, count_current: true }, counter: { hide_on: [plan] } },
    ];
    const responses = await Promise.all(candidates.map(candidate => put(candidate, quoteId, tag!)));
    expect(responses.map(res => res.status).sort()).toEqual([200, 412]);
    const winner = candidates[responses.findIndex(res => res.status === 200)];
    expect((await read()).settings).toEqual(winner);
    expect((await put({ sections }, quoteId, tag!)).status).toBe(412);
    expect((await read()).settings).toEqual(winner);
  });

  it.each([["conditional", 412], ["ordinary", 400]] as const)(
    "rejects %s PUT requests when a picked screen becomes a pop-up immediately before the write", async (mode, status) => {
      const original = { counter: { hide_on: [welcome] } };
      expect((await put(original)).status).toBe(200);
      const etag = (await admin.request(url(), {}, bindings)).headers.get("ETag")!;
      const prepare = sqlite.prepare.bind(sqlite);
      let changed = false;
      vi.spyOn(sqlite, "prepare").mockImplementation(sql => {
        if (!changed && /INSERT\s+INTO\s+leadgen_dyn_quote_settings\b/i.test(sql)) {
          changed = true;
          prepare("UPDATE leadgen_sections SET display_mode = ? WHERE public_id = ?").run("popup", about);
        }
        return prepare(sql);
      });
      const response = await put({ sections }, quoteId, mode === "conditional" ? etag : undefined);
      expect(changed).toBe(true);
      expect(response.status).toBe(status);
      const current = await read();
      expect(current.screens.map(screen => screen.section_public_id)).not.toContain(about);
      expect(current.settings).toEqual(original);
    },
  );

  it("resolves successful writes to the enabled site of this quote and publishes its normalized settings to the config", async () => {
    const activation = sqlite.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled) VALUES (?, ?, ?)");
    activation.run("test-walk", 17, 1);
    activation.run("disabled", 17, 0);
    activation.run("other", 18, 1);
    const purge = vi.spyOn(invalidation, "invalidateOnQuoteActivation").mockImplementation(async (_env, siteId) => ({
      site_id: siteId, cache_keys_deleted: 0,
    }));
    expect((await put({ counter: { hide_on: [foreign] } })).status).toBe(400);
    expect(purge).not.toHaveBeenCalled();
    const saved = { sections: { ...sections, count_current: true }, counter: { hide_on: [about] } };
    expect((await put(saved)).status).toBe(200);
    expect(purge.mock.calls.map(([, siteId, publicId]) => [siteId, publicId])).toEqual([["test-walk", quoteId]]);
    const resolved = await resolveActivatedFunnelByVariant(bindings, "test-walk", variantId);
    if (!resolved) throw new Error("The active test quote did not resolve");
    const config = buildPublicConfig(resolved, getFunnelDesign());
    expect(config.dyn).toMatchObject({ quote: { progress: saved } });
    expect(packsFor(config).first).toContain("l6-progress");
  });
});

it.each([
  // R1-prog ruling: the tile uses the catalogue's Theme > Progress word.
  ["dyn_sections", "Named steps"], ["dyn_counter", "Counter + bar"],
] as const)("offers %s on the Templates tab and renders its frame placeholder once", (style, label) => {
  ensureDynamicRegistered();
  const raw = { progress: { style } };
  expect(validateFrameConfig(raw)).toEqual({ config: raw, problems: [] });
  const frame = renderQuoteFrame({
    frame: effectiveFrame("centered", raw).frame, effectiveTokens: resolveTokens(getFunnelDesign()),
    sectionsHtml: "", bannersMountHtml: "", sectionCount: screenIds.length,
    root: { funnelId: "f", funnelVariantId: "v", quoteId, contentVersion: 1 },
  });
  expect(miniDocument(frame).querySelectorAll(`[data-frame-region="progress"] .lg-progress[data-lg-dyn-progress="${style}"]`))
    .toHaveLength(1);
  const templates = miniDocument(renderTemplatesTabPanel(true, []));
  const radio = templates.querySelector(`#lg-tpl-progress-types input[value="${style}"]`)!;
  expect(radio.getAttribute("data-frame-key")).toBe("progress.style");
  expect(radio.parentNode!.textContent).toContain(label);
});

// Drive the rendered Templates radios and their appended scripts. The test DOM delegates
// hidden-attribute delivery here; progress GET/PUT requests go to the same admin router as the editor.
function mountEditor(request = (path: string, init?: RequestInit) => admin.request(path, init, bindings)) {
  // contract C12, L8b-02 — the page header supplies the Save button for both progress styles.
  const document = miniDocument('<html><body><button type="button" id="lg-variant-save">Save</button>'
    + renderTemplatesTabPanel(true, []) + "</body></html>");
  const create = document.createElement;
  document.createElement = tag => {
    const element = create(tag);
    if (tag === "dialog") Object.assign(element, {
      showModal: () => element.setAttribute("open", ""), close: () => element.removeAttribute("open"),
    });
    return element;
  };
  const watches = new Map<MiniNode, () => void>();
  class MutationObserver {
    constructor(private notify: () => void) {}
    observe(target: MiniNode, options: { attributes: boolean; attributeFilter: string[] }) {
      if (options.attributes && options.attributeFilter.includes("hidden")) watches.set(target, this.notify);
    }
  }
  const fetchProgress = vi.fn(request);
  const fetch = (path: string, init?: RequestInit) => {
    if (path.startsWith(endpoint)) return fetchProgress(path, init);
    if (path.startsWith("/api/admin/leadgen/dyn/variables")) return admin.request(path, init, bindings);
    return Promise.resolve(Response.json({ items: [] }));
  };
  const location = { pathname: "/admin/leadgen/quotes/" + quoteId + "/edit", hash: "" };
  const beforeUnload: Array<(event: { preventDefault(): void; returnValue?: string }) => void> = [];
  const window = { fetch, MutationObserver, location, setTimeout: vi.fn(), clearTimeout: vi.fn(),
    addEventListener(type: string, handler: typeof beforeUnload[number]) {
      if (type === "beforeunload") beforeUnload.push(handler);
    },
  };
  runInNewContext(document.querySelector("script")!.textContent, { document, window, fetch, location, MutationObserver, Headers, Event });
  function choose(style: "dyn_sections" | "dyn_counter") {
    const old = new Map(Array.from(watches.keys(), block => [block, block.hidden]));
    const radios = document.querySelectorAll("#lg-tpl-progress-types input");
    for (const radio of radios) radio.checked = radio.value === style;
    radios.find(radio => radio.checked)!.fire("change");
    for (const [block, notify] of watches) {
      if (old.get(block) !== block.hidden) notify();
    }
    const active = document.querySelector(`[data-dyn-progress-controls="${style}"]`)!;
    expect(active.hidden).toBe(false);
    return active;
  }
  function warnsAboutProgress() {
    const event = { preventDefault: vi.fn(), returnValue: undefined };
    beforeUnload.forEach(handler => handler(event));
    return event.preventDefault.mock.calls.length > 0 || event.returnValue !== undefined;
  }
  return { choose, fetchProgress, document, warnsAboutProgress, save: document.getElementById("lg-variant-save")! };
}

function screenChoice(list: MiniNode, id: string, checked: boolean) {
  const input = list.querySelectorAll("input").find(el => el.value === id)!;
  expect(input.disabled).toBe(false);
  input.checked = checked;
  input.fire("change");
}

function setLabel(segment: MiniNode, label: string) {
  const input = segment.querySelector("[data-l6-label]")!;
  input.value = label;
  input.fire("input");
  input.fire("change");
}

// contract C12, L8b-02 — the fieldset becomes editable when its screen list has loaded.
async function ready(block: MiniNode) {
  await vi.waitFor(() => expect(block.querySelector("[data-l6-fields]")!.disabled).toBe(false));
}

// contract C12, L8b-02 — page Save leaves the defaults for either untouched style unstored.
it.each(["dyn_sections", "dyn_counter"] as const)("leaves untouched %s defaults unstored on page Save", async style => {
  const editor = mountEditor();
  const block = editor.choose(style);
  await ready(block);
  const methods = () => editor.fetchProgress.mock.calls.map(([, init]) => init?.method ?? "GET");
  expect(methods()).toEqual(["GET"]);
  expect((await read()).settings).toBeNull();
  expect(block.querySelector("[data-l6-status]")!.textContent).toMatch(/defaults/i);
  expect(editor.warnsAboutProgress()).toBe(false);
  editor.save.click();
  await new Promise<void>(resolve => setImmediate(resolve));
  expect(methods()).toEqual(["GET"]);
  expect((await read()).settings).toBeNull();
});

// contract C12, L8b-02 — save the picked variable and its format from the page header.
it("picks a segment label variable, saves its chosen date format and restores both on reopen", async () => {
  const editor = mountEditor();
  const block = editor.choose("dyn_sections");
  await ready(block);
  const row = block.querySelector("[data-l6-segment]")!;
  const field = row.querySelector("[data-l6-label]")!;
  const button = row.querySelector("[data-dyn-var-target]")!;
  expect(button.getAttribute("data-dyn-var-target")).toBe(field.id);
  setLabel(row, "Starts ");
  Object.assign(field, {
    selectionStart: null, selectionEnd: null,
    insertAdjacentElement(position: string, sibling: MiniNode) {
      expect(position).toBe("afterend");
      const parent = field.parentNode!;
      sibling.parentNode = parent;
      parent.childNodes.splice(parent.childNodes.indexOf(field) + 1, 0, sibling);
    },
    dispatchEvent: (event: Event) => field.fire(event.type),
  });
  button.click();
  const dialog = editor.document.querySelector("#lg-dyn-var-picker")!;
  expect(dialog.hasAttribute("open")).toBe(true);
  // The picker loads its variable catalogue through a lazy admin route.
  await vi.dynamicImportSettled();
  const today = await vi.waitFor(() => {
    const option = dialog.querySelectorAll("[data-dyn-var-list] button").find(el => /^Today\b/.test(el.textContent));
    expect(option).toBeDefined();
    return option!;
  });
  today.click();
  // contract C12, L8b-40 — target the inserted span's format in both editor sessions.
  const formatSelector = 'select[data-l6-format="s1"]';
  const format = await vi.waitFor(() => {
    const select = row.querySelector(formatSelector)!;
    expect(select.value).toBe("date_md_short");
    return select;
  });
  format.value = "date_md_long";
  format.fire("change");
  expect((await read()).settings).toBeNull();
  editor.save.click();
  const segment = {
    label: "Starts {{v:s1}}", screens: screenIds, spans: { s1: { var: "ready:today", format: "date_md_long" } },
  };
  await vi.waitFor(async () => expect((await read()).settings?.sections?.segments).toEqual([segment]));
  const reopened = mountEditor().choose("dyn_sections");
  await ready(reopened);
  expect(reopened.querySelector("[data-l6-label]")!.value).toBe(segment.label);
  await vi.waitFor(() => expect(reopened.querySelector(`[data-l6-segment] ${formatSelector}`)!.value).toBe("date_md_long"));
});

// contract C12, L8b-02 — both styles and the reopened editor use the same page action and report their own outcome.
it("defaults only the chosen style, saves three labelled segments from named screen lists, and reopens the saved picks", async () => {
  const editor = mountEditor();
  const parentEdits: Array<string | null> = [];
  for (const event of ["input", "change"]) {
    editor.document.addEventListener(event, ev => parentEdits.push(ev.target.getAttribute("data-frame-key")));
  }
  expect((await read()).settings).toBeNull();
  const block = editor.choose("dyn_sections");
  expect(parentEdits).toEqual(["progress.style"]); // The frame style still belongs to the outer editor.
  parentEdits.length = 0;
  const segments = () => block.querySelectorAll("[data-l6-segment]");
  await ready(block);
  expect((await read()).settings).toBeNull();
  expect(editor.warnsAboutProgress()).toBe(false);
  const firstList = segments()[0]!.querySelector("[data-l6-screens]")!;
  expect(firstList.querySelectorAll("label").map(el => el.textContent.trim())).toEqual(screenNames);
  expect(block.querySelector("[data-l6-hide-on]")!.querySelectorAll("label").map(el => el.textContent.trim())).toEqual(screenNames);
  for (const id of [...screenIds, foreign, popup]) expect(block.textContent).not.toContain(id);
  for (const id of [about, plan]) screenChoice(segments()[0]!.querySelector("[data-l6-screens]")!, id, false);
  setLabel(segments()[0]!, "About you");
  expect(editor.warnsAboutProgress()).toBe(true);
  for (const [id, label] of [[about, "Your body"], [plan, "Your plan"]] as const) {
    block.querySelector("[data-l6-add]")!.click();
    setLabel(segments().at(-1)!, label);
    screenChoice(segments().at(-1)!.querySelector("[data-l6-screens]")!, id, true);
  }
  screenChoice(block.querySelector("[data-l6-hide-on]")!, welcome, true);
  block.querySelector("[data-l6-hide-unmapped]")!.checked = true;
  block.querySelector("[data-l6-count-current]")!.checked = true;
  editor.save.click();
  const expected = {
    segments: [{ label: "About you", screens: [welcome] }, { label: "Your body", screens: [about] }, { label: "Your plan", screens: [plan] }],
    hide_on: [welcome], hide_unmapped: true, count_current: true,
  };
  await vi.waitFor(async () => expect((await read()).settings).toEqual({ sections: expected }));
  await vi.waitFor(() => expect(block.querySelector("[data-l6-status]")!.textContent).toBe("Saved progress sections."));
  expect(parentEdits).toEqual([]); // The section label and checkbox inputs have already been saved in the quote area.
  expect(editor.warnsAboutProgress()).toBe(false);

  const counter = editor.choose("dyn_counter");
  expect(parentEdits).toEqual(["progress.style"]);
  parentEdits.length = 0;
  await ready(counter);
  expect((await read()).settings).toEqual({ sections: expected });
  screenChoice(counter.querySelector("[data-l6-hide-on]")!, about, true);
  editor.save.click();
  await vi.waitFor(async () => expect((await read()).settings).toEqual({ sections: expected, counter: { hide_on: [about] } }));
  expect(parentEdits).toEqual([]);
  const reopened = mountEditor();
  const fresh = reopened.choose("dyn_sections");
  await vi.waitFor(() => expect(fresh.querySelectorAll("[data-l6-label]").map(el => el.value)).toEqual(expected.segments.map(el => el.label)));
  expect(fresh.querySelector("[data-l6-count-current]")!.checked).toBe(true);
  expect(reopened.fetchProgress.mock.calls.filter(([, init]) => init?.method === "PUT")).toHaveLength(0);
  setLabel(fresh.querySelector("[data-l6-segment]")!, "");
  reopened.save.click();
  await vi.waitFor(() => expect(fresh.querySelector("[data-l6-status]")!.textContent).toMatch(/label/i));
  expect((await read()).settings?.sections).toEqual(expected);
});

function pauseFirstEditorWrite() {
  let resume!: () => void;
  const paused = new Promise<void>(resolve => { resume = resolve; });
  let started = false;
  const writeStatuses: number[] = [];
  const editor = mountEditor(async (path, init) => {
    if (init?.method === "PUT" && !started) {
      started = true;
      await paused;
    }
    const response = await admin.request(path, init, bindings);
    if (init?.method === "PUT") writeStatuses.push(response.status);
    return response;
  });
  return { editor, resume, writeStatuses, waitForWrite: () => vi.waitFor(() => expect(started).toBe(true)) };
}

// contract C12, L8b-02 — make an edit in each style so both in-flight save assertions exercise a write.
it("preserves both style edits when the operator switches while the first save is in flight", async () => {
  const { editor, resume, waitForWrite } = pauseFirstEditorWrite();
  const first = editor.choose("dyn_sections");
  let counter: MiniNode;
  try {
    await ready(first);
    screenChoice(first.querySelector("[data-l6-hide-on]")!, welcome, true);
    editor.save.click();
    await waitForWrite();
    counter = editor.choose("dyn_counter");
  } finally {
    resume();
  }
  await ready(counter);
  const savedSections = { ...defaultSections, hide_on: [welcome] };
  expect((await read()).settings).toEqual({ sections: savedSections });
  screenChoice(counter.querySelector("[data-l6-hide-on]")!, about, true);
  editor.save.click();
  await vi.waitFor(async () => expect((await read()).settings).toEqual({ sections: savedSections, counter: { hide_on: [about] } }));
});

// contract C12, L8b-02 — race two edited styles through their page Saves and keep the 412 retry check.
it("merges a stale sections edit with the counter another editor just saved", async () => {
  const { editor, resume, waitForWrite, writeStatuses } = pauseFirstEditorWrite();
  const first = editor.choose("dyn_sections");
  try {
    await ready(first);
    screenChoice(first.querySelector("[data-l6-hide-on]")!, welcome, true);
    editor.save.click();
    await waitForWrite();
    const other = mountEditor();
    const second = other.choose("dyn_counter");
    await ready(second);
    screenChoice(second.querySelector("[data-l6-hide-on]")!, about, true);
    other.save.click();
    await vi.waitFor(() => expect(second.querySelector("[data-l6-status]")!.textContent).toBe("Saved progress counter."));
    expect((await read()).settings).toEqual({ counter: { hide_on: [about] } });
  } finally {
    resume();
  }
  await vi.waitFor(() => expect(first.querySelector("[data-l6-status]")!.textContent).toBe("Saved progress sections."));
  expect(writeStatuses).toEqual([412, 200]);
  expect((await read()).settings).toEqual({ sections: { ...defaultSections, hide_on: [welcome] }, counter: { hide_on: [about] } });
});

// contract C12, L8b-02 — a stale draft matching the other editor's save needs no second PUT.
it("recognizes the segment label another editor saved while the same edit was in flight", async () => {
  const { editor, resume, waitForWrite, writeStatuses } = pauseFirstEditorWrite();
  const first = editor.choose("dyn_sections");
  const newLabel = "Your weekly plan";
  try {
    await ready(first);
    setLabel(first.querySelector("[data-l6-segment]")!, newLabel);
    editor.save.click();
    await waitForWrite();
    const other = mountEditor();
    const second = other.choose("dyn_sections");
    await ready(second);
    setLabel(second.querySelector("[data-l6-segment]")!, newLabel);
    other.save.click();
    await vi.waitFor(() => expect(second.querySelector("[data-l6-status]")!.textContent).toBe("Saved progress sections."));
    expect((await read()).settings?.sections?.segments[0]?.label).toBe(newLabel);
  } finally {
    resume();
  }
  await vi.waitFor(() => expect(first.querySelector("[data-l6-status]")!.textContent).toBe("Progress sections already saved."));
  expect(first.querySelector("[data-l6-label]")!.value).toBe(newLabel);
  expect(editor.warnsAboutProgress()).toBe(false);
  expect(writeStatuses).toEqual([412]);
  expect((await read()).settings?.sections?.segments[0]?.label).toBe(newLabel);
});

// contract C12, L8b-02 — submit both conflicting drafts with their page Save buttons.
it("keeps a conflicting manual segment edit visible so the operator can review it", async () => {
  expect((await put({ sections })).status).toBe(200);
  const { editor, resume, waitForWrite, writeStatuses } = pauseFirstEditorWrite();
  const first = editor.choose("dyn_sections");
  const other = mountEditor();
  const second = other.choose("dyn_sections");
  try {
    await vi.waitFor(() => expect(first.querySelector("[data-l6-label]")!.value).toBe("About you"));
    await vi.waitFor(() => expect(second.querySelector("[data-l6-label]")!.value).toBe("About you"));
    setLabel(first.querySelector("[data-l6-segment]")!, "My draft");
    editor.save.click();
    await waitForWrite();
    setLabel(second.querySelector("[data-l6-segment]")!, "Weekly goals");
    other.save.click();
    await vi.waitFor(() => expect(second.querySelector("[data-l6-status]")!.textContent).toBe("Saved progress sections."));
  } finally {
    resume();
  }
  await vi.waitFor(() => expect(first.querySelector("[data-l6-status]")!.textContent).toMatch(/reload|review/i));
  expect(writeStatuses).toEqual([412]);
  expect((await read()).settings?.sections?.segments[0]?.label).toBe("Weekly goals");
  expect(first.querySelector("[data-l6-label]")!.value).toBe("My draft");
  expect(editor.warnsAboutProgress()).toBe(true);
});

// contract C12, L8b-02 — page Save retries the load, then saves an explicit counter edit with the eligible picks.
// REQUESTS 3737: each form shows only some settings of its record; the inspector writes the others. A save here keeps them.
it.each([
  ["dyn_counter", { counter: { hide_on: [], bar_hide_on: [plan], total: 52, start_offset: 4, place: "header", format: "step_words", side: "right" } }],
  ["dyn_sections", { sections: { ...sections, hide_on: [], count_current: false, look: "segments", gap_px: 6, corner_px: 3, label: "centred" } }],
] as const)("%s: a screen hidden, saved, shown again and saved: every other setting is as before", async (style, before) => {
  expect((await put(before)).status).toBe(200);
  const key = style === "dyn_counter" ? "counter" : "sections", record = (before as Record<string, object>)[key];
  for (const hidden of [true, false]) {
    const editor = mountEditor(), block = editor.choose(style);
    await ready(block);
    screenChoice(block.querySelector("[data-l6-hide-on]")!, about, hidden);
    editor.save.click();
    await vi.waitFor(() => expect(block.querySelector("[data-l6-status]")!.textContent).toBe("Saved progress " + key + "."));
    expect((await read()).settings).toEqual({ [key]: { ...record, hide_on: hidden ? [about] : [] } });
  }
});

it("retries a failed screen list and keeps the inactive style's eligible picks when a screen becomes a pop-up", async () => {
  const mapped = { segments: [{ label: "Your plan", screens: [about, plan] }], hide_unmapped: true, hide_on: [welcome, plan] };
  expect((await put({ sections: mapped })).status).toBe(200);
  sqlite.prepare("UPDATE leadgen_sections SET display_mode = 'popup' WHERE public_id = ?").run(plan);
  let failFirst = true;
  const editor = mountEditor(async (path, init) => {
    if (failFirst) {
      failFirst = false;
      return Response.json({ error: "Try loading the screens again." }, { status: 503 });
    }
    return admin.request(path, init, bindings);
  });
  const counter = editor.choose("dyn_counter");
  await vi.waitFor(() => expect(counter.querySelector("[data-l6-status]")!.textContent).toContain("Try loading the screens again."));
  expect((await read()).settings?.counter).toBeUndefined();
  editor.save.click();
  await ready(counter);
  expect((await read()).settings?.counter).toBeUndefined();
  expect(editor.fetchProgress.mock.calls.map(([, init]) => init?.method ?? "GET")).toEqual(["GET", "GET"]);
  screenChoice(counter.querySelector("[data-l6-hide-on]")!, about, true);
  editor.save.click();
  await vi.waitFor(() => expect(counter.querySelector("[data-l6-status]")!.textContent).toBe("Saved progress counter."));
  expect((await read()).settings).toEqual({
    sections: { ...mapped, segments: [{ label: "Your plan", screens: [about] }], hide_on: [welcome], count_current: false },
    counter: { hide_on: [about] },
  });
});
