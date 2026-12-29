import { describe, expect, it } from "vitest";
import { runInNewContext } from "node:vm";
import type { Page } from "playwright";
import admin from "../src/admin/router";
import { builderStyles } from "../src/admin/leadgen/builder-design";
import { offerSave } from "../src/admin/leadgen/dynamic/l8/offer-save";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { LEADGEN_THEMES_KV_KEY } from "../src/public/leadgen/designs/theme-store";
import { createDb, env } from "./helpers/x06-a2-sqlite";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { miniDocument } from "./helpers/mini-dom";
import { EDITOR, openStage } from "./helpers/t39-stage";
import { openAt, notWhole } from "./helpers/dyn-t238-pieces";
import { settle } from "./helpers/dyn-t286-pieces";
import { addExtra, more, openWorld, plans, regular, saveButton, showPayment, showPlans, typeIn } from "./helpers/dyn-t244-offer";
import { library } from "./helpers/dyn-t367-page";

const themes = "/admin/leadgen/themes", apple = "/admin/leadgen/dyn/l10/apple-pay", offers = "/admin/leadgen/dyn/l8/offers";
const toggle = ".mobile-menu-btn";

it.each([
  [themes, ".tm-topbar-v2", "own"],
  [apple, ".builder-head", "own"],
  [themes + "?embed=1", ".tm-topbar-v2", "embed"],
  [themes + "?inspector=1", ".admin-header", "classic"],
  [apple + "?inspector=1", ".admin-header", "classic"],
] as const)("T348.3 page header on %s", async (path, row, kind) => {
  ensureDynamicRegistered();
  const db = createDb();
  try {
    const res = await admin.request(path, {}, { ...env(db), CACHE: makeKvStub().kv });
    expect(res.status).toBe(200);
    const doc = miniDocument(await res.text());
    expect(!!doc.querySelector(".admin-header")).toBe(kind === "classic");
    expect(doc.querySelectorAll(toggle)).toHaveLength(kind === "embed" ? 0 : 1);
    const top = doc.querySelector(row);
    expect(!!top).toBe(true);
    if (kind !== "embed") expect(top!.children[0]!.className).toBe("mobile-menu-btn");
    if (path.startsWith(apple)) expect(doc.querySelector(".admin-content h1")?.textContent).toBe("Apple Pay domain file");
  } finally { db.close(); }
}, 20_000);

it.each([45, 68])("T348.3 a refused price clears the %ipx offer header", height => {
  const scrolled: string[] = [];
  const target = {
    closest: () => null, style: { scrollMarginTop: "" },
    getBoundingClientRect: () => ({ top: 24, bottom: 54 }),
    scrollIntoView() { scrolled.push(this.style.scrollMarginTop); },
  };
  const document = { querySelector: (selector: string) => selector.includes(".l8-head")
    ? { getBoundingClientRect: () => ({ height }) } : null };
  const place = offerSave.slice(offerSave.indexOf("function placeIssue("), offerSave.indexOf("form.captureOffer ="));
  runInNewContext(place + "\nplaceIssue(target, note)", { document, window: { innerHeight: 844 }, target,
    note: { getBoundingClientRect: () => ({ bottom: 78 }) } });
  expect(scrolled).toEqual([height + 8 + "px"]);
});

