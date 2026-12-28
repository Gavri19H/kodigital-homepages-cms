import { layoutElement } from "./helpers/funnel-layout-element";
// A picture uploaded INSIDE the Media library window is the picture of the setting the window was opened from: Save stores it, it is
// there after a reload, and it stands in the library. A refused upload says why, and nothing looks saved.
// Pressed in a real browser at 390 and 1280. Red on the base: the window kept the file for the library only, Save wrote nothing.
import { waitForSectionSaved } from "./helpers/dyn-look-section-save";
import type { Locator, Route } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { FUNNEL, SEC } from "./helpers/dyn-look-s6-apply";
import { png, startMedia, type Media, type Obj } from "./helpers/media-browser";
import { call, hasSqlite } from "./helpers/x06-a2-sqlite";

const OLD = "old/before.png", QUOTE = "lgq_" + "61".padStart(26, "0"), WIDE = 180_000;
const answers = [{ label: "One", value: "one" }, { label: "Two", value: "two" }]
  .map(answer => ({ ...answer, analytics_id: "a_" + answer.value, imageMediaId: OLD, image_alt: answer.label }));
const PARTS: Obj[] = [
  { type: "ImageBlock", question_id: "q_pic", props: { source: "media", logoMediaId: OLD, alt: "A picture" } },
  { type: "ImageCardAnswerGrid", question_id: "q_cards", question_key: "pick", internal_field: "pick", answer_type: "enum", props: { label: "Pick one" }, choices: answers },
  { type: "ContinueButton", question_id: "q_next", props: { label: "Next" } },
];
const press = (at: Locator) => at.first().evaluate((el: any) => el.click()); // for the way there; the window's own controls are clicked

const poll = <T>(read: () => T | Promise<T>, options: { message?: string } = {}) => expect.poll(read, { timeout: 15_000, ...options });

