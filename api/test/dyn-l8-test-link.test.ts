import { execFileSync } from "node:child_process";
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OFFER_EDITOR_SCRIPT } from "../src/admin/leadgen/dynamic/l8/ui-offer-script";
import admin from "../src/admin/router";
import type { Env } from "../src/env";
import { resolveCheckoutOffer } from "../src/public/leadgen/dynamic/l8/resolve";
import { OFFER_FORCE_PARAM, TEST_VISIT_PARAM, testVisitSecret } from "../src/public/leadgen/dynamic/l8/test-link";
import { verifyOfferTicket } from "../src/public/leadgen/dynamic/l8/ticket";
import { verifyTestToken } from "../src/public/leadgen/dynamic/shared/test-visit-server";
import { miniDocument } from "./helpers/mini-dom";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const endpoint = "/api/admin/leadgen/dyn/l8/test-link";
const quote = "lgq_walk";
const quoteId = 41;
const auction = "lga_walk";
const stripe = "lgpo_stripe";
const paypro = "lgpo_paypro";
const retired = "lgpo_retired";
const now = new Date("2026-12-07T10:11:12.456Z");
const nowSec = Math.floor(now.getTime() / 1000);
const expiry = new Date("2026-12-14T10:11:12.000Z");
let sqlite: SqliteDb;
let bindings: Env;

function insert(sql: string, ...values: (string | number)[]) {
  return bindings.DB.prepare(sql).bind(...values).run();
}

beforeEach(async () => {
  vi.spyOn(Date, "now").mockReturnValue(now.getTime());
  sqlite = createDb();
  bindings = { ...env(sqlite), LEADGEN_CONFIG_SIGNING_KEY: "test-link-fixture-signing-key" };
  await insert(`INSERT INTO sites (id, name, domain, vertical_slug) VALUES
    ('site-a', 'Disabled activation', ?, 'health'), ('site-b', 'Walk', ?, 'health'),
    ('site-c', 'Root activation', ?, 'health')`, "off.example.test", "walk.example.test", "root.example.test");
  await insert(`INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json) VALUES
    (?, ?, 'Walk quote', 'walk', '[]'), (42, ?, ?, 'walk', '[]'), (43, ?, 'Disabled quote', 'walk', '[]')`,
    quoteId, quote, "lgq_another", "Another <quote> & guide", "lgq_disabled");
  await insert(`INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled, slug) VALUES
    ('site-a', ?, 0, 'old-walk'), ('site-b', ?, 1, 'walking-plan'), ('site-c', ?, 1, NULL),
    ('site-b', 42, 1, 'other'), ('site-a', 43, 0, 'off')`, quoteId, quoteId, quoteId);
  await insert(`INSERT INTO leadgen_dyn_product_offers (id, public_id, name, provider, mode, status) VALUES
    (1, ?, 'Walk with Stripe', 'stripe', 'live', 'active'), (2, ?, 'Walk with PayPro', 'paypro', 'live', 'active'),
    (3, ?, 'Retired', 'stripe', 'live', 'archived')`, stripe, paypro, retired);
  await insert(`INSERT INTO leadgen_auctions (id, public_id, quote_id, auction_name, auction_type)
    VALUES (1, ?, ?, 'Walk auction', 'static')`, auction, quoteId);
  await insert(`INSERT INTO leadgen_dyn_auction_members (auction_id, product_offer_id, position, share)
    VALUES (1, 1, 0, ?), (1, 2, 1, ?)`, 100, 0);
});

afterEach(() => {
  vi.restoreAllMocks();
  sqlite.close();
});

function post(body: string, target = bindings) {
  return admin.request(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body }, target);
}

async function makeLink(options: { mark: boolean; force?: string; site?: string }) {
  const response = await post(JSON.stringify({ quote, ...options }));
  expect(response.status).toBe(200);
  expect(response.headers.get("Cache-Control")).toBe("private, no-store");
  const result = await response.json<{ url: string; expires_at: string }>();
  expect(Object.keys(result).sort()).toEqual(["expires_at", "url"]);
  expect(result.expires_at).toBe(expiry.toISOString());
  return new URL(result.url);
}

