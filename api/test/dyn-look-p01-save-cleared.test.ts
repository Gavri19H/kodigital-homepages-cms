// B1d · S0 ruling 1907. Changing the theme's button design clears the
// old fill preset without changing the operator's answer layout.
import { chromium } from "playwright";
import { expect, it, onTestFinished } from "vitest";
import admin from "../src/admin/router";
import { LEADGEN_THEMES_KV_KEY } from "../src/public/leadgen/designs/theme-store";
import type { LookSaveRequest } from "../src/public/leadgen/look/save";
import { leadgenPublicRouter } from "../src/public/leadgen/runtime-routes";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { FUNNEL, SEC, seed } from "./helpers/dyn-look-s6-apply";
import { ctxCapture, makeKvStub } from "./helpers/leadgen-analytics-harness";
import { addSite, env } from "./helpers/x06-a2-sqlite";

const theme = {
  id: "sample", name: "Sample",
  roles: { brand_primary: "#357", accent: "#568", page_bg: "#fff", card: "#eee", text: "#222", success: "#070", error: "#900" },
  typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
  controls: { field_height: "medium", button_size: "m", corners: "rounded" },
  button_style: { fill: "fill", layout: "list" },
};
const api = "/api/admin/leadgen";
const themePath = `${api}/themes/${theme.id}`;
const panel = { scope: "theme", targetId: theme.id, role: "button" };
const changes = { "box.fill.colour": "#B2D96F", "box.border.width": 4 };

async function fixture() {
  const db = seed();
  onTestFinished(() => db.close());
  const { kv, store } = makeKvStub();
  store.set(LEADGEN_THEMES_KV_KEY, JSON.stringify({ [theme.id]: theme }));
  db.prepare("UPDATE leadgen_funnels SET theme_json = ? WHERE public_id = ?")
    .run(JSON.stringify({ theme_id: theme.id }), FUNNEL);
  await markNewerEngine(db, FUNNEL);
  const bindings = { ...env(db), CACHE: kv };

  async function send(method: string, url: string, body?: unknown, headers?: Record<string, string>) {
    const { ctx, promises } = ctxCapture();
    Object.assign(ctx, { exports: { PublicPage: { purgeTags: async () => ({ success: true }) } } });
    const response = await admin.request(url, {
      method, headers: { Accept: "application/json", "Content-Type": "application/json", ...headers },
      body: JSON.stringify(body),
    }, bindings, ctx);
    await Promise.all(promises);
    const text = await response.text();
    expect(response.status, `${method} ${url} · ${text}`).toBe(200);
    return JSON.parse(text);
  }

  // Follow the panel's Save and reload calls. Forward the planner's request unchanged.
  async function saveButton() {
    const { requests } = await send("POST", api + "/looks/plan", { ...panel, changes });
    expect(requests).toMatchObject([{
      method: "PATCH", url: themePath, body: { button_style: { fill: null } },
    }]);
    for (const request of requests as LookSaveRequest[]) {
      await send(request.method, request.url, request.body, request.headers);
    }
  }
  return { db, bindings, store, send, saveButton };
}

it("B1d · Save and reload keep the fill, 4px border and list layout", async () => {
  const { send, saveButton } = await fixture();
  await saveButton();
  const { item } = await send("GET", themePath);
  expect(item.button_style).toEqual({ layout: "list" });
  expect(item.looks.button).toMatchObject(changes);
  const reopened = await send("POST", api + "/looks/plan", panel);
  expect(reopened.values).toMatchObject(changes);
});

it("B1d · the visitor sees the saved button fill without horizontal overflow at 390", async () => {
  const { db, bindings, saveButton } = await fixture();
  const next = { id: "next", question_id: "next", type: "ContinueButton", props: { label: "Continue" } };
  db.prepare(`UPDATE leadgen_sections SET content_json = json_insert(content_json, '$.components[#]', json(?))
    WHERE public_id = ?`).run(JSON.stringify(next), SEC.a);
  addSite(db, "visitor", "Example", "finance");
  db.prepare("INSERT INTO domains (site_id, hostname, status) VALUES ('visitor', 'visitor.example', 'active')").run();
  db.prepare(`INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled)
    SELECT 'visitor', quote_id, 1 FROM leadgen_funnels WHERE public_id = ?`).run(FUNNEL);
  await saveButton();

  // The public router reads the same database and KV as the theme editor.
  const visitor = { ...bindings, EDGE_INNER: "1" };
  const browser = await chromium.launch();
  onTestFinished(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(8000);
  await page.route("**/*", async route => {
    const url = new URL(route.request().url());
    if (url.origin !== "https://visitor.example" ||
      (url.pathname !== "/lg" && !url.pathname.startsWith("/lg/runtime/"))) return route.abort();
    const { ctx, promises } = ctxCapture();
    const response = await leadgenPublicRouter.request(url.href, { headers: { Cookie: "ko_sid=test" } }, visitor, ctx);
    await Promise.all(promises);
    await route.fulfill({ status: response.status, contentType: response.headers.get("content-type") ?? "text/plain",
      body: Buffer.from(await response.arrayBuffer()) });
  });
  expect((await page.goto("https://visitor.example/lg"))?.status()).toBe(200);
  const button = page.locator('#lg-funnel-root[data-lg-ready="1"] button[data-lg-continue][data-question-id="next"]');
  await button.waitFor({ state: "visible" });
  const drawn = await button.evaluate(node => {
    const doc = node.ownerDocument;
    const view = doc.defaultView!;
    return { fill: view.getComputedStyle(node).backgroundColor,
      scrollWidth: doc.documentElement.scrollWidth, innerWidth: view.innerWidth };
  });
  expect(drawn.fill).toBe("rgb(178, 217, 111)");
  expect(drawn.innerWidth).toBe(390);
  expect(drawn.scrollWidth).toBeLessThanOrEqual(drawn.innerWidth);
}, 30_000);

// Raw KV value after this partial, non-clearing PATCH on 4e0a0206d.
const outlineBytes = '{"sample":{"id":"sample","name":"Sample","roles":{"brand_primary":"#357","accent":"#568","page_bg":"#fff","card":"#eee","text":"#222","success":"#070","error":"#900"},"typography":{"headline_font":"Inter","body_font":"Inter","base_px":16},"controls":{"field_height":"medium","button_size":"m","corners":"rounded"},"button_style":{"fill":"outline","layout":"list"}}}';

it("B1d · a partial PATCH without nulls preserves the saved record bytes", async () => {
  const { send, store } = await fixture();
  await send("PATCH", themePath, { button_style: { fill: "outline" } });
  expect(store.get(LEADGEN_THEMES_KV_KEY)).toBe(outlineBytes);
});
