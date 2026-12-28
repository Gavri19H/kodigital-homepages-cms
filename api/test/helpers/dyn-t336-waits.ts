import type { Response } from "playwright";
import { visitor, type Locator, type Page, type Stage } from "./t41-stage";
import { answers, check, line, settle, stands } from "./dyn-t247-pieces";
import { openParents } from "./part-style";
import { IconRow } from "./dyn-t333";

export const WAIT = 20_000;

export function timed<T extends Page>(p: T) {
  p.setDefaultTimeout(WAIT);
  p.setDefaultNavigationTimeout(WAIT);
  return p;
}

// Set the limits before visitor() navigates and waits for the root.
export function visitPage(s: Stage, slug: string, width: number) {
  return visitor({ ...s, open: async (...args) => timed(await s.open(...args)) }, slug, width, { still: true });
}

// As in T350, include the time the editor spends reading each response.
const countRequests = `if (window === top && location.pathname.startsWith("/admin/")) {
  const send = window.fetch;
  window.t336Open = 0;
  window.fetch = function () {
    let over = false, read = false;
    const end = () => setTimeout(() => { if (!over) { over = true; window.t336Open--; } });
    window.t336Open++;
    return send.apply(this, arguments).then(r => {
      for (const how of ["json", "text"]) {
        const own = r[how].bind(r);
        r[how] = () => { read = true; const p = own(); p.then(end, end); return p; };
      }
      setTimeout(() => { if (!read) end(); });
      return r;
    }, e => { end(); throw e; });
  };
}`;

export async function drawn(p: Page) {
  await p.waitForFunction(() => {
    const w = globalThis as any, d = w.document;
    if (!d.querySelector("#lg-studio-canvas-frame") || w.t336Open || d.querySelector("[data-preview-open]")?.disabled) return false;
    w.__LG_INSPECTOR__?.studio?.flushCanvas();
    return !w.t336Open;
  });
  await settle(p);
}

async function buttonState(all: Locator) {
  return all.evaluateAll((buttons: any[]) => {
    const b = buttons[0];
    if (!b) return { ready: false, detail: "not in sight (missing), on top: no button position" };
    const rect = b.getBoundingClientRect(), doc = b.ownerDocument;
    const x = rect.left + rect.width / 2, y = rect.top + rect.height / 2;
    const top = doc.elementFromPoint(x, y);
    const visible = rect.width && rect.height && b.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && top;
    const free = !b.matches(":disabled") && !b.closest('[aria-disabled=true]');
    const covered = !!(top && !b.contains(top));
    const detail = "in sight=" + !!visible + ", free=" + free + ", covered=" + covered +
      ", on top: " + (top?.outerHTML.slice(0, 260) ?? "outside viewport");
    return { ready: !!visible && free && !covered, detail };
  });
}

// A direct Save can complete without opening the shared-screen prompt.
export async function confirmAll(all: Locator, done: () => Promise<boolean>) {
  const end = Date.now() + WAIT;
  const visible = all.filter({ visible: true });
  try {
    while (!await done()) {
      const left = end - Date.now();
      if (left <= 0) throw new Error("no confirmation or direct Save");
      if (!await visible.count()) {
        await visible.first().waitFor({ state: "visible", timeout: Math.min(50, left) }).catch(() => {});
        continue;
      }
      // Trial scrolls the button into view and waits for stability and pointer events.
      await visible.click({ trial: true, timeout: left });
      if (!(await buttonState(visible)).ready) continue;
      if (Date.now() >= end) throw new Error("actionability deadline exceeded");
      await visible.click({ timeout: Math.max(1, end - Date.now()) });
      return;
    }
  } catch (error) {
    const state = await buttonState(await visible.count() ? visible : all);
    throw new Error("Save for all: " + state.detail + " " + String(error));
  }
}

export async function hear(r: IconRow, said: Locator) {
  const { p } = r;
  let heard = false;
  const listen = (res: Response) => {
    if (r.mine(res.request().method(), new URL(res.url()).pathname)) heard = true;
  };
  p.on("response", listen);
  try {
    await r.saveButton.click();
    await confirmAll(p.getByRole("button", { name: "Save for all", exact: true, includeHidden: true }), async () => heard);
    // A deliberately cut response may never finish. Wait for its visible outcome.
    if (!heard) await p.waitForResponse(res => r.mine(res.request().method(), new URL(res.url()).pathname));
    return await stands(said, WAIT);
  } finally { p.off("response", listen); }
}

// The shared Row sets shorter limits inside start(), open(), save() and visit().
export class TimedRow extends IconRow {
  override async start(select = true) {
    const body = this.body = structuredClone(this.f.clean);
    this.setting.prepare?.(this.part, body);
    await this.seed(body);
    const p = timed(this.p);
    this.replies = await answers(this.w.s, p, this.mine);
    await p.addInitScript(countRequests);
    await p.goto(this.f.edit, { waitUntil: "domcontentloaded" });
    if (select) await this.open();
  }

  override async open() {
    const { p, entryBox } = this;
    await p.locator("[data-outline-current-section]").first().waitFor({ state: "attached" });
    await settle(p);
    if (!await entryBox.isVisible()) {
      const view = p.locator(`[data-outline-view="part-${this.entry}"]`).first();
      const row = p.locator(`[data-outline-qid="${this.f.q}"] [data-outline-row]`).first();
      await view.or(row).first().waitFor({ state: "attached" });
      await (await view.count() ? view : row).evaluate((e: any) => e.click());
      await entryBox.waitFor({ state: "visible" });
    }
    const style = entryBox.locator('[data-insp-tab-btn="Style"]').first();
    if (await style.getAttribute("aria-selected") !== "true") await style.click();
    await settle(p);
    const field = p.locator(`[data-insp-control="${this.controlId}"]`).first();
    await field.waitFor({ state: "attached" });
    if (!await this.control.count()) await openParents(field);
    await this.control.first().waitFor({ state: "visible" });
  }

  override async save(reopen = true) {
    const n = this.replies.asked.length;
    const error = await hear(this, line(this.p, "Saved."));
    const sent = this.replies.asked.slice(n);
    check(!error && sent.length === 1 && sent[0]!.status === 200, "one confirmed Save", { error, sent });
    const data = await this.f.read();
    if (reopen && !await this.control.count()) await this.open();
    return data;
  }

  override async visit(width: number) {
    let v = this.visitors.get(width);
    if (!v) {
      v = await visitPage(this.w.s, this.f.slug, width);
      this.visitors.set(width, v);
    } else {
      await v.reload({ waitUntil: "domcontentloaded" });
      await v.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor({ state: "attached" });
    }
    const q = this.f.q;
    await v.locator(`[data-question-id="${q}"],[data-lg-dyn-id="${q}"]`).first().waitFor({ state: "attached" });
    await v.evaluate("document.fonts.ready.then(() => true)");
    await v.waitForFunction(`(() => {
      const running = document.getAnimations().filter(a => a.playState === "running" &&
        Number.isFinite(a.effect.getComputedTiming().endTime));
      for (const a of running) a.finish();
      window.t336Quiet = running.length ? 0 : (window.t336Quiet || 0) + 1;
      return window.t336Quiet >= 3;
    })()`);
    return this.measure(v, "visitor " + width);
  }
}
