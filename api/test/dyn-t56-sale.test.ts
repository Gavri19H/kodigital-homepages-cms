import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startSales, type Store } from "./helpers/t56-sales";

let sales: Awaited<ReturnType<typeof startSales>>;
beforeAll(async () => { sales = await startSales(); }, 60_000);
afterAll(async () => { await sales?.close(); }, 60_000);

const A = "?utm_source=red&utm_campaign=one&gclid=G1&promo=sun&ref=lee";
const B = "?utm_source=blue&utm_campaign=two&gclid=G2";
const red = { source: "red", campaign: "one", gclid: "G1" };
const blue = { source: "blue", campaign: "two", gclid: "G2" };
const codes = { discount: "SUN", referral: "LEE" };
const both = { first: red, latest: blue, ...codes };
const pixel = "1234567890";
const charge = [{ way: "card", cents: 2499, currency: "usd" }];

// The brief names the facts but leaves Stripe's metadata spelling open.
// Accept flat keys or JSON records. Each touch must be identified by its
// own key or parent, even when its values happen to equal the other touch.
function attribution(update: Record<string, string>) {
  const result: Record<string, Record<string, string> | string> = {};
  function read(path: string, value: unknown) {
    if (typeof value === "string" && value.trimStart().startsWith("{")) {
      try { value = JSON.parse(value); } catch { /* ordinary text */ }
    }
    if (value && typeof value === "object") {
      for (const [name, child] of Object.entries(value)) read(path + "_" + name, child);
      return;
    }
    if (typeof value !== "string" || !value) return;
    const key = path.replace(/([a-z])([A-Z])/g, "$1_$2").toLowerCase().replace(/[^a-z0-9]+/g, "_");
    const first = /_first(_|$)/.test(key), latest = /_(latest|last)(_|$)/.test(key);
    const fact = /_(source|campaign|gclid)(_|$)/.exec(key)?.[1];
    if (fact && first !== latest) {
      const touch = first ? "first" : "latest";
      const record = (result[touch] ??= {}) as Record<string, string>;
      if (record[fact] && record[fact] !== value) throw Error("Conflicting " + path);
      record[fact] = value;
    } else if (/_(discount|promo|coupon)(?:_code)?$/.test(key)) result.discount = value;
    else if (/_(ref|referral)(?:_code)?$/.test(key)) result.referral = value;
    else if (/_(utm|gclid|fbclid|click_ids?|ad_ids?|link_codes?)(_|$)/.test(key)) result[key] = value;
  }
  read("", update);
  return result;
}

for (const [name, paths, action, expected] of [
  ["1 first and latest", [A, B], "pay", both],
  ["2 plain reopen and reload", [A, ""], "reload", { ...both, latest: red }],
  ["3 back to Email", [A, B], "back", both],
  ["4 double tap", [A, B], "double", both],
  ["5 plain", [""], "pay", {}],
] as const) {
  it("T56.1." + name, async () => {
    const shop = await sales.fresh();
    const sale = await shop.pay(paths, action);
    expect(sale.charges).toEqual(charge);
    if (action === "double") return;
    expect(sale.updates.length, "POST to the paid PaymentIntent").toBeGreaterThan(0);
    const update = Object.assign({}, ...sale.updates);
    expect(attribution(update), JSON.stringify(update)).toEqual(expected);
  }, 60_000);
}

type Draft = Awaited<ReturnType<Store["draft"]>>;
// T229.3 moved the first confirmation into the CMS. The shared shop opens
// a private editor for draft(), so watch just that new page for this question.
async function draftWithPixel(shop: Store): Promise<Draft> {
  const probe = await shop.windowFor(true);
  const browser = probe.context().browser()!;
  await probe.context().close();
  const previous = new Set(browser.contexts());
  const confirm = async () => {
    const end = Date.now() + 10_000;
    while (Date.now() < end) {
      const editor = browser.contexts().find(c => !previous.has(c))?.pages()[0];
      if (editor) {
        const question = editor.getByRole("dialog", {name:"Use Facebook pixel " + pixel + "?", exact:true});
        await question.waitFor({ state: "visible" });
        // T229.3 no longer consumes draft()'s once-only native accept.
        // Disarm it before Use lets draft() install the connection listener.
        await editor.removeAllListeners("dialog");
        await question.getByRole("button", {name:"Use", exact:true}).click();
        return;
      }
      await new Promise(resolve => setTimeout(resolve, 25));
    }
    throw Error("Pixel editor did not open");
  };
  const [draft] = await Promise.all([shop.draft(pixel), confirm()]);
  return draft;
}
type Press = Awaited<ReturnType<Draft["press"]>>;
// S0-1136: the whole CMS dialog, title, text and both buttons; a browser window has no title and no buttons in its text.
const asked = /^Save Facebook tracking\?\s+Facebook pixel off after saving\. Cancel leaves changes unsaved\.\s+Cancel\s*Save$/;
const visible = { name: ["Facebook"], purchase: ["Purchase"], enabled: true };

