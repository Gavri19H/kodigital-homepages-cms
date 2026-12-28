// T254: one fresh shop, one saved offer, one page that is left or stays. The finders are T242's, the held and lost answers T169's.
import type { Locator, Page } from "playwright";
import {
  ANSWER, EMPTY, LOST, STOP, clean, field, look, openShop, paint, plans, saveButton, until, visible, words, type OfferEditor, type Shop,
} from "./dyn-t242-offer";

export type Width = 390 | 1280;
export type State = "untouched" | "typed back" | "saved" | "a" | "b" | "c" | "d" | "e" | "f" | "g";
export type Way = "reload" | "back" | "arrow";
/** What a person sees of their own change: the two boxes, the dot, the line at Save. */
export type Stand = { name: string; price: string; dot: number; line: string };
export type Left = { asked: string[]; gone: boolean };
export const QUESTION = "beforeunload", OLD = "24.99", NEW = "19.99", LATER = "17.99";
const LIST = "/admin/leadgen/dyn/l8/offers";
const nap = (ms: number) => new Promise<void>(done => setTimeout(done, ms));

export class Trial {
  shop!: Shop; editor!: OfferEditor; page!: Page;
  asked: string[] = [];
  answer: "stay" | "go" = "stay";
  writes: { status?: number }[] = [];
  release: () => void = () => {};
  private next: "right" | "lost" | "late" = "right";
  private serial = 0;
  constructor(readonly width: Width) {}

  /** The list Product offers, then the offer, then a real click into Offer name: an untouched page never asks. */
  async open(): Promise<this> {
    this.shop = await openShop({ priceRepair: { width: this.width, withAppId: false, save: async (_body, _match, handle) => {
      const write: { status?: number } = {}, way = this.next;
      this.next = "right"; // one press, one answer
      const held = way === "late" ? new Promise<void>(done => { this.release = done; }) : null;
      this.writes.push(write);
      const reply = await handle();
      write.status = reply.status; // from here on it is stored
      await held;
      return way === "lost" ? null : reply; // null: HTTP 200 and one byte of two, then the wire is cut
    } } });
    this.editor = await this.shop.offerEditor("stripe");
    this.page = this.editor.page;
    this.page.on("dialog", dialog => {
      this.asked.push(dialog.type());
      (this.answer === "stay" ? dialog.dismiss() : dialog.accept()).catch(() => {});
    });
    const offer = new URL(this.page.url());
    await this.page.goto(offer.origin + LIST);
    await visible(this.page.locator(`a[href$="${offer.pathname}"]`)).first().click();
    await this.page.waitForURL(offer.href);
    await this.ready();
    await this.touch();
    return this;
  }
  async close(): Promise<string[]> {
    this.release();
    const unknown = [...this.shop?.unknown ?? []];
    await this.shop?.close();
    return unknown;
  }
  async ready() {
    await saveButton(this.page).waitFor({ timeout: ANSWER });
    await this.price().waitFor({ timeout: ANSWER });
  }
  name() { return field(this.page, "Offer name"); }
  price(): Locator { return field(plans(this.page).first(), "Regular price"); }
  /** ‹ before the offer's name. */
  arrow(): Locator {
    const both = visible(this.page.locator("a,button"));
    return both.filter({ hasText: /^\s*‹/ }).or(visible(this.page.getByLabel("Back to Product offers"))).first();
  }
  async touch() { await this.name().click(); }

  async stand(): Promise<Stand> {
    const seen = await look(this.page, this.price(), LOST);
    return { name: await this.name().inputValue(), price: await this.price().inputValue(), dot: seen.dot, line: seen.status };
  }
  /** The page draws dot and line up to 300 ms after a change: two equal readings 400 ms apart. */
  async calm(good: (seen: Stand) => boolean = () => true): Promise<Stand> {
    let seen = await this.stand();
    for (const end = Date.now() + STOP; Date.now() < end;) {
      await nap(400);
      const then = await this.stand();
      if (good(then) && JSON.stringify(then) === JSON.stringify(seen)) return then;
      seen = then;
    }
    return seen;
  }
  async stored(): Promise<{ name: string; price: number; mode: string }> {
    const offer = JSON.parse(await this.shop.storedOffer("stripe"));
    return { name: offer.name, price: offer.products[0]?.regular_cents, mode: offer.mode };
  }
  async press(way: "right" | "lost" | "late" = "right") {
    this.next = way;
    await saveButton(this.page).click();
  }
  /** The end of a Save, in the page's own words. */
  async says(good: RegExp, why: string): Promise<string> {
    const text = await until(this.page, () => words(this.page), t => good.test(t) && !/Saving/.test(t), ANSWER);
    if (!good.test(text) || /Saving/.test(text)) throw new Error(`SET-UP ${why}: the page never said ${good}; it says ${text.slice(0, 500)}`);
    return text;
  }
  private async arrived(why: string) {
    for (const end = Date.now() + ANSWER; this.writes.at(-1)?.status === undefined;) {
      if (Date.now() > end) throw new Error(`SET-UP ${why}: no Save was stored, ${JSON.stringify(this.writes)}`);
      const all = visible(this.page.locator("button")).filter({ hasText: /^\s*Save for all\s*$/ });
      if (await all.count()) await all.click();
      await nap(40);
    }
    if (this.writes.at(-1)!.status !== 200) throw new Error(`SET-UP ${why}: the Save was answered ${this.writes.at(-1)!.status}`);
  }

