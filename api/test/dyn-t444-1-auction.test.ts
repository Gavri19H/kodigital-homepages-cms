import { beforeAll, describe, it } from "vitest";
import { EDITOR, openStage } from "./helpers/t39-stage";
import { AUCTION, settle, world, type Page, type World } from "./helpers/dyn-t249";
import { open, top } from "./helpers/dyn-t290";
import { headFaults, toAuction } from "./helpers/dyn-t297";
import { Checks, innerTabs, saves, strip, visible, widths, windowAt, type Width } from "./helpers/dyn-t444-check";

for (const [i, width] of widths.entries()) describe("piece " + (2 + i), () => {
  it("T444.2-3 S0:AUCTION-LIST-MENU-EDGE " + width, async () => {
    const c = new Checks();
    await c.see(3, "Last visible auction → More actions", "all actions including Delete inside the window", async () => {
      const s = await openStage({ seedOffers: true, runtimeAssets: true, usVisitor: true, ordinaryBrowser: true, hasTouch: width === 390 });
      try {
        const p = await s.open(width, windowAt(width).height);
        p.setDefaultTimeout(6000);
        const quote_id = (s.db.prepare("SELECT id FROM leadgen_quotes LIMIT 1").get() as { id: number }).id;
        for (let j = 0; j < 32; j++) await s.send("POST", "/auctions", { auction_name: "Winter " + j, quote_id, status: "active" });
        await p.goto(EDITOR + "/admin/leadgen/auction");
        await p.locator("[data-builder-rows]").first().waitFor();
        await settle(p);
        const actions = p.getByRole("button", { name: /^More actions for/ }).filter({ visible: true });
        const last = actions.last();
        await last.evaluate((b: any) => b.scrollIntoView({ block: "end", inline: "nearest" }));
        await settle(p);
        const box = await last.boundingBox();
        if (!box || box.y < windowAt(width).height - 100) return ["last row at " + box?.y];
        await last.click();
        const menu = p.getByRole("menu").filter({ visible: true });
        await menu.getByRole("menuitem", { name: /Delete/ }).waitFor();
        await menu.evaluate((e: any) => e.setAttribute("data-t444-menu", ""));
        await c.design(3, p, "More actions", { root: "[data-t444-menu]", menu: true, fits: true });
        return menu.evaluate((e: any) => {
          const d = e.ownerDocument, w = d.defaultView;
          return [e, ...e.querySelectorAll('[role=menuitem]')].filter(x => x.checkVisibility()).flatMap(x => {
            const r = x.getBoundingClientRect();
            return r.left < 0 || r.top < 0 || r.right > w.innerWidth || r.bottom > w.innerHeight ||
              !x.contains(d.elementFromPoint(r.left + r.width/2, r.bottom - 2)) ? [x.innerText + " bottom " + r.bottom] : [];
          });
        });
      } finally { await s.close(); }
    });
    c.check(3);
  }, 90000);
});

