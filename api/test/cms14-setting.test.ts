// #14 stream C: the per-funnel setting "Show earlier answers in later boxes"
// (leadgen_funnels.show_prior_answers, page key dyn.prior_answers).
// C1 migration · C2 types · C3 save + copy · C4 tick box · C5 page settings.
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { onPublicChange } from "../src/edge/public-change";
import type { Env } from "../src/env";
import { mintPublicId } from "../src/leadgen/ids";
import { PUBLISH_EDITOR_SCRIPT, QUOTE_EDITOR_SCRIPT } from "../src/admin/leadgen/quotes-tabs/funnel";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { buildPublicConfig } from "../src/public/leadgen/config-dto";
import { usesDynamic } from "../src/public/leadgen/dynamic/registry";
import { makeResolved } from "./helpers/leadgen-analytics-harness";
import { MiniNode, miniDocument } from "./helpers/mini-dom";
import { addSite, call, createDb, env as sqliteEnv, page, type SqliteDb } from "./helpers/x06-a2-sqlite";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";

vi.mock("../src/edge/public-change", () => ({ onPublicChange: vi.fn() }));

const api = "/api/admin/leadgen";
let db: SqliteDb;
let env: Env;
let background: Promise<unknown>[];
const ctx = {
  waitUntil(p: Promise<unknown>) { background.push(p); },
  passThroughOnException() {}, props: {}, exports: {},
};

// Same seeding as test/edge-purge-leadgen-quotes.test.ts.
function seedQuote() {
  const publicId = mintPublicId("quote");
  const id = Number(db.prepare(`INSERT INTO leadgen_quotes (public_id, quote_name, activity, verticals_json, status)
    VALUES (?, 'Life quote', 'quote_funnel', '["life"]', 'active')`).run(publicId).lastInsertRowid);
  const funnelId = Number(db.prepare(`INSERT INTO leadgen_funnels (public_id, quote_id, funnel_name, status)
    VALUES (?, ?, 'Life funnel', 'active')`).run(mintPublicId("funnel"), id).lastInsertRowid);
  const variantId = Number(db.prepare(`INSERT INTO leadgen_funnel_variants (public_id, funnel_id, status)
    VALUES (?, ?, 'active')`).run(mintPublicId("funnel_variant"), funnelId).lastInsertRowid);
  db.prepare("UPDATE leadgen_quotes SET default_funnel_id = ? WHERE id = ?").run(funnelId, id);
  db.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, slug, enabled) VALUES ('Site-A', ?, NULL, 1)").run(id);
  return { id, publicId, funnelId, variantId };
}
let quote: ReturnType<typeof seedQuote>;

async function write(method: string, path: string, body?: unknown) {
  const response = await admin.request(api + "/" + path, {
    method, headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  }, env, ctx);
  await Promise.all(background);
  return response;
}
const patch = (body: unknown) => write("PATCH", "funnels/" + quote.funnelId, body);
const setting = (id = quote.funnelId) =>
  (db.prepare("SELECT show_prior_answers AS v FROM leadgen_funnels WHERE id = ?").get(id) as { v: number }).v;
const version = () =>
  (db.prepare("SELECT content_version AS v FROM leadgen_funnel_variants WHERE id = ?").get(quote.variantId) as { v: number }).v;
const purges = () => vi.mocked(onPublicChange).mock.calls.length;

beforeEach(() => {
  db = createDb();
  env = sqliteEnv(db);
  background = [];
  const cache = new Map<string, string>();
  Object.assign(env.CACHE, {
    async get(key: string) { return cache.get(key) ?? null; },
    async put(key: string, value: string) { cache.set(key, value); },
    async delete(key: string) { cache.delete(key); },
    async list({ prefix }: { prefix: string }) {
      return { keys: [...cache.keys()].filter(k => k.startsWith(prefix)).map(name => ({ name })), list_complete: true };
    },
  });
  addSite(db, "Site-A", "Site-A", "health");
  quote = seedQuote();
  vi.mocked(onPublicChange).mockReset().mockResolvedValue(undefined);
});
afterEach(async () => { await Promise.all(background); db.close(); vi.restoreAllMocks(); });

