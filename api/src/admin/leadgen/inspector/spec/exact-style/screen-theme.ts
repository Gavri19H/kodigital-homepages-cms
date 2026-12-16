import type { Presets } from "./groups";

const placement = { "more-placement/width-in-its-row": "width", "more-placement/height": "height" };
const popup = {
  panel: { size: placement, box: { "panel-colour": "background" } },
};

export const presets: Presets = {
  "screen-settings": {
    header: { size: { "/look/header": "dimensions" } },
    logo: { size: { "/look/logo": "dimensions" } },
    band: { size: { "/look/logo-alignment": "align" } },
    back: { size: { "/look/back-button": "dimensions" } },
    counter: { text: { "/look/counter": "size" } },
    progress: { size: { "/look/progress": "dimensions" } },
    background: { box: { "/look/background": "background" } },
  },
  "theme-frame": {
    background: { box: { "/background/colour": "background" } },
    column: { size: { "/background/content-area/width-on-desktop": "width" } },
    card: { size: { "/background/content-area/padding": "padding" } },
    footer: { size: { "/footer/space-between-blocks": "gap" }, box: { "/footer/background": "background" } },
    footerText: { text: { "/footer/text-size": "size", "/footer/text": "colour" } },
    footerLink: { text: { "/footer/links": "colour" } },
  },
  "theme-header": {
    header: { size: { "/header/header-row-height": "height" }, box: { "/header/header-background": "background" } },
    band: { size: { "/header/alignment": "align" } },
    logo: { size: { "/header/logo-size": "dimensions" } },
  },
  "theme-progress": {
    progress: { size: {
      "/look/width": "width", "/look/alignment": "align", "/look/sticky-row-minimum-height": "minHeight",
      "/look/space-above-sticky-row": "above",
    } },
    track: { size: { "/look/thickness": "height" }, box: { "/look/track-same-colour-as-chart-colours-track": "background" } },
    fill: { box: { "/look/colour": "background" } },
  },
  "theme-popups": {
    panel: {
      size: { "/pop-up-frame/width-on-desktop": "width" },
      box: { "/pop-up-frame/corners": "corners", "/pop-up-frame/shadow": "shadow", "/pop-up-frame/panel-colour": "background" },
    },
    close: { size: { "/pop-up-frame/close-button": "dimensions" } },
  },
  "part-popup": { ...popup, close: { size: { "close-button": "dimensions" } } },
  "part-exit-offer": popup,
  "part-picture": {
    root: { size: { width: "width", height: "height", alignment: "align" },
      box: { shadow: "shadow", border: "border" } },
    picture: { box: { corners: "corners" }, picture: { fit: "fit" } },
  },
  "part-card": {
    root: {
      size: { width: "width", "more-placement/height": "height",
        "inner-space": "padding", "more-placement/alignment": "align" },
      box: { corners: "corners", shadow: "shadow", "card-colour": "background", border: "border", "border-width": "borderWidth" },
    },
  },
  "part-group": {
    root: { size: { ...placement, "space-between-parts": "gap" }, box: { background: "background" } },
  },
  "part-columns": { root: { size: { ...placement, "space-between-parts": "gap" } } },
  "part-grid": { root: { size: { ...placement, "space-between-tiles": "gap" } } },
  "part-foldout": {
    root: { size: placement },
    toggle: { text: { "title-size": "size", "title-weight": "weight" }, box: { "line-colour": "border" } },
  },
  "part-scratch": {
    root: { size: { size: "dimensions" } },
    cover: { box: { "cover-colour": "background" } },
  },
};