it.each([
  ["the mobile drawer clears the editor toggle", /@media\(max-width:768px\)\{\s*[^{}]*:has\([^{}]*\[data-builder\][^{}]*\)\s*>?\s*\.admin-sidebar\{[^}]*top:(?!0)\d+px/],
  ["Themes fills the space below its own row", /\[data-builder\] \.tm-shell\{[^}]*height:100dvh/],
  ["Themes has no admin footer spacer", /\.admin-content:has\([^{}]*\.tm-shell\)\{[^}]*padding-bottom:0/],
  ["the offer keeps its head and status together", /#l8-offer \.l8-head\{[^}]*position:sticky;top:0/],
] as const)("T348.3 %s", (_, rule) => {
  expect(builderStyles.match(rule)?.[0]).toBeTruthy();
});

async function menu(p: Page, width: number, row: string) {
  const button = p.locator(row + " > " + toggle + ":first-child");
  expect(await p.locator(".admin-header").count()).toBe(0);
  expect(await button.isVisible()).toBe(width === 390);
  if (width !== 390) return;
  const before = p.url(), b = (await button.boundingBox())!;
  for (const open of [true, false]) {
    await p.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
    await settle(p);
    expect(p.url()).toBe(before);
    expect(await p.locator("#sidebar.open").count()).toBe(+open);
    expect(await notWhole(button)).toBe("");
    if (open) expect(await notWhole(p.locator("#sidebar a").filter({ hasText: "Dashboard" }).first())).toBe("");
  }
}

async function fullHeight(p: Page) {
  await settle(p);
  expect(await p.locator(".tm-shell").evaluate((e: any) => {
    const d = e.ownerDocument, w = d.defaultView;
    return Math.max(w.innerHeight, d.documentElement.scrollHeight) - (e.getBoundingClientRect().bottom + w.scrollY);
  })).toBeLessThanOrEqual(1);
}

describe.runIf(process.env.T348_BROWSER === "1")("T348.3 browser", () => {
  for (const width of [390, 1280] as const) {
    it.each([[offers, ".leadgen-tabs"], [apple, ".builder-head"], [themes, ".tm-topbar-v2"]])("%s at " + width, async (path, row) => {
      const s = await openStage();
      try {
        if (path === themes) await s.env.CACHE.put(LEADGEN_THEMES_KV_KEY, "{}");
        const p = await openAt(s, EDITOR + path, width, row!);
        await menu(p, width, row!);
        if (path === themes) {
          expect(await p.locator("#tm-new-theme:visible").count()).toBe(1);
          await fullHeight(p);
        }
      } finally { await s.close(); }
    }, 90_000);

    it("picked and embedded Themes at " + width, async () => {
      const w = await library(width), p = w.page;
      try {
        await menu(p, width, ".tm-topbar-v2");
        await fullHeight(p);
        await p.goto(p.url() + "&embed=1");
        await p.locator(".tm-topbar-v2").waitFor();
        expect(await p.locator(toggle).count()).toBe(0);
      } finally { await w.close(); }
    }, 90_000);

    it("long Plans and Payment, refused price and saved price at " + width, async () => {
      const w = await openWorld(width), p = w.page;
      try {
        await showPlans(p);
        await addExtra(p);
        await more(plans(p).last()).click();
        const head = p.locator("#l8-offer .builder-head");
        for (const name of ["Plans", "Payment"]) {
          if (name === "Payment") {
            await showPayment(p);
            const folds = p.locator('#l8-offer [data-insp-tab=Payment] .card > details > summary');
            for (const fold of await folds.all()) {
              if (await fold.isVisible() && !await fold.evaluate((e: any) => e.parentElement.open)) await fold.click();
            }
          }
          await settle(p);
          await p.evaluate("scrollTo(0,document.documentElement.scrollHeight)");
          await settle(p);
          expect(await p.evaluate("scrollY")).toBeGreaterThan(60);
          for (const control of [head.locator("b"), head.locator(".studio-unsaved"), saveButton(p)]) expect(await notWhole(control)).toBe("");
        }
        await showPlans(p);
        const price = regular(1);
        await typeIn(p, price.box(p), "9.999");
        await saveButton(p).click();
        const refusal = p.locator("#l8-offer [data-insp-host-status]:visible");
        await refusal.waitFor();
        await settle(p);
        expect(await notWhole(refusal)).toBe("");
        expect(await notWhole(price.box(p))).toBe("");
        expect(await notWhole(plans(p).last().locator(".l8-issue:visible").first())).toBe("");
        await typeIn(p, price.box(p), "12.34");
        await saveButton(p).click();
        await p.getByText("Saved.", { exact: true }).first().waitFor();
        expect(price.cents(await w.stored())).toBe(1234);
        await w.reload();
        await showPlans(p);
        expect(await price.box(p).inputValue()).toBe("12.34");
      } finally { await w.close(); }
    }, 120_000);
  }
});
