// T-TWO: two windows on one funnel. The second Save never wipes the first person's change without a word.
import { afterAll, beforeAll, expect, it, onTestFailed } from "vitest";
import type { Page } from "playwright";
import "../src/admin/leadgen/inspector/binder"; // before the helpers, or the theme editor misses its groups
import { closePages } from "./helpers/dyn-look-p05-draw"; // registers every theme group the fixture uses
import { fixture, startEditor, type Editor } from "./helpers/dyn-look-p05-editor";

const ORIGIN = "https://studio.test/admin/leadgen";
const SHOTS = process.env.X1_SHOTS;
const CHANGED = "Changes were made in another tab or by someone else.";
let editor: Editor;
beforeAll(async () => { editor = await startEditor(); editor.page.on("dialog", dialog => void dialog.accept()); }, 200_000);
afterAll(async () => { await editor?.stop(); await closePages(); });

// As the editor reads it back: a setting may be stored as a look instead of in the layout.
const stored = async () => JSON.parse((await editor.call("GET", `/funnels/${editor.ids.funnel}/frame`)).text).frame_config;
const box = (page: Page, key: string, value: string) => page.locator(`[data-panel="templates"] input[data-frame-key="progress.${key}"][value="${value}"]`);
async function templates(page: Page, width: number) {
  await page.setViewportSize({ width, height: 1000 });
  await page.goto(`${ORIGIN}/quotes/${editor.ids.quote}/edit#tab=templates`);
  await page.reload();
  await box(page, "align", "left").waitFor({ state: "attached" });
}
// The radio itself is hidden behind its label; the label is what a person presses.
const pick = (page: Page, key: string, value: string) => box(page, key, value).evaluate(el => (el as unknown as { click(): void }).click());
async function save(page: Page): Promise<string> {
  await page.locator("#lg-variant-save").click();
  const ok = page.locator("#lg-quote-ok:visible"), error = page.locator("#lg-quote-error:visible");
  await ok.or(error).first().waitFor();
  return ok.or(error).first().innerText();
}

it.each([1280, 390])("Templates at %i: the second window is told, keeps its draft, and its next Save keeps both changes", async width => {
  const a = editor.page, b = await a.context().newPage();
  const [thick, align] = width === 1280 ? ["l", "right"] : ["s", "right"]; // 1280 leaves "left" behind
  await templates(a, width);
  await templates(b, width);
  await pick(a, "thickness", thick!);
  expect(await save(a)).toContain("Saved");
  await pick(b, "align", align!);
  expect(await save(b)).toContain(CHANGED);
  if (SHOTS) await b.screenshot({ path: `${SHOTS}/t-two-${width}.png` });
  expect((await stored()).progress.thickness).toBe(thick);
  expect(await box(b, "align", align!).isChecked()).toBe(true);
  expect(await save(b)).toContain("Saved");
  expect((await stored()).progress).toMatchObject({ thickness: thick, align });
  // One person saving twice in a row is never locked out.
  const last = align === "left" ? "right" : "left";
  await pick(b, "align", last);
  expect(await save(b)).toContain("Saved");
  await templates(a, width);
  expect(await box(a, "thickness", thick!).isChecked()).toBe(true);
  expect(await box(a, "align", last).isChecked()).toBe(true);
  await b.close();
}, 90_000);

// What a server between the editor and ours may do to every version tag.
const WEAK_TAGS = `(function () { var real = window.fetch; window.fetch = function () { return real.apply(this, arguments).then(function (reply) {
  var tag = reply.headers.get('ETag'); if (!tag || tag.indexOf('W/') === 0) return reply;
  var headers = new Headers(reply.headers); headers.set('ETag', 'W/' + tag);
  return reply.text().then(function (text) { return new Response(text, { status: reply.status, headers: headers }); }); }); }; }())`;
