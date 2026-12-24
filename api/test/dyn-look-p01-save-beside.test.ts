// P01-SAVE-THREE. Run the scripts from the two HTML responses against their real routes.
import { createContext, runInContext } from "node:vm";
import { setImmediate } from "node:timers/promises";
import { screenHostScript } from "../src/admin/leadgen/inspector/screen-host";
import { themeScreenClientScript } from "../src/admin/leadgen/inspector/spec/screens-theme";
import { PUBLISH_EDITOR_SCRIPT_V2, QUOTE_EDITOR_SCRIPT_V2 } from "../src/admin/leadgen/quotes-tabs/funnel";
import { THEME_MGR_SCRIPT } from "../src/admin/leadgen/ui-theme-manager";
import { useDocument, type Inspector } from "./helpers/dyn-look-b3";
import { miniDocument, MiniNode } from "./helpers/mini-dom";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import admin from "../src/admin/router";
import { LEADGEN_THEMES_KV_KEY } from "../src/public/leadgen/designs/theme-store";
import { FUNNEL, seed } from "./helpers/dyn-look-s6-apply";
import { ctxCapture, makeKvStub, settle as settleTasks } from "./helpers/leadgen-analytics-harness";
import { env } from "./helpers/x06-a2-sqlite";

const theme = {
  id: "sample", name: "Sample",
  roles: { brand_primary: "#0F1F3D", accent: "#369FFF", page_bg: "#EDF4FB", card: "#FFFFFF", text: "#0F1F3D", success: "#4ADE80", error: "#E8604A" },
  typography: { headline_font: "Poppins", body_font: "Poppins", base_px: 16 },
  controls: { field_height: "large", button_size: "l", corners: "rounded" },
};

// mini-dom supplies bubbling. The rail publishes the paths it actually saved to both other islands.
Object.assign(MiniNode.prototype, {
  contains(this: MiniNode, node: MiniNode) { return this === node || this.all().includes(node); },
});
type Page = "Themes" | "Quote";
const corners = "box.corners.all", fill = "box.fill.colour";
const css = ".tile{color:red}";
const frame = { version: 1, template: "header-footer", header: { enabled: true, row_height_px: 50, background_role: "own_315478" } };

function change(input: MiniNode, value: string) {
  input.value = value;
  input.fire("input");
  input.fire("change");
  input.fire("blur");
}
function press(button: MiniNode) {
  expect(button.disabled, button.textContent).toBe(false);
  button.click();
}

