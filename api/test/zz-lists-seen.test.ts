import { clearTimeout, setTimeout } from "node:timers";
import type { Locator, Page } from "playwright";
import { afterAll, expect, it, vi } from "vitest";
import { startEditor } from "./helpers/dyn-look-p05-editor";
import { ready } from "./helpers/page-ready";

// setup-dyn-lanes enables the dynamic parts automatically only for dyn-* tests.
vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });

const products = [
  { key: "plan_a", name: "Basic", addon: false },
  { key: "plan_b", name: "Plus", addon: false },
  { key: "plan_c", name: "Family", addon: false },
];
const cases = [
  { entry: "part-checkout", payment: true, part: "Checkout (payment on)", picture: "checkout", names: ["Sprout"] },
  { entry: "part-plan-cards", payment: false, part: "Checkout (payment off)", picture: "checkout-off", names: ["Sprout"] },
  { entry: "part-plan-cards", part: "Plan cards (2 short)", picture: "cards-short", names: ["Up", "Go"] },
  { entry: "part-plan-cards", part: "Plan cards (5 long)", picture: "cards-long",
    names: ["Amber", "Silver", "Indigo", "Coral", "Golden"].map(color => `${color} Moon Meadow annual discovery collection`) },
];
const settings = ["Offer from", "Versions", "Version Plans shown", "Version Picked first", "Picked first", "Price shown"] as const;
type Setting = typeof settings[number];

// A stuck renderer can't enforce its own deadline (including evaluateAll).
async function limit<T>(work: Promise<T>, ms: number): Promise<T> {
  let alarm: NodeJS.Timeout;
  const timeout = new Promise<never>((_, reject) => {
    alarm = setTimeout(() => reject(new Error(`timed out after ${ms} ms`)), ms);
  });
  try { return await Promise.race([work, timeout]); }
  finally { clearTimeout(alarm!); }
}

function report(where: string, error: unknown) {
  console.warn(`${process.env.SEEN_AS ?? "local"} | ${where} | ${String(error).split("\n")[0]}`);
}

// A missing locator yields an empty array immediately. Only inspect this cell or
// control, since the Offer from widget also holds the hidden Checkout form.
async function read(field: Locator, setting: Setting) {
  return field.evaluateAll((fields, setting) => {
    const root = fields[0] as any;
    const visible = (el: any) => {
      if (!el) return false;
      const box = el.getBoundingClientRect();
      const style = (globalThis as any).getComputedStyle(el);
      return box.width > 0 && box.height > 0 && style.display !== "none" &&
        style.visibility === "visible" && Number(style.opacity) > 0;
    };
    const select = root?.querySelector(setting === "Offer from" ? 'select[id$="l9-source"]' : "select");
    const marked = select?.hasAttribute("data-entry-list") ? "yes" : "no";
    if (visible(select) && select.options.length) {
      const words = Array.from(select.options, (option: any) => option.label.trim());
      return { kind: "list", words, marked };
    }
    // listBar follows its select. Live can leave the part's own buttons as chips.
    const bar = select ? select.nextElementSibling : root?.querySelector('[data-plan-editor], .lg-insp-chips, [data-insp-form]');
    if ((!select || bar?.matches("[data-choice-bar]")) && visible(bar)) {
      const words = [...bar.querySelectorAll(":scope > button[aria-pressed]")].filter(visible).map(b => b.innerText.trim());
      const kind = bar.matches('[data-insp-form="joined"]') ? "joined buttons" : "chips";
      if (words.length) return { kind, words, marked };
    }
    if ((setting === "Versions" || setting === "Version Plans shown") && !select && visible(root) && root.innerText.trim()) {
      return { kind: "text", words: root.innerText.trim().split(/\s*,\s*/) as string[], marked };
    }
    return { kind: "not found", words: [], marked };
  }, setting);
}

async function picture(page: Page, name: string, focus: Locator) {
  const panel = page.locator(".studio-cell-inspector:visible").first();
  if (await focus.isVisible()) await focus.evaluate(el => (el as any).scrollIntoView({ block: "center", behavior: "instant" }));
  const box = await panel.boundingBox(), target = await focus.boundingBox(), screen = page.viewportSize();
  if (!box || !screen) return;
  const x = Math.max(0, box.x), width = Math.min(screen.width, box.x + box.width) - x;
  const top = Math.max(0, box.y), bottom = Math.min(screen.height, box.y + box.height);
  const center = target ? target.y + target.height / 2 : (top + bottom) / 2;
  for (let height = bottom - top; height >= 80; height = Math.floor(height * 0.75)) {
    const y = Math.max(top, Math.min(center - height / 2, bottom - height));
    const jpeg = await page.screenshot({ type: "jpeg", quality: 50, scale: "css", clip: { x, y, width, height } });
    const data = jpeg.toString("base64");
    if (data.length > 60_000) continue;
    console.log([`PIC-BEGIN ${name}`, ...data.match(/.{1,1000}/g)!, "PIC-END"].join("\n"));
    return;
  }
}

