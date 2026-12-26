// @ts-nocheck
import type { Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { API, EDITOR, VISITOR, openKit, type Obj } from "./helpers/t02-nothing-lost";
let kit: Awaited<ReturnType<typeof openKit>>;
beforeAll(async () => { kit = await openKit(); }, 120_000);
afterAll(async () => { await kit?.close(); });
let n = 0;
async function place() {
  const name = `W ${++n}`;
  const id = String((await kit.send("POST", "/themes", { name, roles: { brand_primary: "#1B3A5C", accent: "#E85D26", page_bg: "#F5F7FA", card: "#FFFFFF", text: "#1A1F36", success: "#0E7C3A", error: "#D32F2F" },
    typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 }, controls: { field_height: "medium", button_size: "m", corners: "rounded" },
    dyn: { toast: { style: "soft", corner: "rounded" } } })).item.id);
  const q = await kit.quote(name, [{ headline: "Welcome", parts: [{ type: "TextBlock", question_id: "t0", props: { role: "body", text: "Hi" } }, { type: "ContinueButton", question_id: "b0", props: { label: "Continue" } }] },
    { headline: "Question", parts: [{ type: "ButtonAnswerGroup", question_id: "q_k", question_key: "k", internal_field: "k", answer_type: "enum", required: true,
      props: { label: "Question", auto_advance: false, dyn: { after_answer: { then: "message_stay", messages: { Yes: { text: "Thanks" }, No: { text: "Thanks" } } } } },
      choices: ["Yes", "No"].map(l => ({ label: l, value: l, analytics_id: `k_${l}` })) }, { type: "ContinueButton", question_id: "b1", props: { label: "Continue" } }] }]);
  await kit.send("PUT", `/funnels/${q.funnel}/theme`, { theme_json: { theme_id: id } });
  kit.live(q);
  return { q, id, section: `${EDITOR}/admin/leadgen/sections/${q.sections[1]}/edit?quote_id=${q.id}&funnel=${q.funnel}`, funnel: `${EDITOR}/admin/leadgen/quotes/${q.id}/edit?funnel=${q.funnel}` };
}
type At = Awaited<ReturnType<typeof place>>;
interface Win { p: Page; own: boolean; sent: string[]; gate: null | { came: () => void; wait: Promise<void> }; slow: number }
async function until(p: Page, box: ReturnType<Page["locator"]>, press: () => Promise<unknown>) {
  for (let i = 0; i < 40 && !await box.isVisible(); i++) { await press().catch(() => {}); await p.waitForTimeout(250); }
  await box.waitFor();
}
const field = (w: Win, what: "style" | "corner") => w.own
  ? w.p.locator(`[data-insp-control="part-defaults/short-messages/${what === "style" ? "style" : "corners"}"]`).first()
  : w.p.locator(`[data-insp-control$="/message-after-an-answer/${what === "style" ? "message-look" : "corners"}"]:visible`).first();
