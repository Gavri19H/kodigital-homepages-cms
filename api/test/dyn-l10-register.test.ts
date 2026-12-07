import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { dynAdminPages } from "../src/admin/leadgen/dynamic/slots";
import type { Env } from "../src/env";
import worker from "../src/index";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import * as finalize from "../src/public/leadgen/dynamic/l10/server/finalize";
import * as intent from "../src/public/leadgen/dynamic/l10/server/intent";
import * as oneTap from "../src/public/leadgen/dynamic/l10/server/one-tap";
import * as paypro from "../src/public/leadgen/dynamic/l10/server/paypro";
import { getSiteFile, putSiteFile } from "../src/public/leadgen/dynamic/l10/server/store";
import {
  __resetDynamicRegistryForTests, dynAdminRoutes, dynReadyVariables, dynSiteRootFiles, dynVariableSources, registerDynamicLanes,
} from "../src/public/leadgen/dynamic/registry";
import { leadgenPublicRouter } from "../src/public/leadgen/runtime-routes";
import { miniDocument } from "./helpers/mini-dom";
import { addSite, createDb, env as sqliteEnv, type SqliteDb } from "./helpers/x06-a2-sqlite";

const path = "/.well-known/apple-developer-merchantid-domain-association";
const apiPath = "/api/admin/leadgen/dyn/l10/site-files";
const pagePath = "/admin/leadgen/dyn/l10/apple-pay";
const alpha = { siteId: "file-a", name: "Alpha", hosts: ["file-a.example", "alias.example"] };
const beta = { siteId: "file-b", name: "Beta", hosts: ["file-b.example"] };
const paymentBase = "https://file-a.example/lg/dyn/pay/";
let db: SqliteDb;
let env: Env;

beforeEach(() => {
  __resetDynamicRegistryForTests();
  ensureDynamicRegistered();
  db = createDb();
  env = { ...sqliteEnv(db), LEADGEN_CONFIG_SIGNING_KEY: "test-only-key" };
  const domain = db.prepare("INSERT INTO domains (site_id, hostname, kind, is_primary, status) VALUES (?, ?, ?, ?, 'active')");
  for (const site of [alpha, beta]) {
    addSite(db, site.siteId, site.name, "health");
    domain.run(site.siteId, site.hosts[0], "canonical", 1);
  }
  domain.run(alpha.siteId, alpha.hosts[1], "alias", 0);
  vi.stubGlobal("fetch", vi.fn(() => { throw new Error("Unexpected outbound request"); }));
});

afterEach(() => {
  db.close();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  __resetDynamicRegistryForTests();
});

it.each([
  ["prepare", () => vi.spyOn(intent, "prepareHandler"), 400, "VALIDATION_BODY"],
  ["stripe/intent", () => vi.spyOn(intent, "intentHandler"), 400, "VALIDATION_BODY"],
  ["stripe/finalize", () => vi.spyOn(finalize, "finalizeHandler"), 400, "VALIDATION_BODY"],
  ["stripe/one-tap", () => vi.spyOn(oneTap, "oneTapHandler"), 400, "INVALID_REQUEST"],
  ["paypro/mint", () => vi.spyOn(paypro, "mintHandler"), 403, "OFFER_TICKET_INVALID"],
  ["paypro/technical-failure", () => vi.spyOn(paypro, "technicalFailureHandler"), 400, "INVALID_REQUEST"],
] as const)("dispatches POST pay/%s to its payment handler with no-store", async (route, observe, status, code) => {
  const handler = observe();
  const res = await leadgenPublicRouter.request(paymentBase + route, {
    method: "POST", headers: { "Content-Type": "application/json", Origin: new URL(paymentBase).origin }, body: "{}",
  }, env);
  expect(handler).toHaveBeenCalledOnce();
  expect(res.status).toBe(status);
  expect(await res.json()).toMatchObject({ error: { code } });
  expect(res.headers.get("Cache-Control")).toBe("no-store");
  expect(fetch).not.toHaveBeenCalled();
});