const previewId = "lgf_" + "9".repeat(26);
async function page(which: Page, door?: Door | "Move" | "Old padding") {
  const extras = door && (door.startsWith("Board") || ["Page theme", "Page frame", "F5 Rail",
    "Apply to this funnel", "Rail save new", "New theme", "Dialog template", "Top New theme"].includes(door));
  const db = seed();
  onTestFinished(() => db.close());
  const { kv, store } = makeKvStub();
  const bindings = { ...env(db), CACHE: kv };
  const themes = which === "Themes";
  store.set(LEADGEN_THEMES_KV_KEY, JSON.stringify({ sample: theme }));
  const assigned = door === "Mixed header" || door === "Assigned header" || door === "Header name" || (themes && ["F3 Frame", "Progress style"].includes(door ?? ""));
  if (door === "Preview theme" || door === "Preview inline" || door === "Preview version" || door === "Board move") {
    db.prepare("INSERT INTO leadgen_funnels (id, public_id,quote_id,funnel_name,status,display_order,theme_json) VALUES (91,?,61,'Source','active',2,?)")
      .run(previewId, JSON.stringify(door === "Preview version" || door === "Preview inline" ? { scales: { spacing: "roomy" } } : { theme_id: "sample" }));
    db.prepare("INSERT INTO leadgen_funnel_variants (id, public_id, funnel_id, variant_label, traffic_allocation_bp) VALUES (91,?,91,'A',10000)")
      .run("lgn_" + "9".repeat(26));
  }
  db.prepare("UPDATE leadgen_funnels SET display_order=1, theme_json=?, frame_config_json=? WHERE public_id=?")
    .run(JSON.stringify({ engine: "dyn", ...(assigned && { theme_id: "sample" }),
      ...(door === "Old padding" && { button_defaults: { padding_px: 9 } }) }), JSON.stringify(frame), FUNNEL);
  if (door === "Move") {
    // A real empty funnel requires no iframe comparisons before confirmation.
    db.prepare("DELETE FROM leadgen_funnel_variant_sections WHERE variant_id=61").run();
    db.prepare("UPDATE leadgen_funnels SET theme_json=NULL, frame_config_json=NULL WHERE public_id=?").run(FUNNEL);
  }
  function versionTheme() {
    const row = db.prepare("SELECT frame_overrides_json FROM leadgen_funnel_variants WHERE id=61").get() as { frame_overrides_json: string };
    return JSON.parse(row.frame_overrides_json ?? "{}").theme_id;
  }
  function board() {
    return db.prepare("SELECT funnel_name,theme_json,display_order,bot_check FROM leadgen_funnels ORDER BY id").all() as
      { funnel_name: string; theme_json: string | null; display_order: number; bot_check: number }[];
  }
  function stored() {
    const row = db.prepare("SELECT theme_json,frame_config_json,frame_template_id FROM leadgen_funnels WHERE public_id=?")
      .get(FUNNEL) as {theme_json:string; frame_config_json:string; frame_template_id:number|null};
    return { library: JSON.parse(store.get(LEADGEN_THEMES_KV_KEY) ?? "{}"), funnel: row && JSON.parse(row.theme_json),
      frame: row && JSON.parse(row.frame_config_json), template: row?.frame_template_id };
  }

  db.prepare("INSERT INTO leadgen_frame_templates (id,public_id,name,frame_json) VALUES (81,?,?,?)")
    .run("lgt_" + "8".repeat(26), "Alternate", JSON.stringify({version: 1, template: "centered"}));
  const target = ["Preview theme", "Preview inline", "Preview version", "Assign theme", "Library save new"].includes(door ?? "") ? "&funnel=" + FUNNEL : "";
  const path = themes ? "/admin/leadgen/themes?theme=sample" + target : "/admin/leadgen/quotes/61/edit?screen=part-defaults";
  const res = await admin.request(path, {}, bindings, ctxCapture().ctx);
  expect(res.status).toBe(200);
  const html = await res.text();
  const document = miniDocument(html.replace(/<script\b(?![^>]*application\/json)[^>]*>[\s\S]*?<\/script>/gi, ""));
  useDocument(document);
  Object.assign(document, {
    createEvent: () => ({ initCustomEvent(type: string, bubbles: boolean, cancelable: boolean, detail: unknown) {
      Object.assign(this, { type, bubbles, cancelable, detail });
    } }),
    dispatchEvent: (event: { type: string }) => !document.root.fire(event.type, event).defaultPrevented,
  });
  const get = (selector: string) => {
    const el = document.querySelector(selector);
    if (!el) throw new Error("Missing control " + selector);
    return el;
  };
  const control = (id: string) => '[data-insp-control="' + id + '"]';
  const url = new URL("https://editor.invalid" + path);
  let reloaded = false;
  const location = {
    pathname: url.pathname, search: url.search, hash: url.hash, reload() { reloaded = true; },
    get href() { return url.href; },
    set href(value: string) { url.href = new URL(value, url).href; },
  };
  const calls: string[] = [];
  const replies: string[] = [];
  let active = 0, waiting = 0;
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  async function hold(until = gate) {
    waiting++;
    await until;
    waiting--;
  }
  // Stall after each route's read but before its commit. Even two field-level requests
  // can race when both handlers materialise a complete JSON document.
  function pauseCommits() {
    const put = kv.put.bind(kv);
    kv.put = async (key, value, options) => {
      if (key === LEADGEN_THEMES_KV_KEY) await hold();
      return put(key, value, options);
    };
    const prepare = bindings.DB.prepare.bind(bindings.DB);
    // Pause before opening a SQLite transaction for board actions.
    const boardWrites = new Set<D1PreparedStatement>();
    const batch = bindings.DB.batch.bind(bindings.DB);
    bindings.DB.batch = async statements => {
      if (statements.some(stmt => boardWrites.has(stmt))) await hold();
      return batch(statements);
    };
    bindings.DB.prepare = sql => {
      const stmt = prepare(sql);
      if (/(INSERT INTO|DELETE FROM) leadgen_funnels\b|UPDATE leadgen_funnels SET (display_order|meta_pixel_id|bot_check|show_prior_answers)/i.test(sql)) {
        boardWrites.add(stmt);
      }
      if (/UPDATE leadgen_funnels SET (theme_json|frame_config_json|frame_template_id|funnel_name)/i.test(sql)) {
        const run = stmt.run.bind(stmt);
        stmt.run = async () => { await hold(); return run(); };
      }
      return stmt;
    };
  }
  const intercept = {
    before: async (_url: string, _init: RequestInit) => {},
    after: async (_url: string, _init: RequestInit) => {},
  };
  async function request(url: string, init: RequestInit) {
    const description = (init.method || "GET") + " " + url.replace("/api/admin/leadgen/", "");
    const dryRun = url.endsWith("/apply-template") && JSON.parse(String(init.body)).dry_run;
    calls.push(description + (dryRun ? " (dry run)" : ""));
    await intercept.before(url, init);
    init.signal?.throwIfAborted();
    const { ctx, promises } = ctxCapture();
    Object.assign(ctx, { exports: { PublicPage: { purgeTags: async () => ({ success: true }) } } });
    const response = await admin.request(url, init, bindings, ctx);
    if (init.method && init.method !== "GET") replies.push(response.status + " " + description);
    await settleTasks(promises);
    await intercept.after(url, init);
    init.signal?.throwIfAborted();
    return response;
  }
  function fetch(url: string, init: RequestInit = {}) {
    active++;
    return request(url, init).finally(() => { active--; });
  }
  // Flush all runnable handlers, including their route work. Only requests explicitly
  // parked by hold() may still be in flight when control returns to the test.
  async function settle() {
    do { await setImmediate(); } while (active > waiting);
  }
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  onTestFinished(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
    useDocument(miniDocument(""));
  });
  class MutationObserver { observe() {} disconnect() {} }
  const elements = new Map<string, unknown>();
  const session = new Map<string, string>();
  const sessionStorage = {
    getItem: (key: string) => session.get(key) ?? null,
    setItem: (key: string, value: string) => session.set(key, value),
    removeItem: (key: string) => session.delete(key),
  };
  const window = { sessionStorage,
    document, location, MutationObserver, customElements: { get: (tag: string) => elements.get(tag), define: (tag: string, cls: unknown) => elements.set(tag, cls) }, HTMLElement: MiniNode,
    innerWidth: 1280, addEventListener() {}, fetch, setTimeout, clearTimeout,
    confirm: () => true, prompt: () => "Another", console, URL, URLSearchParams, Event, FormData, AbortController,
  };
  const context = createContext({ ...window, window });
  function run(script: string) {
    expect(html.indexOf(script)).toBeGreaterThanOrEqual(0);
    runInContext(script, context);
  }
  if (extras && !themes) {
    if (door === "Dialog template") run([...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].find(m => m[1]?.includes("function wireApplyDialog"))![1]!);
    const rail = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].find(m => m[1]?.includes("function flushThemeEdits"))!;
    run(rail[1]!);
    run(html.includes(PUBLISH_EDITOR_SCRIPT_V2) ? PUBLISH_EDITOR_SCRIPT_V2 : QUOTE_EDITOR_SCRIPT_V2);
  }
  const start = html.indexOf(themeScreenClientScript(themes || assigned ? "theme" : "funnel-theme"));
  const last = screenHostScript(false), end = html.indexOf(last, start);
  expect(start).toBeGreaterThanOrEqual(0);
  expect(end).toBeGreaterThan(start);
  run(html.slice(start, end + last.length));
  if (extras && themes) run(THEME_MGR_SCRIPT);
  await settle();
  const inspector = (window as unknown as {__LG_INSPECTOR__: Inspector & { lookSaves: { enqueue(job: () => unknown): unknown } }}).__LG_INSPECTOR__;
  async function open(id: string) {
    inspector.screens.open(id);
    await settle();
  }
  await open("part-defaults");
  async function element(role = "answer_card") {
    const root = get('[data-look-kind="' + role + '"]');
    press(root.querySelector("[data-look-kind-toggle]")!);
    await settle();
    const status = root.querySelector("[data-look-status]")!;
    if (role === "answer_card") change(root.querySelector('[data-look-key="' + corners + '"]')!.querySelector("input")!, "8");
    else change(root.querySelector('[data-look-key="' + fill + '"]')!.querySelector("select")!, "accent");
    const button = root.querySelector("[data-look-save]")!;
    return { button, press: () => press(button), status: () => status.textContent };
  }
  async function header(height = false) {
    if (height) await open("theme-header");
    const field = height ? "theme-header/header/header-row-height" : "part-defaults/buttons/exact-sizes/padding";
    const input = get(control(field) + " input");
    if (height) expect(input.value).toBe("50");
    change(input, height ? "33" : "19");
    const button = get("[data-insp-host-save]");
    return { press: () => press(button), input, button, status: () => get("[data-insp-host-status]").textContent };
  }
  // Keep counts only. Retaining each job in a mock would also retain its entire editor DOM.
  const queued = { count: 0 };
  const queue = inspector.lookSaves;
  const enqueue = queue.enqueue;
  queue.enqueue = job => { queued.count++; return enqueue.call(queue, job); };
  return { queued, versionTheme, board, header, document, get, control, pauseCommits, open, element, stored, settle, calls, replies, hold, release, intercept,
    flash: () => sessionStorage.getItem("lg-quote-flash"), held: () => waiting, reloaded: () => reloaded };
}