const root = "[data-t444-auction]";
async function mark(p: Page) {
  await innerTabs(p).first().waitFor();
  await innerTabs(p).first().evaluate((e: any) => {
    const host = e.closest("[data-insp-root]") || e.parentElement.parentElement;
    host.setAttribute("data-t444-auction", "");
  });
}
const choose = async (p: Page, name: RegExp) => {
  await innerTabs(p).filter({ hasText: name }).click();
  await settle(p);
};
async function layout(c: Checks, p: Page, width: Width) {
  await mark(p);
  await c.see(5, "Open Auction", "eight scrolling tabs with 3 px gaps", () => strip(p, 8));
  const names = await innerTabs(p).allInnerTexts();
  await c.see(4, "Open Auction", "eight short tabs in one row", async () =>
    [...await strip(p, 8), ...names.filter(n => n.trim().split(/\s+/).length > 3)]);
  for (const name of names) {
    await c.see(4, "Auction → " + name, "short labels and one single-line hint per group", async () => {
      await innerTabs(p).nth(names.indexOf(name)).click();
      await settle(p);
      await c.design(4, p, name, { root, tables: true });
      return visible(p, root + " :is(.form-label,.form-help,.lg-insp-hint,summary)").evaluateAll((els: any[]) =>
        els.flatMap(e => {
          const r = e.ownerDocument.createRange(); r.selectNodeContents(e);
          const hint = e.matches(".form-help,.lg-insp-hint");
          return (hint ? new Set([...r.getClientRects()].map(x => Math.round(x.y))).size > 1 :
            e.innerText.trim().split(/\s+/).length > 3) ? [e.innerText] : [];
        }));
    });
    if (/who|bucket|settings|reports/i.test(name)) await c.see(5, "Auction → " + name, "3 px between choices", async () =>
      visible(p, root + " :is(button,[role=radio],a)").evaluateAll((list: any[]) => {
        const faults: string[] = [];
        for (const b of list) {
          const a = b.previousElementSibling;
          if (!a || !list.includes(a)) continue;
          const x = a.getBoundingClientRect(), y = b.getBoundingClientRect();
          if (Math.abs(y.top - x.top) < 2 && y.left - x.right < 2.9) faults.push(a.innerText + "/" + b.innerText + " gap " + (y.left - x.right));
        }
        return faults;
      }));
  }
  await c.see(4, "Auction head", "T297 layout", async () => (await headFaults(p, width, AUCTION)).faults.map(x => x.says));
}

async function buckets(c: Checks, p: Page) {
  await choose(p, /who|bucket|where/i);
  await c.see(15, "Who goes where → stored answer", "grey line lock, spoken Locked, 6 px from its value", async () => {
    const cell = p.locator("td").filter({ hasText: "WinterCode" }).filter({ visible: true }).first();
    await cell.waitFor();
    await c.design(15, p, "Answer values", { root, tables: true });
    return cell.evaluate((td: any) => {
      const svg = td.querySelector("svg"), icon = svg?.querySelector("path,rect") || svg;
      if (!icon || /🔒/.test(td.innerText)) return [td.innerText];
      const css = td.ownerDocument.defaultView.getComputedStyle(icon);
      const range = td.ownerDocument.createRange();
      const text = [...td.childNodes].find(n => n.textContent.includes("WinterCode"));
      range.selectNodeContents(text);
      const gap = range.getBoundingClientRect().left - svg.getBoundingClientRect().right;
      const label = svg.closest("[aria-label]")?.getAttribute("aria-label");
      return !["rgb(107, 116, 134)", "rgb(138, 147, 163)"].includes(css.stroke) || label !== "Locked" || Math.abs(gap - 6) > 1
        ? [css.stroke + " " + label + " gap " + gap] : [];
    });
  });
  await visible(p, "[data-bucket-edit]").last().click();
  const form = p.locator("#lg-bk-form");
  await form.waitFor();
  await c.design(8, p, "Edit bucket", { root, panelSpacing: true });
  await c.see(8, "Edit last bucket", "no conditions once and short hints", async () => {
    const words = await p.locator(root).innerText();
    const n = words.match(/no conditions/gi)?.length ?? 0;
    const long = (await visible(p, "#lg-bk-form p").allInnerTexts()).filter(t => t.trim().split(/\s+/).length > 12);
    return n === 1 ? long : ["no conditions × " + n, ...long];
  });
  await c.see(7, "Change bucket → Save bucket → refused", "red #C0392B on white, draft kept", async () => {
    const field = form.locator("#lg-bk-name");
    await field.fill("Changed bucket");
    await p.route("**/buckets/*", r => r.request().method() === "PATCH" ?
      r.fulfill({ status: 400, json: { error: "PRIVATE_DB_TRACE", fields: { name: "PRIVATE_DB_TRACE" } } }) : r.fallback());
    await visible(p, "#lg-bk-save").or(p.getByRole("button", { name: "Save bucket", exact: true })).first().click();
    const alert = visible(p, "#lg-bk-form [role=alert]").first();
    await alert.waitFor();
    await c.design(7, p, "Refused bucket", { root: "#lg-bk-form" });
    const look = await alert.evaluate((e: any) => {
      const style = e.ownerDocument.defaultView.getComputedStyle(e);
      return [style.color, style.backgroundColor, e.innerText] as string[];
    });
    return look[0] === "rgb(192, 57, 43)" && ["rgba(0, 0, 0, 0)", "rgb(255, 255, 255)"].includes(look[1]!) &&
      !look.join("").includes("PRIVATE_DB_TRACE") && await field.inputValue() === "Changed bucket" ? [] : look;
  });
}