it("reads the choices shown in the section editor", async () => {
  const editor = await limit(startEditor(), 60_000);
  const { page, ids } = editor;
  const missing = new Set<Setting>(settings);
  try {
    page.setDefaultTimeout(4_000);
    page.setDefaultNavigationTimeout(20_000);
    const checkout = editor.part("part-checkout"), cards = editor.part("part-plan-cards");
    let names: string[] = [];
    await limit(page.route("**/dyn/l8/checkout-sources", route => route.fulfill({ json: {
      auctions: [], offers: names.map((name, i) => ({
        id: i ? `lgpo_01J0000000000000000000000${i}` : ids.offers.plans, name, products, price_lists: [],
      })),
    } })), 5_000);

    // Finish every reading before reopening the screens for best-effort pictures.
    for (const pass of ["read", "picture"]) for (const width of [390, 1280]) for (const sample of cases) {
      const { entry, part, payment } = sample;
      const where = `${width} | ${part}`;
      const content = page.locator(`[data-insp-entry="${entry}"]:visible [data-insp-tab="Content"]`).first();
      const control = (path: string) => content.locator(`[data-insp-control="${entry}/${path}"]`).first();
      const offer = control("content/offer-from");
      const versions = control("content/per-a-b-version/versions");
      const row = versions.locator("tbody tr").filter({ has: page.locator("td:first-child", { hasText: /^A$/ }) }).first();
      const fields: [Setting, Locator][] = [["Offer from", offer]];
      // Of these settings, payment on exposes only Offer from (parts-offers.ts:365-401).
      if (entry === "part-plan-cards") {
        fields.push(["Versions", row.locator("td").nth(0)], ["Version Plans shown", row.locator("td").nth(1)],
          ["Version Picked first", row.locator("td").nth(2)], ["Picked first", control("content/picked-first")],
          ["Price shown", control("style/price-shown")]); // render.ts moves this Style control to Content.
      }
      try {
        // open() expects the section key and the resolved panel to agree. Put the
        // payment-off Checkout in the cards slot, retaining that slot's question id.
        const base = payment === undefined ? cards : checkout;
        const slot = entry === "part-checkout" ? checkout : cards;
        editor.setPart(entry, { ...base, question_id: slot.question_id, props: {
          ...base.props, show: { ...base.props.show, payment: payment ?? false },
          products: products.map(p => p.key), items: {}, picked_first: "plan_a",
          // The fixture places both sections in stored variant A. The three checked
          // products supply the text in its Plans shown cell (inspector-plans.ts).
          picked_first_by_variant: [{ label: "A", product: "plan_b" }],
        } });
        names = sample.names;
        await limit(editor.open(entry, width), 26_000);
      } catch (error) {
        report(`${where} | ${pass} open`, error);
        continue;
      }

      await limit(editor.tab("Content"), 5_000).catch(error => report(`${where} | Content`, error));
      const loading = content.locator('[id$="l9-source-status"], [data-l9-versions-status]')
        .filter({ hasText: /Loading (offers|versions)/ }).first();
      await loading.waitFor({ state: "detached", timeout: 5_000 }).catch(error => report(`${where} | loading`, error));
      // Open After > Per A/B version and, where present, More. No polling
      // loop and no dependency on the asynchronous version row already existing.
      const controls = offer.or(versions).or(control("content/picked-first")).or(control("style/price-shown"));
      await limit(controls.evaluateAll(nodes => {
        for (const node of nodes) {
          for (let parent = (node as any).parentElement; parent; parent = parent.parentElement) {
            if (parent.tagName === "DETAILS") parent.open = true;
          }
        }
      }), 2_000).catch(error => report(`${where} | open groups`, error));
      if (entry === "part-plan-cards") {
        await row.locator("td").nth(1).filter({ hasText: products.map(p => p.name).join(", ") })
          .waitFor({ state: "visible", timeout: 4_000 }).catch(error => report(`${where} | plans`, error));
      }
      await ready(page, { most: 2_000 });
      if (pass === "picture") {
        const focus = sample.payment === false ? row : offer;
        await limit(picture(page, `${sample.picture}-${width}`, focus), 6_000)
          .catch(error => report(`${where} | picture`, error));
        continue;
      }
      for (const [setting, field] of fields) {
        const id = `${where} | ${setting}`;
        const { kind, words, marked } = await limit(read(field, setting), 2_000).catch(error => {
          report(id, error);
          return { kind: "not found", words: [], marked: "unknown" };
        });
        console.log(`${process.env.SEEN_AS ?? "local"} SEEN | ${id} | ${kind} | ${words.length} | ${words.join(", ").replace(/\s+/g, " ")} | has data-entry-list ${marked}`);
        if (kind !== "not found" && (setting !== "Version Plans shown" || words.length === products.length)) missing.delete(setting);
      }
    }
    expect([...missing]).toEqual([]);
  } finally {
    await limit(editor.stop(), 10_000);
  }
}, 300_000);