describe("product offer test links", () => {
  it.each([
    { mark: true, param: TEST_VISIT_PARAM, field: "test" },
    { mark: false, param: OFFER_FORCE_PARAM, field: "force" },
  ])("forces the zero-share PayPro offer through $param with test marking $mark", async ({ mark, param, field }) => {
    const link = await makeLink({ mark, force: paypro });
    expect(link.origin).toBe("https://walk.example.test");
    expect(link.pathname).toBe("/lg/walking-plan");
    expect([...link.searchParams.keys()]).toEqual([param]);
    const token = link.searchParams.get(param)!;
    const secret = await testVisitSecret(bindings);
    expect(await verifyTestToken(secret!, token, nowSec)).toEqual({
      q: quoteId, exp: expiry.getTime() / 1000, test: mark, force_offer: paypro,
    });

    const visit = { quote, source: { auction }, visitor: "test_visitor", cf: {} };
    const forced = await resolveCheckoutOffer(bindings, bindings.DB, { ...visit, [field]: token }, now);
    if (forced.status !== 200) throw new Error("Expected a checkout offer, received " + forced.status);
    expect(forced.body.arm).toBe("forced");
    expect(forced.body.offer).toMatchObject({ id: paypro, provider: "paypro" });
    expect(await verifyOfferTicket(bindings, forced.body.ticket, nowSec)).toMatchObject({ q: quote, o: paypro, t: mark });

    const normal = await resolveCheckoutOffer(bindings, bindings.DB, visit, now);
    expect(normal).toMatchObject({ status: 200, body: { arm: "split", offer: { id: stripe } } });
    const { results } = await bindings.DB.prepare(`
      SELECT o.public_id AS offer, m.share FROM leadgen_dyn_auction_members m
      JOIN leadgen_dyn_product_offers o ON o.id = m.product_offer_id
      JOIN leadgen_auctions a ON a.id = m.auction_id WHERE a.public_id = ? ORDER BY m.position
    `).bind(auction).all();
    expect(results).toEqual([{ offer: stripe, share: 100 }, { offer: paypro, share: 0 }]);
  });

  it("marks a visit without forcing and uses the selected site's root activation", async () => {
    const link = await makeLink({ mark: true, site: "site-c" });
    expect(link.origin).toBe("https://root.example.test");
    expect(link.pathname).toBe("/lg");
    expect([...link.searchParams.keys()]).toEqual([TEST_VISIT_PARAM]);
    const secret = await testVisitSecret(bindings);
    expect(await verifyTestToken(secret!, link.searchParams.get(TEST_VISIT_PARAM)!, nowSec)).toStrictEqual({
      q: quoteId, exp: expiry.getTime() / 1000, test: true,
    });
  });

  it("rejects malformed JSON, invalid options and requests with neither mark nor force", async () => {
    for (const body of ["{", "null", "[]", JSON.stringify({ mark: true }),
      JSON.stringify({ quote, mark: "false", force: paypro }), JSON.stringify({ quote, mark: true, site: 7 }),
      JSON.stringify({ quote, mark: false })]) {
      const response = await post(body);
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: expect.stringMatching(/^[A-Z].*\.$/) });
    }
  });

  it("rejects archived, unknown and invalid forced offers even on a marked visit", async () => {
    for (const force of [retired, "lgpo_missing", "", 2, null]) {
      const response = await post(JSON.stringify({ quote, mark: true, force }));
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: "Choose an active product offer to force." });
    }
  });

  it("returns 404 for a disabled or absent activation, including a mismatched site", async () => {
    for (const options of [{ quote: "lgq_disabled" }, { quote: "lgq_missing" }, { quote, site: "site-a" },
      { quote, site: "site-missing" }, { quote: "lgq_another", site: "site-c" }]) {
      const response = await post(JSON.stringify({ ...options, mark: true }));
      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ error: expect.stringMatching(/enabled/) });
    }
  });

  it("requires the signing key for both kinds of link", async () => {
    for (const mark of [true, false]) {
      const response = await post(JSON.stringify({ quote, mark, force: paypro }), env(sqlite));
      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({ error: "Test links need the signing key." });
    }
  });
});

async function editor(id: string) {
  const response = await admin.request("/admin/leadgen/dyn/l8/offers/" + id, {}, bindings);
  expect(response.status).toBe(200);
  return miniDocument(await response.text());
}

