// Order 220 in a browser: Left and Right move a Pill or Band label under its picture, on the page, in Preview and on the canvas alike.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { FUNNEL } from "./helpers/dyn-look-s6-apply";
import { next, startBoth, WIDTHS, type Both, type Obj } from "./helpers/dyn-look-editor-page";

const picture = "data:image/svg+xml;utf8," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"><rect width="80" height="80" fill="#888"/></svg>');
const part = (align?: string): Obj => ({ type: "ImageCardAnswerGrid", question_id: "q_pic", internal_field: "pic", answer_type: "enum",
  choices: ["One", "Two"].map((label, i) => ({ label, value: "v" + i, analytics_id: "id_" + i, imageMediaId: "a.png", image_alt: label })), props: { columns: 2, ...(align && { choice_text: { align } }) } });
/** Where the words stand in their card: -1 = left of the middle, 0 = in the middle, 1 = right of it. */
const read = (src: string) => {
  const w = globalThis as any, d = w.document, card = d.querySelector('[data-question-id="q_pic"] .lg-card'), title = card?.querySelector(".lg-card-title"), img = card?.querySelector(".lg-card-img");
  if (!title || !card.getClientRects().length) return null;
  img?.removeAttribute("srcset");
  if (img && img.getAttribute("src") !== src) img.setAttribute("src", src);
  const range = d.createRange(); range.selectNodeContents(title);
  const words = range.getBoundingClientRect(), box = card.getBoundingClientRect(), by = words.left + words.width / 2 - box.left - box.width / 2;
  if (!img || !img.getBoundingClientRect().width) return null;
  const photo = img.getBoundingClientRect();
  return { x: photo.x + photo.width / 2 - box.x - box.width / 2, side: Math.abs(by) < 2 ? 0 : Math.sign(by), by: Math.round(by), title: title.getBoundingClientRect().width > box.width - 6 ? "strip" : "pill" };
};

describe("piece 3", () => {
  let both: Both;
  beforeAll(async () => { both = await startBoth(); }, 120_000);
  afterAll(async () => { await both?.stop(); });

  for (const width of WIDTHS) {
    it("T459.1-2 S0:BAND-RIGHT-MOVES-PICTURE Band Right without Tile size " + width, async () => {
      const label = "band";
    const row = both.db.prepare("SELECT theme_json FROM leadgen_funnels WHERE public_id = ?").get(FUNNEL) as { theme_json: string | null };
    both.db.prepare("UPDATE leadgen_funnels SET theme_json = ? WHERE public_id = ?").run(JSON.stringify({ ...JSON.parse(row.theme_json ?? "{}"), dyn: { card_look: { label } } }), FUNNEL);

      const before = new Map<string, number>();
      for (const align of [undefined, "right"]) {
        await both.show([part(align), next()]);
        for (const where of ["page", "preview", "canvas"] as const) {
          const got = await both.measure(where, width, read, picture);
          if (!align) before.set(where, got.x);
          const line = where + " Band " + (align ?? "default") + " saw " + JSON.stringify(got) + ", expected centered picture (was " + before.get(where) + ") and words " + (align ?? "center");
          expect.soft(Math.abs(got.x) <= 1 && Math.abs(got.x - before.get(where)!) <= 1 && got.side === (align ? 1 : 0) && got.title === "strip", line).toBe(true);
        }
      }
    }, 120_000);
    for (const type of ["ButtonAnswerGroup", "MultiChoiceCardGroup", "ImageCardAnswerGrid"]) {
      it("T459.1-1 P06:CRB-004 " + type + " legacy and saved layout " + width, async () => {
        const orders = { left: "before", right: "after", top: "above", background: "behind" };
        const draw = async (saved: boolean) => {
          const parts = Object.entries(orders).map(([place, order]) => {
            const q = part();
            q.type = type;
            q.question_id = q.internal_field = q.question_key = "q_" + place;
            if (type === "MultiChoiceCardGroup") q.answer_type = "array";
            if (type !== "ImageCardAnswerGrid") {
              q.props = { label: "Pick one" };
              q.choices = q.choices.map(({ label, value, analytics_id }: Obj) => ({ label, value, analytics_id }));
            }
            const items = Object.fromEntries(["v0", "v1"].map(v => [v, { kind: "picture", media: "a.png", alt: v }]));
            q.props.dyn = { answer_media: { ...(type === "ImageCardAnswerGrid" ? {} : { items }), ...(saved ? {} : { place }) } };
            if (saved) q.look = { answer_picture: { "place.order": order } };
            return q;
          });
          await both.show([...parts, next()]);
          return both.measure("page", width, () => {
            const w = globalThis as any;
            return ["left", "right", "top", "background"].map(place => {
              const root = w.document.querySelector('[data-question-id=q_' + place + ']');
              const card = root?.querySelector('[data-lg-choice],.lg-card,button');
              const img = card?.querySelector('[data-l2-media=picture],.lg-card-img,img');
              if (!card || !img) return "missing " + place;
              const text = w.document.createTreeWalker(card, 4);
              let label;
              while (text.nextNode()) if (text.currentNode.textContent.trim() === "One") label = text.currentNode;
              if (!label) return "missing words " + place;
              const range = w.document.createRange(); range.selectNodeContents(label);
              const box = card.getBoundingClientRect();
              return [card, img, range].flatMap(e => {
                const r = e.getBoundingClientRect();
                return [r.x - box.x, r.y - box.y, r.width, r.height].map(Math.round);
              });
            });
          }, null);
        };
        const legacy = await draw(false), saved = await draw(true);
        expect(legacy.every(Array.isArray) && new Set(legacy.map(r => JSON.stringify(r))).size === 4 &&
          JSON.stringify(legacy) === JSON.stringify(saved), "Saved four Place values saw " + JSON.stringify(saved) + " expected distinct legacy rectangles " + JSON.stringify(legacy)).toBe(true);
      }, 120_000);
    }
  }
});

