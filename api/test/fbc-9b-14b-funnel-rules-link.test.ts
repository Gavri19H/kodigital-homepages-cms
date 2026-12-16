import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { relative } from "node:path";
import { fileURLToPath } from "node:url";
import { compileFunction, runInNewContext } from "node:vm";
import { build } from "esbuild";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { RELOCATED_RULES_SCRIPT } from "../src/admin/leadgen/ui-rules-builder";
import { mintPublicId } from "../src/leadgen/ids";
import { miniDocument } from "./helpers/mini-dom";
import { call, createDb, env, hasSqlite, page, type SqliteDb } from "./helpers/x06-a2-sqlite";

const api = "/api/admin/leadgen";
type Entity = { id: number; public_id: string };
type Funnel = Entity & { variants: Entity[] };
type Quote = Entity & { funnels: Funnel[] };

async function seed(db: SqliteDb) {
  async function post<T = Entity>(path: string, body: unknown, status = 201): Promise<T> {
    const result = await call(db, "POST", api + path, body);
    expect(result.status, path + " " + JSON.stringify(result.json)).toBe(status);
    return result.json as T;
  }
  const quote = (name: string) => post<Quote>("/quotes", {
    quote_name: name, activity: "quote_funnel", verticals: ["finance"],
  });
  const attributed = await quote("Business loans");
  const selected = await quote("New applicants");
  const auction = await post("/auctions", { auction_name: "Lenders", quote_id: attributed.id, auction_type: "dynamic" });
  const funnel = await post<Funnel>(`/quotes/${selected.public_id}/funnels`, { funnel_name: "Returning applicants" });
  const experiment = await post(`/funnels/${funnel.public_id}/experiments`, { name: "Application paths" });
  await post(`/experiments/${experiment.public_id}/start`, {}, 200);
  const version = await post(`/variants/${funnel.variants[0]!.public_id}/fork`, {});
  const offer = await post("/offers", {
    offer_name: "Business lender", activity: "quote_funnel", vertical: "finance",
    conversion_tracking_method: "s2s_postback", offer_type: "cpc", placements: ["main"],
    calls_provider_api: true, bid_source: "response", cap_enabled: false,
  });
  const rulesPath = `/variants/${version.public_id}/rules`;
  const eligible = await post(rulesPath, { rule_type: "eligibility", rule_name: "Returning applicant", priority: 1 });
  const redirect = await post(rulesPath, {
    rule_type: "redirect_direct_offer", rule_name: "Show lender", priority: 2,
    target_offer_id: offer.id, redirect_pct: 100, redirect_show_seconds: 5, redirect_display: "banner",
  });
  return { attributed, selected, funnel, version, eligible, redirect, rulesPath, editor: `/admin/leadgen/auction/${auction.public_id}/edit` };
}

let db: SqliteDb;
let fixture: Awaited<ReturnType<typeof seed>>;

function editorPage(query: Record<string, string> = {}) {
  const params = new URLSearchParams({ ...query, inspector: "1" }).toString();
  return page(db, fixture.editor + "?" + params);
}

// Render the same D1 rows through the real UI router with the two pre-link
// modules. Keeping the other dependencies shared avoids a whole-page golden.
async function editorPageBeforeLink() {
  const cwd = fileURLToPath(new URL("../", import.meta.url));
  const original = await build({
    absWorkingDir: cwd, entryPoints: ["src/admin/leadgen/ui.ts"],
    bundle: true, platform: "node", format: "cjs", packages: "external", write: false,
    alias: { "cloudflare:workers": "./test/cloudflare-workers-shim.ts" },
    plugins: [{ name: "pre-link-auction-editor", setup(builder) {
      builder.onLoad({ filter: /\/admin\/leadgen\/ui-(auctions|rules-builder)\.ts$/ }, ({ path }) => ({
        contents: execFileSync("git", ["show", "6cd20e09:api/" + relative(cwd, path)], { cwd }),
        loader: "ts",
      }));
    } }],
  });
  const module = { exports: {} as typeof import("../src/admin/leadgen/ui") };
  compileFunction(original.outputFiles[0]!.text, ["module", "require"])(module, createRequire(import.meta.url));
  const response = await module.exports.leadgenUi.request(fixture.editor, {}, env(db));
  expect(response.status).toBe(200);
  return response.text();
}

