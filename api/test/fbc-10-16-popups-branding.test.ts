import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { popupsQuoteTab } from "../src/admin/leadgen/dynamic/l7/popups-tab";
import { SITE_BRANDING_SCRIPT } from "../src/admin/leadgen/quotes-tabs/shared";
import admin from "../src/admin/router";
import { mintPublicId } from "../src/leadgen/ids";
import { miniDocument } from "./helpers/mini-dom";
import { addSite, call, createDb, env, hasSqlite, page, type SqliteDb } from "./helpers/x06-a2-sqlite";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";

type Entity = { id: number; public_id: string };
type Quote = Entity & { funnels: { variants: Entity[] }[] };
const api = "/api/admin/leadgen";
let db: SqliteDb;

async function request<T>(method: string, path: string, body?: unknown, status = 200): Promise<T> {
  const reply = await call(db, method, api + path, body);
  expect(reply.status, method + " " + path + " " + JSON.stringify(reply.json)).toBe(status);
  return reply.json as T;
}

function section(name: string, components: unknown[], display_mode = "screen") {
  return request<Entity>("POST", "/sections", {
    section_name: name, headline_text: name, activity: "quote_funnel", vertical: "finance",
    display_mode, content_json: { components },
  }, 201);
}

const text = (words: string) => ({ type: "TextBlock", question_id: "text", props: { text: words } });
const goOn = { type: "ContinueButton", question_id: "continue" };
const popup = (name: string) => section(name, [text(name)], "popup");
const button = (action: Record<string, string>) => ({
  type: "ContinueButton", question_id: "details", props: { label: "Details", dyn: { button_action: action } },
});

async function newQuote(...screens: Entity[]) {
  const quote = await request<Quote>("POST", "/quotes", {
    quote_name: "Membership", activity: "quote_funnel", verticals: ["finance"],
  }, 201);
  const variant = quote.funnels[0]!.variants[0]!;
  await markNewerEngine(db); // CR-S2-8: screens whose parts open pop-ups (linked words, button actions, scratch cards) are newer-engine features; every funnel here comes from newQuote
  await request("PUT", "/variants/" + variant.public_id, {
    pages: screens.map(screen => ({ slots: [{ kind: "fixed", section_id: screen.public_id }] })),
  });
  return quote;
}

const settingsPath = (quote: Quote) => "/dyn/l7/settings?quote=" + quote.public_id;

async function openTab(quote: Quote) {
  const bindings = env(db);
  const document = miniDocument(await popupsQuoteTab.render({ db: bindings.DB, quoteId: quote.id }));
  const fetch = vi.fn((path: string, init?: RequestInit) => admin.request(path, init, bindings));
  runInNewContext(popupsQuoteTab.script!, { document, window: { crypto }, crypto, fetch });
  const save = document.querySelector("[data-l7-save]")!;
  // Loaded once the rule fields are on (INT-F10: Save itself stays off until a change).
  await vi.waitFor(() => expect(save.closest("[data-l7-quote]")!.querySelector("[data-l7-fields]")!.disabled).toBe(false));
  return { document, fetch, save };
}