it.each(["GET", "POST"] as const)("dispatches the %s PayPro return and preserves its uncached redirect", async method => {
  const res = await leadgenPublicRouter.request(paymentBase + "paypro/return", {
    method, headers: { Cookie: "lg_pp_ret=/checkout", "Content-Type": "application/x-www-form-urlencoded" },
    body: method === "POST" ? "ORDER_STATUS=Completed" : undefined,
  }, env);
  expect(res.status).toBe(303);
  expect(res.headers.get("Location")).toBe("/checkout?lg_pp_return=1&outcome=" + (method === "POST" ? "completed" : "unknown"));
  expect(res.headers.get("Cache-Control")).toBe("no-store");
  expect(fetch).not.toHaveBeenCalled();
});

it("leaves payment variables to L9 and registers the admin page and file routes without a quote purge", () => {
  expect(dynReadyVariables().filter(value => value.lane === "l10")).toEqual([]);
  expect(dynVariableSources().filter(source => source.lane === "l10")).toEqual([]);
  const routes = dynAdminRoutes().filter(route => route.lane === "l10");
  expect(routes.map(route => [route.method, route.path, route.publicChange])).toEqual([
    ["GET", "l10/site-files", undefined], ["PUT", "l10/site-files", undefined],
  ]);
  expect(dynAdminPages().filter(page => page.lane === "l10")).toEqual([
    expect.objectContaining({ path: "l10/apple-pay", title: "Apple Pay domain file" }),
  ]);
});

function requestFile(host: string) {
  return worker.request("https://" + host + path, {}, env);
}

it("observes the original 404 and serves the exact stored bytes only on the selected site's hosts", async () => {
  __resetDynamicRegistryForTests();
  registerDynamicLanes([]);
  expect(dynSiteRootFiles().some(file => file.path === path)).toBe(false);
  expect((await requestFile("file-a.example")).status).toBe(404);
  __resetDynamicRegistryForTests();
  ensureDynamicRegistered();
  expect(dynSiteRootFiles().find(file => file.path === path)?.lane).toBe("l10");
  const body = "\n  association\r\n\u2605\r\n";
  await putSiteFile(env.DB, alpha.siteId, path, body);
  for (const host of alpha.hosts) {
    const res = await requestFile(host);
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("text/plain; charset=utf-8");
    expect(res.headers.get("Cache-Control")).toBe("public, max-age=300");
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(new TextEncoder().encode(body));
  }
  const miss = await requestFile("file-b.example");
  expect(miss.status).toBe(404);
  expect(miss.headers.get("Cache-Control")).toBe("no-store");
});

function save(input: unknown) {
  return admin.request(apiPath, {
    method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input),
  }, env);
}

async function settings() {
  const res = await admin.request(apiPath, {}, env);
  expect(res.status).toBe(200);
  expect(res.headers.get("Cache-Control")).toBe("private, no-store");
  return res.json();
}

it("reads the newest body, replaces selected site files, and accepts an empty selection", async () => {
  const state = (body: string, first: boolean, second: boolean) => ({
    path, body, sites: [{ ...alpha, enabled: first }, { ...beta, enabled: second }],
  });
  expect(await settings()).toEqual(state("", false, false));
  await putSiteFile(env.DB, alpha.siteId, path, "old");
  db.prepare("UPDATE leadgen_dyn_site_files SET updated_at = ? WHERE site_id = ? AND path = ?")
    .run("2000-01-01", alpha.siteId, path);
  await putSiteFile(env.DB, beta.siteId, path, "recent");
  await putSiteFile(env.DB, beta.siteId, "/verification.txt", "other path");
  expect(await settings()).toEqual(state("recent", true, true));

  const body = "  new file\r\n";
  const res = await save({ body, site_ids: [beta.siteId] });
  expect(res.status).toBe(200);
  expect(res.headers.get("Cache-Control")).toBe("private, no-store");
  expect((await save({ body, site_ids: [beta.siteId] })).status).toBe(200);
  expect(await settings()).toEqual(state(body, false, true));
  expect((await requestFile("file-a.example")).status).toBe(404);
  expect(await (await requestFile("file-b.example")).text()).toBe(body);
  expect((await save({ body, site_ids: [] })).status).toBe(200);
  expect(await settings()).toEqual(state("", false, false));
  expect(await getSiteFile(env.DB, beta.siteId, "/verification.txt")).toMatchObject({ body: "other path" });
});

