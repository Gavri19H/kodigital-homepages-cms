import { expect, it } from "vitest";
import { hold, isHeld } from "./helpers/dyn-t260";
import { API, editSection } from "./helpers/t39-stage";
import { ready } from "./helpers/page-ready";
import { editor, go_on, openStage, text, WIDTHS } from "./helpers/t41-stage";

// The world as measured live on 30 Dec 2026: 30 quotes, the last of the reads in after about 4 s, a drawing in 1.3 s.
// Slow is not failed: what does a person see, every 100 ms, on opening and on Save?
const READS = /\/quotes\?|\/funnels(\/|$|\?)|\/usage$|\/activation$|\/structure$/;
type Look = { page: number; at: number; words: string; role: string; canvas: "none" | "bare" | "framed"; gap: number; tall: number; retry: boolean };

function watch() {
  const w = globalThis as any;
  if (w !== w.top) return;
  const began = w.Date.now();
  w.setInterval(() => {
    const doc = w.document, status = doc.querySelector("[data-preview-status]"), box = doc.querySelector(".studio-cell-canvas");
    if (!status || !box) return;
    const frame = doc.querySelector("#lg-studio-canvas-frame"), card = frame?.contentDocument?.querySelector(".lg-card-panel");
    const shown = card?.getBoundingClientRect().width && frame.checkVisibility({ checkVisibilityCSS: true });
    w.looked({ page: began, at: w.Date.now() - began, words: status.textContent, role: status.getAttribute("role"),
      canvas: !shown ? "none" : card.closest(".lg-frame-slot") ? "framed" : "bare",
      gap: Math.round(box.getBoundingClientRect().top - doc.querySelector(".studio-canvas-controls").getBoundingClientRect().bottom),
      tall: Math.round(box.getBoundingClientRect().height), retry: !doc.querySelector("[data-preview-retry]").hidden });
  }, 100);
}
type Tab = Awaited<ReturnType<typeof editor>>;
type Stage = Awaited<ReturnType<typeof openStage>>;
async function framed(stage: Stage, name: string, template = "centered") {
  const quote = await stage.quote(name, [{ headline: "Opening", parts: [
    { type: "CardPanel", question_id: "picked", props: { padding: "s" }, children: [text("inside", "Details")] }, go_on(),
  ] }]);
  await stage.send("PUT", `/funnels/${quote.funnel}/frame`, { frame_config_json: { version: 1, template } });
  return { ...quote, url: editSection(quote.sections[0]!, quote.id) };
}
async function type(page: Tab, words: string) {
  const canvas = page.frameLocator("#lg-studio-canvas-frame");
  await canvas.locator('[data-question-id="inside"]').dblclick();
  await canvas.locator('[contenteditable="true"]').waitFor();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type(words);
}
/** With the page's own clock: runs its timers of a second and lets every request they sent end, until two rounds send nothing more. */
function workOff(page: Tab) {
  let asked = 0, open = 0;
  page.on("request", () => { asked++; open++; });
  page.on("requestfinished", () => { open--; });
  page.on("requestfailed", () => { open--; });
  return async () => {
    for (let quiet = 0; quiet < 2;) {
      const was = asked;
      await page.clock.runFor(1000);
      await expect.poll(() => open).toBe(0);
      quiet = asked === was ? quiet + 1 : 0;
    }
  };
}
/** Counts the drawings the page has read and worked off: a paint follows its answer in the same turn, the count in the next. */
function countDrawings() {
  const w = globalThis as any, json = w.Response.prototype.json;
  w.drawingsRead = 0;
  w.Response.prototype.json = function () {
    const drawing = /\/sections\/preview$/.test(this.url), read = json.call(this);
    if (drawing) read.finally(() => w.setTimeout(() => { w.drawingsRead++; }, 0)).catch(() => {});
    return read;
  };
}
const runs = (list: Look[], of: (l: Look) => unknown) => list.map(of).filter((x, i, all) => x !== all[i - 1]);

