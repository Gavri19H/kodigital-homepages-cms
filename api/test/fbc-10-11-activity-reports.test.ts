import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderAnalyticsPanel } from "../src/admin/leadgen/quotes-tabs/analytics";
import { QUOTE_EDITOR_SCRIPT } from "../src/admin/leadgen/quotes-tabs/funnel";
import { MiniNode, miniDocument } from "./helpers/mini-dom";
import { call, createDb, page, type SqliteDb } from "./helpers/x06-a2-sqlite";

const api = "/api/admin/leadgen";
const current = "Insurance";
const existing = "Dental & vision";

async function bootEditor(db: SqliteDb) {
  const created = await call(db, "POST", api + "/quotes", {
    quote_name: "Coverage", activity: current, verticals: ["Health"],
  });
  expect(created.status).toBe(201);
  for (const activity of [current, existing]) {
    const section = await call(db, "POST", api + "/sections", {
      section_name: activity + " eligibility", activity, vertical: "Health", headline_text: "Continue",
      content_json: { components: [{ type: "ContinueButton", question_id: "continue" }] },
    });
    expect(section.status).toBe(201);
  }
  const quoteUrl = api + "/quotes/" + created.json.public_id;
  const path = "/admin/leadgen/quotes/" + created.json.public_id + "/edit?inspector=1";
  const html = await page(db, path);
  expect(html.includes(QUOTE_EDITOR_SCRIPT)).toBe(true);
  const doc = miniDocument(html);
  const chip = doc.querySelector("[data-quote-activity]")!;
  const header = chip.parentNode!;
  // Supply the sibling insertion and panel replacement used by the real island.
  Object.defineProperty(chip, "nextSibling", { get: () => header.childNodes[header.childNodes.indexOf(chip) + 1] });
  Object.assign(header, {
    insertBefore(node: MiniNode, ref: MiniNode | null) {
      if (!ref) return header.appendChild(node);
      header.childNodes.splice(header.childNodes.indexOf(ref), 0, node);
      node.parentNode = header;
      return node;
    },
  });
  const root = doc.getElementById("lg-quote-editor")!;
  Object.assign(root, {
    replaceChild(fresh: MiniNode, old: MiniNode) {
      root.childNodes[root.childNodes.indexOf(old)] = fresh;
      fresh.parentNode = root;
      old.parentNode = null;
      return old;
    },
  });
  const window = Object.assign(new MiniNode("window"), {
    location: { href: path, reload: vi.fn() },
    confirm: vi.fn((_message: string) => true),
    requestAnimationFrame: (fn: () => void) => fn(),
    scrollTo: () => {},
  });
  const fetch = vi.fn(async (url: string, init: RequestInit = {}) => {
    if (url === path) return new Response(await page(db, path));
    const body = init.body === undefined ? undefined : JSON.parse(String(init.body));
    const response = await call(db, init.method ?? "GET", url, body);
    return Response.json(response.json, { status: response.status });
  });
  class DOMParser { parseFromString(source: string) { return miniDocument(source); } }
  runInNewContext(QUOTE_EDITOR_SCRIPT, { document: doc, window, fetch, DOMParser });

  async function openPicker() {
    chip.click();
    const select = doc.getElementById("lg-quote-activity-select")!;
    const editor = select.parentNode!;
    const button = (text: string) => editor.querySelectorAll("button").find(el => el.textContent === text)!;
    const save = button("Save");
    await vi.waitFor(() => expect(save.disabled).toBe(false));
    return {
      select, save, cancel: button("Cancel"), name: doc.getElementById("lg-quote-activity-new")!,
      error: editor.querySelector('[role="alert"]')!,
      choose(activity: string) { select.value = activity; select.fire("change"); },
    };
  }
  const writes = () => fetch.mock.calls.filter(([, init]) => (init?.method ?? "GET") !== "GET")
    .map(([url, init]) => [url, init!.method, JSON.parse(String(init!.body))]);
  return { doc, chip, header, window, fetch, writes, openPicker, quoteUrl };
}