describe("C1 migration 0095", () => {
  it("an INSERT without the column stores 0, never NULL, and no funnel starts on", () => {
    expect(setting()).toBe(0);
    const cols = db.prepare("PRAGMA table_info(leadgen_funnels)").all() as Array<{ name: string; notnull: number; dflt_value: string }>;
    expect(cols.find(c => c.name === "show_prior_answers")).toMatchObject({ notnull: 1, dflt_value: "0" });
    expect(db.prepare("SELECT COUNT(*) AS n FROM leadgen_funnels WHERE show_prior_answers <> 0").get()).toEqual({ n: 0 });
    expect(() => db.prepare("UPDATE leadgen_funnels SET show_prior_answers = NULL").run()).toThrow();
  });
});

describe("C2 + C3 save", () => {
  beforeEach(() => markNewerEngine(db, quote.funnelId)); // CR-S2-6: showing earlier answers (dyn.prior_answers) is a newer-engine feature
  it.each([[true, 1], [1, 1]])("PATCH {show_prior_answers: %s} stores 1, bumps the version, purges once and returns 1", async (value, stored) => {
    const v0 = version();
    const res = await patch({ show_prior_answers: value });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { show_prior_answers: number }).show_prior_answers).toBe(1);
    expect(setting()).toBe(stored);
    expect(version()).toBe(v0 + 1);
    expect(purges()).toBe(1);
    expect(vi.mocked(onPublicChange).mock.calls[0]![2].tags).toContain(`quote:site-a:${quote.publicId.toLowerCase()}`);
  });

  it.each([[false], [0]])("turning it off (%s) stores 0 and returns 0 (never undefined)", async value => {
    await patch({ show_prior_answers: true });
    vi.mocked(onPublicChange).mockClear();
    const v0 = version();
    const res = await patch({ show_prior_answers: value });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { show_prior_answers: unknown }).show_prior_answers).toBe(0);
    expect(setting()).toBe(0);
    expect(version()).toBe(v0 + 1);
    expect(purges()).toBe(1);
  });

  it.each(["yes", "1", null, 2, {}, []])("PATCH {show_prior_answers: %j} is a 400 and writes nothing", async value => {
    const v0 = version();
    const res = await patch({ show_prior_answers: value });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ fields: { show_prior_answers: "Show earlier answers must be on or off" } });
    expect(setting()).toBe(0);
    expect(version()).toBe(v0);
    expect(purges()).toBe(0);
  });

  it("a bad value next to a good name change writes nothing", async () => {
    expect((await patch({ funnel_name: "Changed", show_prior_answers: "yes" })).status).toBe(400);
    expect(db.prepare("SELECT funnel_name FROM leadgen_funnels WHERE id = ?").get(quote.funnelId)).toEqual({ funnel_name: "Life funnel" });
  });

  it("off -> off writes nothing: no bump, no purge", async () => {
    const v0 = version();
    expect((await patch({ show_prior_answers: false })).status).toBe(200);
    expect(version()).toBe(v0);
    expect(purges()).toBe(0);
  });

  it("the same value again writes nothing: no bump, no purge, no change to the row", async () => {
    await patch({ show_prior_answers: true });
    vi.mocked(onPublicChange).mockClear();
    const v0 = version();
    const row = db.prepare("SELECT * FROM leadgen_funnels WHERE id = ?").get(quote.funnelId);
    const res = await patch({ show_prior_answers: true });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { show_prior_answers: number }).show_prior_answers).toBe(1);
    expect(version()).toBe(v0);
    expect(purges()).toBe(0);
    expect(db.prepare("SELECT * FROM leadgen_funnels WHERE id = ?").get(quote.funnelId)).toEqual(row);
  });

  it("a pixel-only PATCH leaves the setting alone (on stays on, off stays off), and the setting leaves the pixel alone", async () => {
    expect((await patch({ meta_pixel_id: "123456789012345" })).status).toBe(200);
    expect(setting()).toBe(0);
    await patch({ show_prior_answers: true });
    expect((await patch({ meta_pixel_id: "999999999" })).status).toBe(200);
    expect(setting()).toBe(1);
    expect(await patch({ show_prior_answers: false }).then(r => r.status)).toBe(200);
    expect(db.prepare("SELECT meta_pixel_id AS p, show_prior_answers AS s FROM leadgen_funnels WHERE id = ?").get(quote.funnelId))
      .toEqual({ p: "999999999", s: 0 });
  });

  it("changing both at once writes both with one bump and one purge", async () => {
    const v0 = version();
    expect((await patch({ meta_pixel_id: "123456789012345", show_prior_answers: true })).status).toBe(200);
    expect(db.prepare("SELECT meta_pixel_id AS p, show_prior_answers AS s FROM leadgen_funnels WHERE id = ?").get(quote.funnelId))
      .toEqual({ p: "123456789012345", s: 1 });
    expect(version()).toBe(v0 + 1);
    expect(purges()).toBe(1);
  });

  it("a name change alone does not touch the setting or bump the version", async () => {
    await patch({ show_prior_answers: true });
    const v0 = version();
    expect((await patch({ funnel_name: "Renamed" })).status).toBe(200);
    expect(setting()).toBe(1);
    expect(version()).toBe(v0);
  });

  it("a copied funnel starts with the setting off", async () => {
    await patch({ show_prior_answers: true });
    const res = await write("POST", `funnels/${quote.funnelId}/duplicate`, {});
    expect(res.status).toBe(201);
    const copy = await res.json() as { id: number; show_prior_answers: number };
    expect(copy.id).not.toBe(quote.funnelId);
    expect(copy.show_prior_answers).toBe(0);
    expect(setting(copy.id)).toBe(0);
    expect(setting()).toBe(1);
  });
});

