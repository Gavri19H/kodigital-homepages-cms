import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { miniDocument } from "./helpers/mini-dom";
import { call, createDb, env, page, type SqliteDb } from "./helpers/x06-a2-sqlite";

const listPath = "/admin/leadgen/quotes";
const apiPath = "/api/admin/leadgen/quotes";
let db: SqliteDb;

beforeEach(() => { db = createDb(); });
afterEach(() => {
  db.close();
  vi.unstubAllGlobals();
  __resetDynamicRegistryForTests();
});

it("opens LeadGen on the Funnels list and keeps the four tab destinations in order", async () => {
  const landing = await admin.request("/admin/leadgen", { redirect: "manual" }, env(db));
  expect(landing.status).toBe(302);
  expect(landing.headers.get("location")).toBe(listPath);
  const doc = miniDocument(await page(db, listPath));
  const tabs = doc.querySelectorAll(".leadgen-tabs a");
  expect(tabs.map(tab => [tab.textContent, tab.getAttribute("href")])).toEqual([
    ["Offers", "/admin/leadgen/offers"],
    ["Sections", "/admin/leadgen/sections"],
    ["Funnels", listPath],
    ["Auction", "/admin/leadgen/auction"],
  ]);
  expect(doc.querySelector('.leadgen-tabs [aria-current="page"]')?.textContent).toBe("Funnels");
  const list = doc.querySelector("table.leadgen-quotes-list")!;
  expect(list.getAttribute("aria-label")).toBe("Funnels list");
  expect(list.querySelector(".empty-state p")?.textContent).toBe("No funnels yet");
  expect(doc.querySelector("[data-create-quote]")?.getAttribute("href")).toBe(listPath + "/new");
  expect(doc.querySelector("[data-create-quote]")?.textContent).toBe("+ New funnel");
});

it("labels the new funnel form and the link back to its list", async () => {
  const doc = miniDocument(await page(db, listPath + "/new"));
  expect(doc.querySelector("h1")?.textContent).toBe("New funnel");
  expect(doc.querySelector(`.lg-new-head a[href="${listPath}"]`)?.textContent).toBe("‹ Funnels");
  expect(doc.querySelector('label[for="lg-q-name"]')?.textContent).toBe("Funnel name");
  expect(doc.getElementById("lg-q-name")?.getAttribute("aria-required")).toBe("true");
  expect(doc.getElementById("lg-q-name")?.getAttribute("name")).toBe("quote_name");
  expect(doc.querySelector('[form="lg-quote-new-form"][type="submit"]')?.textContent).toBe("Create funnel");
});

