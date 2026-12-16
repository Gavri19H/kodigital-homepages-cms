import { native, rows } from "./model";

export const DONE = true;
const tabs = { group: "strip slide track", text: "tab selectedTab arrow", box: "dots activeDot" };
const ranked = { group: tabs.group + " rankRow", text: tabs.text + " rankLabel rankValue", box: tabs.box + " rankFill" };
const stars = { group: "root stars", text: "star", illustration: "avatar", picture: "portrait", icon: "starIcon", box: "starFill" };
const plans = {
  group: "root list card chosen panel", text: "heading name price daily oldPrice unit cents badge ribbon note renewal",
  box: "radio selectedRadio", picture: "image",
};
const payment = {
  ...plans, group: plans.group + " summary item total method selectedMethod payment pay retry",
  text: plans.text + " itemLabel discount amount secure guarantee terms status error",
};

export const dynamicCharts = rows("dynamic-charts", {
  "part-loading-steps": { group: "root list step", text: "label status complete message icon", box: "track fill" },
  "part-ring-loader": { group: "root tick", text: "count message word icon caption", picture: "picture",
    box: "circle", line: "track", progress: "arc", point: "dot" },
  "part-line-chart": { group: "root", text: "count message running note callout", box: "plot", line: "grid goal edge", progress: "line",
    area: "area", rect: "band bubble", point: "dot firstDot lastDot moving halo", glyph: "axis points side zone" },
  "part-bars-chart": { group: "root chart item icon", text: "count message name value tick", box: "track fill", icon: "symbol" },
  "part-cycle": { group: "root", text: "count message middle word lit", box: "chart", line: "arrow", area: "head" },
  "part-scale": { group: "root chart", text: "count message title mark pill tick zone selected zoneMessage zoneHeading",
    box: "track block activeBlock remainder grid marker" },
  "part-rating": { ...stars, group: stars.group + " badge", text: stars.text + " score caption badgeName badgeScore laurel",
    icon: stars.icon + " badgeIcon", area: "leaves", line: "branch" },
  "part-reviews": { ...stars, group: stars.group + " " + tabs.group + " review", box: stars.box + " " + tabs.box,
    text: stars.text + " " + tabs.text + " copy name country date verified more" },
  "part-timer": { group: "root face digits slot", text: "digit separator before under", box: "track fill" },
  "part-in-page-progress": { group: "root steps item marker doneMarker currentMarker", text: "label doneLabel currentLabel word",
    box: "track fill connector doneConnector" },
  "part-plan-stages": { group: "root strip panel stage next", text: "tab selectedTab title detail duration selectedNumber",
    picture: "picture", box: "dot activeDot track fill" },
  "part-story": { group: tabs.group + " root scene bars", text: tabs.text + " copy", picture: "logo photo", box: tabs.box + " bar fill" },
  "part-slides": { ...tabs, group: tabs.group + " root" },
  "part-card": ranked, "part-group": ranked, "part-grid": ranked, "part-columns": ranked, "part-sticky": ranked,
  "part-beforeafter": { group: "root pair handle row", picture: "before after", text: "label caption chip hint value", box: "divider meter filled" },
  "part-table": { group: "root table row alternate", text: "heading cell label last", picture: "picture" },
  "part-plan-cards": plans, "part-checkout": payment,
  "part-addon-offer": { ...payment, group: payment.group + " add skip steps", text: payment.text + " line step stepMarker currentMarker",
    box: payment.box + " connector" },
}, {
  ...native("table rating", "root", "align", "alignment", "props.alignment"),
  ...native("loading-steps", "root", "align", "more-style/alignment", "props.align"),
  ...native("beforeafter", "label", "size", "label-size", "props.dyn.compare.label_size_px"),
  ...native("beforeafter", "chip", "size", "caption-size", "props.dyn.compare.caption_size_px"),
  ...native("addon-offer", "skip", "size", "skip-size", "props.addon_look.skip_size_px"),
});