  /** Brings the page into the state; answers what stands on it then. A set-up that doesn't get there stops by name. */
  async into(state: State): Promise<Stand> {
    const type = (value: string) => this.price().fill(value), why = "state " + state;
    if (await this.price().inputValue() !== OLD) throw new Error(`SET-UP ${why}: Regular price is ${await this.price().inputValue()}`);
    if (state === "a") await this.name().fill("Spring");
    else if (state === "c") {
      await type("");
      await this.press();
      const seen = await until(this.page, () => look(this.page, this.price(), EMPTY), s => s.atSave, ANSWER);
      if (!seen.atSave || this.writes.length) throw new Error(`SET-UP ${why}: not refused at Save, ${this.writes.length} writes; ${seen.status}`);
    } else if (state !== "untouched") {
      await type(NEW);
      if (state === "typed back") await type(OLD);
    }
    if (state === "saved") {
      await this.press();
      await this.says(/(^|\s)Saved\./, why);
    }
    if (state === "d" || state === "e") {
      await this.press("lost");
      await this.says(/Save not confirmed\. Try again\./, why);
      if (state === "e") await type(OLD);
    }
    if (state === "f" || state === "g") {
      await this.press("late");
      await this.arrived(why);
      if (!/Saving/.test(await words(this.page))) throw new Error(`SET-UP ${why}: the page doesn't say that it is saving`);
      await type(state === "f" ? OLD : LATER);
      if (state === "g") {
        this.release();
        await until(this.page, () => words(this.page), t => !/Saving/.test(t), ANSWER);
      }
    }
    const clear = state === "untouched" || state === "typed back" || state === "saved";
    // (f) is left while "Saving..." still stands; its dot is only compared, not asked for.
    const seen = await this.calm(s => state === "f" ? /Saving/.test(s.line) : s.dot === (clear ? 0 : 1));
    if (state === "f" ? !/Saving/.test(await words(this.page)) : seen.dot !== (clear ? 0 : 1)) throw new Error(`SET-UP ${why}: ${JSON.stringify(seen)}`);
    return seen;
  }

  /** Tries to leave once. Ends when the question came and the page has had time for a second one, or when the page has gone. */
  async leave(way: Way, answer: "stay" | "go"): Promise<Left> {
    const { page } = this, from = this.asked.length, mark = "t254-" + ++this.serial;
    this.answer = answer;
    await page.evaluate(`window.__t254 = ${JSON.stringify(mark)}`);
    const stands = async () => { try { return await page.evaluate("window.__t254") === mark; } catch { return true; } }; // between two pages: look again
    // After STAY a reload or Back never finishes: started, not waited for, its error caught.
    if (way === "reload") page.reload({ waitUntil: "commit", timeout: ANSWER }).catch(() => {});
    else if (way === "back") page.goBack({ waitUntil: "commit", timeout: ANSWER }).catch(() => {});
    else this.arrow().click({ noWaitAfter: true, timeout: STOP }).catch(() => {});
    let gone = false;
    for (const end = Date.now() + ANSWER; Date.now() < end && !gone;) {
      gone = !await stands();
      if (this.asked.length > from && answer === "stay") break;
      await nap(40);
    }
    if (!gone && answer === "stay") { await nap(700); gone = !await stands(); }
    if (gone) await page.waitForLoadState("load").catch(() => {});
    else await paint(page);
    return { asked: this.asked.slice(from), gone };
  }
  onList() { return new URL(this.page.url()).pathname === LIST; }
  onOffer() { return new URL(this.page.url()).pathname.startsWith(LIST + "/"); }
  async lists() {
    return clean(await visible(this.page.locator("table")).first().innerText({ timeout: ANSWER }).catch(() => "no table"));
  }
}

/** Planted into the loaded page: what each row must notice. */
// The window runs its beforeunload listeners in the order they came, so a later one can't stop the page's: its two ways to ask are taken away.
export const SWALLOW = `(() => { const no = Event.prototype.preventDefault;
  Event.prototype.preventDefault = function () { if (this.type !== 'beforeunload') no.call(this); };
  Object.defineProperty(BeforeUnloadEvent.prototype, 'returnValue', { configurable: true, get() { return ''; }, set() {} }); })()`;
export const ALWAYS = "window.addEventListener('beforeunload', e => { e.preventDefault(); e.returnValue = 'x'; })";
export async function putBack(trial: Trial) {
  await trial.price().evaluate((box, old) => {
    const at = box as unknown as { value: string; dispatchEvent(e: unknown): void }, win = globalThis as unknown as {
      addEventListener(n: string, f: () => void, c: boolean): void; Event: new (n: string, o: object) => unknown };
    win.addEventListener("beforeunload", () => { setTimeout(() => { at.value = old; at.dispatchEvent(new win.Event("input", { bubbles: true })); }, 0); }, true);
  }, OLD);
}