it("preserves the previous selection when a requested site disappears just before the save transaction", async () => {
  const removed = "file-c";
  addSite(db, removed, "Retiring site", "health");
  await putSiteFile(env.DB, alpha.siteId, path, "previous body");
  const batch = env.DB.batch.bind(env.DB);
  vi.spyOn(env.DB, "batch").mockImplementationOnce(statements => {
    db.prepare("DELETE FROM sites WHERE id = ?").run(removed);
    return batch(statements);
  });
  const res = await save({ body: "replacement body", site_ids: [beta.siteId, removed] });
  expect(res.status).toBe(400);
  expect(await getSiteFile(env.DB, alpha.siteId, path)).toMatchObject({ body: "previous body" });
  expect(await getSiteFile(env.DB, beta.siteId, path)).toBeNull();
  expect(await getSiteFile(env.DB, removed, path)).toBeNull();
});

it("accepts 20,000 characters and leaves the selection intact for malformed or unknown-site saves", async () => {
  const body = "x".repeat(20_000);
  expect((await save({ body, site_ids: [alpha.siteId] })).status).toBe(200);
  for (const invalid of [
    null, { body: 1, site_ids: [] }, { body: "  \n", site_ids: [] }, { body: body + " ", site_ids: [] },
    { body: "file" }, { body: "file", site_ids: "file-b" }, { body: "file", site_ids: [1] },
    { body: "file", site_ids: [beta.siteId, "missing"] },
  ]) {
    expect((await save(invalid)).status).toBe(400);
  }
  expect(await settings()).toEqual({
    path, body, sites: [{ ...alpha, enabled: true }, { ...beta, enabled: false }],
  });
});

it("renders the labelled editor and saves a checkbox change without altering the stored file text", async () => {
  const body = "\n<association>&</textarea>\r\nnext\rline\n";
  await putSiteFile(env.DB, alpha.siteId, path, body);
  const res = await admin.request(pagePath, {}, env);
  expect(res.status).toBe(200);
  expect(res.headers.get("Cache-Control")).toBe("private, no-store");
  const doc = miniDocument(await res.text());
  expect(doc.querySelector(".admin-content h1")?.textContent).toBe("Apple Pay domain file");
  expect(doc.root.textContent).toContain("Stripe gives this file when you add a domain for Apple Pay. Paste it here and pick the sites that should serve it.");
  const form = doc.querySelector("form")!;
  const textareas = form.querySelectorAll("textarea");
  expect(textareas).toHaveLength(1);
  const field = textareas[0]!;
  expect(form.querySelector(`label[for="${field.id}"]`)?.textContent).toBe("File text from Stripe");
  const boxes = form.querySelectorAll('input[type="checkbox"]');
  expect(boxes.map(box => [box.parentNode?.textContent.trim(), box.value, box.checked])).toEqual([
    ["Serve on file-a.example", alpha.siteId, true], ["Serve on file-b.example", beta.siteId, false],
  ]);
  expect(form.querySelector('button[type="submit"]')?.textContent).toBe("Save");
  const status = form.querySelector('[role="status"]')!;
  // The mini DOM decodes character references. Browsers also skip the first LF
  // in textarea markup and normalize line endings in its editable value.
  expect(field.textContent).toBe("\n" + body);
  field.textContent = field.textContent.slice(1);
  field.value = body.replace(/\r\n?/g, "\n");
  const send = vi.fn((url: string, init: RequestInit) => admin.request(url, init, env));
  const script = doc.querySelectorAll("script").find(el => el.textContent.includes("l10-apple-pay"))!;
  runInNewContext(script.textContent, { document: doc, fetch: send, window: {} });
  boxes[0]!.checked = false;
  boxes[1]!.checked = true;
  expect(form.fire("submit").defaultPrevented).toBe(true);
  await vi.waitFor(() => expect(status.textContent).toBe("Saved"));
  expect(send).toHaveBeenCalledExactlyOnceWith(apiPath, expect.objectContaining({
    method: "PUT", body: JSON.stringify({ body, site_ids: [beta.siteId] }),
  }));
  expect(await (await requestFile("file-b.example")).text()).toBe(body);
});