async function rename(c: Checks, p: Page, w: World, width: Width) {
  const path = "/auctions/" + w.auction;
  const field = visible(p, '[data-insp-input][aria-label="Name"]');
  const stored = async () => String((await w.s.send("GET", path)).auction_name);
  const reload = async () => { await p.reload(); await mark(p); await choose(p, /^Settings$/); };
  await choose(p, /^Settings$/);
  await c.see(6, "Settings → Name → Save", "new name immediately in head and after reload", async () => {
    await field.fill("Summer 61"); await field.press("Tab");
    await visible(p, "[data-insp-host-save]").click();
    await p.waitForLoadState("networkidle"); await settle(p);
    const bad = (await headFaults(p, width, "Summer 61")).faults.map(x => x.says);
    if (await stored() !== "Summer 61") bad.push("stored " + await stored());
    await reload();
    if (await field.inputValue() !== "Summer 61") bad.push("reopened " + await field.inputValue());
    return bad;
  });
  await saves(c, 6, w.s, p, {
    path, button: visible(p, "[data-insp-host-save]"), reload,
    type: async n => { await field.fill("Summer " + n); await field.press("Tab"); },
    value: async () => Number((await field.inputValue()).split(" ").pop()),
    stored: async () => Number((await stored()).split(" ").pop()),
    other: async () => { await w.s.send("PATCH", path, { auction_name: "Summer 77" }); },
    acknowledged: async () => (await headFaults(p, width, await stored())).faults.map(x => x.says),
  });
}
for (const [i, width] of widths.entries()) describe("piece " + (4 + i), () => {
  const c = new Checks();
  beforeAll(async () => {
    const w = await world({ full: true });
    try {
      await c.see(15, "Link variant and bucket", "stored answer comparison", async () => {
        const id = w.s.rowId("leadgen_auctions", w.auction);
        w.s.db.prepare("UPDATE leadgen_funnel_variants SET auction_id=?,status='active' WHERE funnel_id IN (SELECT id FROM leadgen_funnels WHERE quote_id=?)")
          .run(id, w.s.rowId("leadgen_quotes", w.quote));
        await w.s.send("POST", "/auctions/" + w.auction + "/buckets", { name: "Season", conditions_json: { groups: [{ field: "season", op: "eq", value: "WinterCode" }] }, shares: [{ name: "First", share_pct: 100 }] });
        return [];
      });
      const h = await open(w, width, "offer-rules");
      await toAuction(h); await top(h.p);
      await c.see(4, "Auction", "eight tabs", async () => { await layout(c, h.p, width); return []; });
      await c.see(6, "Settings", "auction name", async () => { await rename(c, h.p, w, width); return []; });
      await c.see(8, "Who goes where", "Edit bucket", async () => { await buckets(c, h.p); return []; });
    } finally { await w.close(); }
  }, 180000);
  for (const [row, key] of [[4,"AUCTION-PAGE-LOOK"],[5,"AUCTION-TABS-TWO-ROWS"],[6,"AUCTION-NAME-IN-HEAD"],[7,"SHARE-RULE-REFUSAL-LOOK"],[8,"SHARE-RULE-WORDS"],[15,"SPLIT-LOCK-EMOJI"]] as const)
    it("T444.2-" + row + " S0:" + key + " " + width, () => c.check(row));
});
