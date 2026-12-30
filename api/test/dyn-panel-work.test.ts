import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { openKit, EDITOR } from "./helpers/t02-nothing-lost";
import { revealSetting } from "./helpers/dyn-look-style-fields";
import { ready } from "./helpers/page-ready";

// Run SEEN_AS=live on live src first, then the candidate on the same worker
// (or transfer the file in PANEL_DIR). Both edit the input role through /looks/plan.
const source = process.env.SEEN_AS ?? "release";
const live = source === "live";
const dir = process.env.PANEL_DIR ?? join(tmpdir(), "panels-same",
  process.env.GITHUB_RUN_ID ?? "local", process.env.GITHUB_RUN_ATTEMPT ?? "1");
const baseline = join(dir, "email-panel-work-live.json");
const metrics = ["runs", "reads", "afterWrite", "recalc"] as const;
type Metric = typeof metrics[number];
const log = (what: string, data: unknown) =>
  process.stdout.write(`${source} Email panel work ${what} ${JSON.stringify(data)}\n`);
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
  if (live) {
    mkdirSync(dir, { recursive: true });
    writeFileSync(baseline, "null"); // a failed calibration cannot leave a passing limit
  }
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
    // Live keeps Different here in its own tab strip inside Style. Release
    // moves the same key into a fold. Open its owner before measuring either.
    await panel.locator("select[data-here-role]:enabled").waitFor({ state: "attached" });
    const role = panel.locator("select[data-here-role]");
    if (await role.inputValue() !== "input") await role.selectOption("input", { force: true });
    await field.evaluate((el: any) => {
      el.closest("[data-look-tab]")?.querySelector(':scope > [data-look-tab-toggle][aria-expanded=false]')?.click();
    });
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
      const sample = { ...counts, reads: counts.css + counts.rect, recalc: rounds };
      log(value ? "colour" : "Reset", sample);
      expect(await field.inputValue()).toBe(value ?? "");
      expect(await reset.isVisible()).toBe(!!value);
      expect(counts.runs, "lost the tidy entry probe").toBeGreaterThan(0);
      expect(counts.css + counts.rect, "lost the tidy read probes").toBeGreaterThan(0);
      expect(rounds).toBeGreaterThan(0);
      return sample;
    }

    type Measurement = Awaited<ReturnType<typeof measure>>;
    const samples: { colour: Measurement; reset: Measurement }[] = [];
    for (let i = 0; i < 3; i++) samples.push({ colour: await measure("brand_primary"), reset: await measure(null) });
    const median = (key: Metric) =>
      samples.map(s => s.colour[key] + s.reset[key]).sort((a, b) => a - b)[1]!;
    const counts = Object.fromEntries(metrics.map(key => [key, median(key)])) as Record<Metric, number>;
    log("median", counts);
    if (live) {
      writeFileSync(baseline, JSON.stringify(counts));
      log("limits written", baseline);
      return;
    }
    let limits;
    try { limits = JSON.parse(readFileSync(baseline, "utf8")); }
    catch (error) { throw Error(`Run SEEN_AS=live first on live src for ${baseline}`, { cause: error }); }
    log("live limits", limits);
    for (const key of metrics) {
      const limit = limits?.[key];
      expect(Number.isSafeInteger(limit) && limit >= 0, `invalid live limit for ${key}`).toBe(true);
      expect.soft(counts[key], key).toBeLessThanOrEqual(limit); // zero is a real ceiling
    }
  } finally {
    await kit.close();
    kit.database.close();
  }
}, 180_000);
