import { setImmediate as settleRequests } from "node:timers/promises";
import { runInNewContext } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { registerL12FlowTab } from "../src/admin/leadgen/dynamic/l12/flow-tab";
import { dynQuoteTabs, type DynQuoteTab } from "../src/admin/leadgen/dynamic/slots";
import type { L12Settings } from "../src/public/leadgen/dynamic/l12/area";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

const flowUrl = "/api/admin/leadgen/dyn/l12/flow?quote_id=41";
const offersUrl = "/api/admin/leadgen/dyn/l8/offers";
const testLinkUrl = "/api/admin/leadgen/dyn/l8/test-link";
const quote = "lgq_walk";
const remember = "Remember progress — a returning visitor continues where they stopped";
const days = "Keep progress for (days)";
const ads = "Keep ad details for 90 days (first and latest ad, Facebook, Google, TikTok and AppLovin click ids)";
const extraIds = "Extra click id names";
const codes = "Apply codes from the link (promo, coupon, ref)";
const testAll = "Treat every visit as a test";
const markVisit = "Mark as a test visit";
const forceOffer = "Force a product offer";
const audienceHelp = "A returning visitor = someone with saved progress on this device. Anyone = opens this screen even without earlier answers.";
const screens = [
  { public_id: "lgs_goal", name: "Goal" },
  { public_id: "lgs_paywall", name: "<b>Paywall</b>" },
];
const sites = [{ domain: "walk.example", slug: "daily-walk" }, { domain: "root.example", slug: null }];
const items = [
  { id: "lgpo_walk", name: "<b>Walk</b>", status: "active" },
  { id: "lgpo_retired", name: "Retired", status: "archived" },
  { id: "lgpo_run", name: "Run", status: "active" },
];
const markedUrl = "https://walk.example/lg/daily-walk?lg_test=marked-fixture";
const forcedUrl = "https://walk.example/lg/daily-walk?lg_offer=forced-fixture";

let tab: DynQuoteTab;
beforeAll(() => {
  __resetDynamicRegistryForTests();
  registerL12FlowTab();
  tab = dynQuoteTabs().find(entry => entry.key === "flow")!;
});
afterAll(__resetDynamicRegistryForTests);

function render(quoteId = 41) {
  return tab.render({ db: {} as D1Database, quoteId });
}

function namedFields(scope: MiniNode, name: string) {
  return scope.querySelectorAll("input, select").filter(control => {
    const label = control.id ? scope.querySelector(`label[for="${control.id}"]`) : control.closest("label");
    return (control.getAttribute("aria-label") ?? label?.textContent.trim()) === name;
  });
}

function field(scope: MiniNode, name: string) {
  const controls = namedFields(scope, name);
  expect(controls, name).toHaveLength(1);
  return controls[0]!;
}

function button(scope: MiniNode, name: string) {
  const buttons = scope.querySelectorAll("button").filter(node => node.textContent === name);
  expect(buttons, name).toHaveLength(1);
  return buttons[0]!;
}

function options(select: MiniNode) {
  expect(select.tagName).toBe("SELECT");
  return select.querySelectorAll("option").map(option => [option.value, option.textContent]);
}

async function openTab(fixtures: {
  settings?: L12Settings;
  activations?: typeof sites;
  offers?: Response | Error;
  initialRead?: Promise<Response>;
} = {}) {
  const document = miniDocument(`<div id="lg-quote-editor" data-quote-public-id="${quote}">${await render()}</div>`);
  const panel = document.querySelector("section[data-l12-flow]")!;
  const status = panel.querySelector("[data-l12-status]")!;
  const writeText = vi.fn(async (_value: string) => {});
  const fetch = vi.fn(async (url: string, init: RequestInit = {}) => {
    const method = init.method ?? "GET";
    if (url === flowUrl && method === "GET") {
      return fixtures.initialRead ?? Response.json({
        settings: fixtures.settings ?? { v: 1 }, screens, activations: fixtures.activations ?? sites, has_signing_key: true,
      });
    }
    if (url === offersUrl && method === "GET") {
      if (fixtures.offers instanceof Error) throw fixtures.offers;
      return fixtures.offers ?? Response.json({ items });
    }
    if (url === flowUrl && method === "PUT") return Response.json({ settings: JSON.parse(String(init.body)) });
    if (url === testLinkUrl && method === "POST") return Response.json({
      url: JSON.parse(String(init.body)).mark ? markedUrl : forcedUrl, expires_at: "2026-12-14T10:11:12.000Z",
    });
    throw new Error(`Unexpected request ${method} ${url}`);
  });
  runInNewContext(tab.script!, { document, fetch, navigator: { clipboard: { writeText } } });
  await settleRequests();

  function writes(method: "PUT" | "POST") {
    return fetch.mock.calls.filter(([, init]) => init?.method === method)
      .map(([url, init]) => ({ url, body: JSON.parse(String(init?.body)) }));
  }
  return { panel, status, writeText, fetch, writes };
}