describe.skipIf(!hasSqlite)("L10-16 funnel pop-ups and site branding", () => {
  beforeEach(() => {
    db = createDb();
    vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  });
  afterEach(() => { vi.unstubAllGlobals(); db.close(); });

  it("shows linked words and a button below the rules and writes only the original GET rules on Save", async () => {
    const privacy = await popup("Privacy & terms");
    const help = await popup("Plan details");
    const linked = { type: "TextBlock", question_id: "policy", props: {
      text: "Read Privacy or Help", dyn: { linked_words: { links: [
        { words: "Privacy", popup: privacy.public_id }, { words: "Help", url: "/help" },
      ] } },
    } };
    const screen = await section("Membership plan", [{ type: "Stack", question_id: "plan", children: [
      linked, button({ do: "popup_open", popup: help.public_id }),
    ] }]);
    const quote = await newQuote(screen, screen);
    const path = settingsPath(quote);
    const rule = { id: "plan-exit", popup: help.public_id, trigger: { kind: "leave" }, once: false, where: [screen.public_id] };
    await request("PUT", path, { rules: [rule] });
    const settings = await request<{ rules: unknown[]; part_popups: unknown[] }>("GET", path);
    const location = { screen: screen.public_id, screen_name: "Membership plan" };
    expect(settings.part_popups).toEqual([
      { popup: privacy.public_id, name: "Privacy & terms", opened_by: "Linked words", ...location },
      { popup: help.public_id, name: "Plan details", opened_by: "A button", ...location },
    ]);
    const { document, fetch, save } = await openTab(quote);
    const table = document.querySelector("[data-l7-table]")!;
    expect(table.querySelector("caption")?.hidden).toBe(false);
    expect(table.querySelector("caption")?.textContent).toBe("Pop-ups in this funnel");
    expect(table.querySelectorAll("th").slice(0, 3).map(th => th.textContent)).toEqual(["Pop-up", "Opens when", "On screens"]);
    const [, ruleRow, ...partRows] = table.querySelectorAll("tr");
    expect(ruleRow!.getAttribute("data-l7-rule")).toBe(rule.id);
    expect(ruleRow!.querySelectorAll("[data-l7-cell-label]").map(label => label.textContent))
      // T354.1.2 Part rows stay read-only. The editor labels stay the same with or without parts.
      .toEqual(["Open", "When", "Where", "How often"]);
    expect(partRows.map(row => row.querySelectorAll("td").map(cell => cell.children[1]!.textContent))).toEqual([
      ["Privacy & terms", "Linked words", "Membership plan"], ["Plan details", "A button", "Membership plan"],
    ]);
    for (const row of partRows) {
      for (const control of ["button", "input", "select", "textarea"]) expect(row.querySelector(control)).toBeNull();
    }
    const writes = () => db.prepare("SELECT total_changes() AS writes").get();
    const beforeSave = writes();
    // INT-F10 ruling: no-op save writes nothing — the untouched Save stays off and sends only the original GET.
    expect(save.disabled).toBe(true);
    save.click();
    await Promise.resolve();
    expect(fetch.mock.calls.map(([url, init]) => [url, init?.method ?? "GET"])).toEqual([[api + path, "GET"]]);
    expect(writes()).toEqual(beforeSave);
    document.querySelector("[data-l7-add]")!.click();
    expect(table.querySelectorAll("tr").slice(-2)).toEqual(partRows);
    for (const remove of table.querySelectorAll("[data-l7-remove]")) remove.click();
    expect(table.querySelectorAll("tr").slice(1)).toEqual(partRows);
    expect(document.querySelector("[data-l7-empty]")!.hidden).toBe(true);
  });

  it("includes scratch containers, answer actions and buttons inside attached pop-ups, scoped to this funnel", async () => {
    const reward = await popup("Reward");
    const offer = await section("Price offer", [button({ do: "price_list", list: "sale", then_popup: reward.public_id })], "popup");
    const question = { type: "TwoButtonYesNo", question_id: "member", internal_field: "member", answer_type: "boolean",
      props: { dyn: { after_answer: { then: "popup", popup: offer.public_id, popup_for: ["true"] } } } };
    const plan = await section("Plan", [{ type: "CardPanel", question_id: "card",
      props: { dyn: { scratch: { cover: "accent", popup: reward.public_id } } }, children: [question] }]);
    const quote = await newQuote(plan);
    await newQuote(await section("Another funnel", [button({ do: "popup_open", popup: reward.public_id })]));
    await request("PUT", settingsPath(quote), {
      rules: [{ id: "offer", popup: offer.public_id, where: [], trigger: { kind: "manual" }, once: true }],
    });
    const settings = await request<{ part_popups: unknown[] }>("GET", settingsPath(quote));
    expect(settings.part_popups).toEqual([
      { screen: plan.public_id, screen_name: "Plan", popup: reward.public_id, name: "Reward", opened_by: "A scratch card is revealed" },
      { screen: plan.public_id, screen_name: "Plan", popup: offer.public_id, name: "Price offer", opened_by: "After an answer" },
      { screen: offer.public_id, screen_name: "Price offer", popup: reward.public_id, name: "Reward", opened_by: "After a button applies a price list" },
    ]);
  });

  it("keeps the existing table and its empty state when no part opens a pop-up", async () => {
    const quote = await newQuote(await section("Introduction", [text("Welcome")]));
    expect(await request("GET", settingsPath(quote))).toMatchObject({ rules: [], part_popups: [] });
    const { document, save, fetch } = await openTab(quote);
    const table = document.querySelector("[data-l7-table]")!;
    expect(table.querySelector("caption")!.hidden).toBe(true);
    expect(table.querySelectorAll("th").map(th => th.textContent)).toEqual(["Open", "When", "Where", "How often", ""]);
    expect(table.querySelectorAll("tbody").flatMap(body => body.children)).toHaveLength(0);
    expect(document.querySelector("[data-l7-empty]")!.hidden).toBe(false);
    // INT-F10 ruling: no-op save writes nothing — with no rules and no change, Save stays off and sends nothing.
    expect(save.disabled).toBe(true);
    save.click();
    await Promise.resolve();
    expect(fetch.mock.calls.filter(([, init]) => init?.method === "PUT")).toEqual([]);
  });

  it("names a target outside the picker on a legacy shared page without changing the screen picker", async () => {
    const target = await popup("Original help");
    const source = await section("Shared introduction", [button({ do: "popup_open", popup: target.public_id })]);
    const home = await section("Home", [text("Welcome")]);
    const quote = await newQuote(home);
    const other = await newQuote(source);
    // Older shared pages could hold a direct placement owned by another variant.
    const sharedPage = db.prepare("INSERT INTO leadgen_funnel_pages (quote_id, public_id, position) VALUES (?, ?, 1)")
      .run(quote.id, mintPublicId("funnel_page"));
    db.prepare("INSERT INTO leadgen_funnel_variant_sections (variant_id, page_id, section_id, position) VALUES (?, ?, ?, 1)")
      .run(other.funnels[0]!.variants[0]!.id, sharedPage.lastInsertRowid, source.id);
    for (let i = 0; i < 200; i++) await popup("Library notice " + i);

    const settings = await request<{ part_popups: unknown[]; popups: { section_public_id: string }[]; screens: unknown[] }>(
      "GET", settingsPath(quote),
    );
    expect(settings.popups).toHaveLength(200);
    expect(settings.popups.map(row => row.section_public_id)).not.toContain(target.public_id);
    expect(settings.screens).toEqual([{ section_public_id: home.public_id, name: "Home" }]);
    expect(settings.part_popups).toEqual([{
      popup: target.public_id, name: "Original help", opened_by: "A button",
      screen: source.public_id, screen_name: "Shared introduction",
    }]);
  });

  it("renders the four resolved branding values and a settings link for each site with an activation record", async () => {
    const start = await section("Start", [{ type: "TwoButtonYesNo", question_id: "start", internal_field: "start", answer_type: "boolean" }, goOn]);
    const quote = await newQuote(await section("Membership", [text("Members"), goOn]));
    await request("PUT", "/quotes/" + quote.id + "/shared-page", { sections: [{ section_id: start.id }] });
    for (const site of ["members", "paused", "unused"]) addSite(db, site, site, "finance");
    const branding = await call(db, "PATCH", "/api/admin/settings", { site_id: "members", updates: {
      site_name: "Members <Club>", favicon_media_id: "uploads/icon.png", logo_media_id: "uploads/logo.svg",
      brand_tokens_json: JSON.stringify({ "tw-brand": "#E8590C" }),
    } });
    expect(branding.status, JSON.stringify(branding.json)).toBe(200);
    await request("PUT", "/quotes/" + quote.id + "/activation/members", { enabled: true, slug: "membership" });
    await request("PUT", "/quotes/" + quote.id + "/activation/paused", { enabled: false, slug: "membership" });
    const html = await page(db, "/admin/leadgen/quotes/" + quote.public_id + "/edit");
    const document = miniDocument(html);
    const block = document.querySelector("[data-publish-branding]")!;
    // 4cee1a05b puts the branding lines under each site's Launch summary.
    expect(block.closest('[data-panel="activation"]')).not.toBeNull();
    expect(block.getAttribute("id")).toBe("lg-activation-list");
    expect(block.querySelectorAll("[data-branding-site] a").filter(link => link.textContent === "Open site settings ›")).toHaveLength(2);
    const sites = block.querySelectorAll("[data-branding-site]");
    expect(sites.map(site => site.getAttribute("data-branding-site"))).toEqual(["members", "paused"]);
    for (const site of sites) {
      const row = site.closest("details[data-site-id]")!;
      expect(row.getAttribute("data-site-id")).toBe(site.getAttribute("data-branding-site"));
      expect(row.querySelector("[data-site-name]")!.textContent).toBe(site.getAttribute("data-branding-site"));
      row.setAttribute("open", "");
      for (const control of ["input", "button", "select", "textarea"]) expect(site.querySelector(control)).toBeNull();
      expect(site.querySelectorAll("dt").map(label => label.textContent)).toEqual(["Site name", "Icon", "Brand colour", "Logo"]);
      expect(site.querySelector("a")!.textContent).toBe("Open site settings ›");
      expect(site.querySelector("a")!.getAttribute("href")).toBe("/admin/settings?site_id=" + site.getAttribute("data-branding-site"));
    }
    expect(html).toContain(SITE_BRANDING_SCRIPT);
    const fetch = vi.fn((path: string, init?: RequestInit) => admin.request(path, init, env(db)));
    runInNewContext(SITE_BRANDING_SCRIPT, { document, fetch });
    await vi.waitFor(() => expect(sites.every(site => site.querySelector("[data-branding-status]")!.hidden)).toBe(true));
    expect(fetch.mock.calls.map(([url, init]) => [url, init?.method ?? "GET"])).toEqual([
      [api + "/sites/members/branding", "GET"], [api + "/sites/paused/branding", "GET"],
    ]);
    expect(sites[0]!.querySelectorAll("dd").map(value => value.textContent)).toEqual([
      "Members <Club>", "/media/uploads/icon.png", "#E8590C", "/media/uploads/logo.svg",
    ]);
    expect(sites[1]!.querySelector('[data-branding-value="favicon_url"]')!.textContent).toBe("Not set");
    expect(sites[1]!.querySelector('[data-branding-value="logo_url"]')!.textContent).toBe("Not set");
  });
});