type Drive = Awaited<ReturnType<typeof page>>;
const library = ["Rename", "Copy", "New theme", "Delete"] as const;
const common = [
  "Motion", "Header name", "Preview inline", "Preview version", "Preview theme", "Assign theme",
  "Library save new", "F1 Save styling", "Header padding", "Pop-up style", "F3 Frame", "Progress style", ...library,
] as const;
const quote = ["F5 Rail", "Page theme", "Page frame", "Assigned header", "Mixed header", "Apply to this funnel", "Apply template", "Dialog template", "Rail save new",
  "Board add", "Board duplicate", "Board delete", "Board rename", "Board settings", "Board move"] as const;
type Door = "Top New theme" | typeof common[number] | typeof quote[number];
async function prepare(p: Drive, door: Door) {
  const { get, open, control, document, settle } = p;
  const status = (selector: string) => () => document.querySelector(selector)?.textContent ?? "";
  const action = (button: MiniNode, line: string) => ({ press: () => press(button), status: status(line) });
  const named = (page: string, name: string) => get('[data-insp-entry="' + page + '"]')
    .querySelectorAll("button").find(b => b.textContent.trim() === name)!;
  switch (door) {
    case "F1 Save styling": {
      const box = get("[data-lg-custom-styling]");
      Object.assign(box, { open: true });
      box.fire("toggle");
      await settle();
      change(get("[data-lg-custom-styling-text]"), css);
      return action(get("[data-lg-custom-styling-save]"), "[data-lg-custom-styling-status]");
    }
    case "Top New theme": return action(get("#tm-new-theme"), "#tm-error");
    case "Board add": return action(get("[data-add-funnel]"), "#lg-quote-error");
    case "Board rename": {
      const title = get("[data-funnel-col] [data-funnel-name]");
      press(title);
      title.textContent = "Renamed";
      return { press: () => { title.fire("blur"); }, status: () => title.textContent };
    }
    case "Board settings": case "Board move": case "Board duplicate": case "Board delete": {
      const menuButton = get('[data-funnel-col][data-funnel-public-id="' + FUNNEL + '"] [data-funnel-kebab]');
      const menu = get('[data-board-menu="funnel"]');
      const key = door === "Board move" ? "move-right" : door === "Board settings" ? "funnel-settings" : door.split(" ")[1];
      const button = menu.querySelector('[data-menu-action="' + key + '"]')!;
      if (door !== "Board settings") return {
        press: () => { press(menuButton); press(button); }, status: status("[data-board-guard-body]"),
      };
      press(menuButton);
      press(button);
      get("#lg-funnel-bot-check").checked = true;
      return action(get("[data-funnel-settings-save]"), "#lg-quote-error");
    }
    case "Motion": {
      const field = get(control("part-defaults/motion/speed"));
      const choice = field.querySelector('[data-insp-option="Quick"]');
      if (choice) press(choice);
      else change(field.querySelector("select")!, "Quick");
      return action(get("[data-insp-host-save]"), "[data-insp-host-status]");
    }
    case "Progress style": {
      await open("theme-progress");
      const field = get(control("theme-progress/style/style"));
      const choice = field.querySelector('[data-insp-option="Dots"]');
      if (choice) press(choice);
      else change(field.querySelector("select")!, "Dots");
      return action(get("[data-insp-host-save]"), "[data-insp-host-status]");
    }
    case "Pop-up style":
      await open("theme-popups");
      change(get(control("theme-popups/pop-up-frame/backdrop-darkness") + " input"), "43");
      return action(get("[data-insp-host-save]"), "[data-insp-host-status]");
    case "F3 Frame": case "Assigned header": case "Header padding": return p.header(door === "F3 Frame");
    case "F5 Rail": case "Page theme": {
      const spacing = get('#lg-theme-rail [data-theme-key="scales.spacing"]');
      if (door === "F5 Rail") return {
        press: async () => {
          change(spacing, "roomy");
          await vi.advanceTimersByTimeAsync(350); // the real debounce
        }, status: status("#lg-theme-canvas-status"),
      };
      change(spacing, "roomy");
      return action(get("#lg-variant-save"), "#lg-quote-ok");
    }
    case "Page frame": {
      change(get('[data-frame-key="header.tagline"]'), "New line");
      return action(get("#lg-variant-save"), "#lg-quote-ok");
    }
    case "Apply to this funnel":
      change(get("#lg-theme-preset-select"), "sample");
      return action(get("#lg-theme-preset-apply"), "#lg-quote-error");
    case "Rail save new": return action(get("#lg-theme-save-new"), "#lg-theme-canvas-status");
    case "Apply template": {
      await open("theme-templates");
      press(named("theme-templates", "All versions of this funnel"));
      const select = get(control("theme-templates/templates/this-funnel-uses") + " select");
      return { press: () => change(select, "81"), status: status("[data-theme-screen-status]") };
    }
    case "Dialog template": {
      press(get("#lg-tpl-apply-btn"));
      get("#lg-tpl-apply-variant").checked = false;
      get("#lg-tpl-apply-all").checked = true;
      get("#lg-tpl-apply-all").fire("change");
      press(document.querySelectorAll(".lg-tpl2-apply-card").find(b => b.textContent.includes("Alternate"))!);
      await settle();
      return action(get("#lg-tpl-apply-confirm-btn"), "#lg-tpl-apply-error");
    }
    default: {
      await open("theme-library");
      const line = '[data-insp-entry="theme-library"] [data-theme-screen-status]';
      if (door === "Preview theme" || door === "Preview inline" || door === "Preview version") {
        if (door === "Preview version") press(named("theme-library", "This version only"));
        press(named("theme-library", "Preview"));
        change(get(control("theme-library/preview/preview-this-funnel-in") + " select"), previewId);
        await settle();
        return action(named("theme-library", "Use this theme"), line);
      }
      if (door === "Assign theme") {
        const select = get(control("theme-library/this-funnel/theme") + " select");
        return { press: () => change(select, "sample"), status: status(line) };
      }
      if (door === "Library save new") return action(named("theme-library", "Save as a new theme"), line);
      press(named("theme-library", "Library"));
      press(named("theme-library", "Sample"));
      await settle();
      if (door === "Mixed header" || door === "Rename" || door === "Header name") change(get(control("theme-library/library/theme-name") + " input"), "Changed");
      if (door === "Mixed header") {
        await open("part-defaults");
        return p.header();
      }
      if (door === "Header name") return action(get("[data-insp-host-save]"), "[data-insp-host-status]");
      return action(named("theme-library", door), line);
    }
  }
}