for (const width of WIDTHS) it(`slow reads are no failure, on opening and on Save ${width}`, async () => {
  const stage = await openStage({ seedOffers: false, ordinaryBrowser: true });
  try {
    const quote = await framed(stage, "Slow world");
    for (let n = 1; n < 30; n++) await stage.send("POST", "/quotes", { quote_name: `Other ${n}`, funnel_name: `Other ${n}`, activity: "quote_funnel", verticals: ["finance"], status: "active" });
    const page = await editor(stage, width), looks: Look[] = [], reads: number[] = [], drawn: string[] = [];
    let last: Promise<void> | undefined; // what the last read of the round waits for
    await page.exposeFunction("looked", (look: Look) => { looks.push(look); });
    await page.addInitScript(watch);
    await page.route(url => url.pathname.startsWith(API), async route => {
      const r = route.request(), url = new URL(r.url()), draws = url.pathname.endsWith("/sections/preview");
      if (draws) drawn.push(r.postData() ?? "");
      if (draws || r.method() === "GET" && READS.test(url.pathname + url.search)) await new Promise(done => setTimeout(done, draws ? 1300 : 400));
      if (/\/structure$/.test(url.pathname)) await last;
      if (!draws && r.method() === "GET" && READS.test(url.pathname + url.search)) reads.push(Date.now());
      await route.fallback().catch(() => {});
    });
    const canvas = page.frameLocator("#lg-studio-canvas-frame"), words = page.locator("[data-preview-status]");
    const rest = async () => {
      await canvas.locator(".lg-frame-slot .lg-card-panel").waitFor();
      await page.locator("[data-preview-status]:empty").waitFor({ state: "attached" });
      // Three more looks of the page itself, so that the last state is in the list.
      const seen = looks.length;
      await expect.poll(() => looks.length).toBeGreaterThan(seen + 2);
    };
    // No line of failure, no jump of the canvas, and the canvas never goes away or loses its frame once it stands.
    const calm = (what: string, list: Look[], drawings: string[][]) => {
      const said = JSON.stringify(list.filter((l, i) => !i || JSON.stringify({ ...l, at: 0 }) !== JSON.stringify({ ...list[i - 1], at: 0 })));
      console.log(`SEEN ${width} ${what} ${said}`);
      expect(list.filter(l => l.role === "alert" || l.retry || /could not/i.test(l.words)), what + said).toEqual([]);
      expect(drawings, what + said).toContainEqual(runs(list, l => l.canvas));
      // From the first moment the canvas is seen; before that the page itself is still being laid out (0, then 12 px).
      expect(runs(list.filter(l => l.canvas !== "none"), l => [l.gap, l.tall].join()), what + said).toHaveLength(1);
    };

    // Judged by the order of events: the canvas is there, without its frame, before the last read is in.
    const opened = (what: string, list: Look[]) => {
      calm(what, list, [["none", "bare", "framed"], ["bare", "framed"]]);
      const seen = list.find(l => l.canvas !== "none")!;
      expect(seen.page + seen.at, what + ": the canvas waits for no read").toBeLessThan(reads.at(-1)!);
    };
    await page.goto(quote.url);
    await rest();
    opened("opening", looks);

    // A Save that stays on the page: the hand types on the canvas while it runs.
    const patch = await hold(page, r => r.method() === "PATCH" && new URL(r.url()).pathname === `${API}/sections/${quote.sections[0]}`);
    await page.locator("#lg-section-name").fill("Renamed");
    await rest();
    await page.locator("#lg-section-save").click();
    const everyone = page.locator("[data-insp-save-all]").filter({ visible: true }).first();
    await everyone.waitFor({ timeout: 1500 }).then(() => everyone.click(), () => {});
    await isHeld(patch, "the first Save");
    await type(page, "Typed while saving");
    looks.length = reads.length = drawn.length = 0;
    let letIn!: () => void;
    last = new Promise<void>(resolve => { letIn = resolve; });
    await patch.letGo();
    await page.locator("#lg-section-save:not(:disabled)").waitFor();
    await page.keyboard.press("Enter");
    // The last read comes in only once the edit has been asked for: the edit waits for no read, and is drawn in the frame that stands.
    try {
      await expect.poll(() => drawn.filter(body => { const b = JSON.parse(body); return b.picture_editor && b.frame_context && body.includes("Typed while saving"); }).length).toBeGreaterThan(0);
      expect(await words.innerText()).toMatch(/updating page frame/i);
    } finally { letIn(); }
    await rest();
    calm("Save on the page", looks, [["framed"]]);
    expect(await canvas.locator(".lg-frame-slot").getByText("Typed while saving").count()).toBeGreaterThan(0);

    // A Save with nothing left to type opens the whole page again.
    looks.length = reads.length = 0;
    const again = page.waitForEvent("domcontentloaded");
    await page.locator("#lg-section-save").click();
    await everyone.waitFor({ timeout: 1500 }).then(() => everyone.click(), () => {});
    await again;
    await rest();
    const old = looks[0]!.page;
    calm("Save, before the page opens again", looks.filter(l => l.page === old), [["framed"]]);
    opened("Save, the page opens again", looks.filter(l => l.page !== old));
  } finally { await stage.close(); }
}, 90_000);

