import { afterEach, describe, expect, it, vi } from "vitest";
import type { Paging } from "../src/admin/leadgen/router";
import admin from "../src/admin/router";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { miniDocument } from "./helpers/mini-dom";
import { call, createDb, env, hasSqlite, page, type SqliteDb } from "./helpers/x06-a2-sqlite";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";

type Entity = { id: number; public_id: string };
type Quote = Entity & { funnels: (Entity & { variants: Entity[] })[] };
type SectionList = { items: Entity[]; paging: Paging };
const api = "/api/admin/leadgen/";
const library = "/admin/leadgen/sections";
let db: SqliteDb;

async function request<T>(method: string, path: string, body?: unknown, status = 200): Promise<T> {
  const reply = await call(db, method, api + path, body);
  expect(reply.status, method + " " + path + " " + JSON.stringify(reply.json)).toBe(status);
  return reply.json as T;
}

function section(key: string, fields: Record<string, string> = {}) {
  return request<Entity & Record<string, unknown>>("POST", "sections", {
    section_name: key, headline_text: key, activity: "quote_funnel", vertical: "finance",
    content_json: { components: [
      { type: "TwoButtonYesNo", question_id: key, question_key: key, internal_field: key, answer_type: "boolean" },
      { type: "ContinueButton", question_id: "continue" },
    ] },
    ...fields,
  }, 201);
}

async function newFunnel(name: string) {
  const quote = await request<Quote>("POST", "quotes", {
    quote_name: name, activity: "quote_funnel", verticals: ["finance"],
  }, 201);
  const funnel = quote.funnels[0]!;
  return { quote, funnel, variant: funnel.variants[0]! };
}

const list = (query: string) => request<SectionList>("GET", "sections?" + query);
const ids = (response: SectionList) => response.items.map(item => item.id);

