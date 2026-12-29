import type { LgDynHooks } from "../../client/hooks";

export function nextIndexes(all: number[], current: number, count = 2): number[] {
  return all.filter(index => index > current).sort((a, b) => a - b).slice(0, Math.max(0, count));
}

const comment = /\/\*(?:[^*]|\*(?!\/))*\*\//.source;
const spacing = String.raw`(?:\s|${comment})*`;
const quoted = /"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/.source;
const escape = /\\(?:(?:[\da-f]{6}|[\da-f]{1,5}(?![\da-f]))(?:\r\n|[ \t\r\n\f])?|[^\da-f\r\n\f])/.source;
// Consume whole URL tokens and strings so semicolons in them do not end a declaration.
const tokens = new RegExp(
  String.raw`(?:^|;)${spacing}(background-image)${spacing}:|;|${comment}|\burl\(\s*(${quoted}|(?:${escape}|[^\s"'()\\])+)\s*\)|${quoted}`,
  "gis",
);

function decodeCssUrl(value: string): string {
  const url = value.startsWith('"') || value.startsWith("'") ? value.slice(1, -1) : value;
  return url.replace(/\\(?:([\da-f]{1,6})(?:\r\n|[ \t\r\n\f])?|\r\n|[\r\n\f]|(.))/gi, (_, hex?: string, char?: string) => {
    if (!hex) return char ?? "";
    const code = parseInt(hex, 16);
    return String.fromCodePoint(code > 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff) ? code : 0xfffd);
  }).trim();
}

export function cssUrls(styleText: string): string[] {
  const urls: string[] = [];
  let inBackground = false;
  let token: RegExpExecArray | null;
  while ((token = tokens.exec(styleText))) {
    if (token[1]) inBackground = true;
    else if (token[0] === ";") inBackground = false;
    else if (inBackground && token[2]) {
      const url = decodeCssUrl(token[2]);
      if (url) urls.push(url);
    }
  }
  return urls;
}

const warmed = new Set<string>();

function warm(url: string): void {
  if (!url || warmed.has(url)) return;
  try {
    const image = new Image();
    image.decoding = "async";
    image.fetchPriority = "low";
    image.src = url;
    warmed.add(url);
  } catch {
    // Prefetch is optional and must not interrupt a screen change.
  }
}

function warmBackground(el: Element): void {
  cssUrls(el.getAttribute("style") ?? "").forEach(warm);
}

function warmNextScreens(current: number): void {
  try {
    if ((navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData) return;
    const sections = new Map<number, Element>();
    document.querySelectorAll("[data-lg-section][data-lg-index]").forEach(section => {
      sections.set(Number(section.getAttribute("data-lg-index")), section);
    });
    for (const index of nextIndexes(Array.from(sections.keys()), current)) {
      const section = sections.get(index);
      if (!section) continue;
      section.querySelectorAll('img[loading="lazy"]').forEach(img => img.setAttribute("loading", "eager"));
      section.querySelectorAll("video[poster]").forEach(video => warm(video.getAttribute("poster")?.trim() ?? ""));
      warmBackground(section);
      section.querySelectorAll("[style]").forEach(warmBackground);
    }
  } catch {
    // Leave screen navigation alone if the browser cannot prefetch.
  }
}

// A picture is published with sizes="100vw", so without a limit it is as wide
// as the window and pushes the page sideways. Keep it inside its column. This
// pack loads only for quotes that use a dynamic feature.
export const imageFitCss = ".lg-image-block{max-width:100%}.lg-image-block-img{max-width:100%}";

function installImageFit(): void {
  if (document.getElementById("lg-l3-image-fit")) return;
  const style = document.createElement("style");
  style.setAttribute("id", "lg-l3-image-fit");
  style.textContent = imageFitCss;
  (document.head ?? document.documentElement).appendChild(style);
}

// This pack boots on every dynamic page. Keep focus itself for accessible
// navigation, but distinguish keyboard use from the engine's automatic focus.
function markKeyboard(event: Event): void {
  const root = document.getElementById("lg-funnel-root");
  if (event.type === "keydown") root?.setAttribute("data-lg-keyboard", "");
  else root?.removeAttribute("data-lg-keyboard");
}

export const prefetchHooks: Partial<LgDynHooks> = {
  boot() {
    installImageFit();
    document.addEventListener?.("keydown", markKeyboard, true);
    document.addEventListener?.("pointerdown", markKeyboard, true);
  },
  screenEnter(current) {
    // The media pack can add video posters later in the same synchronous boot.
    queueMicrotask(() => {
      const screen = Array.from(document.querySelectorAll("[data-lg-section][data-lg-index]"))
        .find(section => Number(section.getAttribute("data-lg-index")) === current);
      const pictures = Array.from(screen?.querySelectorAll<HTMLImageElement>("img") ?? []).filter(img => img.complete === false && (img.currentSrc || img.src || img.srcset));
      const warm = () => warmNextScreens(current);
      if (!pictures.length) return warm();
      let pending = pictures.length;
      for (const picture of pictures) {
        const settled = () => {
          picture.removeEventListener("load", settled);
          picture.removeEventListener("error", settled);
          if (!--pending) warm();
        };
        picture.addEventListener("load", settled);
        picture.addEventListener("error", settled);
      }
    });
  },
};
