// T37.2: the opening lander, who can get offers and a link for returning visitors. Written from tasks/T37-tester.md and its
// writer's corrections alone. Readings: the screen's own words for 'Who can get offers', 'Order' and 'Status On' are
// Eligibility, Priority and Active. 'Opens over First' = the pop-up stands on top while First is on the page behind it.
import { setUp } from "./helpers/t37-controls";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { tell, type Made, type SetUp } from "./helpers/t37-set-up";
import type { Finding } from "./helpers/t37-operator";
import { hasSqlite } from "./helpers/x06-a2-sqlite";
import { openPlace } from "./helpers/quote-tabs";

const POPUP = "Show lander as a pop-up on dynamic pages";
const lander = (f: Finding) => /lander/i.test(f.text);
const members = (f: Finding) => /Members/.test(f.text);
const link = (f: Finding) => /Plans/.test(f.text) && /Remember progress/i.test(f.text);

describe.skipIf(!hasSqlite)("T37.2 the opening lander, who can get offers, a link for returning visitors", () => {
  let t: SetUp, q: Made, split: string;
  beforeAll(async () => {
    t = await setUp();
    const first = await t.plain("First"), plans = await t.plain("Plans");
    q = await t.funnel("Fresh start", first, [plans]);
    split = String((await t.kit.send("POST", "/auctions", { auction_name: "Leads split", quote_id: q.num, status: "active" })).public_id);
    t.kit.live(q);
    await settings(async () => { await t.page.locator("#lg-lander-headline").fill("Welcome"); await t.page.locator("#lg-lander-popup").setChecked(false); });
  }, 180_000);
  afterAll(() => t?.close());

  async function settings(change: () => Promise<unknown>) {
    await t.op.board(q.id, q.funnel); await t.op.tab("Settings"); await t.page.locator("[data-fs-fold=lander] > summary").click(); /* T133: a fold */ await change();
    await t.op.sends(() => t.page.locator("[data-funnel-settings-save]:visible").click(), /\/variants\/|\/funnels\//);
  }
  async function rules() {
    await t.op.go(`/auction/${split}/edit`); await t.page.locator('[data-insp-screen="scr-funnel-offer-rules"]').click();
    await t.page.locator("#lg-frr-quote").selectOption(q.id); await t.op.settle();
    await t.page.locator("#lg-frr-funnel").selectOption({ label: "Fresh start" }); await t.op.settle();
    await t.page.locator("#lg-frr-variant").selectOption({ label: "A" }); await t.op.settle();
  }
  const saveRule = () => t.op.sends(() => t.page.locator("[data-lg-frr-save]:visible").click(), /rules/);
  const audience = (name: string) => t.page.getByRole("group", { name: "Audience" }).getByRole("button", { name, exact: true }).click();
  async function visits(change: () => Promise<unknown>, tab: string) {
    await t.op.board(q.id, q.funnel); await openPlace(t.page, "dyn-flow"); await t.page.locator('[data-insp-screen="fn-visits"]').click(); await t.op.tab(tab);
    await change();
    await t.op.sends(() => t.op.button("Save settings").click(), /l12\/flow/);
  }

  it("before row 1: with the lander off the list says nothing about it", async () => {
    const all = await t.list(q); tell("T37.2 before", all);
    expect(all.filter(f => lander(f) || members(f) || link(f))).toEqual([]);
  }, 90_000);

  it("row 1: 'Enable opening lander' on: a warning names the funnel, version A and the missing switch", async () => {
    await settings(() => t.page.locator("#lg-lander-enabled").setChecked(true));
    const all = await t.list(q); tell("T37.2 row 1", all);
    const mine = all.filter(lander);
    expect(mine).toHaveLength(1);
    expect(mine[0]!.kind).toBe("warning");
    // The row is short; its small button opens the whole text, on a phone and on a desktop.
    const size = t.page.viewportSize()!, info = t.page.locator("#lg-preflight-panel li").filter({ has: t.page.locator("[data-lander-info]") });
    try {
      for (const width of [390, 1280]) {
        await t.page.setViewportSize({ width, height: 844 });
        expect(await info.count()).toBe(1);
        const whole = info.locator(".lg-problem-msg");
        expect(await whole.isVisible(), `${width}: closed before the press`).toBe(false);
        await info.locator("[data-lander-info]").click();
        expect(await whole.isVisible(), `${width}: open after the press`).toBe(true);
        const text = await whole.innerText(), box = (await whole.boundingBox())!; tell(`T37.2 row 1, ${width}`, [{ kind: "warning", text }]);
        expect(box.x >= 0 && box.x + box.width <= width, `${width}: the text is inside the screen`).toBe(true);
        expect(text).toContain("Fresh start");
        expect(text).toMatch(/\b[Vv](ersion|ariant) A\b|\bA\b.{0,4}[:)”"]/);
        expect(text).toContain(POPUP);
        await t.page.keyboard.press("Escape");
      }
    } finally { await t.page.setViewportSize(size); }
  }, 90_000);

  it("row 2: that switch on too: the lander warning goes", async () => {
    await settings(() => t.page.locator("#lg-lander-popup").setChecked(true));
    const all = await t.list(q); tell("T37.2 row 2", all);
    expect(all.filter(lander)).toEqual([]);
  }, 90_000);

  it("row 3: a visitor opens the funnel: Welcome opens over First with Continue", async () => {
    const v = await t.visitor();
    const welcome = v.p.getByText("Welcome", { exact: true }).filter({ visible: true });
    expect(await welcome.count()).toBe(1);
    const onTop = await welcome.first().evaluate((e: any) => { const b = e.getBoundingClientRect(), top = e.ownerDocument.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2); return e === top || e.contains(top) || top.contains(e); });
    expect(onTop).toBe(true);
    expect(await v.sees("This is First")).toBe(true);
    expect(await v.sees("Continue")).toBe(true);
    const seen = await v.reads(); console.log("T37 | T37.2 row 3 |", seen.slice(0, 300));
    await v.close();
  }, 90_000);

  it("row 4: Members, 'Email is already a customer' is Yes: one warning names Members, Eligibility and the field, and says it never matches", async () => {
    await rules(); await t.page.locator("[data-lg-frr-new]").click();
    await t.page.locator("#lg-frr-name").fill("Members"); await t.page.locator("#lg-frr-type").selectOption({ label: "Eligibility" });
    await t.page.locator("#lg-frr-priority").fill("1"); await t.page.locator("#lg-frr-modal button:visible", { hasText: /^\s*Match all\s*$/ }).click();
    await t.page.locator("button:visible", { hasText: "+ Add condition" }).last().click();
    await t.page.locator("[aria-label=Field]:visible").selectOption({ label: "Email is already a customer" });
    await t.page.locator("[aria-label=Condition]:visible").selectOption("eq");
    const type = t.page.locator("[aria-label='Value type']:visible");
    if (await type.count()) await type.selectOption({ label: "Yes/no" });
    await t.page.locator(".lg-rb-value:visible").selectOption({ label: "Yes" });
    await saveRule();
    const all = await t.list(q); tell("T37.2 row 4", all);
    const mine = all.filter(members);
    expect(mine).toHaveLength(1);
    expect(mine[0]!.kind).toBe("warning");
    expect(mine[0]!.text).toMatch(/Eligibility/i);
    expect(mine[0]!.text).toContain("Email is already a customer");
    expect(mine[0]!.text).toMatch(/never (match|true|appl|happen|come)|can(no|')t match|will not match/i);
  }, 90_000);

  it("row 5: Members, Status Off: that warning goes", async () => {
    await rules(); await t.page.getByRole("button", { name: /Edit/ }).filter({ visible: true }).first().click();
    expect(await t.page.locator("#lg-frr-name").inputValue()).toBe("Members");
    await t.page.locator("#lg-frr-modal").getByText("More", { exact: true }).filter({ visible: true }).click(); await t.page.locator("#lg-frr-modal button:visible", { hasText: /^\s*Disabled\s*$/ }).click(); await saveRule();
    const all = await t.list(q); tell("T37.2 row 5", all);
    expect(all.filter(members)).toEqual([]);
  }, 90_000);

  it("row 6: a link to Plans for returning visitors without Remember progress: a warning names Plans and both ways out", async () => {
    await settings(() => t.page.locator("#lg-lander-enabled").setChecked(false));
    await visits(async () => {
      expect(await t.page.locator("[name=remember]").first().isChecked()).toBe(false);
      await t.page.getByText("Add a link").filter({ visible: true }).first().click();
      await t.page.locator("select[name=section]:visible").selectOption({ label: "Plans" });
      await audience("Returning visitors");
    }, "Links to a screen");
    const all = await t.list(q); tell("T37.2 row 6", all);
    const mine = all.filter(link);
    expect(mine).toHaveLength(1);
    expect(mine[0]!.kind).toBe("warning");
    expect(mine[0]!.text).toMatch(/any(one|body)/i);
  }, 90_000);

  it("row 7: a new visitor opens that link: First opens", async () => {
    await t.op.board(q.id, q.funnel); await openPlace(t.page, "dyn-flow"); await t.page.locator('[data-insp-screen="fn-visits"]').click(); await t.op.tab("Links to a screen");
    const url = await t.page.evaluate(() => { const g = globalThis as any; const seen = [...g.document.querySelectorAll("[data-l12-flow] *")].filter((e: any) => e.checkVisibility());
      return seen.flatMap((e: any) => [e.href, e.value, e.children.length ? "" : e.textContent]).find((s: any) => /^https?:\/\/sample\.example\//.test(String(s ?? "").trim())) ?? ""; }) as string;
    console.log("T37 | T37.2 row 7 link |", url);
    expect(url).not.toBe("");
    const v = await t.visitor(url.trim());
    expect(await v.sees("This is First")).toBe(true);
    expect(await v.sees("This is Plans")).toBe(false);
    await v.close();
    // The counter-example: the same link leads to Plans once anyone may open it, so row 7 is not a dead link.
    const who = (label: string) => visits(() => audience(label), "Links to a screen");
    await who("Anyone");
    const open = await t.visitor(url.trim());
    expect(await open.sees("This is Plans"), "with 'Anyone' the link opens Plans").toBe(true);
    await open.close();
    expect((await t.list(q)).filter(link), "with 'Anyone' nothing is missing").toEqual([]);
    await who("Returning visitors");
    expect((await t.list(q)).filter(link)).toHaveLength(1);
  }, 150_000);

  it("row 8: Remember progress on, 30 days: the link warning goes", async () => {
    await visits(async () => {
      await t.page.getByRole("switch", { name: /^Remember progress/ }).filter({ visible: true }).first().click();
      const days = t.op.setting("Keep progress for").locator("input:visible").first(); await days.fill("30"); await days.press("Tab");
    }, "Progress");
    const all = await t.list(q); tell("T37.2 row 8", all);
    expect(all.filter(link)).toEqual([]);
  }, 90_000);
});