// The section half of the same move: its version moves on for the content alone, and a refusal undoes the layout.
async function studio() {
  const { page } = editor;
  const made = await editor.call("POST", "/sections", { activity: fixture().quote.activity, vertical: (fixture().quote.verticals as string[])[0],
    section_name: "Old progress", headline_text: "A headline", content_json: { components: [
      { type: "ProgressBar", question_id: "q_bar", props: { mode: "step" } }, { type: "TextBlock", question_id: "q_text", props: { text: "Stay" } }] } });
  expect(made.status, made.text).toBeLessThan(300);
  const id = JSON.parse(made.text).public_id as string;
  editor.db.prepare("INSERT INTO leadgen_funnel_variant_sections (variant_id, section_id, position) SELECT v.id, s.id, (SELECT COALESCE(MAX(position), 0) + 1 FROM leadgen_funnel_variant_sections) FROM leadgen_funnel_variants v JOIN leadgen_funnels f ON f.id = v.funnel_id, leadgen_sections s WHERE f.public_id = ? AND s.public_id = ? LIMIT 1").run(editor.ids.funnel, id);
  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.goto("about:blank").catch(() => {}); // the Studio reloads itself after a good save
  await page.goto(`${ORIGIN}/sections/${id}/edit`);
  const find = async () => { for (const f of page.frames()) if (await f.locator("[data-frame-move]").count()) return f.locator("[data-frame-move]").first(); return null; };
  await expect.poll(async () => !!(await find())).toBe(true);
  await page.getByText("1 funnel").first().waitFor({ state: "attached" });
  return { page, id, section: async () => JSON.parse((await editor.call("GET", `/sections/${id}`)).text),
    patch: async (body: object) => { const res = await editor.call("PATCH", `/sections/${id}`, body); expect(res.status, res.text).toBe(200); },
    move: async () => (await find())!.evaluate(el => (el as unknown as { click(): void }).click()),
    note: () => page.locator("[data-studio-drop-refusal]").innerText(),
    async headline(value: string) {
      await page.locator("#lg-section-headline").fill(value);
      const [reply] = await Promise.all([page.waitForResponse(r => r.request().method() === "PATCH" && r.url().includes(id)), page.locator("#lg-section-save").click()]);
      return reply.status();
    } };
}
const frameRecord = () => editor.db.prepare("SELECT frame_config_json, theme_json FROM leadgen_funnels WHERE public_id = ?").get(editor.ids.funnel);
const setStyle = async (style: string) => {
  const now = await stored();
  const res = await editor.call("PUT", `/funnels/${editor.ids.funnel}/frame`, { frame_config_json: { ...now, progress: { ...now.progress, style } } });
  expect(res.status, res.text).toBe(200);
};

it("a headline saved in another window before the move is never replaced without a word", async () => {
  await setStyle("bar");
  const w = await studio();
  await w.patch({ headline_text: "Their headline" });
  await w.move();
  await expect.poll(async () => (await w.section()).content_json.components.length).toBe(1);
  expect(await w.headline("My headline")).toBe(412);
  expect((await w.section()).headline_text).toBe("Their headline");
  expect(await w.page.locator("#lg-section-headline").inputValue()).toBe("My headline");
  if (SHOTS) await w.page.screenshot({ path: `${SHOTS}/t-two-headline.png` });
}, 90_000);

it("alone: the move and then a headline save both count", async () => {
  await setStyle("bar");
  const w = await studio();
  await w.move();
  await expect.poll(async () => (await w.section()).content_json.components.length).toBe(1);
  expect(await w.headline("My headline")).toBe(200);
  expect(await w.section()).toMatchObject({ headline_text: "My headline" });
}, 90_000);

it("the section's content changed in another window: nothing is moved and nothing is written", async () => {
  await setStyle("bar");
  const w = await studio();
  const theirs = (await w.section()).content_json;
  theirs.components[1].props.text = "Theirs";
  await w.patch({ content_json: theirs });
  const before = frameRecord();
  await w.move();
  await expect.poll(w.note).toContain("Nothing was moved.");
  if (SHOTS) await w.page.screenshot({ path: `${SHOTS}/t-two-nothing-moved.png` });
  expect(frameRecord()).toEqual(before);
  expect((await w.section()).content_json).toEqual(theirs);
}, 90_000);

it("the section refused after the layout was written: both are as before, and the next Save works", async () => {
  await setStyle("bar");
  const w = await studio();
  const before = frameRecord(), path = `**/sections/${w.id}`;
  let between: unknown;
  await w.page.route(path, async route => {
    if (route.request().method() !== "PATCH") return route.fallback();
    between = frameRecord();
    await route.fulfill({ status: 422, json: { error: "This section cannot be saved." } });
  });
  await w.move();
  await expect.poll(w.note).toContain("The element stays in this Section.");
  if (SHOTS) await w.page.screenshot({ path: `${SHOTS}/t-two-put-back.png` });
  expect(between).not.toEqual(before); // the layout had really been written
  expect(frameRecord()).toEqual(before);
  await w.page.unroute(path);
  expect(await w.headline("After the refusal")).toBe(200);
  expect((await w.section()).content_json.components.map((c: { type: string }) => c.type)).toEqual(["ProgressBar", "TextBlock"]);
}, 90_000);