describe("C5 page settings", () => {
  // The harness's row, with real-shaped public ids (as test/dyn-g-f1-show-when.test.ts does).
  const resolvedFunnel = () => {
    const resolved = makeResolved([{ public_id: "lgs_01JF100000000000000000000S", content_version: 1 }]);
    resolved.quote.public_id = "lgq_01JF100000000000000000000Q";
    resolved.funnel.public_id = "lgf_01JF100000000000000000000F";
    resolved.variant.public_id = "lgn_01JF100000000000000000000V";
    return resolved;
  };
  const build = (row?: Record<string, unknown>) => {
    const resolved = resolvedFunnel();
    if (row) Object.assign(resolved.funnel, row);
    return buildPublicConfig(resolved, getFunnelDesign());
  };

  it("a row with 1 gives dyn.prior_answers === true and makes the page an add-on page", () => {
    const config = build({ show_prior_answers: 1 });
    expect((config as { dyn?: { prior_answers?: unknown } }).dyn?.prior_answers).toBe(true);
    expect(usesDynamic(config)).toBe(true);
  });

  it("a row with 1 keeps the funnel's other dyn keys", () => {
    const resolved = resolvedFunnel();
    Object.assign(resolved.funnel, { show_prior_answers: 1 });
    (resolved as { dyn?: unknown }).dyn = { zip_town: { show_town_under: true } };
    const config = buildPublicConfig(resolved, getFunnelDesign()) as { dyn?: Record<string, unknown> };
    expect(config.dyn).toEqual({ zip_town: { show_town_under: true }, prior_answers: true });
  });

  it.each([
    ["0", { show_prior_answers: 0 }],
    ["a missing column", undefined],
    ['the string "1"', { show_prior_answers: "1" }],
    ["null", { show_prior_answers: null }],
    ["true", { show_prior_answers: true }],
  ])("%s leaves the config exactly as before: no dyn key, no prior_answers anywhere", (_n, row) => {
    const config = build(row);
    const json = JSON.stringify(config);
    expect(json).not.toContain("prior_answers");
    expect("dyn" in config).toBe(false);
    expect(usesDynamic(config)).toBe(usesDynamic(build()));
    expect(json).toBe(JSON.stringify(build()));
  });

  // The byte-for-byte comparison with the base code runs in the proof replay (P2/J6), outside this public repo.
});

