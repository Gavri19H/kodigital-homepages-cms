import { readFileSync } from "node:fs";
import { setImmediate as turn } from "node:timers/promises";
import { runInNewContext } from "node:vm";
import { afterAll, beforeAll, expect, it, onTestFinished } from "vitest";
import { snapshotToSql } from "../scripts/dyn-guard/seed-sql";
import { renderScreenHost, screenHostScript } from "../src/admin/leadgen/inspector/screen-host";
import { themeScreenClientScript } from "../src/admin/leadgen/inspector/spec/screens-theme";
import { studioRecordsScript } from "../src/admin/leadgen/inspector/studio-records";
import { QUOTE_EDITOR_SCRIPT_V2 } from "../src/admin/leadgen/quotes-tabs/funnel";
import { renderTemplatesTabPanel } from "../src/admin/leadgen/quotes-tabs/templates";
import { renderThemesTabPanel } from "../src/admin/leadgen/quotes-tabs/themes";
import admin from "../src/admin/router";
import { ctxCapture, makeKvStub } from "./helpers/leadgen-analytics-harness";
import { miniDocument, MiniNode } from "./helpers/mini-dom";
import { PROD_CONFIG_DIR } from "./helpers/prod-config-fixture";
import { createDb, env } from "./helpers/x06-a2-sqlite";

// The r6 in-memory editor runs against a fresh database per test. Reopening
// creates a new document and new client state over the same admin routes.
const seed = snapshotToSql(PROD_CONFIG_DIR);
/** The page is quiet: no request is open for a few turns. A version tag is a hash, so an answer takes more than one turn. */
let openRequests = 0;
async function settle() {
  for (let quiet = 0; quiet < 5; quiet = openRequests ? 0 : quiet + 1) await turn();
}
const properties: PropertyDescriptorMap = {
  firstElementChild: { get(this: MiniNode) { return this.children[0] ?? null; } },
  options: { get(this: MiniNode) { return this.querySelectorAll("option"); } },
  type: {
    get(this: MiniNode) { return this.getAttribute("type") ?? ""; },
    set(this: MiniNode, value: string) { this.setAttribute("type", value); },
  },
  dispatchEvent: { value(this: MiniNode, event: Event) { return !this.fire(event.type).defaultPrevented; } },
};
beforeAll(() => {
  for (const [name, descriptor] of Object.entries(properties)) {
    Object.defineProperty(MiniNode.prototype, name, { configurable: true, ...descriptor });
  }
});
afterAll(() => {
  for (const name of Object.keys(properties)) Reflect.deleteProperty(MiniNode.prototype, name);
});

type ThemeReply = {
  theme: { theme_id?: string; scales?: { radius?: string }; typography?: { size?: string } };
  own?: { typography?: { size?: string } };
};
type FrameReply = {
  frame_config: { header?: { tagline?: string }; mobile?: { side_margin_px?: number } };
};

const tagline = "A new heading for this funnel";
const pickerSelector = '[data-insp-control="theme-library/this-funnel/theme"] select';
const sizeSelector = '[data-insp-control="theme-fonts/sizes/body-text-size"]';

