// The checkout of T21 as its cases see it: T07's shop, and a note of what the page says at every change of it.
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { texts as stored } from "./dyn-t21-texts";
import { openShop, PLAN, THANKS, WEEK, type PriceSide } from "./t07-checkout";
export { closeBrowser, hasBrowser } from "./t07-checkout";

export type Letter = "A" | "B" | "C";
export interface Order {
  picked: Letter; source?: "offer" | "app_account";
  /** The regular price in the editor's box, in cents; 2499 where nothing is said. The card company always has 2999. */
  typed?: number;
  /** Plans and line in one Checkout, Pay in another: in the same section, in another section of the page, on the next screen. */
  apart?: true | "section" | "screen";
  /** The price typed for B, where it isn't the real one. */ weekTyped?: number;
  /** Only the picked plan is offered. */ alone?: boolean;
  line?: false; yen?: boolean; renewal?: "ok" | "fails" | "silent"; width?: number;
}
/** What the page said at one moment, noted inside the page. */
export interface Moment {
  at: number; payable: boolean; tryAgain: boolean; bought: boolean; picked: Letter | "";
  line: string; crossed: string[]; card: string[]; button: string; text: string[];
}
export interface Said { crossed: string[]; card: string[]; line: string; button: string; text: string[] }
export interface Till {
  page: import("playwright").Page; side: PriceSide; moments: Moment[];
  until(name: string, test: (moment: Moment) => boolean, from?: number): Promise<Moment>;
  /** Ends with an error when the page stops with 'Try again' or has asked for more preparations than this. */ firstPayable(most?: number): Promise<Moment>; pick(plan: Letter): Promise<Moment>; press(): Promise<"bought" | "asked again">;
  /** Lines with words the page says beyond those of the same screen when all is well, or beyond those before the press. */
  added(moment: Moment): string[];
  laterCharge(): Promise<unknown>;
  /** How often the page has asked the server to prepare a payment. */ preparations(): number;
  /** Nobody touches anything while the page draws pictures and reaches the server many times over. */ untouched(): Promise<void>;
  /** When the page began to wait for the renewal price. */ waitingSince(): number;
  readableAgain(): void; tryAgain(): Promise<Moment>;
  record(name: string, moment: Moment): Said; recordLines(name: string, moments: Moment[]): string[];
  /** Only with T21_PICTURES=1, into runs/t21, outside the repository. */ picture(name: string): Promise<void>;
  close(): Promise<void>;
}

/** Only a net under a test that hangs. Nothing is measured by it. */
const NET = 100_000;
const FIRST = 1299, REAL = 2999, ONE_WEEK = 699;

// ---- The texts of c68ec6663. T21_RECORD=1 writes them; it is run on that version only.
const recordFile = fileURLToPath(new URL("./dyn-t21-texts.ts", import.meta.url));
const recording = process.env.T21_RECORD === "1";
const HEAD = "// What the checkout of T21 said at c68ec6663, recorded there by dyn-t21-till.ts and not typed by hand.\n";
const texts: Record<string, unknown> = recording ? {} : stored;
function keep<T>(name: string, value: T): T {
  if (recording && !(name in texts)) {
    texts[name] = value;
    writeFileSync(recordFile, `${HEAD}export const texts: Record<string, unknown> = ${JSON.stringify(texts, null, 1)};\n`);
  }
  return value;
}
export function asRecorded(name: string): any { // eslint-disable-line @typescript-eslint/no-explicit-any
  if (!(name in texts)) throw new Error("Nothing was recorded as: " + name);
  return texts[name];
}

/** Words for a buyer: it starts and ends like a sentence and holds no code, number of an error or name of a field. */
export const plain = (sentence: string) => /^[A-Z].*[a-z]{2}.*[.!?]$/.test(sentence)
  && !/[{}<>_[\]]|\b(\d{3}|undefined|null|nan|http|api|stripe|json|timeout|upstream)\b/i.test(sentence);

/** Runs inside the page. A note is taken in a task of its own after every change and before every picture: between two
 *  tasks a buyer can press, inside one nobody can. */