it("registers Flow and renders the labelled controls, empty link list and status for the numeric quote", async () => {
  expect(tab).toMatchObject({ lane: "l12", key: "flow", label: "Flow" });
  const document = miniDocument(await render());
  const panel = document.querySelector('section[data-l12-flow][data-quote-id="41"]')!;
  // contract fn-visits, L10-19
  expect(panel.querySelector("h3")?.textContent).toBe("Progress");
  expect(panel.querySelector("[data-l12-links]")?.children).toHaveLength(0);
  expect(panel.querySelectorAll("[data-l12-link]")).toHaveLength(0);
  expect(panel.querySelector('p[data-l12-status][role="status"]')?.textContent).toBe("");
  for (const name of [remember, ads, codes, testAll]) {
    const input = field(panel, name);
    expect(input.getAttribute("type")).toBe("checkbox");
    expect(input.checked).toBe(false);
  }
  expect(field(panel, markVisit).getAttribute("type")).toBe("checkbox");
  expect(field(panel, markVisit).checked).toBe(true);
  const duration = field(panel, days);
  expect(["type", "min", "max", "step", "value"].map(key => duration.getAttribute(key)))
    .toEqual(["number", "1", "365", "1", "30"]);
  expect(field(panel, extraIds).getAttribute("type")).toBe("text");
  expect(options(field(panel, forceOffer))).toEqual([["", "Use the auction"]]);
  expect(field(panel, "Test link").hasAttribute("readonly")).toBe(true);
  expect(panel.textContent).toContain("Valid for 7 days.");
  expect(panel.querySelectorAll("button").map(node => node.textContent))
    .toEqual(["Add a link", "Add a link answer", "Make a test link", "Save flow settings"]);
});