function fixture(emptyFrameReply = false) {
  const db = createDb();
  onTestFinished(() => db.close());
  (db.exec as (sql: string) => void)(seed);
  const environment = env(db);
  const { kv, store } = makeKvStub();
  store.set("lg-funnel-themes", readFileSync(PROD_CONFIG_DIR + "/kv/lg-funnel-themes.json", "utf8"));
  environment.CACHE = Object.assign(kv, {
    async getWithMetadata(key: string) { return { value: store.get(key) ?? null, metadata: null }; },
  });
  const { quote_id, funnel_public_id, variant_public_id } = db.prepare(`
    SELECT f.quote_id, f.public_id AS funnel_public_id, v.public_id AS variant_public_id
    FROM leadgen_funnels f JOIN leadgen_funnel_variants v ON v.funnel_id = f.id
    WHERE json_type(f.theme_json, '$.theme_id') = 'text' AND v.status = 'active' AND v.variant_label = 'A'
    ORDER BY f.id LIMIT 1
  `).get() as { quote_id: number; funnel_public_id: string; variant_public_id: string };
  const base = "/api/admin/leadgen/funnels/" + funnel_public_id;
  const themePath = base + "/theme";
  const framePath = base + "/frame";
  const themeWrites: (string | undefined)[] = [];
  const frameReplies: number[] = [];
  async function request(url: string, init?: RequestInit) {
    openRequests++;
    try { return await answer(url, init); } finally { openRequests--; }
  }
  async function answer(url: string, init?: RequestInit) {
    const { ctx, promises } = ctxCapture();
    Object.assign(ctx, { exports: { PublicPage: { purgeTags: async () => ({ success: true }) } } });
    const response = await admin.request(url, init, environment, ctx);
    await Promise.all(promises);
    const path = url.split("?")[0];
    if (init?.method === "PUT" && path === themePath) {
      themeWrites.push(JSON.parse(String(init.body)).theme_json?.theme_id);
    }
    if (init?.method === "PUT" && path === framePath) {
      // Change only the acknowledgement of a write the real handler accepted.
      const reply = emptyFrameReply && response.ok ? new Response(null, { status: 204 }) : response;
      frameReplies.push(reply.status);
      return reply;
    }
    return response;
  }
  async function read<T>(path: string) {
    const response = await request(path);
    expect(response.status).toBe(200);
    return response.json<T>();
  }
  const readTheme = () => read<ThemeReply>(themePath);
  const readFrame = () => read<FrameReply>(framePath);

  async function open() {
    const boot = {
      funnel_public_id, selected_variant: variant_public_id, selected_variant_is_control: true,
      frame: await readFrame(), sections: [],
    };
    const document = miniDocument(`<html><head></head><body>
      <div id="lg-quote-editor" data-funnel-public-id="${funnel_public_id}" data-variant-public-id="${variant_public_id}">
        <button id="lg-variant-save">Save</button><p id="lg-quote-ok" hidden></p><p id="lg-quote-error" hidden></p>
        ${renderTemplatesTabPanel(true, [], true)}
        ${renderThemesTabPanel(true)}
        <div data-insp-templates-host>${renderScreenHost({ live: true, sectionPublicId: null, quoteId: quote_id }, ["theme-frame", "theme-fonts", "theme-library"])}</div>
        <script id="lg-quote-data" type="application/json">${JSON.stringify(boot)}</script>
      </div></body></html>`);
    // Let the Themes script announce its own successful PUT to the other islands.
    Object.assign(document, {
      createEvent: () => ({
        initCustomEvent(type: string, _bubbles: boolean, _cancelable: boolean, detail: unknown) {
          Object.assign(this, { type, detail });
        },
      }),
      dispatchEvent(event: { type: string; detail: unknown }) { return !document.root.fire(event.type, event).defaultPrevented; },
    });
    let autosave: () => void;
    const window = {
      __LG_INSPECTOR__: undefined as { collectOwners(): { owner: string }[] } | undefined,
      Event, confirm: () => true, addEventListener() {}, clearTimeout() {},
      setTimeout(fn: () => void, ms: number) { if (ms === 350) autosave = fn; return 1; },
      location: { hash: "#tab=templates", search: "?inspector=2&funnel=" + funnel_public_id },
    };
    const scope = { window, document, Event, FormData, URLSearchParams, setTimeout: window.setTimeout, clearTimeout: window.clearTimeout, fetch: request };
    const field = (selector: string) => document.querySelector(selector)!;
    runInNewContext(QUOTE_EDITOR_SCRIPT_V2, scope);
    runInNewContext(field('[data-panel="templates"] script').textContent, scope);
    runInNewContext([themeScreenClientScript("theme"), studioRecordsScript(), screenHostScript(false)].join("\n;\n"), scope);
    await settle();
    async function screen(name: "fonts" | "library" | "frame") {
      field(`[data-insp-screen="theme-${name}"]`).click();
      await settle();
    }
    // Load the original saved record before any writer changes the assignment.
    await screen("fonts");

    function edit(selector: string, value: string) {
      const node = field(selector);
      node.value = value;
      node.fire("input");
      node.fire("change");
    }
    async function save() {
      const ok = field("#lg-quote-ok"), error = field("#lg-quote-error");
      const button = field("#lg-variant-save");
      expect(button.disabled).toBe(false);
      button.click();
      await settle();
      expect(button.disabled).toBe(false);
      return { success: ok.hidden ? null : ok.textContent, error: error.hidden ? null : error.textContent };
    }
    function bodySize(size: "Small" | "Large") {
      const button = field(`${sizeSelector} [data-insp-option="${size}"]`);
      expect(button.disabled).toBe(false);
      button.click();
      expect(button.getAttribute("aria-pressed")).toBe("true");
    }
    async function picker() {
      await screen("library");
      const select = field(pickerSelector);
      expect(select.disabled).toBe(false);
      return select;
    }
    return {
      field, screen, edit, save, picker, bodySize,
      editTagline() { edit('[data-panel="templates"] [data-frame-key="header.tagline"]', tagline); },
      /** The page asks before a whole theme of the funnel's own goes. */
      replaceOwn() { document.querySelectorAll("[data-lg-own-values] button").find(button => button.textContent === "Replace it")!.click(); },
      pending() { return window.__LG_INSPECTOR__!.collectOwners().map(change => change.owner); },
      async copyTheme(writer: "Templates" | "Themes") {
        if (writer === "Themes") {
          window.location.hash = "#tab=themes";
          runInNewContext(field('[data-panel="themes"] script').textContent, scope);
          await settle();
        }
        edit('[data-theme-key="scales.radius"]', "round");
        if (writer === "Templates") {
          expect(await save()).toEqual(saved);
        } else {
          autosave();
          await settle();
          document.querySelector("[data-theme-copy-continue]")?.click();
          await settle();
          window.location.hash = "#tab=templates";
        }
        const copy = await readTheme();
        expect(copy.theme.theme_id).toBeUndefined();
        expect(copy.theme.scales?.radius).toBe("round");
      },
    };
  }
  async function otherTab() {
    const original = (await readTheme()).theme.theme_id;
    const { items } = await read<{ items: { id: string }[] }>("/api/admin/leadgen/themes");
    const id = items.find(item => item.id !== original)!.id;
    const response = await request(themePath, {
      method: "PUT", headers: { "content-type": "application/json" },
      body: JSON.stringify({ theme_json: { theme_id: id } }),
    });
    expect(response.ok).toBe(true);
    expect((await readTheme()).theme.theme_id).toBe(id);
    return id;
  }
  return { open, otherTab, readTheme, readFrame, themeWrites, frameReplies };
}