function takeNotes({ plans, thanks }: { plans: string[][]; thanks: string }) {
  type InPage = any; // eslint-disable-line @typescript-eslint/no-explicit-any
  const g = globalThis as InPage, doc = g.document;
  if (g.top !== g) return;
  const seen = (el: InPage) => el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && el.getClientRects().length > 0;
  const lines = (el: InPage): string[] => String(el?.innerText ?? "").split("\n").map(text => text.replace(/\s+/g, " ").trim()).filter(Boolean);
  let last = "";
  const look = () => {
    if (!doc.body) return;
    const pays = [...doc.querySelectorAll(".lg-dyn-pay-submit")].filter(seen);
    const free = pays.find(el => !el.disabled && el.getAttribute("aria-disabled") !== "true" && !el.closest("[inert]") && g.getComputedStyle(el).pointerEvents !== "none");
    const cards = [...doc.querySelectorAll("[data-l9-plan]")].filter(seen);
    const card = cards.find(el => el.getAttribute("aria-checked") === "true" || el.getAttribute("aria-selected") === "true");
    const name = lines(card).join(" ");
    const text = lines(doc.body);
    const crossed = [...doc.querySelectorAll("s,del,[data-l9-plan] *")].filter(el => seen(el) && el.childElementCount === 0 && el.textContent.trim()
      && g.getComputedStyle(el).textDecorationLine.includes("line-through") && (!el.closest("[data-l9-plan]") || card?.contains(el)));
    const note = {
      payable: !!free, bought: text.includes(thanks), picked: plans.find(([, label]) => name.includes(label!))?.[0] ?? "",
      tryAgain: [...doc.querySelectorAll("button")].some(el => seen(el) && !el.disabled && /^(try again|retry)$/i.test(el.innerText.trim())),
      line: text.find(line => line.startsWith("Renews at")) ?? "", crossed: crossed.map(el => el.textContent.trim()), card: lines(card),
      button: lines(free ?? pays[0]).join(" "), text,
    };
    const now = JSON.stringify(note);
    if (now === last) return;
    last = now;
    void g.__t21Note({ at: g.performance.timeOrigin + g.performance.now(), ...note });
  };
  const channel = new g.MessageChannel();
  channel.port1.onmessage = look;
  new g.MutationObserver(() => channel.port2.postMessage(0)).observe(doc, { subtree: true, childList: true, characterData: true, attributes: true });
  const everyPicture = () => { look(); g.requestAnimationFrame(everyPicture); };
  everyPicture();
}

