// T37: made-up funnels over the T02 kit (real admin, real visitor pages, one Chromium), one screen per page.
import type { Page } from "playwright";
import { expect } from "vitest";
import { API, EDITOR, VISITOR, openKit, type Obj } from "./t02-nothing-lost";
import { operator, type Finding } from "./t37-operator";

export type Kit = Awaited<ReturnType<typeof openKit>>;
export interface Made { id: string; num: number; funnel: string; variant: string }
export const next: Obj = { type: "ContinueButton", question_id: "b_go", props: { label: "Continue" } };
export const words = (text: string): Obj => ({ type: "TextBlock", question_id: "t_words", props: { text } });

export async function setUp() {
  const kit = await openKit();
  // The kit loads its fixture with foreign keys off; the real database has them on, and the board's page save counts on it.
  kit.database.exec("PRAGMA foreign_keys = ON");
  const page = await kit.open(1280, 1000);
  const op = operator(page, EDITOR);
  const asked = { prompt: "50" };
  page.removeAllListeners("dialog");
  page.on("dialog", d => { d.accept(d.type() === "prompt" ? asked.prompt : undefined).catch(() => {}); });

  const screen = async (name: string, parts: Obj[], more: Obj = {}) => {
    const made = await kit.send("POST", "/sections", { section_name: name, headline_text: name, activity: "quote_funnel", vertical: "life", status: "active", continue_mode: "button", content_json: { components: parts }, ...more });
    return { id: Number(made.id), public_id: String(made.public_id), name };
  };
  type Screen = Awaited<ReturnType<typeof screen>>;
  /** A line of text as the editor itself makes one is added by hand where a row asks for it; here it only fills a screen. */
  const plain = (name: string) => screen(name, [words(`This is ${name}`), next]);
  const pages = (variant: string, own: Screen[]) => kit.send("PUT", `/variants/${variant}`, { pages: own.map(s => ({ name: s.name, slots: [{ kind: "fixed", section_id: s.public_id }] })) });
  const frame = (funnel: string) => kit.send("PUT", `/funnels/${funnel}/frame`, { frame_config_json: { version: 1, template: "centered", progress: { style: "bar" }, section_slot: { continue_placement: "below_unit" },
    back: { style: "text", position: "in_card", label: "Back", history_fallback: false } } });
  const newer = async (funnel: string) => { const { token } = await kit.send("GET", `/dyn/looks-move/${funnel}/compare`); await kit.send("POST", `/dyn/looks-move/${funnel}`, { token }); };
  async function funnel(name: string, shared: Screen, own: Screen[]): Promise<Made> {
    const q = await kit.send("POST", "/quotes", { quote_name: `${name} quote`, funnel_name: name, activity: "quote_funnel", verticals: ["life"], status: "active" });
    const f = q.funnels[0], variant = String(f.variants[0].public_id);
    const there = await kit.send("GET", `/quotes/${q.public_id}/shared-page`);
    await kit.send(there.shared_page ? "PUT" : "POST", `/quotes/${q.public_id}/shared-page`, { sections: [{ section_id: shared.id }] });
    await pages(variant, own);
    await frame(f.public_id);
    await newer(f.public_id);
    return { id: String(q.public_id), num: Number(q.id), funnel: String(f.public_id), variant };
  }
  async function second(quote: Made, name: string, own: Screen[]) {
    const f = await kit.send("POST", `/quotes/${quote.id}/funnels`, { funnel_name: name });
    await pages(String(f.variants[0].public_id), own); await frame(String(f.public_id)); await newer(String(f.public_id));
    return { funnel: String(f.public_id), variant: String(f.variants[0].public_id) };
  }

  /** A person in a new private window; every request the page sends is written down with the moment it left. */
  async function visitor(path = "/lg") {
    const p: Page = await kit.open(390, 844);
    const sent: { path: string; body: string }[] = [];
    p.on("request", r => { if (r.method() !== "GET") sent.push({ path: new URL(r.url()).pathname, body: r.postData() ?? "" }); });
    await p.goto(path.startsWith("http") ? path : VISITOR + path);
    await p.waitForTimeout(700);
    const press = async (name: string) => { await p.locator("button:visible, a:visible, [role=button]:visible").filter({ hasText: new RegExp(`^\\s*${name}\\s*$`) }).last().click(); await p.waitForTimeout(900); };
    const reads = () => p.evaluate(() => (globalThis as any).document.body.innerText.replace(/\s+/g, " ").trim() as string);
    const sees = (text: string) => p.getByText(text, { exact: true }).filter({ visible: true }).count().then(n => n > 0);
    return { p, sent, press, reads, sees, close: async () => { await snap(p, "visitor"); await p.context().close(); } };
  }
  let shot = 0;
  const snap = async (p: Page, name: string) => { const dir = process.env.HAND_PICTURES, at = expect.getState().currentTestName?.match(/T37\.\d|(before|rows?) ?\d?( to 3)?/g)?.join("-").replace(/ /g, "") ?? "x";
    if (!dir) return; shot++;
    for (const width of [390, 1280]) { await p.setViewportSize({ width, height: 900 }); await p.waitForTimeout(250); await p.screenshot({ path: `${dir}/${at}-${name}-${String(shot).padStart(2, "0")}-${width}.png`, fullPage: true }); }
    await p.setViewportSize({ width: 1280, height: 1000 }); };
  const list = async (q: Made, funnelId = q.funnel) => { const all = await op.list(q.id, funnelId); await snap(page, "list"); return all; };
  return { kit, op, page, asked, screen, plain, funnel, second, pages, frame, newer, visitor, list, API, close: () => kit.close() };
}
export type SetUp = Awaited<ReturnType<typeof setUp>>;
/** What stood there, for the report. */
export const tell = (row: string, all: Finding[]) => console.log(`T37 | ${row} | ${all.length ? all.map(f => `[${f.kind}] ${f.text}`).join(" || ") : "nothing"}`);
