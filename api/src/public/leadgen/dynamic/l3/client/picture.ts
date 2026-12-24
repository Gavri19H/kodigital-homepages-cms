import type { LgComponentConfig } from "../../../runtime/state";
import { handFocusCss, picturePosition, type CropTo } from "../../../shared/cf-transform";
import type { LgDynEngineApi, LgDynHooks } from "../../client/hooks";
import { questionsFor } from "../../l1/client/resolve";

type PictureComponent = LgComponentConfig & {
  dyn?: {
    picture?: PictureSettings;
    over_picture?: { picture?: "first"; place?: "middle" | "bottom"; backing?: "card" };
  };
};

interface PictureSettings {
  crop_to?: CropTo;
  crop?: { w?: number; h?: number; focus?: { x: number; y: number } };
  edge_to_edge?: true;
  picture_changes?: true;
  per_answer?: AnswerPicture[];
}

interface AnswerPicture {
  answer: string;
  value: string | number | boolean;
  src: string;
  srcset?: string;
  sizes?: string;
  alt: string;
}

interface PictureBinding {
  img: HTMLImageElement;
  eventKey: string;
  field: string;
  rows: AnswerPicture[];
  original: { src: string | null; srcset: string | null; sizes: string | null; alt: string | null };
  showing?: AnswerPicture;
}

let engine: LgDynEngineApi | undefined;
const bindings = new Map<HTMLImageElement, PictureBinding>();

function setImageAttr(img: HTMLImageElement, name: string, value: string | null): void {
  if (img.getAttribute(name) === value) return;
  if (value === null) img.removeAttribute(name);
  else img.setAttribute(name, value);
}

function showAnswer(binding: PictureBinding, value: unknown): void {
  const { img, original, rows } = binding;
  const scalar = typeof value === "string" || typeof value === "number" || typeof value === "boolean";
  const row = scalar ? rows.find(row => String(row.value) === String(value)) : undefined;
  if (binding.showing === row) return;
  // A fluid ImageBlock often has no explicit dimensions. Keep its decoded box
  // across pictures of different shapes. The column's responsive width cap still applies.
  if (img.naturalWidth && img.naturalHeight && !img.style.aspectRatio &&
      !(img.hasAttribute("width") && img.hasAttribute("height"))) {
    img.style.aspectRatio = `${img.naturalWidth} / ${img.naturalHeight}`;
    if (!img.hasAttribute("width") && !img.hasAttribute("height") && !img.style.width && !img.style.height) {
      img.style.width = `${img.naturalWidth}px`;
    }
  }
  const source = row ?? original;
  setImageAttr(img, "sizes", row ? (row.srcset ? row.sizes ?? "100vw" : null) : original.sizes);
  setImageAttr(img, "srcset", source.srcset ?? null);
  setImageAttr(img, "src", source.src);
  setImageAttr(img, "alt", source.alt);
  binding.showing = row;
}

function showStoredAnswer(binding: PictureBinding, answers: Record<string, unknown>): void {
  showAnswer(binding, Object.prototype.hasOwnProperty.call(answers, binding.field) ? answers[binding.field] : undefined);
}

function bindAnswerPicture(host: HTMLElement, rows: AnswerPicture[]): void {
  if (!engine || !rows.length) return;
  const img = host.querySelector<HTMLImageElement>("img.lg-image-block-img");
  if (!img || bindings.has(img)) return;
  // The picker offers question keys (and stable ID aliases). Restored answers
  // are indexed by the recorded field, which can have a different name.
  const { component, field, secret } = questionsFor(engine.config).find(rows[0]!.answer.slice("answer:".length));
  if (!component || secret) return;
  const original = { src: img.getAttribute("src"), srcset: img.getAttribute("srcset"),
    sizes: img.getAttribute("sizes"), alt: img.getAttribute("alt") };
  const binding = { img, field, eventKey: component.question_key || field, rows, original };
  bindings.set(img, binding);
  showStoredAnswer(binding, engine.answers());
}

const cropBox = ".lg-image-block[data-lg-picture-crop]";
const edgeBox = ".lg-image-block[data-lg-picture-edge]";
const focusBox = ".lg-image-block[data-lg-picture-focus]";

export function installPictureStyles(): void {
  if (document.getElementById("lg-picture-crop")) return;
  const sheet = document.createElement("style");
  sheet.setAttribute("id", "lg-picture-crop");
  // Match the media by selector so a moving image or a video replacing its
  // poster receives the same treatment, whichever pack decorates first.
  sheet.textContent =
    `${cropBox},${edgeBox}{box-sizing:border-box;width:100%;max-width:100%;min-width:0}` +
    `${edgeBox} :is(img,video):not([hidden]){display:block;width:100%!important;max-width:100%;height:auto;max-height:none!important}` +
    `${cropBox}{aspect-ratio:var(--lg-picture-ratio,auto);overflow:hidden}` +
    `${cropBox} :is(img,video):not([hidden]){display:block;width:100%!important;height:100%;max-width:100%;max-height:none!important;object-fit:cover!important}` +
    `${focusBox} :is(img,video){object-position:var(--lg-picture-focus)}` + handFocusCss;
  document.head.appendChild(sheet);
}

export function installStoredPictureStyles(): void {
  if (document.querySelector([cropBox, focusBox, edgeBox].join(","))) installPictureStyles();
}

const observedPictures = new WeakSet<HTMLElement>();

