import type { LgComponentConfig } from "../../../runtime/state";
import type { LgDynHooks } from "../../client/hooks";

type PictureComponent = LgComponentConfig & {
  dyn?: {
    picture?: PictureSettings;
    over_picture?: { picture?: "first"; place?: "middle" | "bottom"; backing?: "card" };
  };
};

interface PictureSettings {
  crop?: { w?: number; h?: number; focus?: { x: number; y: number } };
  edge_to_edge?: true;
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
    `${focusBox} :is(img,video){object-position:var(--lg-picture-focus)}`;
  document.head.appendChild(sheet);
}

export function installStoredPictureStyles(): void {
  if (document.querySelector([cropBox, focusBox, edgeBox].join(","))) installPictureStyles();
}

const observedPictures = new WeakSet<HTMLElement>();

function decoratePicture(host: HTMLElement, picture: PictureSettings): void {
  const { crop, edge_to_edge } = picture;
  installPictureStyles();
  if (edge_to_edge) host.setAttribute("data-lg-picture-edge", "");
  if (crop?.focus) {
    host.setAttribute("data-lg-picture-focus", "");
    host.style.setProperty("--lg-picture-focus", `${crop.focus.x * 100}% ${crop.focus.y * 100}%`);
  }
  if (!crop?.w || !crop.h) return;
  const { w, h } = crop;
  host.setAttribute("data-lg-picture-crop", "");
  if (observedPictures.has(host) || host.style.getPropertyValue("--lg-picture-ratio")) return;
  // The existing srcset is scaled proportionally. Its decoded dimensions
  // give the same crop shape without fetching the full-size original.
  function sizeBox() {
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
  decorateComponent(comp: PictureComponent, host) {
    if (comp.type === "ImageBlock" && comp.dyn?.picture) decoratePicture(host, comp.dyn.picture);
    const over = comp.dyn?.over_picture;
    if (over?.picture !== "first") return;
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
    if (image) Object.assign(image.style, { width: "100%", height: "100%", objectFit: "cover" });
    frame.appendChild(content);
    host.appendChild(frame);
  },
};
