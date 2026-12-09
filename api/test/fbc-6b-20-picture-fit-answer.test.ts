import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { toPublicComponent, type LeadgenPublicConfig } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { answerQuestionsBySection } from "../src/public/leadgen/dynamic/l1/answer-questions";
import * as l2 from "../src/public/leadgen/dynamic/l2";
import { answerMediaPreviewCss, groups, validatePicture } from "../src/public/leadgen/dynamic/l2/media";
import { packsFor, registerDynamicLanes, usesDynamic } from "../src/public/leadgen/dynamic/registry";
import { withPlainMediaUrls } from "../src/public/templates/responsive-img";
import { MEDIA_PENDING_REF } from "../src/public/view-models/media-url";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

const design = getFunnelDesign();
const group = groups.find(option => option.key === "picture")!;
const rows = [
  { answer: "answer:age", value: "25-34", media: "pictures/younger group.jpg", alt: "Friends walking" },
  { answer: "answer:age", value: "55+", media: "/media/pictures/older.jpg", alt: "Two hikers" },
];
const changing = { picture_changes: true, per_answer: rows };
const question = {
  type: "ButtonAnswerGroup" as const, question_id: "age_picker", question_key: "age", internal_field: "age_bucket",
  answer_type: "enum" as const, choices: rows.map(({ value }, i) => ({ value, label: value, analytics_id: `age_${i}` })),
};

function photo(picture?: unknown, props: Record<string, unknown> = {}) {
  return { type: "ImageBlock" as const, question_id: "trail", props: {
    source: "media", logoMediaId: "pictures/trail.jpg", alt: "A trail",
    ...(picture !== undefined && { dyn: { picture } }), ...props,
  } };
}

function render(node: ReturnType<typeof photo>) {
  return renderSectionComponents([node], design);
}

function imageFields(img: MiniNode) {
  return { src: img.getAttribute("src"), srcset: img.getAttribute("srcset"), sizes: img.getAttribute("sizes"), alt: img.getAttribute("alt") };
}

// Compare a swapped picture against the same media served as an ordinary ImageBlock.
function renderedRow(row: typeof rows[number]) {
  const node = photo(undefined, { logoMediaId: row.media, alt: row.alt });
  return imageFields(miniDocument(render(node)).querySelector("img")!);
}

async function page(node: ReturnType<typeof photo>, answers: Record<string, unknown> = {}) {
  const doc = miniDocument(`<html><head></head><body>${render(node)}</body></html>`);
  vi.stubGlobal("document", doc);
  const host = doc.querySelector(".lg-image-block")!;
  const img = host.querySelector("img")!;
  const component = toPublicComponent(node);
  const section = { components: [component] };
  const other = { ...question, question_id: "other_picker", question_key: "age_bucket", internal_field: "other_answer" };
  const config = { sections: [{ components: [toPublicComponent(question), toPublicComponent(other)] }, section] } as LeadgenPublicConfig;
  // The Worker tests use mini-dom. The real browser hook is typechecked in tsconfig.runtime.json.
  const { pictureHooks: hooks } = await vi.importActual<{ pictureHooks: {
    boot?(engine: object): void;
    decorateComponent(component: object, host: MiniNode): void;
    answer?(key: string, value: unknown): void;
    screenEnter?(index: number, section: object, host: MiniNode): void;
  } }>("../src/public/leadgen/dynamic/l3/client/picture");
  hooks.boot?.({ config, answers: () => answers });
  return { doc, host, img, config, answers,
    decorate: () => hooks.decorateComponent(component, host),
    answer: (key: string, value: unknown) => hooks.answer?.(key, value),
    enter: () => hooks.screenEnter?.(1, section, host),
  };
}

beforeAll(() => registerDynamicLanes([l2]));
afterEach(() => vi.unstubAllGlobals());

it.each(["cover", "contain"])("saves %s on ImageBlock and applies it to the server-rendered image", fit => {
  const node = photo(undefined, { image_fit: fit });
  expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
  const img = miniDocument(render(node)).querySelector(".lg-image-block-img")!;
  expect(img.getAttribute("style")).toContain(`object-fit:${fit}`);
  expect(imageFields(img)).toEqual(imageFields(miniDocument(render(photo())).querySelector("img")!));
  expect(toPublicComponent(node).dyn).toBeUndefined();
});

