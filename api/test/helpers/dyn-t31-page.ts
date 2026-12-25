// T31: what both benches share: a page of the kit that notes its dialogs, and waits that hang on what has happened.
import type { Page } from "playwright";
import { openKit, type Obj } from "./t02-nothing-lost";

export type Kit = Awaited<ReturnType<typeof openKit>>;
/** The most a slow machine may take for one thing that must happen; never a time that is waited out. */
export const MOST = 60_000;

export const answers = (key: string, look?: Obj): Obj => ({ type: "ButtonAnswerGroup", question_id: `q_${key}`, question_key: key, internal_field: key,
  answer_type: "enum", required: true, props: { label: "Question", auto_advance: false }, ...(look ? { look } : {}),
  choices: ["Yes", "No"].map(l => ({ label: l, value: l, analytics_id: `${key}_${l.toLowerCase()}` })) });

export interface Tab { page: Page; dialogs: string[]; settled(): Promise<void> }
export async function openTab(kit: Kit, width = 1280): Promise<Tab> {
  const page = await kit.open(width, 1000), dialogs: string[] = [], open = new Set<unknown>();
  page.setDefaultTimeout(MOST);
  page.removeAllListeners("dialog");
  page.on("dialog", d => { dialogs.push(d.type()); d.accept().catch(() => {}); });
  page.on("request", r => { open.add(r); });
  page.on("response", r => { open.delete(r.request()); }); // an answer whose body nobody reads never "finishes"
  page.on("requestfinished", r => { open.delete(r); });
  page.on("requestfailed", r => { open.delete(r); });
  page.on("framenavigated", f => { if (f === page.mainFrame()) open.clear(); });
  return { page, dialogs,
    /** No request is under way and the page has drawn twice since. */
    async settled() {
      await happens("the page's requests come to an end", async () => {
        if (open.size) return false;
        await page.evaluate("new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))");
        return !open.size;
      });
    } };
}
/** Asks again until it is so, and says by name what never happened. */
export async function happens(what: string, so: () => Promise<boolean>, most = MOST): Promise<void> {
  const end = Date.now() + most;
  while (!await so().catch(() => false)) {
    if (Date.now() > end) throw new Error(`never happened: ${what}`);
    await new Promise(r => setTimeout(r, 50));
  }
}
/** Presses until it stands there: a press can come before the page listens. */
export async function pressUntil(what: string, press: () => Promise<unknown>, stands: () => Promise<boolean>): Promise<void> {
  await happens(what, async () => {
    if (await stands()) return true;
    await press();
    return happens(what, stands, 1500).then(() => true, () => false);
  });
}
export async function typeOver(page: Page, box: ReturnType<Page["locator"]>, words: string) {
  await box.click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type(words, { delay: 15 });
}