function summary(p: Drive) {
  const { library, funnel, frame, template } = p.stored();
  return { themes: Object.values(library).map(({ name, looks, button_defaults }: any) => ({ name, looks, button_defaults })),
    funnel, frame, template };
}

async function race(which: Page, door: Door, first: string) {
  const frameEdit = which === "Quote" && ["F3 Frame", "Progress style", "Page frame", "Apply template", "Dialog template"].includes(door);
  const p = await page(which, door);
  const element = await p.element(frameEdit ? "header_row" : "answer_card");
  const other = await prepare(p, door);
  p.calls.length = p.replies.length = 0;
  p.queued.count = 0;
  p.pauseCommits();
  const actions = first === "element" ? [element, other] as const : [other, element] as const;
  await actions[0].press();
  await p.settle();
  const stalled = p.held();
  const before = p.calls.length;
  await actions[1].press();
  await p.settle();
  const overlap = p.calls.slice(before);
  p.release();
  await p.settle();
  const data = p.stored();
  const record = which === "Themes" ? data.library.sample : data.funnel;
  const message = JSON.stringify({ stored: summary(p), element: element.status(), [door]: other.status(),
    ...(door.startsWith("Board") && { board: p.board() }),
    ...(p.reloaded() && { reload: true, flash: p.flash() }), overlap, replies: p.replies });
  expect(stalled, message).toBe(1);
  if ((door === "Delete" && which === "Themes") || door === "Board delete") {
    expect.soft(record, message).toBeUndefined();
    if (door === "Delete" || first !== "element") expect.soft(element.status(), message).not.toMatch(/^Saved\./);
  } else {
    expect.soft(record?.looks, message).toMatchObject(frameEdit ? { header_row: { [fill]: "accent" } } : { answer_card: { [corners]: 8 } });
    expect.soft(element.status(), message).toBe("Saved.");
    switch (door) {
      case "F1 Save styling": expect.soft(record?.looks?.custom_styling, message).toBe(css); break;
      case "Board add": expect.soft(p.board().map(row => row.funnel_name), message).toContain("New funnel 1"); break;
      case "Board duplicate":
        expect.soft(p.board()[1]?.funnel_name, message).toBe("Synthetic (copy)");
        if (first === "element") expect.soft(JSON.parse(p.board()[1]?.theme_json ?? "{}").looks, message).toMatchObject({ answer_card: { [corners]: 8 } });
        break;
      case "Board rename": expect.soft(p.board()[0]?.funnel_name, message).toBe("Renamed"); break;
      case "Board move": expect.soft(p.board()[0]?.display_order, message).toBe(2); break;
      case "Board settings": expect.soft(p.board()[0]?.bot_check, message).toBe(1); break;
      case "Motion": expect.soft(record.dyn?.motion?.speed, message).toBe("quick"); break;
      case "Progress style": expect.soft(data.frame.progress?.style, message).toBe("dots"); break;
      case "Pop-up style": expect.soft(record.dyn?.popups?.backdrop, message).toBe(43); break;
      case "Mixed header":
        expect.soft(data.library.sample?.name, message).toBe("Changed");
        expect.soft(data.funnel.button_defaults?.padding_px, message).toBe(19);
        expect.soft(other.status(), message).toBe("Saved.");
        break;
      case "Assigned header": case "Header padding": expect.soft(record?.button_defaults?.padding_px, message).toBe(19); break;
      case "F3 Frame": expect.soft(data.frame.header?.row_height_px, message).toBe(33); break;
      case "Page frame": expect.soft(data.frame.header?.tagline, message).toBe("New line"); break;
      case "Apply template": case "Dialog template":
        expect.soft(data.template, message).toBe(81);
        expect.soft(data.frame.template, message).toBe("centered");
        break;
      case "F5 Rail": case "Page theme":
        expect.soft(record.scales?.spacing, message).toBe("roomy");
        expect.soft(p.replies.filter(reply => reply === "200 PUT funnels/" + FUNNEL + "/theme"), message).toHaveLength(2);
        break;
      case "Preview inline": expect.soft(data.funnel.scales?.spacing, message).toBe("roomy"); break;
      case "Preview version": {
        const id = p.versionTheme();
        expect.soft(data.library[id]?.name, message).toBe("Another");
        break;
      }
      case "Preview theme": case "Assign theme": case "Apply to this funnel": expect.soft(data.funnel.theme_id, message).toBe("sample"); break;
      case "Delete": expect.soft(data.library.sample, message).toBeUndefined(); break;
      case "Header name": case "Rename": expect.soft(data.library.sample?.name, message).toBe("Changed"); break;
      case "Copy": case "Top New theme": case "New theme": case "Rail save new": case "Library save new":
        expect.soft(Object.values(data.library), message).toContainEqual(expect.objectContaining({
          name: door === "Copy" ? "Sample (copy)" : door.endsWith("New theme") ? "New theme" : "Another",
        }));
    }
    if (["F1 Save styling", "Motion", "Header name", "Header padding", "Assigned header", "Pop-up style", "F3 Frame", "Progress style", "Page theme", "Page frame"].includes(door)) {
      expect.soft(other.status(), message).toBe("Saved.");
    }
  }

  // Canvas previews and template dry runs are read-only. The next save plan
  // or mutation must wait, even if the two writes would happen to commute.
  const started = overlap.filter(call =>
    !call.startsWith("GET ") && !call.endsWith("/preview") && !call.endsWith(" (dry run)"));
  expect.soft({ bothQueued: p.queued.count >= 2, started }, message).toEqual({ bothQueued: true, started: [] });
}

