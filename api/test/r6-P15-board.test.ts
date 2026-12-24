// The inspector talks to the real admin router over the walk quote and its two stored arms.
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { renderScreenNav, screenHostScript } from "../src/admin/leadgen/inspector/screen-host";
import { winningThemeId } from "../src/public/leadgen/designs/theme";
import { resolveActivatedFunnelByVariant, resolveSavedFrameTemplateDefaultsFor } from "../src/public/leadgen/resolver";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { hasSnapshot, loadSellSnapshot, SNAPSHOT_DIR, snapshotRows } from "./helpers/sell-snapshot";
import { createDb, env, hasSqlite, type SqliteDb } from "./helpers/x06-a2-sqlite";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => vi.unstubAllGlobals());

describe.skipIf(!hasSqlite || !hasSnapshot)("P15 board and A/B settings", () => {
  let db: SqliteDb;
  let worker: ReturnType<typeof env>;
  type Row = Record<string, any>;
  let quote: Row, funnel: Row, armA: Row, armB: Row, frame: Row, theme: Row;
  const row = (table: string, id: number) => db.prepare("SELECT * FROM " + table + " WHERE id=?").get(id) as Row;
  const settingsCount = () => (db.prepare("SELECT COUNT(*) AS n FROM leadgen_dyn_quote_settings").get() as Row).n;

  beforeEach(async () => {
    db = createDb();
    loadSellSnapshot(db);
    for (const name of ["leadgen_funnel_ab_tests", "leadgen_frame_templates"]) {
      for (const record of snapshotRows(name)) {
        const keys = Object.keys(record);
        db.prepare(`INSERT OR REPLACE INTO ${name}(${keys.join(",")}) VALUES (${keys.map(() => "?").join(",")})`).run(...Object.values(record));
      }
    }
    worker = { ...env(db), CACHE: makeKvStub().kv };
    const themes = readFileSync(SNAPSHOT_DIR + "/kv/lg-funnel-themes.json", "utf8");
    await worker.CACHE.put("lg-funnel-themes", themes);
    quote = row("leadgen_quotes", 16);
    funnel = row("leadgen_funnels", 41);
    [armA, armB] = db.prepare("SELECT * FROM leadgen_funnel_variants WHERE funnel_id=41 ORDER BY variant_label,id").all() as [Row, Row];
    frame = snapshotRows("leadgen_frame_templates")[0]!;
    theme = (Object.values(JSON.parse(themes)) as Row[]).find(t => t.id !== JSON.parse(funnel.theme_json).theme_id)!;
  });
  afterEach(() => db?.close());

  async function host(entry: "fn-board" | "fn-ab", selectedArm: Row = armA) {
    const structure = await admin.request("/api/admin/leadgen/quotes/" + quote.public_id + "/structure", {}, worker);
    const { funnels } = await structure.json() as { funnels: Row[] };
    const selectedFunnel = funnels.find(item => item.public_id === funnel.public_id)!;
    const selected = selectedFunnel.variants.find((v: Row) => v.public_id === selectedArm.public_id);
    const firstScreen = selected.sections[0]?.section_public_id;
    const document = miniDocument('<div id="lg-quote-editor" data-quote-public-id="' + quote.public_id +
      '" data-variant-public-id="' + selectedArm.public_id + '" data-funnel-public-id="' + funnel.public_id + '">' +
      '<script id="lg-quote-data" type="application/json">' + JSON.stringify({ quote_id: quote.id, sections: selected.sections.map((s: Row) => ({ public_id: s.section_public_id })) }) +
      '</script><div data-funnel-col data-funnel-public-id="' + funnel.public_id + '" data-funnel-active-variant="' +
      selectedFunnel.active_variant_public_id + '"><button data-preview></button><button data-ab-badge></button></div>' +
      renderScreenNav([entry]) + renderInspectorV2({ sectionPublicId: null, quoteId: quote.id, live: false }, { entries: [entry] }) + '</div>');
    const window: Record<string, any> = { location: { search: "?inspector=2", href: "http://localhost/" }, confirm: () => true,
      addEventListener() {}, localStorage: { getItem: () => null, setItem() {} } };
    const requests: { path: string; body: Row; method: string }[] = [];
    const fetch = async (path: string, init: RequestInit = {}) => {
      if (init.method && init.method !== "GET") requests.push({ path, body: JSON.parse(String(init.body || "{}")), method: init.method });
      return admin.request(path, init, worker);
    };
    runInNewContext(inspectorClientScript() + "\n;\n" + screenHostScript(false), {
      document, window, fetch, URL, URLSearchParams, Promise, setTimeout, clearTimeout,
      MutationObserver: class { observe() {} disconnect() {} },
    });
    const control = (name: string) => document.querySelector('[data-insp-control="' + entry + '/' + name + '"]')!;
    const input = (name: string) => control(name).querySelector("input, select");
    const wait = async (name: string) => vi.waitFor(() => {
      expect(control(name).hasAttribute("data-insp-pending"), name + " bound").toBe(false);
      expect(control(name).hasAttribute("data-insp-unavailable"), name + " loaded").toBe(false);
    });
    const save = async () => {
      const report = await window.__LG_INSPECTOR__.saveOwners();
      expect(report.failed).toEqual([]);
    };
    return { document, window, control, input, wait, save, requests, firstScreen };
  }

  it.each([
    ["name", "quote_name", "Walking campaign"],
    ["activity", "activity", "Outdoor walks"],
    ["verticals", "verticals_json", "Home"],
  ])("shows and saves the quote's %s independently", async (slug, key, value) => {
    const ui = await host("fn-board");
    const name = "name-and-activity/" + slug;
    await ui.wait(name);
    await ui.save();
    expect(ui.requests).toEqual([]);
    expect(row("leadgen_quotes", quote.id)).toEqual(quote);
    const field = ui.control(name);
    if (slug === "verticals") {
      const chips = field.querySelectorAll("button");
      expect(chips.filter(c => c.getAttribute("aria-pressed") === "true").map(c => c.textContent)).toEqual(JSON.parse(quote[key]));
      const option = chips.find(c => c.textContent !== JSON.parse(quote[key])[0])!;
      expect(option).toBeDefined();
      option.click();
      value = JSON.stringify([...JSON.parse(quote[key]), option.textContent]);
    } else {
      const initial = ui.input(name)!;
      expect(initial.value).toBe(quote[key]);
      let edited: MiniNode = initial;
      if (slug === "activity") {
        const option = initial.querySelectorAll("option").find(o => o.textContent.includes("New activity"))!;
        initial.value = option.value;
        initial.fire("change");
        edited = field.querySelector("input")!;
      }
      edited.value = value;
      edited.fire("input");
    }
    await ui.save();
    expect(ui.requests).toHaveLength(1);
    const previous = key === "verticals_json" ? JSON.parse(quote[key]) : quote[key];
    const next = key === "verticals_json" ? JSON.parse(value) : value;
    expect(ui.requests[0]).toEqual({ method: "PATCH", path: "/api/admin/leadgen/dyn/r6-p15/quotes/" + quote.public_id + "/header",
      body: { previous: { [key]: previous }, changes: { [key]: next } } });
    const saved = row("leadgen_quotes", quote.id);
    expect(saved).toEqual({ ...quote, [key]: value, updated_at: saved.updated_at });
  });

  it("offers the activities sections and offers use, with the funnel's own first and not what only other funnels carry (R8-179)", async () => {
    db.prepare("UPDATE leadgen_quotes SET activity = 'Only here' WHERE id = ?").run(quote.id);
    db.prepare("UPDATE leadgen_quotes SET activity = 'Old slip' WHERE id <> ?").run(quote.id);
    const used = (db.prepare("SELECT activity FROM leadgen_sections WHERE activity <> '' UNION SELECT activity FROM leadgen_offers WHERE activity <> '' ORDER BY 1").all() as Row[]).map(item => item.activity);
    const ui = await host("fn-board"), name = "name-and-activity/activity";
    await ui.wait(name);
    expect(ui.input(name)!.querySelectorAll("option").map(option => option.textContent)).toEqual(["Only here", ...used, "+ New activity"]);
    expect(ui.input(name)!.value).toBe("Only here");
    await ui.save();
    expect(ui.requests).toEqual([]);
  });

  it.each(["after leaving the field", "straight from the field"])("a typed activity that is there in another spelling: that one is stored, shown and said, Save pressed %s", async way => {
    const other = (db.prepare("SELECT activity FROM leadgen_sections WHERE activity <> '' AND activity <> ? LIMIT 1").get(quote.activity) as Row | undefined)?.activity
      ?? (db.prepare("UPDATE leadgen_sections SET activity = 'Pet care' WHERE id = (SELECT MIN(id) FROM leadgen_sections)").run(), "Pet care");
    const ui = await host("fn-board"), name = "name-and-activity/activity", said = `“${other}” is there already, it is used. Type another name for a new one.`;
    await ui.wait(name);
    const select = ui.input(name)!, typed = ui.control(name).querySelector("input")!, note = () => ui.control(name).querySelector('[role="status"]')!.textContent;
    select.value = select.querySelectorAll("option").find(option => option.textContent === "+ New activity")!.value;
    select.fire("change");
    typed.value = "  " + other.toUpperCase() + " ";
    typed.fire("input");
    if (way === "after leaving the field") {
      typed.fire("change");
      await vi.waitFor(() => expect(note()).toBe(said));
      expect(typed.value).toBe(other);
    }
    await ui.save();
    expect(row("leadgen_quotes", quote.id).activity).toBe(other);
    expect(note()).toBe(said);
    await vi.waitFor(() => expect(ui.input(name)!.value === other || typed.value === other).toBe(true));
    const sent = ui.requests.length;
    await ui.save();
    expect(ui.requests, "nothing is left to save").toHaveLength(sent);
  });

  it("keeps an interleaved activity save when an editor only renames walk", async () => {
    const ui = await host("fn-board"), name = "name-and-activity/name";
    await ui.wait(name);
    ui.input(name)!.value = "Walk renamed"; ui.input(name)!.fire("input");
    const prepare = db.prepare.bind(db);
    const competing = prepare("UPDATE leadgen_quotes SET activity=? WHERE id=?");
    let interleaved = false;
    const sql = vi.spyOn(db, "prepare").mockImplementation(query => {
      if (!interleaved && /UPDATE\s+leadgen_quotes\s+SET/i.test(query)) {
        interleaved = true;
        competing.run("Separately edited activity", quote.id);
      }
      return prepare(query);
    });
    try {
      await ui.save();
      expect(interleaved).toBe(true);
      const saved = row("leadgen_quotes", quote.id);
      expect(saved).toEqual({ ...quote, quote_name: "Walk renamed", activity: "Separately edited activity", updated_at: saved.updated_at });
    } finally { sql.mockRestore(); }
  });

  it("refuses a stale rename and keeps the other author's name and verticals", async () => {
    const ui = await host("fn-board"), name = "name-and-activity/name";
    await ui.wait(name);
    ui.input(name)!.value = "Local draft"; ui.input(name)!.fire("input");
    db.prepare("UPDATE leadgen_quotes SET quote_name=?, verticals_json=? WHERE id=?").run("Saved elsewhere", '["Walking","Health"]', quote.id);
    const before = row("leadgen_quotes", quote.id);
    const report = await ui.window.__LG_INSPECTOR__.saveOwners();
    expect(report.failed).toHaveLength(1);
    expect(report.failed[0].message).toMatch(/changed|reload/i);
    expect(row("leadgen_quotes", quote.id)).toEqual(before);
  });

  it("shows the stored, read-only Reference ID", async () => {
    const ui = await host("fn-board");
    const id = "name-and-activity/reference-id";
    await ui.wait(id);
    expect(ui.input(id)?.value).toBe(quote.public_id);
    await ui.save();
    expect(ui.requests).toEqual([]);
  });

  it("opens the selected funnel's stored first section, its preview and its A/B screen", async () => {
    const ui = await host("fn-board");
    const id = "funnel/btns-7";
    await ui.wait(id);
    const buttons = ui.control(id).querySelectorAll("button, a");
    expect(buttons.map(b => b.textContent)).toEqual(["Open in the editor", "Preview", "A/B tests ›"]);
    const preview = vi.fn(), ab = vi.fn();
    ui.document.querySelector("[data-preview]")!.addEventListener("click", preview);
    ui.document.querySelector("[data-ab-badge]")!.addEventListener("click", ab);
    buttons[1]!.click(); buttons[2]!.click(); buttons[0]!.click();
    expect(preview).toHaveBeenCalledTimes(1);
    expect(ab).toHaveBeenCalledTimes(1);
    expect(String(ui.window.location.href)).toContain("/sections/" + ui.firstScreen + "/edit?");
    expect(String(ui.window.location.href)).toContain("quote_id=" + quote.id);
    expect(ui.requests).toEqual([]);
    const b = await host("fn-board", armB); await b.wait(id);
    const body = { innerHTML: "", setAttribute() {} };
    b.window.open = () => ({ document: { head: { appendChild() {} }, body, createElement: () => ({}) }, close() {} });
    b.control(id).querySelectorAll("button").find(x => x.textContent === "Preview")!.click();
    await vi.waitFor(() => expect(body.innerHTML).toContain("<"), { timeout: 10_000 });
    expect(b.requests.map(r => r.path)).toEqual(["/api/admin/leadgen/variants/" + armB.public_id + "/preview"]);
    expect(row("leadgen_funnel_variants", armB.id)).toEqual(armB);
  });

  it("shows the stored lander picture and offers all three media sources", async () => {
    db.prepare("UPDATE leadgen_funnel_variants SET lander_hero_media_url=? WHERE id=?").run("/media/existing-walk.webp", armA.id);
    const ui = await host("fn-board");
    const id = "funnel-settings/lander-picture";
    await ui.wait(id);
    const field = ui.control(id);
    expect(field.querySelector("img")?.getAttribute("src")).toBe("/media/existing-walk.webp");
    expect(field.querySelectorAll("button").map(b => b.textContent)).toEqual(expect.arrayContaining(["Upload", "Library", "Create with AI"]));
    await ui.save();
    expect(ui.requests).toEqual([]);
    db.prepare("INSERT INTO media(filename,storage_key,mime_type) VALUES(?,?,?)").run("walk-photo.webp", "walk-photo.webp", "image/webp");
    field.querySelectorAll("button").find(b => b.textContent === "Library")!.click();
    await vi.waitFor(() => expect(field.querySelectorAll("button").some(b => b.textContent === "walk-photo.webp")).toBe(true));
    field.querySelectorAll("button").find(b => b.textContent === "walk-photo.webp")!.click();
    await ui.save();
    expect(ui.requests).toHaveLength(1);
    expect(row("leadgen_funnel_variants", armA.id).lander_hero_media_url).toBe("/media/walk-photo.webp");
    expect(row("leadgen_funnel_variants", armB.id)).toEqual(armB);
  });

  it("stores Test on the selected experiment, keeping both arms intact", async () => {
    const count = settingsCount();
    const ui = await host("fn-ab");
    const id = "test/test";
    await ui.wait(id);
    const buttons = ui.control(id).querySelectorAll("button");
    expect(buttons.filter(b => b.getAttribute("aria-pressed") === "true").map(b => b.textContent)).toEqual(["Screens or sections"]);
    await ui.save();
    expect(ui.requests).toEqual([]);
    expect(settingsCount()).toBe(count);
    const editB = ui.control(id).querySelectorAll("button").find(b => b.textContent === "Edit version B’s screens");
    expect(editB).toBeDefined();
    editB!.click();
    await vi.waitFor(() => expect(String(ui.window.location.href)).toContain("&variant=" + armB.public_id));
    buttons.find(b => b.textContent === "The theme")!.click();
    await ui.save();
    const next = await host("fn-ab");
    await next.wait(id);
    expect(next.control(id).querySelector('[aria-pressed="true"]')!.textContent).toBe("The theme");
    expect(settingsCount()).toBe(count + 1);
    expect(row("leadgen_funnel_variants", armA.id)).toEqual(armA);
    expect(row("leadgen_funnel_variants", armB.id)).toEqual(armB);
    const write = ui.requests.at(-1)!;
    const cleared = await admin.request(write.path, { method: "PATCH", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...write.body, previous: { kind: "theme" }, changes: { kind: null } }) }, worker);
    expect(cleared.status).toBe(200);
    expect(settingsCount()).toBe(count);
  });

  it("adds the missing version to the chosen funnel only after the operator requests it, preserving an unsaved test choice", async () => {
    const otherArm = row("leadgen_funnel_variants", armB.id);
    quote = row("leadgen_quotes", 17);
    funnel = row("leadgen_funnels", 42);
    armA = db.prepare("SELECT * FROM leadgen_funnel_variants WHERE funnel_id=42 AND status='active'").get() as Row;
    const ui = await host("fn-ab");
    const id = "test/test", theme = "test/version-b-uses-theme";
    await ui.wait(id);
    await ui.wait(theme);
    expect(ui.input(theme)!.disabled).toBe(true);
    await ui.save();
    expect(ui.requests).toEqual([]);
    const kind = ui.control(id);
    kind.querySelectorAll("button").find(b => b.textContent === "The page frame")!.click();
    kind.querySelectorAll("button").find(b => b.textContent === "Add a version")!.click();
    await vi.waitFor(() => expect(ui.input(theme)!.disabled).toBe(false));
    expect(kind.querySelector('[aria-pressed="true"]')?.textContent).toBe("The page frame");
    expect(ui.requests.map(r => r.path.split("/").at(-1))).toEqual(["fork"]);
    await ui.save();
    const reloaded = await host("fn-ab"); await reloaded.wait(id);
    expect(reloaded.control(id).querySelector('[aria-pressed="true"]')!.textContent).toBe("The page frame");
    expect(db.prepare("SELECT count(*) AS n FROM leadgen_funnel_variants WHERE funnel_id=42 AND status='active'").get()).toEqual({ n: 2 });
    expect(row("leadgen_funnel_variants", otherArm.id)).toEqual(otherArm);
  });

  it.each(["theme", "page-frame"])("version B uses the chosen %s without overwriting its other overrides", async type => {
    const initialOverrides = { header: { sticky: true } };
    db.prepare("UPDATE leadgen_funnel_variants SET frame_overrides_json=? WHERE id=?").run(JSON.stringify(initialOverrides), armB.id);
    const ui = await host("fn-ab");
    const id = "test/version-b-uses-" + type;
    await ui.wait(id);
    const select = ui.input(id)!;
    expect(select.querySelectorAll("option").find(o => o.value === select.value)?.textContent).toBe("Same as A");
    await ui.save();
    expect(ui.requests).toEqual([]);
    select.value = String(type === "theme" ? theme.id : frame.id);
    select.fire("change");
    await ui.save();
    const b = row("leadgen_funnel_variants", armB.id);
    expect(row("leadgen_funnel_variants", armA.id)).toEqual(armA);
    expect(JSON.parse(b.frame_overrides_json)).toEqual(type === "theme" ? { ...initialOverrides, theme_id: theme.id } : initialOverrides);
    expect(b.frame_template_id).toBe(type === "theme" ? null : frame.id);
    const target = snapshotRows("leadgen_site_quotes").find(site => site.quote_id === quote.id && site.enabled === 1)!;
    const served = await resolveActivatedFunnelByVariant(worker, String(target.site_id), b.public_id, { quoteSlug: String(target.slug) });
    expect(served?.variant.public_id).toBe(b.public_id);
    if (type === "theme") {
      expect(winningThemeId(JSON.parse(served!.funnel.theme_json!), JSON.parse(served!.variant.frame_overrides_json!))).toBe(theme.id);
    } else {
      const defaults = await resolveSavedFrameTemplateDefaultsFor(worker.DB, served!);
      expect(defaults?.template).toBe(JSON.parse(frame.frame_json).template);
    }
    const next = await host("fn-ab");
    await next.wait(id);
    expect(next.input(id)!.value).toBe(select.value);
    next.input(id)!.value = ""; next.input(id)!.fire("change"); await next.save();
    const restored = row("leadgen_funnel_variants", armB.id);
    expect(restored.frame_template_id).toBe(armB.frame_template_id);
    expect(JSON.parse(restored.frame_overrides_json)).toEqual(initialOverrides);
  });
});