describe.skipIf(!hasSqlite)("L10-15 Section library Used filter", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    __resetDynamicRegistryForTests();
    db.close();
  });

  it("matches live usage and every DELETE guard, including a detached pop-up and a rule-only target", async () => {
    db = createDb();
    vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
    const site = await call(db, "POST", "/api/admin/sites", { domain: "library.example", vertical_slug: "finance" });
    expect(site.status, JSON.stringify(site.json)).toBe(201);
    const siteId = (site.json.resource as { id: string }).id;
    const shared = await section("shared");
    const placed = await section("placed");
    const ruleOnly = await section("rule_only");
    const popup = await section("popup", { display_mode: "popup" });
    const offline = await section("offline");
    const unused = await section("unused");
    const live = await newFunnel("Live");
    const disabled = await newFunnel("Disabled");
    await request("PUT", `quotes/${live.quote.id}/shared-page`, { sections: [{ section_id: shared.id }] });
    await request("PUT", `variants/${live.variant.id}`, { sections: [{ section_id: placed.id }] });
    await request("PUT", `variants/${disabled.variant.id}`, { sections: [{ section_id: offline.id }] });
    await request("PUT", `quotes/${live.quote.id}/activation/${siteId}`, { enabled: true, slug: "live" });
    await request("PUT", `quotes/${disabled.quote.id}/activation/${siteId}`, { enabled: false, slug: "offline" });
    await request("POST", `variants/${live.variant.id}/rules`, {
      rule_type: "eligibility", target_section_id: ruleOnly.id,
    }, 201);
    await markNewerEngine(db, live.funnel.public_id); // CR-S2-8: the pop-up rule (quote pop-up settings) is a newer-engine feature
    await request("PUT", `dyn/l7/settings?quote=${live.quote.id}`, {
      rules: [{ id: "notice", popup: popup.public_id, trigger: { kind: "manual" }, where: [], once: true }],
    });

    const writes = () => db.prepare("SELECT total_changes() AS writes").get();
    const before = writes();
    const all = [unused, offline, popup, ruleOnly, placed, shared];
    expect(ids(await list(""))).toEqual(all.map(item => item.id));

    const liveIds = ids(await list("used=live"));
    expect(liveIds).toEqual([popup.id, placed.id, shared.id]);
    const notUsed = await list("used=none");
    expect(ids(notUsed)).toEqual([unused.id]);
    expect(notUsed.paging.total).toBe(1);
    const paged = await list("activity=quote_funnel&vertical=finance&status=active&used=live&page=2&page_size=1");
    expect(ids(paged)).toEqual([placed.id]);
    expect(paged.paging).toEqual({ page: 2, page_size: 1, total: 3, has_next: true, has_prev: true });

    for (const item of all) {
      const usage = await request<{ live_funnels: number }>("GET", `sections/${item.public_id}/usage`);
      expect(liveIds.includes(item.id)).toBe(usage.live_funnels > 0);
    }
    expect(writes()).toEqual(before);
    for (const item of [offline, popup, ruleOnly, placed, shared]) {
      await request("DELETE", "sections/" + item.public_id, undefined, 409);
      expect(ids(notUsed)).not.toContain(item.id);
    }
    await request("PATCH", "funnels/" + live.funnel.id, { status: "archived" });
    expect(ids(await list("used=live"))).toEqual([]);
    expect(ids(await list("used=none"))).toEqual([unused.id]);
    expect(await request("DELETE", "sections/" + unused.public_id)).toMatchObject({ deleted: "hard", id: unused.id });
  });

  it("preserves the original list response bytes for an absent or empty Used filter", async () => {
    db = createDb();
    const { available_offers, answer_maps, offer_values, problems, ...saved } = await section("first");
    await section("second");
    // The create reply supplies the persisted values, including the generated ID and timestamps.
    const expected = JSON.stringify({
      items: [{ ...saved, mapped_offer_count: 0, invalid_offer_count: 0, incomplete_offer_count: 0, question_count: 1, completeness: "none" }],
      paging: { page: 2, page_size: 1, total: 2, has_next: false, has_prev: true },
    });
    for (const suffix of ["", "&used="]) {
      const reply = await admin.request(api + "sections?page=2&page_size=1" + suffix, {}, env(db));
      expect(reply.status).toBe(200);
      expect(await reply.text()).toBe(expected);
    }
  });

  it("keeps the other filters and date window when following chips and paging through the library", async () => {
    db = createDb();
    const matching: number[] = [];
    for (let i = 1; i <= 26; i++) matching.unshift((await section("coverage_" + i)).id);
    await section("coverage_home", { vertical: "home" });
    await section("coverage_other", { activity: "other" });
    await section("coverage_archived", { status: "archived" });
    await section("different_name");
    const referenced = await section("coverage_rule");
    const { variant } = await newFunnel("Rules");
    await request("POST", `variants/${variant.id}/rules`, {
      rule_type: "eligibility", target_section_id: referenced.id,
    }, 201);

    const filters = { search: "coverage", activity: "quote_funnel", vertical: "finance", status: "active", range: "7d" };
    const first = miniDocument(await page(db, library + "?" + new URLSearchParams({ ...filters, used: "none" })));
    const rowIds = (doc: typeof first) => doc.querySelectorAll("tr[data-entity-id]").map(row => Number(row.getAttribute("data-entity-id")));
    expect(rowIds(first)).toEqual(matching.slice(0, 25));
    const next = first.querySelector('a[rel="next"]')!.getAttribute("href")!;
    expect(Object.fromEntries(new URLSearchParams(next))).toEqual({ ...filters, used: "none", page: "2" });
    const second = miniDocument(await page(db, library + next));
    expect(rowIds(second)).toEqual(matching.slice(25));
    // T233: the common Used filter's summary names the selection after paging.
    const used = second.querySelector('.lg-section-used [data-filter="used"]')!;
    expect(used.querySelector("summary")!.getAttribute("aria-label")).toBe("Used · Not used");
    const chips = used.querySelectorAll("a");
    expect(chips.map(chip => chip.textContent)).toEqual(["Any usage", "In live funnels", "Not used"]);
    expect(chips.map(chip => chip.getAttribute("aria-current"))).toEqual([null, null, "true"]);
    const links = chips.map(chip => chip.getAttribute("href")!);
    expect(links.map(href => Object.fromEntries(new URLSearchParams(href)))).toEqual([
      filters, { ...filters, used: "live" }, { ...filters, used: "none" },
    ]);
    const anywhere = miniDocument(await page(db, library + links[0]));
    expect(rowIds(anywhere)[0]).toBe(referenced.id);
    expect(anywhere.querySelector('.lg-section-used [aria-current="true"]')!.textContent).toBe("Any usage");
    const live = miniDocument(await page(db, library + links[1]));
    expect(rowIds(live)).toEqual([]);
    expect(live.querySelector('.lg-section-used [aria-current="true"]')!.textContent).toBe("In live funnels");
  });

  it("returns a field validation error for every unsupported choice", async () => {
    db = createDb();
    for (const query of ["used=anywhere", "used=LIVE", "used=%20live", "used=%20", "status=invalid&used=invalid"]) {
      expect(await request("GET", "sections?" + query, undefined, 400)).toEqual({
        error: "Validation failed", fields: { used: expect.any(String) },
      });
    }
  });

  it("filters older databases that predate quote settings", async () => {
    db = createDb("0083");
    const unused = await section("unused");
    const used = await section("placed");
    const { variant } = await newFunnel("Legacy");
    await request("PUT", `variants/${variant.id}`, { sections: [{ section_id: used.id }] });
    expect(ids(await list("used=none"))).toEqual([unused.id]);
    expect(ids(await list("used=live"))).toEqual([]);
    await request("DELETE", "sections/" + used.public_id, undefined, 409);
  });
});