describe.each(["element", "other"] as const)("%s first", first => {
  it.each([...common, "Top New theme"] as const)("Themes · %s", door => race("Themes", door, first));
  it.each([...common, ...quote])("Quote · %s", door => race("Quote", door, first));
});

it("Move rewrites the engine on a classic funnel via the same queue", async () => {
  const p = await page("Quote", "Move");
  expect(p.document.querySelector("[data-look-save]")).toBeNull();
  p.calls.length = 0;
  press(p.get("[data-lg-looks-move-open]"));
  await p.settle();
  p.queued.count = 0;
  press(p.get("[data-lg-looks-move-confirm]"));
  await p.settle();
  const why = JSON.stringify({ stored: p.stored().funnel, says: p.get("[data-lg-looks-move-result]").textContent, calls: p.calls });
  expect(p.stored().funnel?.engine, why).toBe("dyn");
  expect(p.queued.count, why).toBeGreaterThan(0);
});

// F4. Park a plan *after* its read, so an unqueued Delete really can finish
// before the user's already-planned PATCH goes on the wire.
it("Themes · Delete during an element plan must not send a PATCH to a deleted theme or leave Saved.", async () => {
  const p = await page("Themes");
  const element = await p.element();
  const remove = await prepare(p, "Delete");
  const afterDelete: string[] = [];
  p.calls.length = 0;
  p.intercept.after = async url => {
    if (url.endsWith("/looks/plan")) await p.hold();
  };
  p.intercept.before = async (url, init) => {
    if (url.endsWith("/themes/sample") && init.method === "PATCH" && !p.stored().library.sample) afterDelete.push(url);
  };
  element.press();
  await p.settle();
  expect(p.held()).toBe(1);
  remove.press();
  await p.settle();
  p.release();
  await p.settle();
  const stored = p.stored().library;
  const why = JSON.stringify({ stored, says: element.status(), deletion: remove.status(), calls: p.calls });
  expect.soft(afterDelete, why).toEqual([]);
  expect.soft(stored.sample, why).toBeUndefined();
  expect.soft(element.status(), why).not.toMatch(/^Saved\./);
});