const saved = { success: expect.stringMatching(/^Saved\.(?:\s|$)/), error: null };

// W-d. Drive the library select itself. A direct PUT would simulate W-e.
async function pickAnotherTheme(priorCopy: "none" | "Templates" | "Themes" = "none") {
  const app = fixture();
  const ui = await app.open();
  const original = (await app.readTheme()).theme.theme_id;
  expect(original).toBeTruthy();
  if (priorCopy !== "none") {
    // W-a/W-b use the top Save for the Templates theme. W-c uses the
    // Themes tab's own debounce. Check the open owner follows each copy.
    await ui.copyTheme(priorCopy);
    ui.bodySize("Large");
    expect(await ui.save()).toEqual(saved);
    const copy = await app.readTheme();
    expect(copy.theme).toMatchObject({ scales: { radius: "round" }, typography: { size: "l" } });
    expect(app.themeWrites).not.toContain(original);
  }
  const picker = await ui.picker();
  if (priorCopy === "none") expect(picker.value).toBe(original);
  const picked = picker.querySelectorAll("option").find(option => option.value && option.value !== original)!.value;
  const start = app.themeWrites.length;
  picker.value = picked;
  picker.fire("change");
  await settle();
  if (priorCopy !== "none") { ui.replaceOwn(); await settle(); }
  const assigned = await app.readTheme();
  expect(assigned.theme.theme_id).toBe(picked);
  expect(assigned.own?.typography?.size).toBeUndefined();
  await ui.screen("fonts");
  async function saveSize(size: "Small" | "Large", withTagline = false) {
    ui.bodySize(size);
    if (withTagline) ui.editTagline();
    const notice = await ui.save();
    const stored = await app.readTheme();
    // Check every assignment as well as the final GET so a repair cannot
    // conceal a temporary switch back. Let the next Save run even on failure.
    expect.soft(notice).toEqual(saved);
    expect.soft(stored.theme.theme_id).toBe(picked);
    expect.soft(stored.own?.typography?.size).toBe(size === "Small" ? "s" : "l");
    for (const id of app.themeWrites.slice(start)) expect.soft(id).toBe(picked);
  }
  return { app, picked, saveSize };
}

it.each(["none", "Templates", "Themes"] as const)(
  "1 · Settings picker and Body text size survive Save and reload (prior copy %s)",
  async prior => {
    const { app, picked, saveSize } = await pickAnotherTheme(prior);
    await saveSize("Small");
    const reopened = await app.open();
    expect.soft(reopened.field(sizeSelector + ' [data-insp-option="Small"]').getAttribute("aria-pressed")).toBe("true");
    expect((await reopened.picker()).value).toBe(picked);
  },
);

it("2 · the same Save also stores the Templates tagline", async () => {
  const { app, saveSize } = await pickAnotherTheme();
  await saveSize("Small", true);
  expect((await app.readFrame()).frame_config.header?.tagline).toBe(tagline);
});

it("3 · another size edit saves on the same page after the picker and first Save", async () => {
  const { saveSize } = await pickAnotherTheme();
  await saveSize("Small");
  await saveSize("Large");
});

it("4 · a theme assigned in another tab refuses only Theme and still saves the Templates tagline", async () => {
  const app = fixture();
  const ui = await app.open();
  const external = await app.otherTab();
  ui.bodySize("Small");
  ui.editTagline();
  const notice = await ui.save();
  expect(notice.success).toBeNull();
  expect(notice.error).toMatch(/\btheme\b/i);
  expect(notice.error).toMatch(/\b(changed|switched|reassigned|different theme|another theme)\b/i);
  expect(ui.pending()).toContain("theme");
  const stored = await app.readTheme();
  expect(stored.theme.theme_id).toBe(external);
  expect(stored.own?.typography?.size).toBeUndefined();
  expect(app.themeWrites).toEqual([external]);
  expect.soft((await app.readFrame()).frame_config.header?.tagline).toBe(tagline);
  expect(notice.error).not.toMatch(/Templates|layout/i);
});

it("5 · Settings Page frame accepts an empty 204 and clears the phone margin edit", async () => {
  const app = fixture(true);
  const ui = await app.open();
  await ui.screen("frame");
  ui.edit('[data-insp-control="theme-frame/background/content-area/side-margin-on-phones"] input', "17");
  expect(ui.pending()).toContain("frame");
  const notice = await ui.save();
  expect(app.frameReplies).toEqual([204]);
  expect((await app.readFrame()).frame_config.mobile?.side_margin_px).toBe(17);
  expect.soft(notice).toEqual(saved);
  expect(ui.pending()).not.toContain("frame");
});