// Execute the script delivered by the admin page. Every fetch goes back through
// the in-process admin router, including the normal variant-scoped rules read.
function mountEditor(html: string, beforeFetch?: (url: string) => Promise<void>) {
  const document = miniDocument(html);
  const script = document.querySelectorAll("script").find(el => el.textContent.includes("getElementById('lg-frr-root')"));
  if (!script) throw new Error("Missing funnel rules editor script");
  const requests: string[] = [];
  const pending: Promise<Response>[] = [];
  const fetch = (url: string, init: RequestInit = {}) => {
    const response = (async () => {
      if (beforeFetch) await beforeFetch(url);
      return admin.request(url, init, env(db));
    })();
    requests.push((init.method ?? "GET") + " " + url);
    pending.push(response);
    return response;
  };
  const timers: Array<() => void> = [];
  const enqueue = (fn: () => void) => timers.push(fn);
  const window = {
    location: new URL(fixture.editor, "http://localhost"), innerWidth: 1280,
    addEventListener() {}, removeEventListener() {}, setTimeout: enqueue, requestAnimationFrame: enqueue,
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    getComputedStyle: () => ({ getPropertyValue: () => "" }),
  };
  runInNewContext(script.textContent, { document, window, fetch, setTimeout: enqueue, URL, console });
  async function settle() {
    do {
      for (const timer of timers.splice(0)) timer();
      for (const res of await Promise.all(pending.splice(0))) expect(res.status).toBe(200);
      await new Promise<void>(resolve => setImmediate(resolve));
    } while (pending.length || timers.length);
    expect(requests.every(request => request.startsWith("GET "))).toBe(true);
  }
  const field = (name: string) => document.getElementById("lg-frr-" + name)!;
  function pick(name: string, value: string) {
    field(name).value = value;
    field(name).fire("change");
  }
  const ruleReads = () => requests.filter(request => request.endsWith("/rules"));
  return { document, field, pick, settle, ruleReads };
}