const deadline = 20_000;
const absent = /not (?:been )?(?:saved|stored|applied)|wasn't saved|didn't save|did not save|unchanged/i;
const unconfirmed = "We couldn't confirm the save. Reload to check.";
async function advance(p: Drive, milliseconds: number) {
  await vi.advanceTimersByTimeAsync(milliseconds);
  await p.settle();
}

it.each([25, 12])("F2 · Quote header · %i s read, limit each request separately", async seconds => {
  const p = await page("Quote");
  const header = await p.header();
  p.calls.length = 0;
  let finishWrite!: () => void;
  const write = new Promise<void>(resolve => { finishWrite = resolve; });
  p.intercept.after = async (url, init) => {
    if (!url.endsWith("/theme")) return;
    if (init.method === "PUT") await p.hold(write);
    else await p.hold();
  };
  header.press();
  await p.settle();
  expect(p.held()).toBe(1);
  expect(p.calls).toEqual(["GET funnels/" + FUNNEL + "/theme"]);
  await advance(p, 12_000);
  expect(header.status()).toBe("Saving…");
  if (seconds === 12) {
    p.release();
    await p.settle();
    expect(p.held()).toBe(1);
  }
  await advance(p, 8_000);
  const atLimit = header.status();
  await advance(p, seconds === 12 ? 4_000 : 5_000);
  p.release();
  finishWrite();
  await p.settle();
  const padding = p.stored().funnel.button_defaults?.padding_px;
  const why = JSON.stringify({ atLimit, final: header.status(), stored: padding ?? "unset", sent: p.calls });
  if (seconds === 25) {
    expect.soft(atLimit, why).toMatch(/time/i);
    expect.soft(p.calls.some(c => c.startsWith("PUT ")), why).toBe(false);
    expect.soft(padding, why).toBeUndefined();
    expect.soft(header.button.disabled, why).toBe(false);
  } else {
    expect.soft(atLimit, why).toBe("Saving…");
    expect.soft(header.status(), why).toBe("Saved.");
    expect.soft(padding, why).toBe(19);
  }
});