it("escapes the quote id as a single attribute and supplies an ES5 ASCII script", async () => {
  const unusualId = '41" data-extra="<b>&\'';
  const html = await render(unusualId as unknown as number);
  expect(html).toContain('data-quote-id="41&quot; data-extra=&quot;&lt;b&gt;&amp;&#39;"');
  const panel = miniDocument(html).querySelector("[data-l12-flow]")!;
  expect(panel.getAttribute("data-quote-id")).toBe(unusualId);
  expect(panel.hasAttribute("data-extra")).toBe(false);
  expect(tab.script).not.toMatch(/=>|\b(?:let|const|async|await)\b|`|[^\x00-\x7f]/);
  expect(tab.script).not.toContain("${");
});

it("fills all controls from the quote's GET and keeps the saved link id on PUT", async () => {
  const settings: L12Settings = {
    v: 1, remember: { days: 73 }, links: [{ id: "email", section: "lgs_paywall", who: "anyone" }],
    ads: { extra_click_ids: ["msclkid", "Partner_Id"] }, codes: true, test_all: true,
  };
  const { panel, fetch, writes, status } = await openTab({ settings });
  expect(fetch.mock.calls.map(([url, init]) => [init?.method ?? "GET", url]))
    .toEqual([["GET", flowUrl], ["GET", offersUrl]]);
  for (const name of [remember, ads, codes, testAll]) expect(field(panel, name).checked).toBe(true);
  expect(field(panel, days).value).toBe("73");
  expect(field(panel, extraIds).value).toBe("msclkid, Partner_Id");
  const row = panel.querySelector("[data-l12-link]")!;
  expect(field(row, "Screen").value).toBe("lgs_paywall");
  expect(field(row, "Who can open it").value).toBe("anyone");
  // INT-F10 ruling: no-op save writes nothing. A real edit keeps the saved link id on PUT.
  field(panel, days).value = "74";
  panel.fire("input"); // set values register as typed edits (INT-F10: Save is on only after a change)
  button(panel, "Save flow settings").click();
  await settleRequests();
  expect(writes("PUT")).toEqual([{ url: flowUrl, body: { ...settings, remember: { days: 74 } } }]);
  expect(status.textContent).toBe("Saved");
});

it("adds screen and audience picks, updates each site's read-only link, copies it and removes the row", async () => {
  const { panel, writeText } = await openTab();
  button(panel, "Add a link").click();
  const row = panel.querySelector("[data-l12-link]")!;
  const screen = field(row, "Screen");
  const who = field(row, "Who can open it");
  expect(options(screen)).toEqual([["lgs_goal", "Goal"], ["lgs_paywall", "<b>Paywall</b>"]]);
  expect(screen.querySelector("b")).toBeNull();
  // contract fn-visits, L10-19
  expect(options(who)).toEqual([["returning", "Returning visitors"], ["anyone", "Anyone"]]);
  expect(who.value).toBe("returning");
  expect(row.querySelector("#" + who.getAttribute("aria-describedby"))?.textContent).toBe(audienceHelp);
  const links = namedFields(row, "Link");
  expect(links.map(input => input.hasAttribute("readonly"))).toEqual([true, true]);
  expect(links.map(input => input.value)).toEqual([
    "https://walk.example/lg/daily-walk?lg_screen=lgs_goal", "https://root.example/lg?lg_screen=lgs_goal",
  ]);
  screen.value = "lgs_paywall";
  screen.fire("change");
  const updated = ["https://walk.example/lg/daily-walk?lg_screen=lgs_paywall", "https://root.example/lg?lg_screen=lgs_paywall"];
  expect(namedFields(row, "Link").map(input => input.value)).toEqual(updated);
  const copies = row.querySelectorAll("button").filter(node => node.textContent === "Copy link");
  expect(copies).toHaveLength(2);
  writeText.mockRejectedValueOnce(new Error("Clipboard unavailable"));
  for (const copy of copies) copy.click();
  await settleRequests();
  expect(writeText.mock.calls).toEqual(updated.map(url => [url]));
  // R7-341 "Copy says Copied", and a refused copy says what to do.
  const notes = () => row.querySelectorAll("[data-l12-copied]").map(note => note.textContent);
  expect(notes()).toEqual(["Could not copy; select the link and copy it.", "Copied"]);
  screen.value = "lgs_goal";
  screen.fire("change");
  expect(notes()).toEqual(["", ""]);
  button(row, "Remove").click();
  expect(panel.querySelectorAll("[data-l12-link]")).toHaveLength(0);
});

it("saves only the version when nothing is ticked, even with unused values in the inputs", async () => {
  const { panel, writes, status } = await openTab();
  field(panel, days).value = "120";
  field(panel, extraIds).value = "msclkid";
  panel.fire("input"); // set values register as typed edits (INT-F10: Save is on only after a change)
  // INT-F10 ruling: no-op save writes nothing. Unused values are no change, so Save stays off.
  expect(button(panel, "Save flow settings").disabled).toBe(true);
  button(panel, "Save flow settings").click();
  await settleRequests();
  expect(writes("PUT")).toEqual([]);
  field(panel, codes).checked = true;
  panel.fire("change");
  button(panel, "Save flow settings").click();
  await settleRequests();
  expect(writes("PUT")).toEqual([{ url: flowUrl, body: { v: 1, codes: true } }]);
  expect(status.textContent).toBe("Saved");
});

it("saves all enabled settings and trimmed click ids, independently of the forced test offer", async () => {
  const { panel, writes, status } = await openTab();
  for (const name of [remember, ads, codes, testAll]) field(panel, name).checked = true;
  field(panel, days).value = "19";
  field(panel, extraIds).value = " , msclkid,, Partner_Id  , ";
  field(panel, forceOffer).value = "lgpo_walk";
  button(panel, "Add a link").click();
  const row = panel.querySelector("[data-l12-link]")!;
  field(row, "Screen").value = "lgs_paywall";
  panel.fire("input"); // set values register as typed edits (INT-F10: Save is on only after a change)
  button(panel, "Save flow settings").click();
  await settleRequests();
  expect(writes("PUT")).toEqual([{ url: flowUrl, body: {
    v: 1, remember: { days: 19 }, links: [{ id: "k1", section: "lgs_paywall", who: "returning" }],
    ads: { extra_click_ids: ["msclkid", "Partner_Id"] }, codes: true, test_all: true,
  } }]);
  expect(status.textContent).toBe("Saved");
});

it("allocates distinct link ids around saved and removed rows and can save ad tracking without extras", async () => {
  const { panel, writes } = await openTab({ settings: {
    v: 1, links: [{ id: "k1", section: "lgs_paywall", who: "returning" }],
  } });
  button(panel, "Add a link").click();
  const [saved, added] = panel.querySelectorAll("[data-l12-link]");
  expect(added!.getAttribute("data-l12-link")).toBe("k2");
  button(saved!, "Remove").click();
  field(panel, ads).checked = true;
  field(panel, extraIds).value = " , , ";
  panel.fire("input"); // set values register as typed edits (INT-F10: Save is on only after a change)
  button(panel, "Save flow settings").click();
  await settleRequests();
  expect(writes("PUT")).toEqual([{ url: flowUrl, body: {
    v: 1, links: [{ id: "k2", section: "lgs_goal", who: "returning" }], ads: {},
  } }]);
});

it.each([
  ["404", Response.json({ error: "Not found" }, { status: 404 })],
  ["201", Response.json({ items }, { status: 201 })],
  ["network error", new Error("Offline")],
] as const)("keeps only Use the auction when the offers read returns %s", async (_reason, offers) => {
  const { panel, writes } = await openTab({ offers });
  expect(options(field(panel, forceOffer))).toEqual([["", "Use the auction"]]);
  button(panel, "Make a test link").click();
  await settleRequests();
  expect(writes("POST")).toEqual([{ url: testLinkUrl, body: { quote, mark: true } }]);
  expect(field(panel, "Test link").value).toBe(markedUrl);
});

it("picks an active offer by name and can force it with or without marking the visit", async () => {
  const { panel, writes, fetch, status } = await openTab();
  const offer = field(panel, forceOffer);
  expect(options(offer)).toEqual([["", "Use the auction"], ["lgpo_walk", "<b>Walk</b>"], ["lgpo_run", "Run"]]);
  expect(offer.querySelector("b")).toBeNull();
  const mark = field(panel, markVisit);
  const output = field(panel, "Test link");
  const make = button(panel, "Make a test link");
  offer.value = "lgpo_run";
  offer.fire("change");
  make.click();
  await settleRequests();
  expect(output.value).toBe(markedUrl);
  mark.checked = false;
  mark.fire("change");
  expect(output.value).toBe("");
  make.click();
  await settleRequests();
  expect(output.value).toBe(forcedUrl);
  offer.value = "";
  offer.fire("change");
  expect(output.value).toBe("");
  const error = "Mark the visit as a test or choose an offer to force.";
  fetch.mockResolvedValueOnce(Response.json({ error }, { status: 400 }));
  make.click();
  await settleRequests();
  expect(output.value).toBe("");
  expect(status.textContent).toBe(error);
  expect(writes("POST")).toEqual([
    { url: testLinkUrl, body: { quote, mark: true, force: "lgpo_run" } },
    { url: testLinkUrl, body: { quote, mark: false, force: "lgpo_run" } },
    { url: testLinkUrl, body: { quote, mark: false } },
  ]);
  expect(writes("PUT")).toEqual([]);
});

it("shows the activation instructions for screen and test links when the quote has no active site", async () => {
  const { panel, status, fetch } = await openTab({ activations: [] });
  button(panel, "Add a link").click();
  expect(namedFields(panel, "Link")).toHaveLength(0);
  const notice = panel.querySelector("[data-l12-no-sites]")!;
  expect(notice.hidden).toBe(false);
  // contract C28, L10-02
  expect(notice.textContent).toBe("Turn the funnel on for a site to get its link.");
  const error = "This funnel has no enabled activation on a matching site.";
  fetch.mockResolvedValueOnce(Response.json({ error }, { status: 404 }));
  button(panel, "Make a test link").click();
  await settleRequests();
  expect(field(panel, "Test link").value).toBe("");
  expect(status.textContent).toBe(error);
});

it("clears an earlier test link and shows the signing error from a 503", async () => {
  const { panel, fetch, status } = await openTab();
  const make = button(panel, "Make a test link");
  make.click();
  await settleRequests();
  expect(field(panel, "Test link").value).toBe(markedUrl);
  fetch.mockResolvedValueOnce(Response.json({ error: "Test links need the signing key." }, { status: 503 }));
  make.click();
  await settleRequests();
  expect(field(panel, "Test link").value).toBe("");
  expect(status.textContent).toBe("Test links need the signing key.");
});

it("shows every validation message on 400 and lets the operator correct and save", async () => {
  const { panel, fetch, status, writes } = await openTab();
  field(panel, remember).checked = true;
  field(panel, days).value = "0";
  field(panel, ads).checked = true;
  field(panel, extraIds).value = "utm_source";
  // contract WC-10c: Save first re-reads the stored record, then writes the changed settings over it.
  fetch.mockResolvedValueOnce(Response.json({ settings: { v: 1 }, screens, activations: sites, has_signing_key: true }));
  fetch.mockResolvedValueOnce(Response.json({ issues: [
    { path: "remember.days", code: "invalid_remember_days", message: "Choose 1 to 365 days." },
    { path: "ads.extra_click_ids[0]", code: "reserved_click_id", message: "Choose another click id." },
  ] }, { status: 400 }));
  const save = button(panel, "Save flow settings");
  panel.fire("input"); // set values register as typed edits (INT-F10: Save is on only after a change)
  save.click();
  await settleRequests();
  expect(status.textContent).toBe("Choose 1 to 365 days. Choose another click id.");
  expect(field(panel, days).value).toBe("0");
  field(panel, days).value = "1";
  field(panel, extraIds).value = "";
  panel.fire("input");
  save.click();
  await settleRequests();
  expect(writes("PUT").map(write => write.body)).toEqual([
    { v: 1, remember: { days: 0 }, ads: { extra_click_ids: ["utm_source"] } },
    { v: 1, remember: { days: 1 }, ads: {} },
  ]);
  expect(status.textContent).toBe("Saved");
});

it("protects saved settings while the initial read is pending and if it fails", async () => {
  let finish!: (response: Response) => void;
  const initialRead = new Promise<Response>(resolve => { finish = resolve; });
  const { panel, writes, status } = await openTab({ initialRead });
  const controls = panel.querySelector("fieldset")!;
  expect(controls.hasAttribute("disabled")).toBe(true);
  panel.fire("input"); // set values register as typed edits (INT-F10: Save is on only after a change)
  button(panel, "Save flow settings").click();
  // contract C28, L10-02
  finish(Response.json({ error: "Funnel not found" }, { status: 404 }));
  await settleRequests();
  // contract C28, L10-02
  expect(status.textContent).toBe("Funnel not found");
  expect(controls.hasAttribute("disabled")).toBe(true);
  panel.fire("input"); // set values register as typed edits (INT-F10: Save is on only after a change)
  button(panel, "Save flow settings").click();
  expect(writes("PUT")).toEqual([]);
});

// R7-341 "Test link covers every site": the first site's link stands in the field, each other site gets its own.
it("shows a test link for every active site and copies each", async () => {
  const { panel, fetch, writeText } = await openTab();
  const links = [{ site: "walk.example", url: markedUrl }, { site: "root.example", url: "https://root.example/lg?lg_test=marked-fixture" }];
  const answer = () => fetch.mockResolvedValueOnce(Response.json({ url: markedUrl, links, expires_at: "2026-12-14T10:11:12.000Z" }));
  answer();
  button(panel, "Make a test link").click();
  await settleRequests();
  expect(field(panel, "Test link").value).toBe(markedUrl);
  const other = field(panel, "Test link for root.example");
  expect(other.value).toBe(links[1]!.url);
  const group = other.closest(".form-group")!;
  button(group, "Copy link").click();
  await settleRequests();
  expect(writeText.mock.calls).toEqual([[links[1]!.url]]);
  expect(group.querySelector("[data-l12-copied]")!.textContent).toBe("Copied");
  answer(); // made again: no second copy of the list
  button(panel, "Make a test link").click();
  await settleRequests();
  expect(namedFields(panel, "Test link for root.example")).toHaveLength(1);
  field(panel, markVisit).fire("change");
  expect(namedFields(panel, "Test link for root.example")).toHaveLength(0);
});

// R7-341: the days count only while progress is remembered.
it.each([[undefined, true], [{ days: 45 }, false]])("with Remember progress %j the days field is off: %s", async (saved, off) => {
  const { panel } = await openTab({ settings: { v: 1, ...(saved && { remember: saved }) } });
  expect(field(panel, days).disabled).toBe(off);
  const box = field(panel, remember);
  box.checked = off;
  box.fire("change");
  expect(field(panel, days).disabled).toBe(!off);
});