import { SEC } from "./helpers/dyn-look-s6-apply";
import { startMedia, type Media } from "./helpers/media-browser";
import { call } from "./helpers/x06-a2-sqlite";
import { inspect } from "./helpers/dyn-t459-design";
const OLD = "old/before.png", WIDE = 180_000;
const PARTS: Obj[] = [
  { type: "ImageBlock", question_id: "q_pic", props: { source: "media", logoMediaId: OLD, alt: "A picture" } },
  { type: "ImageCardAnswerGrid", question_id: "q_cards", question_key: "pick", internal_field: "pick", answer_type: "enum", props: { label: "Pick one" },
    choices: ["one", "two"].map(value => ({ label: value, value, analytics_id: "a_" + value, imageMediaId: OLD, image_alt: value })) },
  { type: "ContinueButton", question_id: "q_next", props: { label: "Next" } },
];
const poll = <T>(read: () => T | Promise<T>, options: { message?: string } = {}) => expect.poll(read, { timeout: 15_000, ...options });


for (const [i, width] of WIDTHS.entries()) describe("piece " + (4 + i), () => {
  let media: Media;
  beforeAll(async () => {
    media = await startMedia({ OPENAI_API_KEY: "test-only", OPENAI_IMAGE_MODEL: "gpt-image-2" });
    media.db.prepare("INSERT INTO prompt_presets (slug,name,category,prompt_template) VALUES ('local-photo','Local photo','image','A photo.')").run();
  }, WIDE);
  afterAll(async () => { await media?.stop(); });
  const picker = () => media.page.locator("#lg-media-picker");
    const openPart = async (question: string, entry: string, parts = PARTS) => {
      const res = await call(media.db, "PATCH", "/api/admin/leadgen/sections/" + SEC.a, { content_json: { components: parts } });
      expect(res.status, JSON.stringify(res.json).slice(0, 400)).toBe(200);
      const page = media.page, panel = page.locator(`[data-insp-entry="${entry}"]:visible`);
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`${media.origin}/admin/leadgen/sections/${SEC.a}/edit?quote_id=61`);
      await page.waitForFunction(() => (globalThis as any).__LG_INSPECTOR__?.studio);
      await poll(async () => { await page.locator(`[data-outline-qid="${question}"] [data-outline-row]`).first().evaluate((el: any) => el.click()); return panel.count(); }).toBeGreaterThan(0);
      return panel;
    };

  for (const type of ["ButtonAnswerGroup", "IconCardAnswerGrid", "ImageCardAnswerGrid"]) {
    it((type === "ButtonAnswerGroup" ? "T459.1-5 P06:R7-273" : "T459.1-4 P06:R7-376") + " " + type + " inline media " + width, async () => {
      const node = structuredClone(PARTS[1]!);
      node.type = type;
      if (type !== "ImageCardAnswerGrid") node.choices = node.choices.map(({label,value,analytics_id}: Obj) =>
        ({label,value,analytics_id, ...(type === "IconCardAnswerGrid" ? {icon:"shield"} : {})}));
      const entry = type === "ImageCardAnswerGrid" ? "part-picture-answers" : "part-choice";
      const panel = await openPart("q_cards", entry, [node, next()]);
      const rows = panel.locator("[data-inspector-choices] [data-choice-row]");
      await rows.first().waitFor();
      const errors: string[] = [];
      for (const index of [0,1]) {
        const row = rows.nth(index);
        await row.evaluate((e:any) => e.click());
        const kind = row.locator('[data-l2="media-kind"]');
        if (!await kind.isVisible()) { errors.push("answer " + index + " lacks media"); continue; }
        for (const option of ["emoji","icon","picture"]) {
          await kind.selectOption(option);
          if (!await row.locator('[data-l2="media-' + (option === "picture" ? "pick" : option) + '"]').isVisible()) errors.push("missing " + option);
        }
      }
      await inspect(media.page, '[data-insp-entry="' + entry + '"]', "Answers", errors);
    }, WIDE);
  }

  async function cards() {
    const panel = await openPart("q_cards","part-picture-answers");
    const actions = panel.locator('[data-insp-control="part-picture-answers/content/pictures"]').first();
    await poll(async () => { await panel.locator("[data-inspector-choices] [data-choice-row]").first().evaluate((el:any) => el.click()); return actions.locator("[data-ai-create]").first().isEnabled(); }).toBe(true);
    return actions;
  }
  it("T459.1-6 S0:PICTURE-WINDOW-LOOK Upload, Library and Create with AI " + width, async () => {
    const actions = await cards();
    const errors: string[] = [];
    for (const [name, attr] of [["Library","picture-library"],["Upload","ai-upload"],["Create with AI","ai-create"]] as const) {
      await actions.locator("[data-" + attr + "]").first().evaluate((e:any) => e.click());
      await picker().waitFor();
      const title = await picker().locator(".studio-events-head .form-label").innerText();
      if (title.replace(/^Pictures: /,"") !== name) errors.push(name + " showed " + title);
      const drop = picker().locator("[data-library-drop]");
      if (await drop.isVisible() && await drop.evaluate((e:any) => e.matches("button,[role=button]") || e.innerText.trim().split(/\s+/).length > 6)) errors.push("expected short non-button drop hint");
      await inspect(media.page, ".lg-media-picker-panel", name, errors.splice(0));
      await picker().locator("#lg-media-picker-close").click();
    }
  }, WIDE);
  it("T459.1-7 P01:P01-REG-PICTURESET-500 picture set loads presets and explains a 500 " + width, async () => {
    const path = "**/api/admin/ai/presets?category=image**";
    for (const failure of [false,true]) {
      const actions = await cards();
      if (failure) await media.page.route(path, route => route.fulfill({status:500,json:{error:"Internal Server Error"}}));
      const request = media.page.waitForResponse(r => r.url().includes("/api/admin/ai/presets?category=image"));
      await actions.locator("[data-ai-create]").first().evaluate((e:any) => e.click());
      await picker().locator("[data-ai-many]").click();
      const response = await request;
      const styles = picker().locator("[data-ai-presets]");
      const status = picker().locator("[data-ai-style-status]");
      await poll(async () => !!(await styles.textContent() || (await status.textContent())?.replace(/Loading.*/,""))).toBe(true);
      const line = (await styles.innerText()) + " " + (await status.textContent());
      expect.soft(failure ? !/Internal Server Error|500|exception/i.test(line) && /try|styles|pictures/i.test(line) : response.ok() && line.includes("Local photo"),
        "Picture set GET " + response.url() + " " + response.status() + " saw " + line + ", expected " + (failure ? "plain retry sentence" : "Local photo")).toBe(true);
      await picker().locator("#lg-media-picker-close").click();
      if (failure) await media.page.unroute(path);
    }
  }, WIDE);
  it("T459.1-8 P03:R6A-22 Crop by hand for an answer " + width, async () => {
    const actions = await cards();
    await actions.locator("[data-picture-library]").first().evaluate((e:any) => e.click());
    await picker().waitFor();
    await picker().getByRole("tab",{name:"Size and crop"}).click();
    const hand = picker().locator("[data-crop-hand]:visible").first();
    expect(await hand.isVisible() && await hand.isEnabled(), "Opened answer Library, expected enabled Crop by hand for this picture").toBe(true);
    await hand.click();
    expect(await picker().locator("[data-focus-editor]").isVisible()).toBe(true);
  }, WIDE);
  it("T459.1-8 P03:R6A-22 separate show rules on two reviews " + width, async () => {
    const panel = await openPart("ratings","part-reviews",[{type:"Reviews",question_id:"ratings",props:{reviews:["Lin","Ben"].map(name=>({stars:5,text:"Clear steps.",name}))}},next()]);
    const rules = panel.locator("[data-r6-review-rule]");
    expect(await rules.locator("td:first-child").allTextContents().then(t=>t.map(s=>s.trim().split(/\s/)[0])).then(t=>t.join(",")), "Opened Reviews, expected one Show rule per review").toBe("Lin,Ben");
  }, WIDE);
});