function decoratePicture(host: HTMLElement, picture: PictureSettings): void {
  const { crop, edge_to_edge } = picture;
  if (crop || picture.crop_to || edge_to_edge) installPictureStyles();
  if (edge_to_edge) host.setAttribute("data-lg-picture-edge", "");
  const gravity = picture.crop_to ?? crop?.focus;
  if (gravity) {
    host.setAttribute("data-lg-picture-focus", "");
    host.style.setProperty("--lg-picture-focus", picturePosition(gravity));
  }
  if (!crop?.w || !crop.h) return;
  const { w, h } = crop;
  host.setAttribute("data-lg-picture-crop", "");
  if (observedPictures.has(host) || host.style.getPropertyValue("--lg-picture-ratio")) return;
  // The existing srcset is scaled proportionally. Its decoded dimensions
  // give the same crop shape without fetching the full-size original.
  function sizeBox() {
    if (picture.per_answer?.length && host.style.getPropertyValue("--lg-picture-ratio")) return;
    const video = host.querySelector("video");
    const img = host.querySelector("img");
    const width = video?.videoWidth || img?.naturalWidth;
    const height = video?.videoHeight || img?.naturalHeight;
    if (width && height) host.style.setProperty("--lg-picture-ratio", `${width * w} / ${height * h}`);
  }
  observedPictures.add(host);
  host.addEventListener("load", sizeBox, true);
  host.addEventListener("loadedmetadata", sizeBox, true);
  sizeBox();
}

const GRADIENT = "background:linear-gradient(180deg,var(--lg-dyn-role-text_primary,var(--lg-text)),transparent 35%,transparent 65%,var(--lg-dyn-role-text_primary,var(--lg-text)))";
// T9 Theme card: a rounded panel in the theme's card colour, radius and small
// shadow, hugging the content (live screen 41 caption pill).
const CARD = "justify-self:center;margin:var(--lg-space-md,1rem);padding:var(--lg-space-sm,.75rem) var(--lg-space-md,1rem);"
  + "background:var(--lg-dyn-role-card_background,var(--lg-card,#fff));border-radius:var(--lg-radius-lg,14px);box-shadow:var(--lg-shadow-sm,none)";

// The container's first own picture becomes the background. Its other parts
// stay in authored order on top, over a gradient made from the theme text colour.
export const pictureHooks: Partial<LgDynHooks> = {
  boot(api) {
    for (const binding of bindings.values()) showAnswer(binding, undefined);
    bindings.clear();
    engine = api;
  },
  answer(key, value) {
    for (const binding of bindings.values()) {
      if (key === binding.eventKey) showAnswer(binding, value);
    }
  },
  screenEnter() {
    if (!engine || !bindings.size) return;
    const answers = engine.answers();
    for (const binding of bindings.values()) showStoredAnswer(binding, answers);
  },
  decorateComponent(comp: PictureComponent, host) {
    const settings = comp.dyn?.picture;
    if (comp.type === "ImageBlock" && settings) {
      decoratePicture(host, settings);
      if (settings.picture_changes && settings.per_answer) bindAnswerPicture(host, settings.per_answer);
    }
    const over = comp.dyn?.over_picture;
    // Nobody chose the first picture (presets.ts sayEmptyFirstPicture): the parts stay as they are, with nothing behind them.
    if (over?.picture !== "first" || host.hasAttribute("data-lg-first-picture")) return;
    const part = "[data-component-type],[data-lg-dyn]";
    const picture = Array.from(host.querySelectorAll<HTMLElement>('[data-component-type="ImageBlock"]'))
      .find(el => el.parentElement?.closest(part) === host);
    if (!picture || picture.closest("[data-lg-picture-background]")?.parentElement?.parentElement === host) return;
    const slot = picture.parentElement?.classList.contains("lg-el") ? picture.parentElement : picture;
    const row = slot.parentElement;
    const frame = document.createElement("div");
    const content = document.createElement("div");
    frame.style.cssText = "display:grid;grid-column:1/-1;isolation:isolate;width:100%;min-width:0;gap:inherit;overflow:clip;border-radius:inherit";
    slot.style.gridArea = "1/1";
    slot.setAttribute("data-lg-picture-background", "");
    frame.appendChild(slot);
    if (row?.classList.contains("lg-el-row") && !row.children.length) row.remove();
    // T9: a picked place or backing puts the parts in an inner box that sits
    // at the top, middle or bottom; Top with no backing keeps today's layout.
    const card = over.backing === "card";
    const inner = over.place || card ? document.createElement("div") : content;
    while (host.firstChild) inner.appendChild(host.firstChild);
    content.setAttribute("data-lg-picture-content", "");
    content.style.cssText = "grid-area:1/1;position:relative;gap:inherit;" + (inner === content ? GRADIENT : "display:grid;min-width:0;" + (card ? "" : GRADIENT));
    if (inner !== content) {
      inner.setAttribute(card ? "data-lg-picture-card" : "data-lg-picture-place", "");
      inner.style.cssText = `align-self:${over.place === "bottom" ? "end" : over.place === "middle" ? "center" : "start"};min-width:0;gap:inherit;` + (card ? CARD : "");
      content.appendChild(inner);
    }
    if (!host.classList.contains("lg-card-panel")) inner.className = host.className;
    for (const key of ["data-direction", "data-align", "data-ratio", "data-mobile", "data-sizing"]) {
      const value = host.getAttribute(key);
      if (value) inner.setAttribute(key, value);
    }
    const image = picture.querySelector("img");
    if (image) {
      Object.assign(image.style, { width: "100%", height: "100%" });
      if (!image.style.getPropertyPriority?.("object-fit")) image.style.objectFit = "cover";
    }
    frame.appendChild(content);
    host.appendChild(frame);
  },
};