it.each(["Weight loss", "Existing activity"])("submits and stores the activity %s through the new form", async activity => {
  const seed = await call(db, "POST", apiPath, {
    quote_name: "First funnel", activity: "Existing activity", verticals: ["Health"],
  });
  expect(seed.status).toBe(201);
  // R8-179: the list offers the activities that offers and sections use, not those only a funnel has.
  db.prepare("INSERT INTO leadgen_sections (public_id, section_name, activity, vertical, headline_text, content_json) VALUES (?, ?, ?, ?, ?, ?)")
    .run("lgs_fbc1002words", "Words", "Existing activity", "Health", "Words", '{"components":[]}');
  const doc = miniDocument(await page(db, listPath + "/new"));
  const location = { href: listPath + "/new" };
  const fetch = vi.fn((url: string, init: RequestInit) => admin.request(url, init, env(db)));
  runInNewContext(doc.querySelector("script")!.textContent, { document: doc, window: { location, setTimeout, clearTimeout, addEventListener: vi.fn() }, fetch });

  const picker = doc.querySelector('select[name="activity"]')!;
  const name = doc.getElementById("lg-q-activity-new")!;
  expect(picker.querySelectorAll("option").find(option => option.value === "Existing activity")?.textContent).toBe("Existing activity");
  expect(picker.querySelector('option[value="__new__"]')?.textContent).toBe("+ Add a new activity…");
  expect(name.classList.contains("lg-hidden")).toBe(true);
  const classes = name.classList;
  Object.defineProperty(name, "classList", { value: { ...classes, toggle(key: string, on: boolean) {
    if (on) classes.add(key);
    else classes.remove(key);
  } } });
  picker.value = "__new__";
  picker.fire("change");
  expect(name.classList.contains("lg-hidden")).toBe(false);
  expect(name.focused).toBe(true);
  name.value = "Weight loss";
  if (activity === "Existing activity") {
    picker.value = activity;
    picker.fire("change");
    expect(name.classList.contains("lg-hidden")).toBe(true);
  }
  doc.getElementById("lg-q-name")!.value = "Wellness";
  const health = doc.querySelector('#lg-q-verticals button[value="Health"]')!;
  health.click();
  expect(health.getAttribute("aria-pressed")).toBe("true");
  doc.getElementById("lg-quote-new-form")!.fire("submit");

  await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
  expect(fetch.mock.calls[0]![0]).toBe(apiPath + "?page_size=100&activity=" + encodeURIComponent(activity));
  expect(fetch.mock.calls[0]![1].method).toBe("GET");
  const [url, init] = fetch.mock.calls[1]!;
  expect([url, init.method, JSON.parse(String(init.body))]).toEqual([
    apiPath, "POST", { quote_name: "Wellness", activity, verticals: ["Health"] },
  ]);
  expect((await fetch.mock.results[1]!.value).status).toBe(201);
  const row = db.prepare("SELECT public_id, activity FROM leadgen_quotes WHERE quote_name = ?")
    .get("Wellness") as { public_id: string; activity: string };
  expect(row.activity).toBe(activity);
  await vi.waitFor(() => expect(location.href).toBe(listPath + "/" + row.public_id + "/edit"));
  const next = miniDocument(await page(db, listPath + "/new"));
  const offered = next.querySelectorAll("#lg-q-activity option").map(option => option.value);
  expect(offered).toContain("Existing activity");
  expect(offered).not.toContain("Weight loss");
});

it("uses funnel wording throughout the mounted editor, including accessible labels", async () => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  const created = await call(db, "POST", apiPath, { quote_name: "Wellness", activity: "Health", verticals: ["Health"] });
  expect(created.status).toBe(201);
  const doc = miniDocument(await page(db, listPath + "/" + created.json.public_id + "/edit"));
  expect(doc.querySelector(`.lg-editor-head a[href="${listPath}"]`)?.textContent).toBe("‹ Funnels");
  expect(doc.querySelector(".lg-qtabs")?.getAttribute("aria-label")).toBe("Funnel editor tabs");
  const rename = doc.getElementById("lg-quote-rename"); // its words are its name for a screen reader too
  expect(rename?.getAttribute("aria-label") ?? rename?.textContent).toBe("Rename funnel");
  // The field it leads to is drawn by the script: its name for a screen reader is asked in r6-P15-board.test.ts.
  expect(doc.querySelector("[data-l12-no-sites]")?.textContent).toBe("Active site required");

  const words = doc.root.all().filter(node => node.tagName !== "SCRIPT" && node.tagName !== "STYLE").flatMap(node => [
    ...node.childNodes.filter(child => child.nodeType === 3).map(child => child.textContent),
    ...["aria-label", "title", "placeholder", "alt"].map(attr => node.getAttribute(attr) ?? ""),
  ]);
  expect(words.filter(text => /\bquotes?\b/i.test(text))).toEqual([]);
});

it("sends an operator back to Funnels from a missing funnel", async () => {
  const response = await admin.request(listPath + "/123456/edit", {}, env(db));
  expect(response.status).toBe(404);
  const doc = miniDocument(await response.text());
  expect(doc.querySelector(".empty-state p")?.textContent).toBe("Funnel not found.");
  expect(doc.querySelector(`.empty-state a[href="${listPath}"]`)?.textContent).toBe("Back to Funnels");
});