export async function openTill(order: Order): Promise<Till> {
  const moments: Moment[] = [];
  const waiting = new Set<() => void>();
  const four: Letter = order.picked === "C" ? "C" : "A";
  const typed = order.typed ?? 2499;
  const first = four === "A" && !(globalThis as any).P48?.noFirst ? { first: FIRST } : {};
  const shop = await openShop({
    typed: { regular: typed, ...first }, charged: { regular: REAL, ...first }, source: order.source ?? "offer",
    ...(four === "A" && { week: ONE_WEEK, weekTyped: order.weekTyped }), weekFirst: order.picked === "B", weekAlone: order.alone, apart: order.apart,
    ...(order.line !== false && { line: "Renews at {renews_at} every {period}" }), renewal: order.renewal, width: order.width,
    ...(order.yen && { country: { code: "JP", currency: "JPY", rate: 155, decimals: 0 } }),
    async before(page) {
      page.setDefaultTimeout(NET);
      await page.exposeFunction("__t21Note", (moment: Moment) => { moments.push(moment); for (const go of waiting) go(); });
      if ((globalThis as any).P48?.hide) await page.addInitScript(() => {
        const g = globalThis as any;
        const hide = () => { const el = g.document.querySelector("[data-l9-checkout]"); if (el && !g.p48done) { g.p48done = el; el.hidden = true; } };
        new g.MutationObserver(hide).observe(g.document, { subtree: true, childList: true });
      });
      await page.addInitScript(takeNotes, { plans: [[four, PLAN], ["B", WEEK]], thanks: THANKS });
    },
  });
  const { page, side } = shop;
  async function picture(name: string) {
    if (!process.env.T21_PICTURES) return;
    const folder = `${process.env.HOME}/looks-mission/runs/t21`;
    mkdirSync(folder, { recursive: true });
    await page.screenshot({ path: `${folder}/${name}.png`, fullPage: true });
  }
  let beforePress: Moment | undefined;
  // What a wait is about can also be the server being asked once more.
  const call = side.calls.push.bind(side.calls);
  side.calls.push = (...lines) => { const length = call(...lines); for (const go of waiting) go(); return length; };

  const preparations = () => side.calls.filter(line => /^page POST \S*\/prepare \d+$/.test(line)).length;

  const until: Till["until"] = (name, test, from = 0) => new Promise((resolve, reject) => {
    const net = setTimeout(() => {
      waiting.delete(go);
      reject(new Error(`Never seen: ${name}. The page last said: ${JSON.stringify(moments.at(-1))}. Last calls: ${side.calls.slice(-12).join(", ")}`));
    }, NET);
    const go = () => {
      const found = moments.slice(from).find(test);
      if (found) { clearTimeout(net); waiting.delete(go); resolve(found); }
    };
    waiting.add(go);
    go();
  });
  const words = (line: string) => /[a-z]{3}/i.test(line.replace(/save|off|per (day|week)/gi, "")) && !line.startsWith("Renews at");
  const added: Till["added"] = moment => {
    const known = new Set<string>(beforePress ? beforePress.text
      // A page that shows its message in place of the plans has no plan picked.
      : asRecorded("same price, " + (moment.picked || order.picked)).text);
    return moment.text.filter(line => !known.has(line) && words(line));
  };
  const say = ({ crossed, card, line, button, text }: Moment): Said => ({ crossed, card, line, button, text });

  return {
    page, side, moments, until, added, picture,
    preparations,
    async untouched() {
      await page.evaluate(async () => {
        const g = globalThis as any; // eslint-disable-line @typescript-eslint/no-explicit-any
        for (let i = 0; i < 40; i++) {
          await g.fetch("/untouched-" + i).then((reply: any) => reply.text()); // eslint-disable-line @typescript-eslint/no-explicit-any
          await new Promise(done => g.requestAnimationFrame(() => g.requestAnimationFrame(done)));
        }
      });
    },
    async firstPayable(most = 10) {
      const moment = await until("a Pay button that can be pressed", row => row.payable || row.tryAgain || preparations() > most);
      if (!moment.payable) throw new Error(`Pay can't be pressed after ${preparations()} preparations. The page says: ${moments.at(-1)!.text.join(" | ")}`);
      await picture(["open", order.picked, order.source, order.apart && "apart-" + order.apart, order.weekTyped && "typed-" + order.weekTyped, order.yen && "yen", order.line === false && "no-line",
        order.renewal, order.typed, order.width ?? 390].filter(Boolean).join("-"));
      return moment;
    },
    async pick(plan) {
      const from = moments.length;
      await page.locator("[data-l9-plan]").filter({ hasText: plan === "B" ? WEEK : PLAN }).click();
      return until(`plan ${plan} picked and a Pay button that can be pressed`, moment => moment.picked === plan && moment.payable, from);
    },
    async press() {
      const from = moments.length;
      beforePress = moments.at(-1);
      await page.locator(".lg-dyn-pay-submit:visible").click();
      const end = await until("the end of the press", moment => moment.bought || (moment.payable
        && (added(moment).length > 0 || moments.slice(from, moments.indexOf(moment)).some(earlier => !earlier.payable))), from);
      return end.bought ? "bought" : "asked again";
    },
    laterCharge: async () => side.later(),
    waitingSince() {
      const welcome = moments.map(moment => moment.text.includes("See the plans")).lastIndexOf(true);
      return Math.max(moments[welcome + 1]!.at, side.asked.get(shop.plan.ref) ?? 0);
    },
    readableAgain() { side.single.clear(); side.wake(); },
    async tryAgain() {
      const from = moments.length;
      await page.getByRole("button", { name: /^(try again|retry)$/i }).click();
      return until("a Pay button that can be pressed after 'Try again'", moment => moment.payable, from);
    },
    record: (name, moment) => keep(name, say(moment)),
    recordLines(name, later) {
      return keep(name, [...new Set(later.flatMap(moment => moment.bought ? [] : added(moment)))]);
    },
    close: () => shop.close(),
  };
}
