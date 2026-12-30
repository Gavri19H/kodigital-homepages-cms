import { expect, it } from "vitest";
import { openKit, EDITOR } from "./helpers/t02-nothing-lost";
import { revealSetting } from "./helpers/dyn-look-style-fields";
import { ready } from "./helpers/page-ready";

// TODO-LIMIT: set these from live. Each ceiling covers one colour + Reset
// cycle (median of three). Zero logs the measurement during calibration.
const LIMIT = { runs: 0, reads: 0, afterWrite: 0, recalc: 0 };
const KEY = "box.border.colour";
const EMAIL = '[data-insp-entry="part-email"]:not([hidden])';

type Counts = { runs: number; css: number; rect: number; afterWrite: number };

// Installed before Studio loads. The observer alone would miss synchronous
// tidy calls from change, populate and frame load, and count empty deliveries.
// Count the active-entry lookup once per tidy, and reads on its call stack.
// takeRecords sees even writes followed by reads in the same JS turn.
function installProbe() {
  const w = globalThis as any;
  if (w !== w.top) return;
  let counts: Counts | undefined;
  const mutations = new w.MutationObserver(() => {});
  const previous = w.Error.stackTraceLimit;
  let root: any;
  const inTidy = () => /\bat (?:[\w$.]+\.)?tidy\s*\(/.test(new w.Error().stack);
  const proto = w.Element.prototype;
  const query = proto.querySelector;
  proto.querySelector = function (selector: string) {
    if (counts && this === root && selector === "[data-insp-entry]:not([hidden])" && inTidy()) {
      counts.runs++;
      mutations.takeRecords(); // discard writes made before this pass
    }
    return query.apply(this, arguments);
  };
  function wrap(owner: any, method: string, key: "css" | "rect") {
    const original = owner[method];
    owner[method] = function () {
      if (counts && root.contains(key === "css" ? arguments[0] : this) && inTidy()) {
        counts[key]++;
        if (mutations.takeRecords().length) counts.afterWrite++;
      }
      return original.apply(this, arguments);
    };
  }
  wrap(w, "getComputedStyle", "css");
  wrap(proto, "getBoundingClientRect", "rect");
  w.panelProbe = {
    start() {
      w.Error.stackTraceLimit = 40;
      root = w.document.querySelector("[data-insp-root]");
      mutations.observe(root, {
        subtree: true, childList: true, attributes: true, characterData: true,
      });
      counts = { runs: 0, css: 0, rect: 0, afterWrite: 0 };
    },
    stop() {
      const result = counts;
      counts = undefined;
      mutations.disconnect();
      w.Error.stackTraceLimit = previous;
      return result;
    },
  };
}

it("Email border colour and Reset bound the inspector's layout work", async () => {
  const kit = await openKit({ seedOffers: false });
  try {
    const quote = await kit.quote("Email", [{ headline: "Contact", parts: [
      { type: "EmailInputQuestion", question_id: "mail", internal_field: "email", required: true, answer_type: "string" },
      { type: "ContinueButton", question_id: "next", props: { label: "Next" } },
    ] }]);
    const page = await kit.open(1280);
    await page.addInitScript(installProbe);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Performance.enable");
    // RecalcStyleCount is the browser's actual style rounds for the page.
    // afterWrite is a separate, panel-local count of read-after-write batches.
    const recalc = async () => {
      const { metrics } = await cdp.send("Performance.getMetrics");
      const count = metrics.find(m => m.name === "RecalcStyleCount");
      if (!count) throw Error("CDP omitted RecalcStyleCount");
      return count.value;
    };
    await page.goto(`${EDITOR}/admin/leadgen/sections/${quote.sections[0]}/edit?quote_id=${quote.id}&funnel=${quote.funnel}`);
    expect(await ready(page, { most: 30_000 }), "Studio did not open").toBe(true);
    await page.locator('[data-outline-qid="mail"] [data-outline-row]').first().evaluate((e: any) => e.click());
    const panel = page.locator(EMAIL);
    await panel.locator('[data-insp-tab-btn="Style"]').click();
    const row = panel.locator(`[data-look-key="${KEY}"]`);
    const field = row.locator("[data-look-input] [data-look-control=colour] select");
    const reset = row.locator(":scope > [data-look-reset]");
    await revealSetting(field);
    const settled = async () => {
      await panel.locator("select[data-here-role]:enabled").waitFor({ state: "attached" });
      expect(await ready(page, { most: 30_000 }), "Studio did not settle").toBe(true);
      expect(await panel.locator("[data-look-status][role=alert]").allTextContents()).toEqual([]);
    };
    await settled();
    expect(await field.inputValue()).toBe("");
    expect(await reset.isVisible()).toBe(false);

    async function measure(value: string | null) {
      const reply = page.waitForResponse(r => r.url().endsWith("/looks/plan") &&
        r.request().method() === "POST" && r.request().postDataJSON()?.changes?.[KEY] === value);
      await page.evaluate(() => (globalThis as any).panelProbe.start());
      const before = await recalc();
      // Use the real handlers, without mouse movement, scrolling, or a focused
      // select holding up the plan until blur.
      if (value) await field.evaluate((el: any, pick) => {
        el.value = pick;
        for (const type of ["input", "change"]) el.dispatchEvent(new (globalThis as any).Event(type, { bubbles: true }));
      }, value);
      else await reset.evaluate((el: any) => el.click());
      const response = await reply;
      expect(response.ok()).toBe(true);
      const { node } = await response.json();
      expect(node.question_id).toBe("mail");
      expect(node.look?.input?.[KEY]).toBe(value ?? undefined);
      await settled();
      const counts: Counts = await page.evaluate(() => (globalThis as any).panelProbe.stop());
      const rounds = await recalc() - before;
      expect(await field.inputValue()).toBe(value ?? "");
      expect(await reset.isVisible()).toBe(!!value);
      expect(counts.runs, "lost the tidy entry probe").toBeGreaterThan(0);
      expect(counts.css + counts.rect, "lost the tidy read probes").toBeGreaterThan(0);
      expect(rounds).toBeGreaterThan(0);
      return { ...counts, reads: counts.css + counts.rect, recalc: rounds };
    }

    type Measurement = Awaited<ReturnType<typeof measure>>;
    const samples: { colour: Measurement; reset: Measurement }[] = [];
    for (let i = 0; i < 3; i++) samples.push({ colour: await measure("brand_primary"), reset: await measure(null) });
    const median = (key: keyof typeof LIMIT) =>
      samples.map(s => s.colour[key] + s.reset[key]).sort((a, b) => a - b)[1]!;
    console.log("Email panel work", JSON.stringify({ samples, median: {
      runs: median("runs"), reads: median("reads"), afterWrite: median("afterWrite"), recalc: median("recalc"),
    }, LIMIT }));
    for (const key of Object.keys(LIMIT) as (keyof typeof LIMIT)[]) {
      if (LIMIT[key]) expect.soft(median(key), key).toBeLessThanOrEqual(LIMIT[key]);
    }
  } finally {
    await kit.close();
    kit.database.close();
  }
}, 180_000);