describe.skipIf(!hasSqlite)("an upload inside the Media library window", () => {
  let media: Media, n = 0;
  beforeAll(async () => { media = await startMedia(); }, WIDE);
  afterAll(async () => { await media?.stop(); });

  const picker = () => media.page.locator("#lg-media-picker");
  const section = () => JSON.parse((media.db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id = ?").get(SEC.a) as Obj).content_json).components as Obj[];
  const frame = () => JSON.parse((media.db.prepare("SELECT frame_config_json FROM leadgen_funnels WHERE public_id = ?").get(FUNNEL) as Obj).frame_config_json ?? "{}") as Obj;
  const flow = async () => ((await call(media.db, "GET", "/api/admin/leadgen/dyn/l12/flow?quote_id=61")).json as Obj);
  const reset = async () => {
    const res = await call(media.db, "PATCH", "/api/admin/leadgen/sections/" + SEC.a, { content_json: { components: PARTS } });
    expect(res.status, JSON.stringify(res.json).slice(0, 500)).toBe(200);
  };
  const studio = async (width: number) => {
    await media.page.setViewportSize({ width, height: 900 });
    await media.page.goto("about:blank");
    await media.page.goto(`${media.origin}/admin/leadgen/sections/${SEC.a}/edit?quote_id=61`);
    await media.page.waitForFunction(() => (globalThis as any).__LG_INSPECTOR__?.studio);
  };
  const pick = async (question: string, entry: string) => {
    const panel = media.page.locator(`[data-insp-entry="${entry}"]:visible`);
    await poll(async () => { await press(media.page.locator(`[data-outline-qid="${question}"] [data-outline-row]`)); return panel.count(); }).toBeGreaterThan(0);
  };
  /** Save in the top bar, with the question it asks when a live funnel uses the section. */
  const save = async () => {
    const page = media.page, all = page.locator("[data-insp-save-all]"), loaded = waitForSectionSaved(page);
    loaded.catch(() => {});
    const sent = page.waitForResponse(r => ["PATCH", "PUT"].includes(r.request().method()));
    sent.catch(() => {});
    await page.locator("#lg-section-save").click();
    if (await Promise.race([sent.then(() => false), all.waitFor().then(() => true, () => false)])) await all.click();
    const res = await sent;
    expect(res.status()).toBe(200);
    await loaded;
  };

  interface Setting { name: string; open(width: number): Promise<void>; library(): Promise<void>; stored(): Promise<unknown> | unknown; before: unknown }
  const SETTINGS: Setting[] = [
    { name: "the picture of a Picture part", before: OLD, stored: () => section()[0]!.props.logoMediaId,
      open: async width => { await studio(width); await pick("q_pic", "part-picture"); },
      library: () => press(media.page.locator('[data-insp-control="part-picture/content/picture"]').getByRole("button", { name: "Library", exact: true })) },
    { name: "the picture of one answer", before: OLD, stored: () => section()[1]!.choices[0].imageMediaId,
      open: async width => {
        await studio(width);
        await pick("q_cards", "part-picture-answers");
        const row = media.page.locator('[data-insp-entry="part-picture-answers"] [data-inspector-choices] [data-choice-row]');
        const library = media.page.locator('[data-insp-control="part-picture-answers/content/pictures"] [data-picture-library]').first();
        await poll(async () => { await press(row); return library.isEnabled(); }).toBe(true);
      },
      library: () => press(media.page.locator('[data-insp-control="part-picture-answers/content/pictures"] [data-picture-library]')) },
    { name: "the background picture of a screen", before: undefined,
      stored: async () => ((await flow()).settings.screens ?? []).find((s: Obj) => s.section === SEC.a)?.background_media,
      open: async width => {
        await studio(width);
        const row = media.page.locator('[data-insp-entry="screen-settings"] [data-insp-control="screen-settings/look/background"]').first();
        await poll(async () => { await press(media.page.locator('[data-insp-screen="screen-settings"]')); return media.page.locator('[data-insp-entry="screen-settings"]:visible').count(); }).toBeGreaterThan(0);
        await poll(async () => await row.locator('[data-picture-row-action="Library"]').count() || row.evaluate((el: any) => el.innerText + " | " + el.innerHTML.replace(/<script[^]*?<\/script>/g, "").slice(0, 900))).toBe(1);
        await press(row.locator('[data-insp-option="An image"]'));
      },
      library: () => press(media.page.locator('[data-insp-control="screen-settings/look/background"] [data-picture-row-action="Library"]')) },
  ];
  /** Upload in the window itself, with the file box a person gets. */
  const upload = async (name: string, bytes: Buffer) => {
    const button = picker().locator("[data-ai-upload]:visible").first();
    await button.waitFor();
    const asked = media.page.waitForEvent("filechooser");
    await button.click();
    await (await asked).setFiles({ name, mimeType: "image/png", buffer: bytes });
  };
  /** Close, pressed in a window that stays open: a refused file, a file of another kind, or a library only looked at. */
  const close = async () => { await picker().locator("#lg-media-picker-close").click(); await picker().waitFor({ state: "hidden" }); };
  /** One uploaded file of the setting's own kind: the window puts it into the setting and closes BY ITSELF (ai-pictures.ts addFiles).
   *  Waited for as such: asked "is it still open?" and pressed after that, the press can meet a window that closes in between. */
  const closesByItself = () => picker().waitFor({ state: "hidden" });

  describe.each([390, 1280])("at %i", width => {
    it.each(SETTINGS)("$name: uploaded, saved, there after a reload and in the library", async setting => {
      await reset();
      for (let i = 0; i < 2; i++) {
        const name = `new-${++n}.png`;
        await setting.open(width);
        await setting.library();
        await picker().waitFor();
        await upload(name, png(600 + n, 400, 40 + n));
        await poll(() => media.rows(name).length).toBe(1);
        const key = media.rows(name)[0]!.storage_key;
        await closesByItself();
        await save();
        await poll(() => setting.stored(), { message: "the record after Save" }).toBe(key);
        await setting.open(width);
        await setting.library();
        await picker().locator(`[data-media-pick="${key}"]`).waitFor();
        await close();
        expect(await media.visitor(), "the visitor's page").toContain(key);
      }
    }, WIDE);

    it("a Picture part, ten times: Library, Upload, choose the new picture, Save, reload", async () => {
      await reset();
      const setting = SETTINGS[0]!, seen: string[] = [];
      for (let i = 0; i < 10; i++) {
        const name = `chosen-${++n}.png`;
        await setting.open(width);
        await setting.library();
        await upload(name, png(500 + n, 300, 20 + n));
        await poll(() => media.rows(name).length).toBe(1);
        const key = media.rows(name)[0]!.storage_key;
        await closesByItself();
        await poll(() => media.page.locator('[data-insp-entry="part-picture"] [data-insp-media-key]').first().inputValue(), { message: "the picture stands in the setting" }).toBe(key);
        await setting.library();
        await picker().locator(`[data-media-pick="${key}"]`).click();
        await picker().waitFor({ state: "hidden" });
        await save();
        await setting.open(width);
        const shown = await media.page.locator('[data-insp-entry="part-picture"] [data-insp-media-key]').first().inputValue();
        seen.push(setting.stored() === key && shown === key ? "stored" : `lost: ${setting.stored()} / ${shown}`);
      }
      expect(seen).toEqual(Array(10).fill("stored"));
    }, 2 * WIDE);

    /** Lets a file fall on the window's drop place. */
    const drop = async (name: string, type: string, bytes: Buffer) => {
      const data = await media.page.evaluateHandle(([file, kind, text]) => {
        const w = globalThis as any, data = new w.DataTransfer();
        data.items.add(new w.File([w.Uint8Array.from(w.atob(text), (c: string) => c.charCodeAt(0))], file, { type: kind }));
        return data;
      }, [name, type, bytes.toString("base64")] as const);
      const at = picker().locator("[data-library-drop]");
      await at.waitFor();
      await at.dispatchEvent("drop", { dataTransfer: data });
    };
    it("one picture dropped into the window is the setting's picture after Save", async () => {
      await reset();
      const setting = SETTINGS[0]!, name = `dropped-${width}.png`;
      await setting.open(width);
      await setting.library();
      await drop(name, "image/png", png(320, 200));
      await poll(() => media.rows(name).length).toBe(1);
      await picker().waitFor({ state: "hidden" });
      await save();
      await poll(() => setting.stored()).toBe(media.rows(name)[0]!.storage_key);
    }, WIDE);

    it.each([["a video", "mp4", "video/mp4", "made-up film"], ["a font", "woff2", "font/woff2", "wOF2 made-up font"]])("holds %s that is dropped where a picture is meant: it stays in the library and a sentence says so", async (_name, ending, type, words) => {
      await reset();
      const setting = SETTINGS[0]!, name = `other-${width}.${ending}`;
      await setting.open(width);
      await setting.library();
      await drop(name, type, Buffer.from(words));
      await poll(() => media.rows(name).length).toBe(1);
      await poll(() => picker().innerText()).toMatch(/other-\d+\.\w+ — Uploaded.*It stays in the library: this setting needs a picture\./);
      await poll(() => picker().locator("[data-ai-upload]").first().isEnabled()).toBe(true);
      expect(await picker().isVisible()).toBe(true);
      await close();
      expect(await media.page.locator('[data-insp-entry="part-picture"] [data-insp-media-key]').first().inputValue()).toBe(OLD);
      expect([setting.stored(), await media.page.locator("#lg-section-save").isDisabled()]).toEqual([OLD, true]);
    }, WIDE);

    it("holds Upload and drop closed until the first picture is in its setting, however slow the list is", async () => {
      await reset();
      const setting = SETTINGS[0]!, name = `slow-${width}.png`, second = `second-try-${width}.png`;
      await setting.open(width);
      await setting.library();
      expect.soft(await picker().innerText()).toContain("One file you add here goes straight into the setting you came from.");
      await poll(async () => await picker().locator("[data-media-pick]").count() > 0 || (await picker().innerText()).includes("No pictures in the library."), { message: "the list of the opened window is there" }).toBe(true);
      const waiting: Route[] = [], list = (url: URL) => url.pathname === "/api/admin/media";
      await media.page.route(list, route => { waiting.push(route); });
      await upload(name, png(90, 60));
      await poll(() => waiting.length).toBe(1);
      expect([await picker().locator("[data-ai-upload]").first().isDisabled(), await picker().locator("[data-library-drop]").isDisabled()]).toEqual([true, true]);
      await media.page.evaluate(() => { const at = (globalThis as any).document.querySelector("[data-library-drop]"); at.disabled = false; });
      await drop(second, "image/png", png(70, 50));
      expect(await picker().innerText()).toContain("Wait for the upload to finish, then add the next file.");
      await waiting[0]!.continue();
      await picker().waitFor({ state: "hidden" });
      await media.page.unroute(list);
      expect(media.rows(second)).toEqual([]);
      await save();
      await poll(() => setting.stored()).toBe(media.rows(name)[0]!.storage_key);
    }, WIDE);

    it("holds two videos added together out of the video field, and says what to do", async () => {
      await reset();
      const page = media.page, names = [`film-a-${width}.mp4`, `film-b-${width}.mp4`];
      await studio(width);
      await pick("q_pic", "part-picture");
      await press(page.locator('[data-insp-entry="part-picture"] [data-insp-control="part-picture/content/show"]').getByRole("button", { name: "Video", exact: true, includeHidden: true }));
      await press(page.locator('[data-insp-entry="part-picture"]').getByRole("button", { name: "Choose video", exact: true, includeHidden: true }));
      await picker().waitFor();
      await press(picker().getByRole("tab", { name: "Upload and library" }));
      const asked = page.waitForEvent("filechooser");
      await picker().locator("[data-ai-upload]:visible").first().click();
      await (await asked).setFiles(names.map(name => ({ name, mimeType: "video/mp4", buffer: Buffer.from("made-up film") })));
      await poll(() => names.map(name => media.rows(name).length)).toEqual([1, 1]);
      await poll(async () => (await picker().locator("[data-library-uploads]").innerText()).match(/Add one video at a time\./g)?.length).toBe(2);
      expect(await picker().locator("[data-library-uploads]").innerText()).not.toContain("below");
      expect(await picker().isVisible()).toBe(true);
    }, WIDE);

    it("holds a video in the video field: the file box asks for a video, and it is stored", async () => {
      await reset();
      const page = media.page, name = `film-${width}.mp4`;
      await studio(width);
      await pick("q_pic", "part-picture");
      await press(page.locator('[data-insp-entry="part-picture"] [data-insp-control="part-picture/content/show"]').getByRole("button", { name: "Video", exact: true, includeHidden: true }));
      await press(page.locator('[data-insp-entry="part-picture"]').getByRole("button", { name: "Choose video", exact: true, includeHidden: true }));
      await picker().waitFor();
      await press(picker().getByRole("tab", { name: "Upload and library" }));
      expect(await picker().locator("#lg-media-upload-file").getAttribute("accept")).toBe("video/*");
      const asked = page.waitForEvent("filechooser");
      await picker().locator("[data-ai-upload]:visible").first().click();
      await (await asked).setFiles({ name, mimeType: "video/mp4", buffer: Buffer.from("made-up film") });
      await picker().waitFor({ state: "hidden" });
      await save();
      await poll(() => section()[0]!.props.dyn?.media).toMatchObject({ kind: "video", video: media.rows(name)[0]!.storage_key });
    }, WIDE);

    // R7-276 "Choose video shows videos that play": the window listed the pictures there and never a video.
    it("lists videos only for the video field, as video tiles, and pictures only for a picture", async () => {
      await reset();
      const page = media.page, name = `listed-${width}.mp4`, field = page.locator('[data-insp-entry="part-picture"]');
      const videoField = async () => {
        await studio(width);
        await pick("q_pic", "part-picture");
        await press(field.locator('[data-insp-control="part-picture/content/show"]').getByRole("button", { name: "Video", exact: true, includeHidden: true }));
        await press(field.getByRole("button", { name: "Choose video", exact: true, includeHidden: true }));
        await picker().waitFor();
        await press(picker().getByRole("tab", { name: "Upload and library" }));
      };
      await videoField();
      const asked = page.waitForEvent("filechooser");
      await picker().locator("[data-ai-upload]:visible").first().click();
      await (await asked).setFiles({ name, mimeType: "video/mp4", buffer: Buffer.from("made-up film") });
      await picker().waitFor({ state: "hidden" });
      const key = media.rows(name)[0]!.storage_key;
      await videoField();
      const tile = picker().locator(`[data-media-pick="${key}"]`);
      await tile.waitFor();
      expect(await tile.locator("video").evaluate((el: any) => [new URL(el.src).pathname, el.muted])).toEqual(["/media/" + key, true]);
      expect(await picker().locator("[data-media-pick] img").count()).toBe(0);
      await picker().locator("#lg-picture-search").fill("no such film");
      await poll(() => picker().locator("#lg-media-picker-status").innerText()).toBe("No matching videos.");
      await picker().locator("#lg-picture-search").fill("");
      await tile.click();
      await save();
      await poll(() => section()[0]!.props.dyn?.media).toMatchObject({ kind: "video", video: key });
      await reset();
      await SETTINGS[0]!.open(width);
      await SETTINGS[0]!.library();
      await picker().locator("[data-media-pick] img").first().waitFor();
      expect(await tile.count()).toBe(0);
      await close();
    }, WIDE);

    it("a refused file says why, and the setting and the record keep the picture", async () => {
      await reset();
      const setting = SETTINGS[0]!, name = `heavy-${width}.png`;
      await setting.open(width);
      await setting.library();
      await upload(name, png(600, 400, 9, 10 * 1024 * 1024 + 1));
      await poll(() => picker().innerText()).toMatch(/heavy-\d+\.png — .*too large.*10 ?MB/i);
      expect(await picker().innerText()).not.toContain("Uploaded");
      await close();
      expect(await media.page.locator('[data-insp-entry="part-picture"] [data-insp-media-key]').first().inputValue()).toBe(OLD);
      expect([setting.stored(), media.rows(name)]).toEqual([OLD, []]);
    }, WIDE);

    it("only the picture changes: everything else stored on the part stays; Undo brings the old one back, and it can be uploaded again", async () => {
      const full: Obj = { ...PARTS[0]!, props: { source: "media", logoMediaId: OLD, alt: "A picture", caption: "Words below", dyn: { picture: { crop: { focus: { x: 0.2, y: 0.7 } }, shadow: "soft" } } },
        design_overrides: { size: { width: { custom_px: 240 } } } };
      const res = await call(media.db, "PATCH", "/api/admin/leadgen/sections/" + SEC.a, { content_json: { components: [full, ...PARTS.slice(1)] } });
      expect(res.status, JSON.stringify(res.json).slice(0, 500)).toBe(200);
      const setting = SETTINGS[0]!, before = section(), value = () => media.page.locator('[data-insp-entry="part-picture"] [data-insp-media-key]').first().inputValue();
      const names = [`once-${width}.png`, `again-${width}.png`];
      const put = async (name: string) => {
        await setting.library();
        await upload(name, png(700, 500, 77));
        await poll(() => media.rows(name).length).toBe(1);
        await picker().waitFor({ state: "hidden" });
        const key = media.rows(name)[0]!.storage_key;
        await poll(value).toBe(key);
        return key;
      };
      await setting.open(width);
      await put(names[0]!);
      await press(media.page.locator('[data-studio-act="undo"]'));
      await poll(value, { message: "after Undo" }).toBe(OLD);
      const key = await put(names[1]!);
      await save();
      const wanted = structuredClone(before);
      wanted[0]!.props.logoMediaId = key;
      expect(section()).toEqual(wanted);
    }, WIDE);

    it.each([
      ["the server fails", (route: Route) => route.fulfill({ status: 500, contentType: "text/html", body: "<h1>Error</h1>" })],
      ["no answer comes", (route: Route) => route.abort()],
    ] as const)("%s: a sentence says that the upload failed, the button is back, the next upload works", async (_name, answer) => {
      await reset();
      const setting = SETTINGS[0]!, name = `failed-${++n}.png`, address = "**/api/admin/media/upload";
      await setting.open(width);
      await setting.library();
      await media.page.route(address, answer);
      await upload(name, png(40, 40));
      await poll(() => picker().locator("[data-library-uploads]").innerText()).toMatch(/failed-\d+\.png — Upload failed/);
      await media.page.unroute(address);
      expect([setting.stored(), media.rows(name)]).toEqual([OLD, []]);
      await poll(() => picker().locator("[data-ai-upload]").first().isEnabled()).toBe(true);
      await upload(name, png(40, 40));
      await picker().waitFor({ state: "hidden" });
      await save();
      await poll(() => setting.stored()).toBe(media.rows(name)[0]!.storage_key);
    }, WIDE);

    it("several files at once stay in the library, and the window asks to choose one", async () => {
      await reset();
      const setting = SETTINGS[0]!, names = [`first-${width}.png`, `second-${width}.png`];
      await setting.open(width);
      await setting.library();
      const asked = media.page.waitForEvent("filechooser");
      await picker().locator("[data-ai-upload]:visible").first().click();
      await (await asked).setFiles(names.map(name => ({ name, mimeType: "image/png", buffer: png(30, 30) })));
      await poll(() => names.map(name => media.rows(name).length)).toEqual([1, 1]);
      await poll(() => picker().innerText()).toContain("Choose one of them below.");
      const key = media.rows(names[1]!)[0]!.storage_key;
      await picker().locator(`[data-media-pick="${key}"]`).click();
      await save();
      await poll(() => setting.stored()).toBe(key);
    }, WIDE);

    it.each([
      ["theme-header", "header.logo_media_id", (f: Obj) => f.header?.logo_media_id],
      ["theme-frame", "background.image_media_id", (f: Obj) => f.background?.image_media_id],
    ] as const)("the funnel's %s in the quote editor: uploaded, saved, there after a reload", async (screen, path, stored) => {
      const page = media.page, name = `frame-${++n}.png`;
      const open = async () => {
        await page.setViewportSize({ width, height: 900 });
        await page.goto("about:blank");
        await page.goto(`${media.origin}/admin/leadgen/quotes/${QUOTE}/edit?funnel=${FUNNEL}`);
        await page.waitForLoadState("networkidle");
        const panel = await layoutElement(page, screen === "theme-header" ? "logo" : "background");
        if (screen === "theme-header") {
          await panel.locator('[data-frame-key="header.enabled"]').check();
          await panel.locator('select[data-frame-key="header.logo_source"]').selectOption("manual");
        }
      };
      await open();
      const field = page.locator(`[data-tplbox-panel]:visible [data-media-field]`).filter({ has: page.locator(`[data-frame-key="${path}"]`) }).first();
      const choose = field.locator("[data-media-choose]");
      await choose.waitFor({ state: "attached" });
      await poll(async () => { await press(choose); return picker().isVisible(); }).toBe(true);
      await picker().locator("#lg-media-upload-file").setInputFiles({ name, mimeType: "image/png", buffer: png(300, 100) });
      await picker().locator("#lg-media-upload-btn").click();
      await picker().waitFor({ state: "hidden" });
      const key = media.rows(name)[0]!.storage_key, button = page.locator("#lg-variant-save:visible");
      await poll(() => button.isEnabled()).toBe(true);
      await button.click();
      await poll(() => stored(frame())).toBe(key);
      await open();
      await poll(() => field.locator("input").first().inputValue()).toBe(key);
      expect(await media.visitor()).toContain(key);
    }, WIDE);

    it("the Media page: uploaded, there after a reload; a refused file says why", async () => {
      const page = media.page, name = `page-${width}.png`, heavy = `page-heavy-${width}.png`;
      await page.setViewportSize({ width, height: 900 });
      await page.goto(media.origin + "/admin/media");
      const send = async (file: string, bytes: Buffer) => {
        await page.locator('[onclick*="openUploadModal"]:visible').first().click();
        await page.locator("#fileInput").setInputFiles({ name: file, mimeType: "image/png", buffer: bytes });
      };
      await send(heavy, png(20, 20, 9, 10 * 1024 * 1024 + 1));
      await poll(() => page.locator("#uploadError").innerText()).toMatch(/too large.*10 ?MB/i);
      expect([await page.locator("#uploadBtn").isDisabled(), media.rows(heavy)]).toEqual([true, []]);
      await page.reload();
      await send(name, png(50, 40));
      const loaded = page.waitForEvent("load");
      await page.locator("#uploadBtn").click();
      await loaded;
      expect(media.rows(name)).toHaveLength(1);
      await page.reload();
      expect(await page.locator("body").innerText()).toContain(name);
      expect(await page.content()).toContain(media.rows(name)[0]!.storage_key);
    }, WIDE);
  });
});
