// T42's studio and A/B editor, keeping the editor page for the assignment preview.
import type { Page, Route } from "playwright";
import { expect } from "vitest";
import { EDITOR, openKit } from "./t02-nothing-lost";
import { addSite, type SqliteDb } from "./x06-a2-sqlite";
import { records } from "./t42-records";
type Kit = Awaited<ReturnType<typeof openKit>>;
type Quote = Awaited<ReturnType<typeof records>>;
type Letter = "A" | "Z" | "B";
type Press = "save" | "cancel" | "repeat while pending";
export async function studio() {
  const kit = await openKit({ seedOffers: false });
  addSite(kit.database as SqliteDb, "sample", "Example", "finance");
  kit.database.prepare("INSERT INTO domains (site_id, hostname, status) VALUES ('sample','sample.example','active')").run();
  return kit;
}
export async function abEditor(kit: Kit, page: Page, q: Quote) {
  const address = EDITOR + "/admin/leadgen/quotes/" + q.id + "/edit#tab=ab";
  const tab = page.locator('.lg-qpanel.active[data-panel="ab"]');
  const input = (letter: Letter) => tab.locator(`[data-alloc-input][data-variant-label="${letter}"]`);
  const message = page.locator("#lg-quote-ok:visible");
  const questions: string[] = [];
  let cancel = false;
  page.removeAllListeners("dialog"); // replace the kit's automatic yes
  page.on("dialog", async dialog => {
    if (dialog.type() === "confirm") {
      questions.push(dialog.message());
      if (cancel) return dialog.dismiss();
    }
    await dialog.accept(dialog.type() === "prompt" ? "50" : undefined);
  });

  const pressAndLoad = async (selector: string) => {
    await Promise.all([page.waitForEvent("load"), tab.locator(selector).click()]);
  };
  const restart = async () => {
    await pressAndLoad("[data-start-experiment]");
    await tab.locator('[data-ab-status="running"]').waitFor();
  };
  const stop = async () => {
    await pressAndLoad("[data-stop-experiment]");
    await tab.locator('[data-ab-status="stopped"]').waitFor();
    return await message.isVisible() ? message.innerText() : "";
  };
  const reload = async () => {
    await page.reload();
    const shown = await Promise.all([input("A").or(input("Z")), input("B")].map(async box => Number(await box.inputValue())));
    const stored = kit.database.prepare(`SELECT v.traffic_allocation_bp AS bp FROM leadgen_funnel_variants v
      JOIN leadgen_funnels f ON f.id = v.funnel_id WHERE f.public_id = ? ORDER BY v.id`).all(q.funnel) as { bp: number }[];
    expect(shown, "reloaded older and newer shares").toEqual(stored.map(row => row.bp / 100));
    return shown;
  };

  async function save(a: number, press: Press = "save") {
    await input("A").fill(String(a));
    await input("B").fill(String(100 - a));
    const button = tab.locator("#lg-save-allocations");
    const previous = await message.isVisible() ? await message.innerText() : "";
    questions.length = 0;
    cancel = press === "cancel";
    const traffic = /\/traffic(?:\?.*)?$/;
    let writes = 0, replied = false;
    let atFirstPress: string[] = [], release!: () => void;
    const held = new Promise<void>(resolve => { release = resolve; });
    // The real write has finished before the second press. Only its response is delayed.
    const intercept = async (route: Route) => {
      const req = route.request(), url = new URL(req.url());
      writes++;
      const res = await kit.ask(url.pathname + url.search, { method: req.method(), headers: req.headers(), body: req.postData() });
      const body = Buffer.from(await res.arrayBuffer());
      replied = true;
      if (press === "repeat while pending") await held;
      await route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body });
    };
    await page.route(traffic, intercept);
    try {
      await button.click();
      if (press === "repeat while pending") {
        await expect.poll(() => replied, { timeout: 8000 }).toBe(true);
        atFirstPress = questions.slice();
        // Playwright's locator.click waits for an enabled button. A real second press
        // lands now even if the control is temporarily disabled.
        const box = await button.boundingBox();
        if (!box) throw Error("Save allocations disappeared");
        await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
        release();
      }
      // The question comes after the editor has read what the server holds now.
      if (cancel) await expect.poll(() => questions.length, { timeout: 8000 }).toBeGreaterThan(0).catch(() => {});
      if (cancel && questions.length) {
        // Let the click finish and the browser deliver any request made despite Cancel.
        await page.waitForLoadState("networkidle", { timeout: 5000 });
      } else {
        await expect.poll(async () => await message.isVisible() && (await message.innerText()) !== previous,
          { timeout: 8000, message: "the editor shows the result of this save" }).toBe(true);
      }
      return { questions: questions.slice(), atFirstPress, writes, sentence: await message.isVisible() ? await message.innerText() : "" };
    } finally {
      release();
      cancel = false;
      await page.unroute(traffic, intercept);
    }
  }

  await page.goto(address);
  await pressAndLoad("#lg-create-experiment");
  await restart();
  await pressAndLoad("#lg-add-variant"); // the fork takes the editor back to the board
  await page.goto(address);
  const b = await input("B").getAttribute("data-variant-id");
  if (!b) throw Error("No second version after Add variant");
  await q.place(b, "Blue");
  await q.enable(true);
  await reload();
  return { b, save, restart, stop, reload };
}
export { records };