for (const width of WIDTHS) it(`reads that hang after the canvas stands: the error comes late, the frame stays ${width}`, async () => {
  const stage = await openStage({ seedOffers: false, ordinaryBrowser: true });
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  try {
    const quote = await framed(stage, "Hanging world");
    const page = await editor(stage, width);
    await page.clock.install();
    await page.goto(quote.url);
    const card = page.frameLocator("#lg-studio-canvas-frame").locator(".lg-frame-slot .lg-card-panel");
    const status = page.locator("[data-preview-status]"), retry = page.locator("[data-preview-retry]");
    await card.waitFor();
    await page.locator("[data-preview-status]:empty").waitFor({ state: "attached" });
    await page.route(/\/quotes\?page_size=100&page=1$/, async route => { await held; await route.fallback().catch(() => {}); });
    const reading = page.waitForRequest(/\/quotes\?page_size=100&page=1$/);
    // Refresh reads everything again, as a Save on the page does.
    await page.locator("[data-preview-refresh]").evaluate((el: any) => el.click());
    await reading;
    await page.clock.fastForward(15_000);
    expect(await status.innerText()).toMatch(/updating page frame/i);
    expect([await status.getAttribute("role"), await retry.isHidden(), await card.isVisible()]).toEqual(["status", true, true]);
    await page.clock.fastForward(5000);
    expect(await status.innerText()).toMatch(/page frame in time/i);
    expect([await status.getAttribute("role"), await retry.isVisible(), await card.isVisible()]).toEqual(["alert", true, true]);
    release();
    await page.locator("[data-preview-status]:empty").waitFor({ state: "attached" });
    expect(await card.isVisible()).toBe(true);
  } finally { release(); await stage.close(); }
}, 60_000);