// ---- C4: the tick box and the island ----------------------------------------
describe("C4 tick box", () => {
  type Row = { id: number; public_id: string };
  let quotePub: string;
  let funnelPub: string;
  let editorPath: string;

  async function save(method: string, path: string, body: unknown) {
    const r = await call(db, method, path, body);
    expect(r.status, path + JSON.stringify(r.json)).toBeLessThan(300);
    return r.json;
  }
  beforeEach(async () => {
    const created = await save("POST", api + "/quotes", { quote_name: "Coverage", activity: "quote_funnel", verticals: ["life"] });
    quotePub = (created as unknown as Row).public_id;
    funnelPub = ((created.funnels as Array<Row>)[0]!).public_id;
    await markNewerEngine(db, funnelPub); // CR-S2-6: showing earlier answers is a newer-engine feature
    editorPath = "/admin/leadgen/quotes/" + quotePub + "/edit";
  });

  const dialogOf = (html: string) => html.slice(html.indexOf('data-funnel-settings role="dialog"'));

  it("renders the box unticked by default, with the exact label and help line, right after the pixel group", async () => {
    const dialog = dialogOf(await page(db, editorPath));
    const box = '<div class="form-group"><label class="lg-check"><input type="checkbox" id="lg-show-prior-answers" /> Show earlier answers in later boxes</label><p class="form-help">Later boxes show the visitor\'s earlier answers, and ZIP parts fill the questions they pick.</p></div>';
    expect(dialog).toContain(box);
    expect(dialog.indexOf("lg-funnel-meta-pixel")).toBeLessThan(dialog.indexOf("lg-show-prior-answers"));
    expect(dialog.indexOf("lg-show-prior-answers")).toBeLessThan(dialog.indexOf("data-funnel-settings-close"));
  });

  it("renders ticked, and carries true in the board blob, only for a funnel stored on", async () => {
    db.prepare("UPDATE leadgen_funnels SET show_prior_answers = 1 WHERE public_id = ?").run(funnelPub);
    const html = await page(db, editorPath);
    expect(dialogOf(html)).toContain('id="lg-show-prior-answers" checked />');
    expect(html).toContain('"show_prior_answers":true');
    db.prepare("UPDATE leadgen_funnels SET show_prior_answers = 0 WHERE public_id = ?").run(funnelPub);
    const off = await page(db, editorPath);
    expect(dialogOf(off)).not.toContain('id="lg-show-prior-answers" checked');
    expect(off).toContain('"show_prior_answers":false');
    expect(off).not.toContain('"show_prior_answers":true');
  });

  async function openEditor() {
    const html = await page(db, editorPath + "?inspector=1");
    const document = miniDocument(html);
    const script = document.getElementById("lg-publish-status") ? PUBLISH_EDITOR_SCRIPT : QUOTE_EDITOR_SCRIPT;
    for (const menu of document.querySelectorAll("[data-board-menu]")) {
      Object.assign(menu, { contains: (node: MiniNode) => node === menu || menu.all().includes(node) });
    }
    const pixel = document.getElementById("lg-funnel-meta-pixel")!;
    const group = pixel.parentNode!;
    Object.defineProperty(pixel, "nextSibling", { get: () => group.childNodes[group.childNodes.indexOf(pixel) + 1] });
    Object.assign(group, { insertBefore(node: MiniNode, ref: MiniNode | null) {
      if (!ref) return group.appendChild(node);
      group.childNodes.splice(group.childNodes.indexOf(ref), 0, node);
      node.parentNode = group;
      return node;
    } });
    // The pixel change asks the Conversions double-count check first (its reply shape is
    // { warnings: [] } in fbc-10-12-board-checks); everything else reaches the real admin router.
    const fetch = vi.fn(async (path: string, init: RequestInit) => path.includes("double-count-check")
      ? new Response(JSON.stringify({ warnings: [] }), { status: 200, headers: { "content-type": "application/json" } })
      : admin.request(path, init, sqliteEnv(db), ctx));
    const window = Object.assign(new MiniNode("window"), {
      location: { href: editorPath, reload: vi.fn() },
      confirm: vi.fn((_m: string) => true), innerWidth: 1280, innerHeight: 800,
    });
    runInNewContext(script, { document, window, fetch });
    const boot = fetch.mock.calls.length;
    const writes = () => fetch.mock.calls.slice(boot)
      .filter(([, init]) => init.method === "PUT" || init.method === "PATCH")
      .map(([path, init]) => ({ path, method: init.method, body: JSON.parse(String(init.body)) as Record<string, unknown> }));
    const open = () => {
      document.querySelector('[data-funnel-public-id="' + funnelPub + '"] [data-funnel-kebab]')!.click();
      document.querySelector('[data-menu-action="funnel-settings"]')!.click();
      return {
        tick: document.getElementById("lg-show-prior-answers")!,
        pixel,
        save: () => document.querySelector("[data-funnel-settings-save]")!.click(),
        cancel: () => document.querySelector("[data-funnel-settings-close]")!.click(),
      };
    };
    const settle = async () => { for (let i = 0; i < 20; i++) await new Promise(r => setTimeout(r, 0)); await Promise.all(background); };
    return { document, window, writes, open, settle, fetch };
  }

  it("tick and Save sends one PATCH with only show_prior_answers; reopening shows it ticked; the database holds 1", async () => {
    const ui = await openEditor();
    let d = ui.open();
    expect(d.tick.checked).toBe(false);
    d.tick.checked = true;
    d.save();
    await ui.settle();
    expect(ui.writes()).toEqual([{ path: `${api}/funnels/${funnelPub}`, method: "PATCH", body: { show_prior_answers: true } }]);
    expect(db.prepare("SELECT show_prior_answers AS v FROM leadgen_funnels WHERE public_id = ?").get(funnelPub)).toEqual({ v: 1 });
    expect(ui.window.location.reload).toHaveBeenCalled();
    d = ui.open();
    expect(d.tick.checked).toBe(true);
    // untick and Save: writes false (the setting really goes off), not nothing
    d.tick.checked = false;
    d.save();
    await ui.settle();
    expect(ui.writes().at(-1)).toEqual({ path: `${api}/funnels/${funnelPub}`, method: "PATCH", body: { show_prior_answers: false } });
    expect(db.prepare("SELECT show_prior_answers AS v FROM leadgen_funnels WHERE public_id = ?").get(funnelPub)).toEqual({ v: 0 });
  });

  it("Save with nothing changed sends no request at all", async () => {
    const ui = await openEditor();
    const d = ui.open();
    d.save();
    await ui.settle();
    expect(ui.writes()).toEqual([]);
    expect(ui.document.querySelector("[data-funnel-settings]")!.classList.contains("lg-hidden")).toBe(true);
    // ticked and saved earlier on the server, opened ticked, saved untouched: still nothing
    db.prepare("UPDATE leadgen_funnels SET show_prior_answers = 1 WHERE public_id = ?").run(funnelPub);
    const ui2 = await openEditor();
    const d2 = ui2.open();
    expect(d2.tick.checked).toBe(true);
    d2.save();
    await ui2.settle();
    expect(ui2.writes()).toEqual([]);
  });

  it("a pixel-only change never sends show_prior_answers", async () => {
    const ui = await openEditor();
    const d = ui.open();
    d.pixel.value = "123456789012345";
    d.save();
    await ui.settle();
    const writes = ui.writes();
    expect(writes).toHaveLength(1);
    expect(writes[0]!.body).toEqual({ meta_pixel_id: "123456789012345" });
    expect(db.prepare("SELECT meta_pixel_id AS p, show_prior_answers AS s FROM leadgen_funnels WHERE public_id = ?").get(funnelPub))
      .toEqual({ p: "123456789012345", s: 0 });
  });

  it("a tick-only change shows no pixel prompt and sends no pixel key", async () => {
    const ui = await openEditor();
    const d = ui.open();
    d.tick.checked = true;
    d.save();
    await ui.settle();
    expect(ui.window.confirm).not.toHaveBeenCalled();
    expect(ui.fetch.mock.calls.some(([path]) => String(path).includes("double-count-check"))).toBe(false);
    expect(Object.keys(ui.writes()[0]!.body)).toEqual(["show_prior_answers"]);
  });

  it("both changed: one PATCH carries both keys", async () => {
    const ui = await openEditor();
    const d = ui.open();
    d.tick.checked = true;
    d.pixel.value = "123456789012345";
    d.save();
    await ui.settle();
    expect(ui.writes()).toEqual([{ path: `${api}/funnels/${funnelPub}`, method: "PATCH",
      body: { meta_pixel_id: "123456789012345", show_prior_answers: true } }]);
  });

  it("Cancel resets the tick box: open, tick, Cancel, reopen shows it unticked and nothing is sent", async () => {
    const ui = await openEditor();
    let d = ui.open();
    d.tick.checked = true;
    d.cancel();
    d = ui.open();
    expect(d.tick.checked).toBe(false);
    d.save();
    await ui.settle();
    expect(ui.writes()).toEqual([]);
    expect(db.prepare("SELECT show_prior_answers AS v FROM leadgen_funnels WHERE public_id = ?").get(funnelPub)).toEqual({ v: 0 });
  });

  it("a funnel stored on: Cancel after untick brings the tick back, and nothing is sent", async () => {
    db.prepare("UPDATE leadgen_funnels SET show_prior_answers = 1 WHERE public_id = ?").run(funnelPub);
    const ui = await openEditor();
    let d = ui.open();
    d.tick.checked = false;
    d.cancel();
    d = ui.open();
    expect(d.tick.checked).toBe(true);
    expect(ui.writes()).toEqual([]);
  });
});
