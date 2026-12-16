import type { LgComponentConfig } from "../../../runtime/state";
import type { LgDynRuntime } from "../../client/hooks";
import { EVENT_DYN_VARS } from "../../shared/actions";

declare const window: Window & { __LG_DYN__?: LgDynRuntime };

function drawImage(ctx: CanvasRenderingContext2D, image: HTMLImageElement, style: CSSStyleDeclaration,
  width: number, height: number) {
  const sx = width / image.naturalWidth, sy = height / image.naturalHeight;
  const fit = style.objectFit;
  const scale = fit === "none" ? 1 : fit === "scale-down" ? Math.min(1, sx, sy)
    : fit === "contain" ? Math.min(sx, sy) : Math.max(sx, sy);
  const w = fit === "fill" ? width : image.naturalWidth * scale;
  const h = fit === "fill" ? height : image.naturalHeight * scale;
  const [x = 50, y = 50] = style.objectPosition.split(" ").map(parseFloat);
  ctx.drawImage(image, (width - w) * x / 100, (height - h) * y / 100, w, h);
}

function caption(ctx: CanvasRenderingContext2D, style: CSSStyleDeclaration, raw: string, width: number, height: number) {
  const size = parseFloat(style.fontSize);
  ctx.font = style.fontWeight + " " + size + "px " + style.fontFamily;
  ctx.letterSpacing = style.letterSpacing === "normal" ? "0px" : style.letterSpacing;
  ctx.fillStyle = style.color;
  const align = style.textAlign;
  ctx.textAlign = align === "left" || align === "right" ? align : "center";
  ctx.textBaseline = "middle";
  const x = width * (align === "left" ? .1 : align === "right" ? .9 : .5);
  const line = parseFloat(style.lineHeight) || size * 1.25;
  const text = style.textTransform === "uppercase" ? raw.toUpperCase()
    : style.textTransform === "lowercase" ? raw.toLowerCase()
    : style.textTransform === "capitalize" ? raw.replace(/(^|\s)\S/gu, word => word.toUpperCase()) : raw;
  const rows: string[] = [];
  for (const word of text.split(/\s+/)) {
    const prior = rows[rows.length - 1];
    const next = prior + " " + word;
    if (prior && ctx.measureText(next).width <= width * .8) rows[rows.length - 1] = next;
    else rows.push(word);
  }
  rows.forEach((row, i) => ctx.fillText(row, x, height / 2 + (i - (rows.length - 1) / 2) * line));
}

// The stock scratch pack owns gestures, reveal actions, pattern and resize.
// It resets the canvas dimensions on every full repaint. Composite the image
// behind its pattern and the caption above it, on that same erasable bitmap.
export function prepareCover(host: HTMLElement, options: { cover: string; text?: string }, component: LgComponentConfig) {
  const raw = options.text;
  let image: HTMLImageElement | null = null;
  if (options.cover === "picture") {
    const part = "[data-component-type],[data-lg-dyn]";
    const picture = Array.from(host.querySelectorAll<HTMLElement>('[data-component-type="ImageBlock"]'))
      .find(el => el.parentElement?.closest(part) === host);
    image = picture?.querySelector("img") ?? null;
    if (!picture || !image) return false;
    image.loading = "eager";
    (picture.parentElement?.classList.contains("lg-el") ? picture.parentElement : picture).hidden = true;
    host.style.setProperty("--lg-dyn-role-exact-image", "transparent");
    options.cover = "exact-image";
  }
  if (!raw && !image) return false;
  delete options.text;
  let base: HTMLCanvasElement | undefined;
  let canvas: HTMLCanvasElement | null = null;
  const variable = raw?.includes("{{");
  function redraw() {
    if (!canvas || !base || canvas.hasAttribute("data-lg-scratch-revealed")) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const ratio = window.devicePixelRatio || 1;
    const w = canvas.width / ratio, h = canvas.height / ratio;
    const style = getComputedStyle(canvas);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.globalCompositeOperation = "source-over";
    ctx.clearRect(0, 0, w, h);
    if (image) {
      ctx.fillStyle = host.style.getPropertyValue("--lg-dyn-role-exact-cover") ||
        style.getPropertyValue("--lg-dyn-role-surface_wash").trim() || "white";
      ctx.fillRect(0, 0, w, h);
      if (image.naturalWidth) drawImage(ctx, image, style, w, h);
    }
    ctx.drawImage(base, 0, 0, w, h);
    if (raw) {
      const text = variable ? window.__LG_DYN__?.c("formatText", raw, component) ?? raw : raw;
      canvas.setAttribute("aria-label", text || "Scratch to reveal");
      caption(ctx, style, text, w, h);
    }
  }
  const observer = new MutationObserver(records => {
    const current = host.querySelector<HTMLCanvasElement>(":scope > canvas[data-lg-scratch-cover]");
    if (!current || !current.width || !current.height) return;
    if (current.hasAttribute("data-lg-scratch-revealed")) {
      observer.disconnect();
      image?.removeEventListener("load", redraw);
      if (variable) window.removeEventListener(EVENT_DYN_VARS, redraw);
      base = undefined;
      return;
    }
    if (current === canvas && !records.some(r => r.target === current)) return;
    if (current !== canvas) {
      canvas = current;
      Object.assign(canvas.style, { objectFit: "cover", textAlign: "center", fontSize: "1.25em", fontWeight: "700",
        lineHeight: "1.25", color: "var(--lg-dyn-role-button_primary_text,white)" });
      // Late assets cannot overwrite a stroke. Only the stock pack resetting
      // the bitmap and its hit map together can start a fresh cover.
      canvas.addEventListener("pointerdown", () => { base = undefined; }, { capture: true });
    }
    base = document.createElement("canvas");
    base.width = canvas.width;
    base.height = canvas.height;
    base.getContext("2d")?.drawImage(canvas, 0, 0);
    redraw();
  });
  observer.observe(host, { childList: true, subtree: true, attributeFilter: ["width", "height", "data-lg-scratch-revealed"] });
  image?.addEventListener("load", redraw);
  if (variable) window.addEventListener(EVENT_DYN_VARS, redraw);
  return true;
}