it("keeps the original section bytes, config, pack selection, preview and DOM for an ordinary picture", async () => {
  const node = photo();
  const candidate = (width: number) => `/cdn-cgi/image/width=${width},fit=scale-down,format=auto,quality=75/media/pictures/trail.jpg`;
  const original = '<div class="lg-question-card"><div class="lg-image-block" data-component-type="ImageBlock" data-question-id="trail" data-source="media">' +
    `<img class="lg-image-block-img" src="${candidate(1280)}" alt="A trail" srcset="${candidate(640)} 640w, ${candidate(960)} 960w, ${candidate(1280)} 1280w" sizes="100vw" loading="lazy"></div></div>`;
  expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
  expect(render(node)).toBe(original);
  expect(group.project(undefined, node)).toBeUndefined();
  expect(group.serverAttrs!(undefined, node)).toEqual({});
  expect(toPublicComponent(node)).toEqual(node);
  expect(answerMediaPreviewCss([node])).toBe("");
  const ui = await page(node);
  expect(usesDynamic(ui.config)).toBe(false);
  expect(packsFor(ui.config).later).not.toContain("l3-picture");
  const before = ui.doc.root.innerHTML;
  ui.decorate();
  ui.answer("age", "55+");
  ui.enter();
  expect(ui.doc.root.innerHTML).toBe(before);
  expect(ui.img.style).toEqual({});
});

it("applies the theme's soft shadow only to the opted-in Picture box, including script-free preview", async () => {
  const shadow = { shadow: "soft" };
  const node = photo(shadow);
  expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
  expect(group.project(shadow, node)).toEqual(shadow);
  const ui = await page(node);
  ui.decorate();
  const styled = ui.doc.querySelectorAll("[style]").filter(el => el.getAttribute("style")?.includes("box-shadow:var(--lg-shadow-sm,none)"));
  expect(styled).toEqual([ui.host]);
  expect(packsFor(ui.config).later).toContain("l3-picture");
  expect(answerMediaPreviewCss([node])).toBe("");
});

it("honours Whole picture inside a cropped box in both preview and the visitor stylesheet", async () => {
  const crop = { x: 0, y: 0, w: 0.5, h: 0.5 };
  const node = photo({ crop }, { image_fit: "contain" });
  const ui = await page(node);
  Object.assign(ui.host.style, {
    getPropertyValue: (key: string) => ui.host.style[key] ?? "",
    setProperty: (key: string, value: string) => { ui.host.style[key] = value; },
  });
  ui.decorate();
  expect(answerMediaPreviewCss([node])).toContain("object-fit:cover!important");
  expect(ui.doc.head?.textContent).toContain("object-fit:cover!important");
  expect(ui.img.getAttribute("style")).toMatch(/object-fit:contain\s*!important/);
});

it.each([false, true])("projects the renderer's served sources and alt for every row (plain media %s)", plain => {
  const check = () => {
    const node = photo(changing);
    expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
    const projected = toPublicComponent(node).dyn?.picture as { picture_changes: boolean; per_answer: Record<string, unknown>[] };
    expect(projected.picture_changes).toBe(true);
    expect(projected.per_answer).toHaveLength(2);
    for (const [index, row] of rows.entries()) {
      const { src, srcset, alt } = renderedRow(row);
      expect(projected.per_answer[index]).toMatchObject({ value: row.value, src, alt });
      expect(projected.per_answer[index]?.srcset ?? null).toBe(srcset);
      expect(projected.per_answer[index]).not.toHaveProperty("media");
    }
  };
  if (plain) withPlainMediaUrls(check);
  else check();
});

it("switches on a saved or edited answer and restores every authored image attribute on a miss", async () => {
  const ui = await page(photo(changing), { age_bucket: "55+" });
  ui.img.setAttribute("width", "720");
  ui.img.setAttribute("height", "360");
  const base = new Map(ui.img.attrs);
  ui.decorate();
  expect(imageFields(ui.img)).toEqual(renderedRow(rows[1]!));
  ui.decorate();
  ui.answer("unrelated", "25-34");
  ui.answer("age_bucket", "25-34"); // Another question's key happens to match the selected question's storage field.
  expect(imageFields(ui.img)).toEqual(renderedRow(rows[1]!));
  ui.answer("age", "25-34");
  expect(imageFields(ui.img)).toEqual(renderedRow(rows[0]!));
  expect(ui.img.getAttribute("width")).toBe("720");
  expect(ui.img.getAttribute("height")).toBe("360");
  ui.answer("age", "something else");
  expect(ui.img.attrs).toEqual(base);
  ui.enter();
  expect(imageFields(ui.img)).toEqual(renderedRow(rows[1]!));
  delete ui.answers.age_bucket;
  ui.enter();
  expect(ui.img.attrs).toEqual(base);
});