it.each(["after", "before"])("the move's last answer gets lost %s the server saved: no refusal by one's own save", async when => {
  await setStyle("bar");
  const w = await studio();
  const before = frameRecord(), path = `**/sections/${w.id}`;
  let lost = 0;
  await w.page.route(path, async route => {
    if (route.request().method() !== "PATCH" || lost++) return route.fallback();
    if (when === "after") await w.patch(JSON.parse(route.request().postData()!));
    await route.abort();
  });
  await w.move();
  if (when === "after") {
    await expect.poll(() => w.page.locator("[data-studio-pending-note]").innerText()).toContain("was saved without the element");
    expect(frameRecord()).not.toEqual(before);
  } else {
    await expect.poll(w.note).toContain("The element stays in this Section.");
    expect(frameRecord()).toEqual(before);
  }
  await w.page.unroute(path);
  expect(await w.headline("My headline")).toBe(200);
  const now = await w.section();
  expect(now.headline_text).toBe("My headline");
  expect(now.content_json.components.length).toBe(when === "after" ? 1 : 2);
}, 90_000);

it("a version tag marked weak on the way is the same version: the move and the next save count", async () => {
  await setStyle("bar");
  const w = await studio();
  await w.page.evaluate(WEAK_TAGS);
  await w.move();
  await expect.poll(async () => (await w.section()).content_json.components.length).toBe(1);
  expect(await w.headline("My headline")).toBe(200);
}, 90_000);

it.each([1, 2, 3, 4, 5])("a section part moved to the funnel layout never wipes a layout change saved at the same moment (%i)", async nth => {
  await setStyle("bar");
  const w = await studio(), margin = 22 + nth, before = (await stored()).progress.style;
  let race = true;
  // When the note is missing, the case still says what is stored, and what the page did after the press.
  const from = Date.now(), log: string[] = [], say = (text: string) => { log.push(`${Date.now() - from} ms ${text}`); };
  const heard = (r: { url(): string; method(): string }) => say(`request ${r.method()} ${new URL(r.url()).pathname.split("/leadgen/")[1]}`);
  const answered = (r: { url(): string; status(): number; request(): { method(): string } }) => { if (/\/frame$|\/sections\/lgs_[^/]+$/.test(new URL(r.url()).pathname)) say(`answer ${r.status()} to ${r.request().method()} ${new URL(r.url()).pathname.split("/leadgen/")[1]}`); };
  const spoken = (m: { text(): string }) => { if (m.text().startsWith("RACE ")) say(m.text().slice(5)); };
  const asked = (d: { message(): string }) => say("question: " + d.message().slice(0, 80));
  w.page.on("request", heard); w.page.on("response", answered); w.page.on("console", spoken); w.page.on("dialog", asked);
  onTestFailed(() => console.log(`What the page did (${nth}):\n` + log.join("\n")));
  await w.page.evaluate(() => {
    const win = globalThis as any, doc = win.document, note = doc.querySelector("[data-studio-drop-refusal]"), frame = doc.querySelector("#lg-studio-canvas-frame");
    new win.MutationObserver(() => console.log("RACE note: " + JSON.stringify(note.textContent) + (note.hidden ? " (hidden)" : ""))).observe(note, { childList: true, attributes: true, attributeFilter: ["hidden"] });
    const hear = () => frame.contentDocument?.addEventListener("click", (e: any) => console.log("RACE click in the canvas on the move button: " + !!e.target.closest?.("[data-frame-move]")), true);
    frame.addEventListener("load", () => { console.log("RACE the canvas was drawn again"); hear(); });
    hear();
  });
  const layout = `**/funnels/${editor.ids.funnel}/frame`;
  await w.page.route(layout, async route => {
    if (race && route.request().method() === "PUT") {
      race = false;
      const now = await stored();
      const other = await editor.call("PUT", `/funnels/${editor.ids.funnel}/frame`, { frame_config_json: { ...now, mobile: { ...now.mobile, side_margin_px: margin } } });
      expect(other.status, other.text).toBe(200);
      say("the other window has saved");
    }
    await route.fallback();
  });
  say("press");
  await w.move();
  const told = await expect.poll(w.note, { timeout: 5000 }).toContain(CHANGED).then(() => true, () => false);
  if (SHOTS) await w.page.screenshot({ path: `${SHOTS}/t-two-move.png` });
  const now = await stored();
  expect({ otherWindowSaved: !race, margin: now.mobile.side_margin_px, style: now.progress.style, parts: (await w.section()).content_json.components.length, told })
    .toEqual({ otherWindowSaved: true, margin, style: before, parts: 2, told: true });
  // Pressed again, it reads the newer layout and keeps both.
  await w.move();
  await expect.poll(async () => (await stored()).progress.style).toBe("numbered");
  expect((await stored()).mobile.side_margin_px).toBe(margin);
  await expect.poll(async () => (await w.section()).content_json.components.length).toBe(1);
  await w.page.unroute(layout);
  w.page.off("request", heard); w.page.off("response", answered); w.page.off("console", spoken); w.page.off("dialog", asked);
}, 90_000);