describe("test link controls in the product offer editor", () => {
  it("lists each enabled quote by name on saved offers and labels the controls", async () => {
    expect((await editor("new")).querySelector("[data-l8-test-link]")).toBeNull();
    const block = (await editor(paypro)).querySelector("[data-l8-test-link]")!;
    const picker = block.querySelector('select[aria-label="Quote"]')!;
    expect(picker.querySelectorAll("option").map(option => [option.value, option.textContent])).toEqual([
      ["lgq_another", "Another <quote> & guide"], [quote, "Walk quote"],
    ]);
    expect(block.querySelectorAll('input[type="checkbox"]').map(el => [el.closest("label")!.textContent.trim(), el.checked]))
      .toEqual([["Mark as a test visit", true], ["Force this offer", true]]);
    const output = block.querySelector("input[readonly]")!;
    expect(output.closest("label")!.textContent).toBe("Test link");
    expect(output.value).toBe("");
    expect(block.querySelectorAll('button[type="button"]').map(el => el.textContent)).toEqual(["Make link", "Copy"]);
    expect(block.textContent).toContain("Works for 7 days. Opening it does not change the auction's shares.");
  });

  it("mints from the selected options, copies the returned URL and clears stale links", async () => {
    const document = await editor(paypro);
    const block = document.querySelector("[data-l8-test-link]")!;
    const picker = block.querySelector("select")!;
    const mark = block.querySelector('[name="mark"]')!;
    const force = block.querySelector('[name="force"]')!;
    const output = block.querySelector("input[readonly]")!;
    const make = block.querySelector('[data-l8-action="make-link"]')!;
    const copy = block.querySelector('[data-l8-action="copy-link"]')!;
    const status = block.querySelector('[role="status"]')!;
    const fetch = vi.fn((url: string, init: RequestInit) => admin.request(url, init, bindings));
    const writeText = vi.fn<(url: string) => Promise<void>>().mockResolvedValue(undefined);
    const navigator: { clipboard?: { writeText: typeof writeText } } = { clipboard: { writeText } };
    const select = vi.fn();
    Object.assign(output, { select });
    runInNewContext(OFFER_EDITOR_SCRIPT, { document, fetch, navigator, window: { addEventListener: vi.fn() } });

    picker.value = quote;
    picker.fire("change");
    for (const [marked, forced] of [[true, true], [false, true], [true, false]] as const) {
      mark.checked = marked;
      mark.fire("change");
      force.checked = forced;
      force.fire("change");
      expect(output.value).toBe("");
      expect(copy.disabled).toBe(true);
      make.click();
      await vi.waitFor(() => expect(copy.disabled).toBe(false));
      const [url, request] = fetch.mock.lastCall!;
      expect([url, request.method]).toEqual([endpoint, "POST"]);
      expect(JSON.parse(String(request.body))).toEqual({ quote, mark: marked, ...(forced && { force: paypro }) });
      const link = new URL(output.value);
      expect(link.pathname).toBe("/lg/walking-plan");
      expect([...link.searchParams.keys()]).toEqual([marked ? TEST_VISIT_PARAM : OFFER_FORCE_PARAM]);
    }
    copy.click();
    await vi.waitFor(() => expect(status.textContent).toBe("Copied."));
    expect(writeText.mock.lastCall?.[0] === output.value).toBe(true);
    writeText.mockRejectedValueOnce(new Error("Clipboard unavailable"));
    copy.click();
    await vi.waitFor(() => expect(select).toHaveBeenCalledTimes(1));
    delete navigator.clipboard;
    copy.click();
    expect(select).toHaveBeenCalledTimes(2);
    expect(output.focused).toBe(true);

    mark.checked = false;
    mark.fire("change");
    make.click();
    await vi.waitFor(() => expect(status.textContent).toContain("choose an offer to force"));
    expect(output.value).toBe("");
    expect(copy.disabled).toBe(true);
  });

  it("parses all inline scripts with node --check and enforces the ES5 token scan", async () => {
    for (const id of ["new", paypro]) {
      const document = await editor(id);
      const scripts = document.querySelectorAll("script").filter(el => !el.hasAttribute("src")).map(el => el.textContent);
      expect(scripts.some(source => source.includes(OFFER_EDITOR_SCRIPT))).toBe(true);
      for (const source of scripts) {
        expect(source).not.toMatch(/=>|\b(?:let|const|async|await)\b|`/);
        execFileSync(process.execPath, ["--check", "-"], { input: source, stdio: "pipe" });
      }
    }
  });
});