describe.sequential("T56.2 moving the funnel pixel", () => {
  let shop: Store, move: Draft, cancel: Press;
  beforeAll(async () => {
    shop = await sales.fresh();
    move = await draftWithPixel(shop);
  }, 90_000);

  it("1 warns about the offer in the open editor before Done", () => {
    expect(move.warning).toContain("Banner");
    expect(move.warning).toContain("Purchase");
    expect(move.warning).toContain(pixel);
  });

  describe.sequential("first Save", () => {
    beforeAll(async () => {
      await move.purchase();
      cancel = await move.press(false);
    }, 45_000);

    it("2 asks about moving Facebook tracking before sending the connection", () => {
      expect(move.keyWrites).toBe(1);
      expect(cancel.questions).toEqual([{ text: expect.any(String), sent: 0 }]);
      expect(cancel.questions[0]!.text).toMatch(asked);
    });

    it("3 Cancel sends no connection save and keeps the draft", async () => {
      expect(cancel.saves).toEqual([]);
      expect(cancel.questions).toHaveLength(1);
      expect(await move.visibleDraft()).toEqual(visible);
    }, 15_000);

    it("4 one funnel PageView after Cancel", async () => {
      const visit = await move.afterCancel();
      expect(visit.events.filter(e => e.name === "PageView").map(e => e.pixel)).toEqual([pixel]);
      expect(visit.saves).toBe(0);
      expect(cancel.questions).toHaveLength(1);
    }, 30_000);
  });

  describe.sequential("agree and save", () => {
    let save: Press;
    beforeAll(async () => {
      // On the old version there is no way to cancel. Repeat the same setup
      // so its premature write cannot hide the results of the later rows.
      if (!cancel || cancel.saves.length) {
        shop = await sales.fresh();
        move = await draftWithPixel(shop);
        await move.purchase();
      }
      save = await move.press(true);
    }, 90_000);

    it("5 asks once and saves once even with a second tap during the reply", () => {
      expect.soft(save.repeated).toBe(true);
      expect.soft(save.saves).toHaveLength(1);
      expect.soft(save.saves[0]).toBeGreaterThanOrEqual(200);
      expect.soft(save.saves[0]).toBeLessThan(300);
      expect(save.questions).toEqual([{ text: expect.stringMatching(asked), sent: 0 }]);
    });

    it("6 reload keeps Facebook, its Purchase mapping and the funnel pixel", async () => {
      const { visible: draft, stored, funnelPixel } = await move.reload();
      expect(draft).toEqual({ ...visible, enabled: false }); // all is saved, so Save rests
      expect(funnelPixel).toBe(pixel);
      expect(stored.connectors).toEqual([expect.objectContaining({
        kind: "facebook", name: "Facebook", facebook: expect.objectContaining({ browser: true, server: true, pixel_ids: [pixel] }),
      })]);
      const purchase = stored.plan.find((row: { moment: string }) => row.moment === "purchase");
      expect(purchase?.cells).toHaveLength(1);
      const cell = purchase.cells[0];
      expect(cell.connector_id).toBe(stored.connectors[0].id);
      expect(cell.event).toBe("Purchase");
      expect(cell.fields).toHaveLength(2);
      for (const [name, variable] of [["value", "amount"], ["currency", "currency"]]) {
        const field = cell.fields.find((f: { name: string }) => f.name === name);
        expect(field?.group).toBe("custom");
        expect(Object.values(field.source.spans)).toEqual([expect.objectContaining({ var: "ready:m_" + variable })]);
      }
    }, 45_000);

    it("7 one Purchase per leg with the paid subscription's event ID", async () => {
      const sale = await shop.pay([""], "facebook");
      expect(sale.charges).toEqual(charge);
      expect(sale.subscriptions).toHaveLength(1);
      const id = sale.subscriptions[0]!.id;
      expect(sale.envelopes).toEqual([expect.objectContaining({ event_id: id, props: expect.objectContaining({ transaction_id: id }) })]);
      expect(sale.requests.filter(x => JSON.parse(x.body).data.some((e: { event_name: string }) => e.event_name === "Purchase"))).toHaveLength(1);
      const purchases = sale.events.filter(e => e.name === "Purchase").sort((a, b) => a.from.localeCompare(b.from));
      expect(purchases).toEqual(["browser", "server"].map(from => ({ from, name: "Purchase", pixel, id })));
    }, 60_000);
  });
});