it("keeps the decoded picture's proportions when the authored image has no width or height attributes", async () => {
  const ui = await page(photo(changing));
  Object.assign(ui.img, { naturalWidth: 800, naturalHeight: 450 });
  ui.decorate();
  ui.answer("age", "55+");
  expect(imageFields(ui.img)).toEqual(renderedRow(rows[1]!));
  expect(ui.img.style.aspectRatio).toBe("800 / 450");
  Object.assign(ui.img, { naturalWidth: 300, naturalHeight: 900 });
  ui.answer("age", "25-34");
  expect(ui.img.style.aspectRatio).toBe("800 / 450");

  const resumed = await page(photo(changing), { age_bucket: "55+" });
  resumed.decorate(); // The authored image was lazy and had not decoded on arrival.
  Object.assign(resumed.img, { naturalWidth: 300, naturalHeight: 900 });
  resumed.answer("age", undefined);
  expect(resumed.img.style.aspectRatio).toBe("300 / 900");
});

it("restores a single-source original and handles zero or false as real answers", async () => {
  const per_answer = rows.map((row, i) => ({ ...row, value: i === 0 ? 0 : false, answer: "answer:q_age_picker" }));
  const ui = await page(photo({ picture_changes: true, per_answer }, { logoMediaId: "/original.jpg", alt: "" }));
  const base = new Map(ui.img.attrs);
  ui.decorate();
  ui.answer("age", 0);
  expect(imageFields(ui.img)).toEqual(renderedRow(rows[0]!));
  ui.answer("age", false);
  expect(imageFields(ui.img)).toEqual(renderedRow(rows[1]!));
  ui.answer("age", undefined);
  expect(ui.img.attrs).toEqual(base);
});

it("keeps the authored picture if the referenced question was removed, even with a stale answer", async () => {
  const per_answer = rows.map(row => ({ ...row, answer: "answer:deleted" }));
  const ui = await page(photo(options(per_answer)), { deleted: "55+" });
  const original = new Map(ui.img.attrs);
  ui.decorate();
  ui.answer("deleted", "25-34");
  ui.enter();
  expect(ui.img.attrs).toEqual(original);
});

const first = rows[0]!;
const options = (per_answer: unknown) => ({ picture_changes: true, per_answer });
const invalid: [string, unknown, string, RegExp][] = [
  ["unknown reference", options([{ ...first, answer: "unknown:age" }]), "per_answer[0].answer", /earlier|question/i],
  ["non-answer variable", options([{ ...first, answer: "ready:today" }]), "per_answer[0].answer", /earlier|question/i],
  ["mixed questions", options([first, { ...rows[1], answer: "answer:place" }]), "per_answer[1].answer", /same|one question/i],
  ["duplicate value", options([first, first]), "per_answer[1].value", /once|already|different/i],
  ["missing value", options([{ ...first, value: "" }]), "per_answer[0].value", /answer|value/i],
  ["missing alt", options([{ ...first, alt: " " }]), "per_answer[0].alt", /describ|description/i],
  ["long alt", options([{ ...first, alt: "a".repeat(201) }]), "per_answer[0].alt", /200/],
  ["pending media", options([{ ...first, media: MEDIA_PENDING_REF }]), "per_answer[0].media", /pick|choose/i],
  ["non-library media", options([{ ...first, media: "https://example.com/raw.jpg" }]), "per_answer[0].media", /library/i],
  ["over 50 rows", options(Array.from({ length: 51 }, (_, i) => ({ ...first, value: i }))), "per_answer", /50/],
  ["empty table", options([]), "per_answer", /one|1/],
  ["rows without the toggle", { per_answer: rows }, "per_answer", /turn on|enable/i],
];

it.each(invalid)("reports the field for %s and keeps the invalid table out of the visitor config", (_name, value, path, message) => {
  const node = photo(value);
  expect(validateSectionContent({ components: [node] }).errors).toContainEqual(expect.objectContaining({
    path: `components[0].props.dyn.picture.${path}`, message: expect.stringMatching(message),
  }));
  expect(toPublicComponent(node).dyn?.picture ?? {}).not.toHaveProperty("per_answer");
});

it("allows 50 distinct answer values and a 200-character description", () => {
  const table = Array.from({ length: 50 }, (_, i) => ({ ...first, value: i, alt: "🌲".repeat(200) }));
  const value = options(table);
  expect(group.validate(value, photo(value))).toEqual([]);
  expect(toPublicComponent(photo(value)).dyn?.picture).toHaveProperty("per_answer.length", 50);
});

it("reports a well-formed reference to a missing question when validating against the earlier answer catalogue", () => {
  const catalogue = answerQuestionsBySection([{
    id: 1, section_name: "Age", content_json: JSON.stringify({ components: [question] }),
  }]);
  const available = new Set(catalogue.flatMap(section => section.questions.map(q => "answer:" + q.key)));
  expect(available).toContain("answer:age");
  expect(validatePicture(changing, available)).toEqual([]);
  const stale = options([{ ...first, answer: "answer:removed_question" }]);
  expect(validatePicture(stale, available)).toContainEqual(expect.objectContaining({
    path: "per_answer[0].answer", message: expect.stringMatching(/earlier question/i),
  }));
});