describe.skipIf(!hasSqlite)("funnel links to the existing Rules editor", () => {
  beforeAll(async () => {
    db = createDb();
    fixture = await seed(db);
    db.prepare("PRAGMA query_only = ON").run();
  });
  afterAll(() => db?.close());

  it("keeps the ordinary page bytes, its attributed quote and the legacy script for absent or ignored inputs", async () => {
    const ordinary = await editorPage();
    // #11 rebuilt the auction editor page itself (moved settings, Rules tab), so the 6cd20e09
    // baseline no longer applies; the ignored-input checks below still pin that the link adds nothing.
    const document = miniDocument(ordinary);
    expect(document.querySelector(".lg-atab.active")?.getAttribute("data-tab")).toBe("settings");
    expect(document.getElementById("lg-frr-quote")?.value).toBe(fixture.attributed.public_id);
    expect(ordinary.includes(RELOCATED_RULES_SCRIPT)).toBe(true);
    expect(ordinary).not.toContain("default_version_public_id");
    expect(ordinary).not.toContain("← Back to the funnel");
    expect(await editorPage({ tab: "settings", quote: fixture.attributed.public_id, version: "", back: "" })).toBe(ordinary);
    expect(await editorPage({ quote: mintPublicId("quote") })).toBe(ordinary);
  });

  it("opens the Rules tab, links back to the funnel, and shows the same saved rules as the manual picker", async () => {
    const { attributed, selected, funnel, version, eligible, redirect, rulesPath } = fixture;
    const back = `/admin/leadgen/quotes/${selected.public_id}/edit?variant=${version.public_id}#tab=funnel&funnel=${funnel.public_id}`;
    const html = await editorPage({ tab: "rules", quote: selected.public_id, version: version.public_id, back });
    const linked = mountEditor(html);
    await linked.settle();
    const doc = linked.document;
    expect(doc.querySelector(".lg-atab.active")?.getAttribute("data-tab")).toBe("rules");
    expect(doc.getElementById("lg-frr-root")?.closest(".lg-apanel")?.classList.contains("active")).toBe(true);
    const goBack = doc.querySelectorAll("a").find(a => a.textContent === "← Back to the funnel");
    expect(goBack?.getAttribute("href")).toBe(back);
    expect(doc.querySelector(".lg-editor-head a")).toBe(goBack);
    expect(html).toContain(`href="${back.replace("&", "&amp;")}"`);
    expect(doc.getElementById("lg-a-quote")?.value).toBe(String(attributed.id));
    expect(linked.field("quote").value).toBe(selected.public_id);
    expect(linked.field("funnel").value).toBe(funnel.public_id);
    expect(linked.field("variant").value).toBe(version.public_id);
    expect(linked.ruleReads()).toEqual(["GET " + api + rulesPath]);
    const table = linked.field("table-body");
    expect(table.children.map(row => row.getAttribute("data-rule-public-id"))).toEqual([eligible.public_id, redirect.public_id]);
    expect(doc.querySelector("[data-lg-frr-body]")?.hidden).toBe(false);
    const linkedList = table.innerHTML;

    const manual = mountEditor(await editorPage({ tab: "rules" }));
    await manual.settle();
    manual.pick("quote", selected.public_id);
    await manual.settle();
    manual.pick("funnel", funnel.public_id);
    manual.pick("variant", version.public_id);
    await manual.settle();
    expect(manual.field("table-body").innerHTML).toBe(linkedList);
    expect(manual.ruleReads()).toEqual(linked.ruleReads());

    linked.pick("quote", attributed.public_id);
    await linked.settle();
    linked.pick("quote", selected.public_id);
    await linked.settle();
    expect(linked.ruleReads()).toEqual(["GET " + api + rulesPath]);
    expect(doc.querySelector("[data-lg-frr-body]")?.hidden).toBe(true);
  });

  it.each(["unknown", "in a different quote"])("ignores a version that is %s", async kind => {
    const version = kind === "unknown" ? mintPublicId("funnel_variant") : fixture.attributed.funnels[0]!.variants[0]!.public_id;
    const editor = mountEditor(await editorPage({ tab: "rules", quote: fixture.selected.public_id, version }));
    await editor.settle();
    expect(editor.field("quote").value).toBe(fixture.selected.public_id);
    expect(editor.field("funnel").disabled).toBe(false);
    expect(editor.field("funnel").value).toBe("");
    expect(editor.field("variant").value).toBe("");
    expect(editor.ruleReads()).toEqual([]);
    expect(editor.document.querySelector("[data-lg-frr-body]")?.hidden).toBe(true);
  });

  it("opens a version of the attributed quote when the link names no listed quote", async () => {
    const funnel = fixture.attributed.funnels[0]!;
    const version = funnel.variants[0]!.public_id;
    const editor = mountEditor(await editorPage({ tab: "rules", quote: mintPublicId("quote"), version }));
    await editor.settle();
    expect(editor.field("quote").value).toBe(fixture.attributed.public_id);
    expect(editor.field("funnel").value).toBe(funnel.public_id);
    expect(editor.field("variant").value).toBe(version);
    expect(editor.ruleReads()).toEqual([`GET ${api}/variants/${version}/rules`]);
  });

  it("keeps the operator's quote if the originally linked quote finishes loading later", async () => {
    const { selected, version, attributed } = fixture;
    let release!: () => void;
    const held = new Promise<void>(resolve => { release = resolve; });
    const editor = mountEditor(await editorPage({ quote: selected.public_id, version: version.public_id }), async url => {
      if (url === `${api}/quotes/${selected.public_id}/funnels`) await held;
    });
    editor.pick("quote", attributed.public_id);
    try {
      await vi.waitFor(() => expect(editor.field("funnel").querySelectorAll("option").map(o => o.value)).toContain(attributed.funnels[0]!.public_id));
    } finally {
      release();
      await editor.settle();
    }
    expect(editor.field("quote").value).toBe(attributed.public_id);
    expect(editor.field("funnel").querySelectorAll("option").map(o => o.value)).toEqual(["", attributed.funnels[0]!.public_id]);
    expect(editor.field("variant").value).toBe("");
    expect(editor.ruleReads()).toEqual([]);
  });

  it("keeps the manually selected version's rules when the linked rules arrive later", async () => {
    const { selected, funnel, version, rulesPath } = fixture;
    let release!: () => void;
    const held = new Promise<void>(resolve => { release = resolve; });
    const editor = mountEditor(await editorPage({ tab: "rules", quote: selected.public_id, version: version.public_id }), async url => {
      if (url === api + rulesPath) await held;
    });
    const manualVersion = funnel.variants[0]!.public_id;
    try {
      await vi.waitFor(() => expect(editor.field("variant").value).toBe(version.public_id));
      editor.pick("variant", manualVersion);
      await vi.waitFor(() => expect(editor.document.querySelector("[data-lg-frr-body]")?.hidden).toBe(false));
    } finally {
      release();
      await editor.settle();
    }
    expect(editor.field("variant").value).toBe(manualVersion);
    expect(editor.field("table-body").children).toHaveLength(0);
    expect(editor.ruleReads()).toEqual(["GET " + api + rulesPath, `GET ${api}/variants/${manualVersion}/rules`]);
  });

  it("ignores return destinations outside the LeadGen admin path", async () => {
    const ordinary = await editorPage({ tab: "rules" });
    for (const back of [
      "https://other.example/admin/leadgen/quotes", "//other.example/admin/leadgen/quotes", "http://localhost/admin/leadgen/quotes",
      "quotes/example/edit", "/admin/settings", "/admin/leadgen-extra/quotes", "/admin/leadgen/../settings",
    ]) {
      expect((await editorPage({ tab: "rules", back })) === ordinary, back).toBe(true);
    }
  });
});