it("F2 · restoring the original 9 after the read timed out must not silently store 19", async () => {
  const p = await page("Quote", "Old padding");
  expect(p.stored().funnel.button_defaults.padding_px).toBe(9);
  const header = await p.header();
  p.calls.length = 0;
  p.intercept.after = async (url, init) => {
    if (url.endsWith("/theme") && (!init.method || init.method === "GET")) await p.hold();
  };
  header.press();
  await p.settle();
  expect(p.held()).toBe(1);
  await advance(p, deadline);
  const atLimit = header.status();
  change(header.input, "9");
  await advance(p, 5_000);
  p.release();
  await p.settle();
  const stored = p.stored().funnel.button_defaults.padding_px;
  const why = JSON.stringify({ atLimit, stored, shown: header.input.value, disabled: header.button.disabled, calls: p.calls });
  expect.soft(header.input.value, why).toBe("9");
  expect.soft(stored, why).toBe(9);
  expect.soft(p.calls.filter(call => call.startsWith("PUT ")), why).toEqual([]);
});

it("F7 · Quote frame Save cannot stay grey with Saving… for two minutes", async () => {
  const p = await page("Quote");
  const header = await p.header(true);
  p.calls.length = 0;
  p.intercept.before = async (url, init) => {
    if (url.endsWith("/frame") && init.method === "PUT") {
      await p.hold();
      throw new Error("Connection lost.");
    }
  };
  header.press();
  await p.settle();
  expect(p.held()).toBe(1);
  await advance(p, deadline - 1);
  expect(header.status()).toBe("Saving…");
  await advance(p, 1);
  const atLimit = header.status();
  await advance(p, 100_000);
  const why = JSON.stringify({ stored: p.stored().frame, atLimit, afterTwoMinutes: header.status(), disabled: header.button.disabled, calls: p.calls });
  expect.soft(atLimit, why).not.toBe("Saving…");
  expect.soft(header.status(), why).toMatch(absent);
  expect.soft(header.button.disabled, why).toBe(false);
  expect.soft(p.stored().frame.header.row_height_px, why).toBe(50);
  p.release();
  await p.settle();
});

