import type { Presets } from "./groups";

const plans = {
  card: { size: { size: "dimensions" }, box: { corners: "corners" } },
  oldPrice: { text: { "old-price-colour": "colour" } },
  badge: { box: { "badge-colour": "background" } },
  ribbon: { box: { "ribbon-colour": "background" } },
};

export const presets: Presets = {
  "part-loading-steps": {
    root: { size: { "more-style/alignment": "align" } },
    label: { text: { "more-style/label-size": "size" } },
    track: { size: { "bar-thickness": "height" }, box: { "more-style/bar-ends": "corners" } },
    fill: { box: { "bar-colour": "background" } },
  },
  "part-ring-loader": {
    circle: { size: { size: "dimensions" } },
    track: { box: { "track-colour": "border" } },
    arc: { box: { "fill-colour": "border", "ring-thickness": "borderWidth" } },
    count: { text: { "number-size": "size", "number-weight": "weight", "number-colour": "colour" } },
  },
  "part-line-chart": {
    plot: { size: { height: "height" } },
    lastDot: { box: { "end-marker-colour": "background" } },
    bubble: { box: { "point-tag-colour": "background" } },
    running: { text: { "running-value-size": "size" } },
  },
  "part-bars-chart": {
    track: { size: { "bar-thickness": "dimensions" } },
  },
  "part-cycle": {
    chart: { size: { size: "dimensions" } },
    word: { box: { "pill-fill": "background", "pill-border": "border" } },
    lit: { text: { "lit-words": "colour" } },
    arrow: { box: { "line-colour": "border", "line-thickness": "borderWidth" } },
  },
  "part-scale": {
    track: { size: { thickness: "height" } },
    selected: { text: { "visitor-s-zone-label": "weight" } },
  },
  "part-rating": {
    root: { size: { alignment: "align" }, text: { size: "size" } },
    star: { box: { "star-colour": "background" } },
  },
  "part-reviews": {
    review: { box: { corners: "corners" } },
    star: { box: { "more-style/star-colour": "background" } },
  },
  "part-timer": {
    root: { size: { position: "position" } },
    face: { box: { background: "background" } },
    digits: { text: { size: "size", "digits-colour": "colour" } },
  },
  "part-in-page-progress": {
    marker: { size: { size: "dimensions" } },
    currentMarker: { box: { "current-step": "background" } },
    connector: { box: { "line-between-the-steps": "background" } },
  },
  "part-story": { copy: { text: { "text-size": "size" } } },
  "part-slides": {
    track: { size: { "space-between-slides": "gap" } },
    strip: { box: { "tab-track-colour": "background" } },
    selectedTab: { box: { "dot-and-tab-colour": "background" } },
  },
  "part-beforeafter": {
    pair: { size: { width: "width", "more-placement/height": "height" }, box: { corners: "corners" } },
    label: { text: { "label-size": "size", "label-weight": "weight" } },
    caption: { text: { "caption-size": "size", "caption-weight": "weight" } },
    handle: { box: { "handle-colour": "background" } },
  },
  "part-table": { table: { text: { "text-size": "size" }, size: { alignment: "align" } } },
  "part-plan-cards": plans,
  "part-checkout": {
    root: { size: { width: "width" } },
    discount: { text: { "discount-and-save-colour": "colour" } },
  },
  "part-addon-offer": {
    badge: { box: { "badge-colour": "background" }, text: { "badge-text-colour": "colour" } },
    add: { size: { "button-width": "width", "button-height": "height" },
      box: { "button-colour": "background", "button-corners": "corners" } },
    skip: { text: { "skip-colour": "colour", "skip-size": "size" } },
  },
};
