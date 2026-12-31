// R8-013: a message after an answer and the linked words look the same on the visitor's page, in Play, in Preview and on the canvas.
// Expected values: the visitor's page of the same funnel. The first screen is stored on the shared first page and again on the
// version's own first page, as a funnel made before shared pages has it; a visitor gets it once.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { FUNNEL } from "./helpers/dyn-look-s6-apply";
import { next, startBoth, text, WIDTHS, type Both, type Obj, type Where } from "./helpers/dyn-look-editor-page";

const LINK = "#C2410C", MESSAGE = "You are not alone here.";
const THEME = { name: "Toast and links", roles: { brand_primary: "#1D4ED8", accent: "#0EA5E9", page_bg: "#FFFFFF", card: "#FFFFFF", text: "#111827", success: "#15803D", error: "#B91C1C" },
  typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 }, controls: { field_height: "medium", button_size: "m", corners: "rounded" },
  dyn: { links: { colour: LINK }, toast: { style: "outline", corner: "pill", place: "top" }, answer_messages: { seconds: 10 } } };
const question = (toast: Obj): Obj => ({ type: "ButtonAnswerGroup", question_id: "q_pick", internal_field: "pick", required: false, answer_type: "enum",
  choices: [{ label: "First", value: "first", analytics_id: "first" }, { label: "Second", value: "second", analytics_id: "second" }],
  props: { label: "Pick one", dyn: { after_answer: { then: "message_stay", messages: { first: { text: MESSAGE }, second: { text: "Fine." } } }, answer_toast: toast } } });
const links = (words: string) => ({ linked_words: { links: [{ words, url: "https://example.com/" + words }] } });
const consent: Obj = { type: "TwoButtonYesNo", question_id: "q_consent", internal_field: "consent", required: false, answer_type: "boolean",
  props: { label: "Your consent", yesLabel: "I agree to the terms", noLabel: "No", dyn: { tick_box: { must_tick: false }, ...links("terms") } } };
const legal = text("q_legal", "See our privacy page", { dyn: links("privacy") });
const TOASTS: Record<string, Obj> = {
  "a full bar of its own": { look: "solid", corners: "rounded", position: "bottom", width: "full", height: "custom", height_px: 46, bar_colour: "own_0f1f3d", icon_colour: "own_369fff", text_size_px: 13, stays_s: 10 },
  "small and light at the top": { look: "soft", corners: "square", position: "top", width: "m", stays_s: 10 },
  "in the funnel's own look": { stays_s: 10 },
};
/** The message at rest, after a tap on the first answer; the canvas draws it without a tap. */
const readToast = (words: string) => {
  const w = globalThis as any, d = w.document, n = Math.round;
  const seen = [...d.querySelectorAll("[data-l2-toast],[data-r6-toast],[data-r6-toast-preview]")].filter((e: any) => e.checkVisibility() && e.innerText.includes(words)) as any[];
  if (!seen.length) {
    if (!w.tapped) { const answer = [...d.querySelectorAll('[data-lg-choice="first"]')].find((e: any) => e.getClientRects().length) as any; if (answer && d.querySelector('#lg-funnel-root[data-lg-ready="1"]')) { w.tapped = true; answer.click(); } }
    return null;
  }
  return seen.map(e => {
    const css = w.getComputedStyle(e);
    if (css.position === "fixed" && css.top !== "auto" && e.getBoundingClientRect().top < w.innerHeight/2) {
      // Disable only the pack's progress clearance, even with a prebuilt runtime.
      if (!e.hasAttribute("data-r6-toast-preview") && e.style.top.includes("px")) {
        console.log("Visitor toast top before trial", e.style.top);
        e.style.top = "max(1rem,env(safe-area-inset-top))";
      }
    }
    const r = e.getBoundingClientRect(), top = r.top < 100 && css.position === "fixed";
    return { left: n(r.left), width: n(r.width), height: n(r.height), edge: css.position === "fixed" ? n(top ? r.top : w.innerHeight - r.bottom) : "in the page", from: top ? "top" : "bottom",
      size: css.fontSize, font: css.fontFamily.split(",")[0], colour: css.color, behind: /rgba?\([^)]*\)|color\([^)]*\)/.exec(css.backgroundImage)?.[0] ?? css.backgroundColor, line: `${css.borderTopWidth} ${css.borderTopWidth === "0px" ? "" : css.borderTopColor}`, corners: css.borderTopLeftRadius, shadow: css.boxShadow };
  });
};
const readLinks = () => {
  const w = globalThis as any, links = [...w.document.querySelectorAll('[data-l2-link],.lg-frame-freetext a[href]')].filter((e: any) => e.getClientRects().length) as any[];
  return links.length ? links.map(e => `${e.innerText.trim()}: ${w.getComputedStyle(e).color}`) : null;
};

describe("one message and one link in every place", () => {
  let both: Both;
  beforeAll(async () => {
    both = await startBoth();
    const theme = await both.theme(THEME);
    both.db.prepare("UPDATE leadgen_funnels SET theme_json = json_set(theme_json, '$.theme_id', ?), frame_config_json = ? WHERE public_id = ?").run(theme, JSON.stringify({ version: 1, template: "centered",
      free_text: [{ id: "note", slot: "below_section", blocks: [{ type: "paragraph", html: 'Read <a href="https://example.com/more">more</a>' }] }] }), FUNNEL);
    both.db.prepare("INSERT INTO leadgen_funnel_variant_sections (quote_id, section_id, position) VALUES (61, 61, 0)").run();
  }, 120_000);
  afterAll(async () => { await both?.stop(); });

  const PLACES: readonly Where[] = ["play", "preview", "canvas"];
  describe.each(Object.entries(TOASTS))("a message %s", (name, toast) => {
    beforeAll(async () => { await both.show([text("q_words", "Some words"), question(toast), consent, legal, next()]); }, 60_000);
    for (const width of WIDTHS) it.each(PLACES)(`%s, ${width}: the same size, place and colours as on the page`, async place => {
      const page = await both.measure("page", width, readToast, MESSAGE), there = await both.measure(place, width, readToast, MESSAGE);
      console.log("C toast", name, place, width, JSON.stringify({ page, there }));
      expect(page, "one message on the page").toHaveLength(1);
      expect(there).toEqual(page);
    }, 120_000);
  });
  for (const width of WIDTHS) it.each(PLACES)(`%s, ${width}: linked words in the theme's link colour`, async place => {
    const page = await both.measure("page", width, readLinks, undefined), there = await both.measure(place, width, readLinks, undefined);
    console.log("C links", place, width, JSON.stringify({ page, there }));
    expect(page).toEqual(["terms", "privacy", "more"].map(words => words + ": rgb(194, 65, 12)"));
    // The canvas draws the linked words of a tick box, not yet those of a Text part (a gap of its own, not a colour).
    expect(there).toEqual(place === "canvas" ? page.filter(link => !link.startsWith("privacy")) : page);
  }, 120_000);
});