describe.each([
  ["Themes", "Element"], ["Quote", "Element"], ["Themes", "Header padding"], ["Quote", "Header padding"],
  ["Quote", "F3 Frame"], ["Themes", "F1 Save styling"], ["Quote", "F1 Save styling"],
] as const)("%s · %s sent write at 20 s", (which, door) => {
  it.each(["stored", "not stored", "read fails"] as const)("%s", async outcome => {
    const p = await page(which);
    const action = door === "Element" ? await p.element() : await prepare(p, door);
    p.calls.length = 0;
    let writes = 0, checks = 0;
    p.intercept.before = async (url, init) => {
      if (init.method === "PATCH" || init.method === "PUT") {
        writes++;
        if (outcome === "not stored") {
          await p.hold();
          throw new Error("Connection lost.");
        }
      } else if (writes && (url.endsWith("/looks/plan") ||
        ((!init.method || init.method === "GET") &&
          /\/(themes\/sample|funnels\/[^/?]+(?:\/(theme|frame))?|quotes\/[^/?]+)(?:\?|$)/.test(url)))) {
        checks++;
        if (outcome === "read fails") throw new Error("Connection lost.");
      }
    };
    p.intercept.after = async (_url, init) => {
      if (init.method === "PATCH" || init.method === "PUT") await p.hold();
    };
    await action.press();
    await p.settle();
    expect(p.held()).toBe(1);
    await advance(p, deadline - 1);
    expect(action.status()).toBe("Saving…");
    expect(checks).toBe(0);
    await advance(p, 1);
    const saved = p.stored();
    const record = which === "Themes" ? saved.library.sample : saved.funnel;
    const [value, original, expected] = door === "Element" ? [record.looks?.answer_card?.[corners], undefined, 8] :
      door === "F3 Frame" ? [saved.frame.header.row_height_px, 50, 33] :
      door === "Header padding" ? [record.button_defaults?.padding_px, undefined, 19] :
      [record.looks?.custom_styling, undefined, css];
    const status = action.status();
    const why = JSON.stringify({ stored: value ?? "unset", says: status, checks, calls: p.calls });
    expect.soft(value, why).toBe(outcome === "not stored" ? original : expected);
    expect.soft(writes, why).toBe(1);
    expect.soft(checks, why).toBeGreaterThan(0);
    expect.soft(status, why).not.toMatch(/could not save/i);
    if (outcome === "stored") expect.soft(status, why).toBe("Saved.");
    if (outcome === "not stored") expect.soft(status, why).toMatch(absent);
    if (outcome === "read fails") expect.soft(status, why).toBe(unconfirmed);
    p.release();
    await p.settle();
    expect(action.status(), why).toBe(status);
  });
});

it.each(["Themes", "Quote"] as const)("%s · a late Save styling plan must never start the write", async which => {
  const p = await page(which);
  const styling = await prepare(p, "F1 Save styling");
  p.calls.length = 0;
  p.intercept.after = async url => {
    if (url.endsWith("/looks/plan")) await p.hold();
  };
  await styling.press();
  await p.settle();
  expect(p.calls).toEqual(["POST looks/plan"]);
  expect(p.held()).toBe(1);
  await advance(p, deadline);
  const atLimit = styling.status();
  await advance(p, 5_000);
  p.release();
  await p.settle();
  const saved = p.stored();
  const value = (which === "Themes" ? saved.library.sample : saved.funnel).looks?.custom_styling;
  const why = JSON.stringify({ stored: value ?? "unset", atLimit, final: styling.status(), calls: p.calls });
  expect.soft(atLimit, why).toMatch(/time/i);
  expect.soft(p.calls.filter(c => /^(PUT|PATCH) /.test(c)), why).toEqual([]);
  expect.soft(value, why).toBeUndefined();
  expect.soft(styling.status(), why).not.toBe("Saved.");
});

it("Quote · a timed-out theme PUT cannot continue to the frame PUT from the same element plan", async () => {
  const p = await page("Quote");
  const row = await p.element("header_row");
  p.calls.length = 0;
  p.intercept.after = async (url, init) => {
    if (url.endsWith("/theme") && init.method === "PUT") await p.hold();
  };
  row.press();
  await p.settle();
  expect(p.held()).toBe(1);
  await advance(p, deadline);
  const atLimit = row.status();
  p.release();
  await p.settle();
  const { funnel, frame } = p.stored();
  const why = JSON.stringify({ stored: { funnel, frame }, atLimit, final: row.status(), calls: p.calls });
  expect.soft(funnel.looks.header_row[fill], why).toBe("accent");
  expect.soft(frame.header.background_role, why).toBe("own_315478");
  expect.soft(p.calls.filter(call => call.startsWith("PUT ")), why).toEqual(["PUT funnels/" + FUNNEL + "/theme"]);
  const checks = p.calls.slice(2).filter(c => c.startsWith("GET ") || c === "POST looks/plan");
  expect.soft(checks, why).not.toHaveLength(0);
  expect.soft(row.status(), why).not.toMatch(/^Saved\.|Could not save/i);
});

it("Themes · a confirmation read that also times out needs the exact reload message", async () => {
  const p = await page("Themes");
  const card = await p.element();
  let sent = false;
  p.calls.length = 0;
  p.intercept.after = async (_url, init) => {
    if (init.method === "PATCH") sent = true;
    if (sent) await p.hold();
  };
  card.press();
  await p.settle();
  expect(p.held()).toBe(1);
  await advance(p, deadline);
  const atLimit = card.status();
  const confirming = p.held();
  await advance(p, deadline);
  const value = p.stored().library.sample.looks.answer_card[corners];
  const why = JSON.stringify({ stored: value, atLimit, final: card.status(), calls: p.calls });
  expect.soft(value, why).toBe(8);
  expect.soft(confirming, why).toBe(2);
  expect.soft(atLimit, why).not.toMatch(/could not save/i);
  expect.soft(card.status(), why).toBe(unconfirmed);
  p.release();
  await p.settle();
  expect(card.status(), why).toBe(unconfirmed);
});

