// B5, REQUESTS 4028 (B) and the reader's finding of 24 December: the canvas draws a change before it is saved the way it draws it after.
// Expected value: the drawing of the same section once this change is saved (S0 3344: canvas = Preview = page). The panel is given the
// older field beside the look it is stored as; neither the field nor the look may win over what was just picked.
import { afterAll, beforeAll, expect, it, describe } from "vitest";
import { SEC } from "./helpers/dyn-look-s6-apply";
import { next, startBoth, text, type Both, type Obj } from "./helpers/dyn-look-editor-page";
import admin from "../src/admin/router";
import { call, env } from "./helpers/x06-a2-sqlite";

const URL_A = "/api/admin/leadgen/sections/" + SEC.a;
let both: Both;
beforeAll(async () => { both = await startBoth(); }, 120_000);
afterAll(async () => { await both?.stop(); });

// A question id of its own per case: a save keeps the look of a part it knows.
let count = 0, qid = "";
const field = (type: string, width?: string): Obj => ({ type, question_id: qid = "q_a" + ++count, internal_field: qid + "_v", props: { label: "Yours" },
  ...(width && { design_overrides: { size: { width } } }) });
/** The section as the editor is given it. */
const opened = async (): Promise<Obj> => {
  const res = await call(both.db, "GET", URL_A + "?look_view=1");
  expect(res.status).toBe(200);
  const content = (res.json as Obj).content_json;
  return typeof content === "string" ? JSON.parse(content) : content;
};
const drawn = async (content: Obj): Promise<{ html: string; css: string }> => {
  const res = await call(both.db, "POST", "/api/admin/leadgen/sections/preview", {
    content_json: JSON.stringify(content), viewport: "mobile", picture_editor: true, picture_quote: 61, section_public_id: SEC.a, look_read_back: true,
  });
  expect(res.status, JSON.stringify(res.json).slice(0, 400)).toBe(200);
  const { html, css } = (res.json as Obj).preview;
  return { html, css };
};

const change: Record<string, (part: Obj) => void> = {
  "nothing": () => {},
  "Width Small": part => { part.design_overrides = { size: { width: "s" } }; },
  "Width Full": part => { part.design_overrides = { size: { width: "full" } }; },
  "Width back to its default": part => { delete part.design_overrides; },
};
it.each(["EmailInputQuestion", "AddressAutocompleteQuestion"].flatMap(type => Object.keys(change).map(what => [type, what] as const)))(
  "%s, stored Large, then %s: drawn before the save as after it", async (type, what) => {
    await both.show([text("q_words", "Some words"), field(type, "l"), next()]);
    const draft = await opened();
    const part = draft.components.find((p: Obj) => p.question_id === qid);
    expect(part.design_overrides?.size?.width, "the panel shows the stored width").toBe("l");
    const stored = await drawn(draft);
    change[what]!(part);
    const before = await drawn(draft);
    const res = await admin.request(URL_A, { method: "PATCH", headers: { "Content-Type": "application/json", "X-Lg-Look-Read-Back": "1" },
      body: JSON.stringify({ content_json: draft }) }, env(both.db));
    expect(res.status, (await res.clone().text()).slice(0, 400)).toBe(200);
    const after = await drawn(await opened());
    expect(before).toEqual(after);
    if (what === "nothing") expect(after).toEqual(stored);
    else expect(after, "the change is seen, or this case says nothing").not.toEqual(stored);
  }, 60_000);

it("the editor's canvas shows Small over a stored Large before it is saved", async () => {
  await both.show([text("q_words", "Some words"), field("EmailInputQuestion", "l"), next()]);
  const width = (id: string) => {
    const e = (globalThis as any).document.querySelector(`[data-question-id="${id}"] input, input[data-question-id="${id}"]`);
    return e ? Math.round(e.getBoundingClientRect().width) : null;
  };
  expect(await both.measure("canvas", 1280, width, qid)).toBe(480);
  const { editor } = both;
  await editor.locator(`[data-outline-qid="${qid}"] [data-outline-row="part"]`).first().evaluate((el: any) => el.click());
  await editor.locator('[data-insp-control="part-email/style/width"] [data-insp-option="Small"]').first().evaluate((el: any) => el.click());
  const canvas = (await (await editor.waitForSelector("#lg-studio-canvas-frame")).contentFrame())!;
  await expect.poll(() => canvas.evaluate(width, qid), { timeout: 10_000 }).toBe(300);
}, 90_000);

// B080: the inner space above a Highlight number pushes the number down in the editor as far as on the page.
describe("the inner space above a Highlight number", () => {
  const WIDTHS = [390, 1280] as const;
  const LOOKS = ["plain", "card", "circle", "tiles_row", "number_and_tiles", undefined] as const;
  const highlight = (id: string, look: string | undefined, pad: Record<string, number>) => [text("t_" + id, "Words before " + id), {
    type: "BigNumber", question_id: id, look: { big_number: pad },
    props: { number: { num: 150 }, label: "kg", ...(look && { look }), ...(look?.includes("tiles") && { tiles_under_number: [{ label: "Age", value: "42" }] }) } }];
  const cases = [...LOOKS.map((look, i) => [`q_a${i}`, look, { "box.pad.top": i ? 40 : 201 }] as const),
    ["q_b1", "plain", { "box.pad.top": 40, "box.pad.top@phone": 90 }] as const, ["q_b2", "plain", {}] as const];
  const seen = (ids: string[]) => {
    const w = globalThis as any, at = (id: string) => w.document.querySelector(`[data-question-id="${id}"],[data-lg-dyn-id="${id}"]`);
    const all = ids.map(id => {
      const before = at("t_" + id), figure = at(id)?.querySelector("figure"), digits = figure?.querySelector("[data-hl-value]");
      // A row of tiles hides the number: its first tile is what stands there.
      const number = digits?.getClientRects().length ? digits : figure?.querySelector("[data-hl-tile-value]");
      if (!before || !number) return null;
      const s = w.getComputedStyle(number.parentElement), f = w.getComputedStyle(figure);
      return { id, gap: Math.round(number.getBoundingClientRect().top - before.getBoundingClientRect().bottom), tall: Math.round(figure.getBoundingClientRect().height),
        why: [s.display, s.paddingTop, f.display, f.padding, figure.parentElement.outerHTML.slice(0, 160)].join(" | ") };
    });
    return all.includes(null) ? null : all as { id: string; gap: number; tall: number; why: string }[];
  };
  let both: Both;
  beforeAll(async () => { both = await startBoth(); await both.show([...cases.flatMap(([id, look, pad]) => highlight(id, look, pad)), next()]); }, 120_000);
  afterAll(async () => { await both?.stop(); });
  for (const width of WIDTHS) for (const where of ["canvas", "preview"] as const) it(`${where}, ${width}: as on the page`, async () => {
    const ids = cases.map(c => c[0]), page = await both.measure("page", width, seen, ids), editor = await both.measure(where, width, seen, ids);
    console.log("B080", where, width, JSON.stringify({ page, editor }));
    expect(page[0]!.gap - page.at(-1)!.gap, "the page draws all of it").toBe(201);
    expect(page.at(-1)!.why, "without a space nothing changes").toMatch(/^inline \| 0px \| block \| 0px/);
    const drawn = (list: typeof page) => list.map(({ id, gap, tall }) => ({ id, gap, tall }));
    expect(drawn(editor)).toEqual(drawn(page));
  }, 120_000);
});