// What takes the place of a canvas that stands: only the finished drawing of the newest choice.
const PREVIEW = /\/sections\/preview$/;
function visitorFrame(page: Tab, funnel: string) {
  return page.frameLocator("iframe.studio-preview-canvas")
    .locator(`#lg-funnel-root[data-funnel-id="${funnel}"] .lg-frame-slot .lg-card-panel`).waitFor({ state: "attached" });
}
function gate() {
  let open!: () => void;
  const shut = new Promise<void>(resolve => { open = resolve; });
  return { shut, open };
}
for (const width of WIDTHS) {
  it(`the section stands at once when the reads are slow ${width}`, async () => {
    const stage = await openStage({ seedOffers: false, ordinaryBrowser: true });
    const reads = gate();
    try {
      const quote = await framed(stage, "Slow opening");
      const page = await editor(stage, width);
      await page.clock.install({ time: new Date("2026-12-30T12:00:00Z") });
      await page.clock.pauseAt(new Date("2026-12-30T13:00:00Z"));
      await page.route(url => url.pathname.startsWith(API) && READS.test(url.pathname + url.search), async route => {
        if (route.request().method() === "GET") await reads.shut;
        await route.fallback().catch(() => {});
      });
      const catalogue = page.waitForRequest(/\/quotes\?page_size=100&page=1$/);
      await page.goto(quote.url);
      await catalogue;
      const frame = page.locator("#lg-studio-canvas-frame");
      const canvas = page.frameLocator("#lg-studio-canvas-frame");
      const card = canvas.locator(".lg-card-panel").filter({ hasText: "Details" });
      await card.waitFor({ state: "attached" });
      await page.clock.fastForward(700);
      expect(await frame.isHidden()).toBe(true);
      await page.clock.fastForward(1);
      expect(await frame.isVisible()).toBe(true);
      expect(await card.isVisible()).toBe(true);
      expect(await canvas.locator(".lg-frame-slot .lg-card-panel").count()).toBe(0);
      expect(await page.locator('[data-preview-status][role="status"]').innerText()).toBe("Still loading the page frame…");
      expect(await page.locator("[data-preview-retry]").isHidden()).toBe(true);
      reads.open();
      await page.clock.resume();
      await canvas.locator(".lg-frame-slot .lg-card-panel").filter({ hasText: "Details" }).waitFor();
      expect(await frame.isVisible()).toBe(true);
    } finally { reads.open(); await stage.close(); }
  }, 60_000);

  it(`words typed for longer than the limit bring no false line ${width}`, async () => {
    const stage = await openStage({ seedOffers: false, ordinaryBrowser: true });
    try {
      const quote = await framed(stage, "Long edit");
      const page = await editor(stage, width);
      await page.clock.install();
      await page.addInitScript(countDrawings);
      const seen: string[] = [];
      page.on("requestfailed", r => { seen.push("FAILED " + r.method() + " " + new URL(r.url()).pathname + " " + r.failure()?.errorText); });
      page.on("response", r => { if (r.status() >= 400) seen.push(r.status() + " " + new URL(r.url()).pathname); });
      const catalogue = await hold(page, r => /\/quotes\?page_size=100&page=1$/.test(r.url()));
      await page.goto(quote.url);
      await isHeld(catalogue, "the opening catalogue");
      await page.clock.fastForward(3000);
      await expect.poll(() => page.evaluate("window.drawingsRead")).toBeGreaterThan(0);
      const frame = page.locator("#lg-studio-canvas-frame"), canvas = page.frameLocator("#lg-studio-canvas-frame");
      const box = canvas.locator('[contenteditable="true"]'), words = "Still writing";
      expect(await canvas.locator(".lg-frame-slot").count(), "SET-UP: the section has no frame yet").toBe(0);
      await type(page, words);
      expect(await box.innerText(), "SET-UP: typing before the reads finish").toBe(words);
      await catalogue.letGo();
      await visitorFrame(page, quote.funnel);
      expect(await box.innerText(), "SET-UP: the edit is still open").toBe(words);
      expect(await canvas.locator(".lg-frame-slot").count(), "SET-UP: the frame is waiting for the edit").toBe(0);
      const position = await frame.boundingBox();
      expect(position).not.toBeNull();
      console.log("DIAG0", width, JSON.stringify(await page.evaluate(`({ line: document.querySelector("[data-preview-status]").textContent, typing: window.__LG_INSPECTOR__.studio.typingOnCanvas() })`)), JSON.stringify(seen));
      for (const elapsed of [20_000, 20_000, 5000]) {
        await page.clock.fastForward(elapsed);
        console.log("DIAG", width, elapsed, JSON.stringify(await page.evaluate(`({ line: document.querySelector("[data-preview-status]").textContent, role: document.querySelector("[data-preview-status]").getAttribute("role"), typing: window.__LG_INSPECTOR__.studio.typingOnCanvas(), stands: window.__LG_INSPECTOR__.studio.canvasStands(), said: window.__said })`)));
        console.log("DIAGR", JSON.stringify(seen));
        expect(await page.locator("[data-preview-status]").getAttribute("role")).toBe("status");
        expect(await page.locator("[data-preview-retry]").isHidden()).toBe(true);
        expect(await frame.boundingBox()).toEqual(position);
        expect(await box.innerText()).toBe(words);
      }
      const drawing = await hold(page, r => r.method() === "POST" && PREVIEW.test(r.url()));
      await page.clock.fastForward(20_000 - 5000 - 1000);
      await page.keyboard.press("Enter");
      await isHeld(drawing, "the drawing after Enter");
      await page.clock.fastForward(2000);
      expect(await page.locator("[data-preview-status]").getAttribute("role")).toBe("status");
      expect(await page.locator("[data-preview-retry]").isHidden()).toBe(true);
      expect(await frame.boundingBox()).toEqual(position);
      await drawing.letGo();
      await canvas.locator(".lg-frame-slot .lg-card-panel").filter({ hasText: words }).waitFor();
      await page.locator("[data-preview-status]:empty").waitFor({ state: "attached" });
    } finally { await stage.close(); }
  }, 60_000);

  it(`another funnel whose screens are refused is never shown in the first one's frame ${width}`, async () => {
    const stage = await openStage({ seedOffers: false, ordinaryBrowser: true });
    try {
      const a = await framed(stage, "First"), b = await framed(stage, "Second", "full-background");
      const page = await editor(stage, width);
      await page.goto(a.url);
      const canvas = page.frameLocator("#lg-studio-canvas-frame"), picker = page.locator("[data-preview-in]");
      const root = canvas.locator("#lg-funnel-root");
      await canvas.locator(".lg-frame-slot .lg-card-panel").waitFor();
      expect(await ready(page)).toBe(true);
      expect(await picker.inputValue()).toBe(a.funnel);
      expect(await root.getAttribute("data-funnel-id"), "SET-UP: A's frame stands").toBe(a.funnel);
      const screens = `**/quotes/${b.id}/structure`;
      await page.route(screens, route => route.fulfill({ status: 503, json: { error: "Unavailable" } }));
      const refused = page.waitForResponse(screens), branding = page.waitForResponse(`**/quotes/${b.id}/activation`);
      await picker.selectOption(b.funnel, { force: true });
      expect(await picker.inputValue()).toBe(b.funnel);
      expect((await refused).status(), "SET-UP: B's screens were refused").toBe(503);
      expect((await branding).ok(), "SET-UP: B's branding arrived").toBe(true);
      await visitorFrame(page, b.funnel);
      const check = async () => {
        expect(await ready(page)).toBe(true);
        if (await root.count()) expect(await root.getAttribute("data-funnel-id")).toBe(b.funnel);
        else expect(await canvas.locator(".lg-preview .lg-card-panel").isVisible()).toBe(true);
        expect(await page.locator('[data-preview-status][role="alert"]').innerText()).toMatch(/could not load screens/i);
        expect(await page.locator("[data-preview-retry]").isVisible()).toBe(true);
      };
      await check();
      await type(page, "Edited after refusal");
      await page.keyboard.press("Enter");
      await canvas.locator(".lg-card-panel").filter({ hasText: "Edited after refusal" }).waitFor();
      await check();
    } finally { await stage.close(); }
  }, 60_000);

  for (const fault of ["site branding", "screens", "funnels", "version"]) it(`a refused ${fault} leaves the frame that stands ${width}`, async () => {
    const stage = await openStage({ seedOffers: false, ordinaryBrowser: true });
    try {
      const quote = await framed(stage, "Refused");
      const other = fault === "version" && (await stage.send("POST", `/variants/${quote.variant}/fork`, { arm: { start: true, share_bp: 5000 } })).public_id;
      const page = await editor(stage, width), looks: Look[] = [];
      await page.exposeFunction("looked", (look: Look) => { looks.push(look); });
      await page.addInitScript(watch);
      await page.goto(quote.url);
      const slot = page.frameLocator("#lg-studio-canvas-frame").locator(".lg-frame-slot"), retry = page.locator("[data-preview-retry]");
      await slot.locator(".lg-card-panel").waitFor();
      expect(await ready(page)).toBe(true);
      let offline = true;
      const path = other ? `**/variants/${other}/preview` : fault === "site branding" ? "**/activation" : fault === "screens" ? "**/structure" : /\/quotes\?page_size=100&page=1$/;
      await page.route(path, route => offline ? route.fulfill({ status: 503, json: { error: "Unavailable" } }) : route.fallback());
      looks.length = 0;
      if (other) await page.locator("[data-preview-version]").selectOption(other, { force: true });
      else await page.locator("[data-preview-refresh]").evaluate((el: any) => el.click()); // reads again, as a Save on the page does
      await retry.waitFor();
      expect(await page.locator('[data-preview-status][role="alert"]').innerText()).toMatch(/could not load/i);
      expect(await ready(page)).toBe(true);
      await type(page, "Edited while offline");
      await page.keyboard.press("Enter");
      await slot.getByText("Edited while offline").first().waitFor();
      expect(await ready(page)).toBe(true);
      offline = false;
      await retry.click();
      await retry.waitFor({ state: "hidden" });
      expect(await ready(page)).toBe(true);
      expect(await slot.getByText("Edited while offline").count()).toBeGreaterThan(0);
      expect(runs(looks, l => l.canvas), fault).toEqual(["framed"]);
    } finally { await stage.close(); }
  }, 60_000);

  it(`the drawing of an older choice never takes the place ${width}`, async () => {
    const stage = await openStage({ seedOffers: false, ordinaryBrowser: true });
    const drawing = gate(), reading = gate();
    try {
      const quote = await framed(stage, "Stands");
      const older = await framed(stage, "Older", "full-background"), newer = await framed(stage, "Newer", "full-background");
      const page = await editor(stage, width);
      await page.goto(quote.url);
      const slot = page.frameLocator("#lg-studio-canvas-frame").locator(".lg-frame-slot .lg-card-panel");
      await slot.waitFor();
      expect(await ready(page)).toBe(true);
      // Everything around the card: which funnel's frame stands.
      const around = () => page.evaluate(`(()=>{const d=document.querySelector("#lg-studio-canvas-frame").contentDocument.querySelector("#lg-studio-canvas-render").cloneNode(true);
        d.querySelectorAll(".lg-frame-slot").forEach(x=>x.innerHTML="");return d.innerHTML})()`);
      const stood = await around();
      const asks = (funnel: string) => (r: { url(): string; postDataJSON(): any }) => PREVIEW.test(r.url()) && r.postDataJSON()?.picture_editor && r.postDataJSON()?.frame_context?.funnel_public_id === funnel;
      await page.route(PREVIEW, async route => { if (asks(older.funnel)(route.request())) await drawing.shut; await route.fallback().catch(() => {}); });
      await page.route(`**/quotes/*/structure`, async route => { if (asked) await reading.shut; await route.fallback().catch(() => {}); });
      let asked = false;
      const first = page.waitForRequest(asks(older.funnel)), late = page.waitForResponse(r => asks(older.funnel)(r.request()));
      await page.locator("[data-preview-in]").selectOption(older.funnel, { force: true });
      await first;
      asked = true;
      const again = page.waitForRequest("**/quotes/*/structure");
      await page.locator("[data-preview-in]").selectOption(newer.funnel, { force: true });
      await again;
      drawing.open();
      await (await late).finished();
      expect(await ready(page)).toBe(true);
      expect(await around(), "the older choice").toBe(stood);
      reading.open();
      await page.waitForResponse(r => asks(newer.funnel)(r.request()));
      await page.locator("[data-preview-status]:empty").waitFor({ state: "attached" });
      expect(await ready(page)).toBe(true);
      expect(await around(), "the newest choice").not.toBe(stood);
      expect(await slot.isVisible()).toBe(true);
    } finally { drawing.open(); reading.open(); await stage.close(); }
  }, 60_000);

  it(`a funnel that is not answered: the line stands, Retry says so again, the late answer heals the page ${width}`, async () => {
    const stage = await openStage({ seedOffers: false, ordinaryBrowser: true });
    const answer = gate();
    try {
      const quote = await framed(stage, "Unanswered");
      const page = await editor(stage, width), settle = workOff(page);
      await page.clock.install();
      let asked = 0;
      await page.route(`**/funnels/${quote.funnel}`, async route => { if (++asked === 1) await answer.shut; await route.fallback().catch(() => {}); });
      const first = page.waitForRequest(`**/funnels/${quote.funnel}`);
      await page.goto(quote.url + "&funnel=" + quote.funnel);
      const late = (await first).response();
      const canvas = page.frameLocator("#lg-studio-canvas-frame");
      const status = page.locator("[data-preview-status]"), retry = page.locator("[data-preview-retry]");
      const missing = async () => {
        expect(await status.isVisible()).toBe(true);
        expect(await status.getAttribute("role")).toBe("alert");
        expect(await status.innerText()).toMatch(/page frame in time/i);
        expect(await retry.isVisible()).toBe(true);
      };
      await page.clock.fastForward(701);
      await canvas.locator(".lg-preview .lg-card-panel").filter({ hasText: "Details" }).waitFor();
      await page.clock.fastForward(20_000 - 701);
      await missing();
      const words = "Edited while the funnel is missing";
      await type(page, words);
      await page.keyboard.press("Enter");
      const edited = canvas.locator(".lg-preview .lg-card-panel").filter({ hasText: words });
      await edited.waitFor();
      await missing();

      await retry.click();
      expect(await retry.isHidden()).toBe(true);
      await page.clock.fastForward(20_000);
      await missing();
      expect(await edited.isVisible()).toBe(true);

      answer.open();
      await (await late)!.finished();
      const card = canvas.locator(".lg-frame-slot .lg-card-panel").filter({ hasText: words });
      await card.waitFor({ timeout: 15_000 });
      await page.locator("[data-preview-status]:empty").waitFor({ state: "attached" });
      // ready() can't be asked here: with the page's own clock installed it says no on an ordinary opening too (run 52681021843).
      await settle();
      expect([await card.isVisible(), await retry.isHidden(), await status.textContent()]).toEqual([true, true, ""]);
    } finally { answer.open(); await stage.close(); }
  }, 60_000);

  it(`typed words are never drawn over ${width}`, async () => {
    const stage = await openStage({ seedOffers: false, ordinaryBrowser: true });
    const drawing = gate();
    try {
      const quote = await framed(stage, "Typing");
      const page = await editor(stage, width);
      await page.addInitScript(countDrawings);
      await page.goto(quote.url);
      const canvas = page.frameLocator("#lg-studio-canvas-frame");
      await canvas.locator(".lg-frame-slot .lg-card-panel").waitFor();
      expect(await ready(page)).toBe(true);
      const before = Number(await page.evaluate("window.drawingsRead"));
      // The canvas and the visitor's drawing behind it both ask; both are held.
      let asked = 0, answered = 0;
      await page.route(PREVIEW, async route => {
        const mine = (route.request().postData() ?? "").includes("First words");
        if (mine) { asked++; await drawing.shut; }
        await route.fallback().catch(() => {});
        if (mine) answered++;
      });
      await type(page, "First words");
      await page.keyboard.press("Enter");
      await expect.poll(() => asked).toBeGreaterThan(1);
      await type(page, "Second words");
      drawing.open();
      await expect.poll(() => answered === asked).toBe(true);
      await expect.poll(() => page.evaluate("window.drawingsRead")).toBeGreaterThanOrEqual(before + asked);
      const box = canvas.locator('[contenteditable="true"]');
      expect(await box.count(), "the box being typed in").toBe(1);
      expect(await box.innerText()).toBe("Second words");
      await page.keyboard.press("Enter");
      await canvas.locator(".lg-frame-slot").getByText("Second words").first().waitFor();
      expect(await ready(page)).toBe(true);
      expect(await canvas.locator(".lg-frame-slot").getByText("Second words").count()).toBeGreaterThan(0);
      expect(await box.count()).toBe(0);
    } finally { drawing.open(); await stage.close(); }
  }, 60_000);
}
