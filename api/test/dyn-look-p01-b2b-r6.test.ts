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

// B2b F1 — Corners and Settings › Theme › Body text size belong to the same
// funnel. Keep the inspector open across the transition from saved theme to copy.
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

async function editor() {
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
  const writes: ThemeReply[] = [];
  async function request(url: string, init?: RequestInit) {
    openRequests++;
    try { return await answer(url, init); } finally { openRequests--; }
  }
  async function answer(url: string, init?: RequestInit) {
    const { ctx, promises } = ctxCapture();
    Object.assign(ctx, { exports: { PublicPage: { purgeTags: async () => ({ success: true }) } } });
    const response = await admin.request(url, init, environment, ctx);
    await Promise.all(promises);
    if (init?.method === "PUT" && url.split("?")[0] === themePath && response.status === 200) {
      writes.push(await response.clone().json<ThemeReply>());
    }
    return response;
  }
  async function readTheme() {
    const response = await request(themePath);
    expect(response.status).toBe(200);
    return response.json<ThemeReply>();
  }
  const initial = await readTheme();
  const savedId = initial.theme.theme_id;
  expect(savedId).toBeTruthy();
  expect(initial.own?.typography?.size).toBeUndefined();
  const boot = {
    funnel_public_id, selected_variant: variant_public_id, selected_variant_is_control: true,
    frame: await (await request(base + "/frame")).json(), sections: [],
  };
  const document = miniDocument(`<html><head></head><body>
    <div id="lg-quote-editor" data-funnel-public-id="${funnel_public_id}" data-variant-public-id="${variant_public_id}">
      <button id="lg-variant-save">Save</button><p id="lg-quote-ok" hidden></p><p id="lg-quote-error" hidden></p>
      ${renderTemplatesTabPanel(true, [], true)}
      ${renderThemesTabPanel(true)}
      <div data-insp-templates-host>${renderScreenHost({ live: true, sectionPublicId: null, quoteId: quote_id }, ["theme-frame", "theme-fonts"])}</div>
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
  field('[data-insp-screen="theme-fonts"]').click();
  await settle();

  // The shared Corners control feeds the editor's pending Templates theme.
  // Only the Themes-tab case also runs the rail's debounced autosave.
  function roundCorners() {
    const corners = field('[data-theme-key="scales.radius"]');
    corners.value = "round";
    corners.fire("input");
    corners.fire("change");
  }
  return {
    savedId, writes, roundCorners,
    async autosaveCorners() {
      window.location.hash = "#tab=themes";
      runInNewContext(field('[data-panel="themes"] script').textContent, scope);
      await settle();
      roundCorners();
      autosave();
      await settle();
      document.querySelector("[data-theme-copy-continue]")?.click();
      await settle();
      expect(writes.length).toBeGreaterThan(0);
      return readTheme();
    },
    bodySize(size: "Large" | "Small") {
      field(`[data-insp-control="theme-fonts/sizes/body-text-size"] [data-insp-option="${size}"]`).click();
    },
    async save() {
      const ok = field("#lg-quote-ok"), error = field("#lg-quote-error");
      ok.hidden = error.hidden = true;
      field("#lg-variant-save").click();
      await settle();
      expect(error.hidden, error.textContent).toBe(true);
      expect(ok.hidden).toBe(false);
      expect(ok.textContent).toMatch(/^Saved\.(?:\s|$)/);
      return readTheme();
    },
  };
}

function expectCopy({ theme }: ThemeReply, size?: "l" | "s") {
  expect({
    savedId: theme.theme_id,
    corners: theme.scales?.radius,
    bodySize: theme.typography?.size,
  }).toMatchObject({ savedId: undefined, corners: "round", ...(size && { bodySize: size }) });
}

async function saveSmallOnCopy(ui: Awaited<ReturnType<typeof editor>>) {
  const previous = ui.writes.length;
  ui.bodySize("Small");
  expectCopy(await ui.save(), "s");
  // A later repair must not mask a temporary switch back to the saved theme.
  for (const write of ui.writes.slice(previous)) expect(write.theme).not.toHaveProperty("theme_id");
}

it("same Save keeps Templates Corners and Theme body size together, including on the next panel Save", async () => {
  const ui = await editor();
  ui.roundCorners();
  ui.bodySize("Large");
  expectCopy(await ui.save(), "l");
  await saveSmallOnCopy(ui);
});

it("later Save keeps the copy made by a Templates-only Save", async () => {
  const ui = await editor();
  ui.roundCorners();
  expectCopy(await ui.save());
  await saveSmallOnCopy(ui);
});

it("Theme panel Save keeps the copy made by the Themes tab autosave", async () => {
  const ui = await editor();
  expectCopy(await ui.autosaveCorners());
  await saveSmallOnCopy(ui);
});

it("without a prior theme write, Theme panel Save keeps the saved theme and stores the funnel's own size", async () => {
  const ui = await editor();
  expect(ui.writes).toHaveLength(0);
  ui.bodySize("Small");
  const stored = await ui.save();
  expect(stored.theme.theme_id).toBe(ui.savedId);
  expect(stored.own?.typography?.size).toBe("s");
});