async function open(at: At, own: boolean): Promise<Win> {
  const p = await kit.open(1280, 1000), w: Win = { p, own, sent: [], gate: null, slow: 0 };
  await p.route(u => u.pathname.startsWith(API), async route => {
    const r = route.request(), u = new URL(r.url()), m = r.method();
    if (!/\/themes\/[^/]+$|\/theme$/.test(u.pathname)) return route.fallback();
    if (w.slow) await new Promise(f => setTimeout(f, w.slow));
    if (m !== "GET" && w.gate) { const g = w.gate; w.gate = null; g.came(); await g.wait; }
    const res = await kit.ask(u.pathname + u.search, { method: m, headers: r.headers(), body: r.postData() });
    w.sent.push(`${m} ${u.pathname.split("/").slice(4).join("/").replace(/[0-9a-f-]{12,}/g, "*")} ${res.status}`);
    await route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: Buffer.from(await res.arrayBuffer()) }).catch(() => {});
  });
  await p.goto(own ? at.funnel : at.section);
  const click = (sel: string) => p.locator(`${sel}:visible`).first().click({ timeout: 2000 });
  await until(p, field(w, "corner"), own ? async () => {
    if (!await p.locator('[data-insp-entry="part-defaults"]').isVisible()) {
      for (const sel of ["[data-tab=templates]", "[data-template-view=settings]", "[data-insp-screen=part-defaults]"]) await click(sel);
    } else console.log("way", await p.evaluate(() => {
      const c = document.querySelector('[data-insp-control="part-defaults/short-messages/corners"]')!, tab = c.closest("[data-insp-tab]")?.getAttribute("data-insp-tab"), way: string[] = [];
      const b = [...document.querySelectorAll("[data-insp-tab-btn]")].find(e => (e as any).checkVisibility() && e.getAttribute("data-insp-tab-btn") === tab) as any;
      if (b) b.click();
      for (let e: Element | null = c; e; e = e.parentElement) { if (e.tagName === "DETAILS" && !(e as any).open) { (e.querySelector("summary") as any).click(); way.push("details"); } if ((e as any).hidden) way.push(e.tagName + e.className + (e.getAttribute("data-insp-entry") ?? "") + (e.getAttribute("data-insp-group") ?? "")); }
      return [tab, !!b, ...way].join(" ");
    }));
  } : async () => {
    await p.locator("[data-outline-row=part]").filter({ hasText: /Choice|Yes/ }).first().click({ timeout: 2000 });
    await click('[data-insp-tab-btn="Content"]').catch(() => {});
    if (!await field(w, "corner").isVisible()) await p.locator("summary:visible").filter({ hasText: /Message after an answer/ }).first().click({ timeout: 2000 });
  });
  await p.waitForTimeout(500);
  w.sent.length = 0;
  return w;
}
async function pick(w: Win, what: "style" | "corner", v: string) {
  const f = field(w, what), s = f.locator("select");
  if (await s.count()) await s.first().selectOption({ label: v }); else await f.locator(`[data-insp-option="${v}"]`).first().click();
  await w.p.waitForTimeout(200);
}
async function press(w: Win) {
  if (w.own) { await w.p.locator("#lg-variant-save").first().click(); return; }
  await w.p.locator("#lg-section-save").click();
  await w.p.locator("[data-insp-save-all]:visible").click({ timeout: 6000 }).catch(() => {});
}
async function settle(w: Win) {
  for (let was = -1, same = 0; same < 6;) { await w.p.waitForTimeout(300); same = w.sent.length === was ? same + 1 : 0; was = w.sent.length; }
}
const says = (w: Win) => w.p.evaluate(() => [...document.querySelectorAll("body *")].filter(e => (e as any).checkVisibility() && [...e.childNodes].some(c => c.nodeType === 3 && /else changed|else made|saved\b|unsaved/i.test((c as any).data))).map(e => e.textContent!.trim().slice(0, 200)));
async function store(at: At, own: boolean) {
  const theme = (await kit.send("GET", `/themes/${at.id}`)).item.dyn?.toast ?? {}, f = await kit.send("GET", `/funnels/${at.q.funnel}/theme`);
  if (own) expect.soft([theme.style ?? "soft", theme.corner ?? "rounded"], "the theme").toEqual(["soft", "rounded"]);
  else expect.soft(f.own?.dyn?.toast, "no own").toBeUndefined();
  const t: Obj = own ? f.own?.dyn?.toast ?? {} : theme;
  return [t.style ?? "soft", t.corner ?? "rounded"];
}
async function thanks() {
  const p = await kit.open(390); await p.goto(`${VISITOR}/lg`);
  for (const t of ["Continue", "Yes"]) await p.getByText(t, { exact: true }).first().click();
  const m = p.getByText("Thanks", { exact: true }).first(); await m.waitFor();
  const got = await m.evaluate(e => { let n: Element = e; for (let i = 0; i < 4 && getComputedStyle(n).backgroundColor === "rgba(0, 0, 0, 0)"; i++) n = n.parentElement!; const s = getComputedStyle(n); return `${s.backgroundColor} ${s.borderRadius}`; });
  await p.context().close(); return got;
}
const hold = (w: Win) => { let came!: () => void, go!: () => void; const arrived = new Promise<void>(r => { came = r; }); w.gate = { came, wait: new Promise(r => { go = r; }) }; return { arrived, go }; };
for (const own of [false, true]) describe(own ? "funnel" : "section", () => {
  const line = async (row: string, at: At, a: Win, b: Win) => { const s = await store(at, own); console.log(`T53 ${own ? 2 : 1} ${row} | ${s} | A ${a.sent.join(", ")} | B ${b.sent.join(", ")} | B says ${JSON.stringify(await says(b))}`); return s; };
  const both = async () => { const at = await place(); return { at, a: await open(at, own), b: await open(at, own) }; };
  const other = own ? "corner" : "style", X = own ? "Pill" : "Solid", Y = own ? "Square" : "Outline", x = X.toLowerCase(), y = Y.toLowerCase(), at1 = own ? 1 : 0;
  const end = async (...w: Win[]) => { for (const i of w) await i.p.context().close(); };
  for (const turn of [false, true]) it(`1 ${turn}`, async () => {
    const { at, a, b } = await both(); await pick(a, "style", "Solid"); await pick(b, "corner", "Square");
    const [f, s] = turn ? [b, a] : [a, b]; await press(f); await settle(f); await press(s); await settle(s);
    const got = await line(`1 ${turn}`, at, a, b); console.log("thanks", await thanks()); await end(a, b); expect(got).toEqual(["solid", "square"]);
  }, 120_000);
  it("2 and a new press", async () => {
    const { at, a, b } = await both(); await pick(a, other, X); await pick(b, other, Y);
    await press(a); await settle(a); await press(b); await settle(b);
    const got = await line("2", at, a, b), told = JSON.stringify(await says(b));
    await press(b); await settle(b); const again = await line("2 again", at, a, b); await end(a, b);
    expect.soft(got[at1]).toBe(x); expect.soft(told).toMatch(/Someone else/); expect(again[at1]).toBe(y);
  }, 120_000);
  it("3 twice", async () => {
    const { at, a, b } = await both(); await pick(a, other, X); await pick(b, other, Y);
    await press(a); await settle(a); b.slow = 900; if (own) { await press(b); await b.p.waitForTimeout(400); console.log("off", await b.p.locator("#lg-variant-save").isDisabled()); await b.p.locator("[data-insp-host-save]:visible").first().click().catch(e => console.log("second press", String(e).split("\n")[0])); }
    else { await b.p.locator("#lg-section-save").click(); await b.p.locator("[data-insp-save-all]:visible").dblclick({ delay: 60 }); } await settle(b); await b.p.waitForTimeout(1500);
    const got = await line("3", at, a, b), told = JSON.stringify(await says(b)); await end(a, b); expect.soft(told).toMatch(/Someone else/); expect(got[at1]).toBe(x);
  }, 120_000);
  it("3 twice, a double press on a fast server", async () => {
    const { at, a, b } = await both(); await pick(a, other, X); await pick(b, other, Y);
    await press(a); await settle(a);  if (own) { await b.p.locator("#lg-variant-save").dblclick({ delay: 60 }).catch(e => console.log("second press", String(e).split("\n")[0])); }
    else { await b.p.locator("#lg-section-save").click(); await b.p.locator("[data-insp-save-all]:visible").dblclick({ delay: 60 }); } await settle(b); await b.p.waitForTimeout(1500);
    const got = await line("3 fast", at, a, b), told = JSON.stringify(await says(b)); await end(a, b); expect.soft(told).toMatch(/Someone else/); expect(got[at1]).toBe(x);
  }, 120_000);
  it("4 held", async () => {
    const { at, a, b } = await both(); await pick(a, own ? other : "style", X); await pick(b, "corner", "Square");
    const h = hold(b); await press(b); await h.arrived; await press(a); await settle(a); h.go(); await settle(b);
    const got = await line("4", at, a, b), told = JSON.stringify(await says(b)); await end(a, b);
    if (own) { expect.soft(told).toMatch(/Someone else/); expect(got[1]).toBe("pill"); } else expect(got).toEqual(["solid", "square"]);
  }, 120_000);
  it("5", async () => {
    const { at, a, b } = await both();
    await pick(a, "style", "Solid"); await press(a); await settle(a);
    if (own) await pick(a, "corner", "Square"); else await pick(b, "style", "Solid");
    const w = own ? a : b; await press(w); await settle(w);
    const got = await line("5", at, a, b), told = JSON.stringify(await says(w)); await end(a, b); expect.soft(told).not.toMatch(/Someone else/); expect(got).toEqual(own ? ["solid", "square"] : ["solid", "rounded"]);
  }, 120_000);
  it("later: an untouched setting still shows its old value", async () => {
    const { at, a, b } = await both(); await pick(a, "style", "Solid"); await press(a); await settle(a);
    await pick(b, "corner", "Square"); await press(b); await settle(b); if (!own) { await end(a, b); return; } await pick(b, "style", "Outline"); await press(b); await settle(b);
    const got = await line("later", at, a, b); await end(a, b); expect(got).toEqual(["solid", "square"]);
  }, 120_000);
});