describe("Activity in the funnel header", () => {
  let db: SqliteDb;
  beforeEach(() => { db = createDb(); });
  afterEach(() => { db.close(); });

  it.each([existing, "Weight loss"])("confirms and stores exactly the activity %s and refreshes + section", async activity => {
    const ui = await bootEditor(db);
    const otherHeaderText = () => ui.header.children.filter(node => node !== ui.chip).map(node => node.textContent);
    const before = otherHeaderText();
    const libraryNames = () => ui.doc.querySelectorAll("[data-lib-card]").map(card => card.getAttribute("data-section-name"));
    expect(libraryNames()).toEqual([current + " eligibility"]);
    expect(ui.fetch.mock.calls.some(([url]) => url.startsWith(api + "/activities"))).toBe(false);

    const picker = await ui.openPicker();
    expect(ui.fetch.mock.calls.filter(([url, init]) => url === api + "/activities?in_use=1" && init?.method === "GET")).toHaveLength(1);
    expect(picker.select.querySelectorAll("option").map(o => o.textContent)).toEqual([existing, current, "+ New activity"]);
    expect(picker.select.value).toBe(current);
    expect(picker.name.classList.contains("lg-hidden")).toBe(true);
    if (activity === existing) {
      picker.choose(existing);
    } else {
      picker.choose("");
      expect(picker.name.classList.contains("lg-hidden")).toBe(false);
      expect(picker.name.focused).toBe(true);
      picker.name.value = "  Weight loss  ";
      picker.name.fire("input");
    }
    expect(ui.window.fire("beforeunload").defaultPrevented).toBe(false);
    ui.window.confirm.mockImplementationOnce(message => {
      expect(ui.writes()).toEqual([]);
      expect(message).toBe('Change the activity from Insurance to ' + activity + '? "+ section" will then list ' + activity + "'s sections.");
      return true;
    });
    const oldBoard = ui.doc.querySelector('[data-panel="builder"]')!;
    const send = ui.fetch.getMockImplementation()!;
    let releaseRefresh!: () => void;
    const refreshReady = new Promise<void>(resolve => { releaseRefresh = resolve; });
    ui.fetch.mockImplementationOnce(send).mockImplementationOnce(async (url, init) => {
      await refreshReady;
      return send(url, init);
    });
    picker.save.click();
    picker.save.click();
    await vi.waitFor(() => expect(ui.chip.querySelector("strong")?.textContent).toBe(activity));
    expect(oldBoard.hasAttribute("inert")).toBe(true);
    expect(picker.save.disabled).toBe(true);
    releaseRefresh();
    expect(ui.window.confirm).toHaveBeenCalledOnce();
    expect(ui.writes()).toEqual([[ui.quoteUrl, "PATCH", { activity }]]);
    const saved = await call(db, "GET", ui.quoteUrl);
    expect(saved.status).toBe(200);
    expect(saved.json).toMatchObject({ activity, quote_name: "Coverage", verticals_json: ["Health"] });

    const expected = activity === existing ? [existing + " eligibility"] : [];
    await vi.waitFor(() => expect(libraryNames()).toEqual(expected));
    expect(ui.doc.querySelector('[data-panel="builder"]')!.hasAttribute("inert")).toBe(false);
    expect(otherHeaderText()).toEqual(before);
    expect(ui.window.location.reload).not.toHaveBeenCalled();
    ui.doc.querySelector("[data-add-shared-section]")!.click();
    expect(ui.doc.querySelectorAll('[data-template-menu] [role="menuitem"]').map(el => el.textContent))
      .toEqual(["+ New section", ...expected]);
  });

  // R8-179 "Activity comes from those its offers and sections use": the name of another quote's activity was offered too.
  it("offers no activity that only another quote carries, in the header and in the new-funnel form", async () => {
    const ui = await bootEditor(db);
    const other = await call(db, "POST", api + "/quotes", { quote_name: "Old trial", activity: "Old trial name", verticals: ["Health"] });
    expect(other.status).toBe(201);
    const picker = await ui.openPicker();
    expect(picker.select.querySelectorAll("option").map(o => o.textContent)).toEqual([existing, current, "+ New activity"]);
    const form = miniDocument(await page(db, "/admin/leadgen/quotes/new"));
    const offered = form.querySelectorAll("#lg-q-activity option").map(o => o.getAttribute("value"));
    expect(offered).toEqual(["", existing, current, "__new__"]);
    const list = miniDocument(await page(db, "/admin/leadgen/quotes"));
    expect(list.querySelectorAll('select[name="activity"] option').map(o => o.textContent)).toContain("Old trial name");
  });

  it("keeps a stored activity that nothing uses any more: chosen in the header, untouched by another save", async () => {
    const ui = await bootEditor(db);
    db.prepare("UPDATE leadgen_quotes SET activity = 'Retired name'").run();
    expect((await call(db, "PATCH", ui.quoteUrl, { quote_name: "Renamed" })).status).toBe(200);
    expect((await call(db, "GET", ui.quoteUrl)).json).toMatchObject({ quote_name: "Renamed", activity: "Retired name" });
    ui.chip.querySelector("strong")!.textContent = "Retired name";
    const picker = await ui.openPicker();
    expect(picker.select.querySelectorAll("option").map(o => o.textContent)).toEqual(["Custom (kept)", existing, current, "+ New activity"]);
    expect(picker.select.value).toBe("Retired name");
    picker.save.click();
    expect(ui.writes()).toEqual([]);
  });

  it("lets a person name the activity of the first funnel when there are no offers and sections yet", async () => {
    const form = miniDocument(await page(db, "/admin/leadgen/quotes/new"));
    expect(form.querySelectorAll("#lg-q-activity option").map(o => o.getAttribute("value"))).toEqual(["", "__new__"]);
    expect(form.getElementById("lg-q-activity-new")).not.toBeNull();
    const first = await call(db, "POST", api + "/quotes", { quote_name: "First", activity: "Weight loss", verticals: ["Health"] });
    expect(first.status).toBe(201);
    expect((await call(db, "GET", api + "/quotes/" + first.json.public_id)).json.activity).toBe("Weight loss");
  });

  it("saves the current selection without a write and discards a cancelled or declined change", async () => {
    const ui = await bootEditor(db);
    let picker = await ui.openPicker();
    picker.save.click();
    expect(ui.chip.getAttribute("aria-expanded")).toBe("false");
    picker = await ui.openPicker();
    picker.choose("");
    picker.name.value = "  Insurance  ";
    picker.save.click();
    expect(ui.window.confirm).not.toHaveBeenCalled();

    picker = await ui.openPicker();
    picker.choose(existing);
    ui.window.confirm.mockReturnValueOnce(false);
    picker.save.click();
    expect(ui.chip.getAttribute("aria-expanded")).toBe("true");
    picker.cancel.click();
    picker = await ui.openPicker();
    expect(picker.select.value).toBe(current);
    picker.choose("");
    picker.name.value = " ";
    picker.save.click();
    expect(picker.error.textContent).toBe("Enter an activity name.");
    picker.name.fire("keydown", { key: "Escape" });
    expect(ui.doc.getElementById("lg-quote-activity-select")).toBeNull();
    expect(ui.chip.focused).toBe(true);
    expect(ui.window.confirm).toHaveBeenCalledOnce();
    expect(ui.window.fire("beforeunload").defaultPrevented).toBe(false);
    expect(ui.writes()).toEqual([]);
  });

  it("preserves a stored activity omitted from the list and renders a refused change beside the chip", async () => {
    const ui = await bootEditor(db);
    ui.fetch.mockResolvedValueOnce(Response.json({ items: [existing] }));
    let picker = await ui.openPicker();
    expect(picker.select.querySelectorAll("option").map(item => item.textContent)).toEqual(["Custom (kept)", existing, "+ New activity"]);
    expect(picker.select.value).toBe(current);
    picker.save.click();
    expect(ui.writes()).toEqual([]);
    picker = await ui.openPicker();
    picker.choose(existing);
    ui.fetch.mockResolvedValueOnce(Response.json({ fields: { activity: "Activity update refused" } }, { status: 400 }));
    picker.save.click();
    await vi.waitFor(() => expect(picker.error.textContent).toBe("Activity update refused"));
    expect(ui.header.children[ui.header.children.indexOf(ui.chip) + 1]).toBe(picker.error.parentNode);
    expect(ui.chip.querySelector("strong")?.textContent).toBe(current);
    expect(picker.select.value).toBe(existing);
    expect(picker.save.disabled).toBe(false);
    expect(ui.doc.querySelector('[data-panel="builder"]')!.hasAttribute("inert")).toBe(false);
    picker.cancel.click();
    expect((await call(db, "GET", ui.quoteUrl)).json.activity).toBe(current);
  });

  it("offers a reload without repeating a committed PATCH if the section library cannot refresh", async () => {
    const ui = await bootEditor(db);
    const picker = await ui.openPicker();
    picker.choose(existing);
    ui.fetch.mockImplementationOnce(ui.fetch.getMockImplementation()!)
      .mockResolvedValueOnce(new Response(null, { status: 503 }));
    picker.save.click();
    await vi.waitFor(() => expect(picker.error.textContent).toBe("Activity saved. Reload to see its sections."));
    expect(ui.window.location.reload).toHaveBeenCalledOnce();
    expect(ui.doc.querySelector('[data-panel="builder"]')!.hasAttribute("inert")).toBe(true);
    expect(picker.save.textContent).toBe("Reload");
    picker.save.click();
    expect(ui.window.location.reload).toHaveBeenCalledTimes(2);
    expect(ui.writes()).toEqual([[ui.quoteUrl, "PATCH", { activity: existing }]]);
    expect((await call(db, "GET", ui.quoteUrl)).json.activity).toBe(existing);
  });

  it("can reopen the picker after an activity list request fails", async () => {
    const ui = await bootEditor(db);
    ui.fetch.mockRejectedValueOnce(new Error("offline"));
    ui.chip.fire("keydown", { key: "Enter" });
    const editor = ui.doc.getElementById("lg-quote-activity-select")!.parentNode!;
    await vi.waitFor(() => expect(editor.querySelector('[role="alert"]')?.textContent).toContain("Could not load activities"));
    expect(editor.querySelector("button")?.disabled).toBe(true);
    editor.fire("keydown", { key: "Escape" });
    expect((await ui.openPicker()).select.value).toBe(current);
    expect(ui.writes()).toEqual([]);
  });
});

it("links from the Analytics card to CMS Reports", () => {
  const panel = miniDocument(renderAnalyticsPanel());
  const link = panel.querySelector('[data-panel="analytics"] .card a[href="/admin/reporting"]');
  expect(link?.textContent).toBe("Conversion reports ›");
});
