import { alignment, native, rows } from "./model";

export const DONE = true;
const page = {
  group: "page column content card pinned trust footer", text: "disclosure footerText footerLink",
  box: "background", picture: "picture trustLogo footerLogo",
};
const header = { group: "header band back cta secure", text: "brand tagline counter", picture: "logo" };
const progress = { group: "progress bar step", box: "track fill", text: "label stepLabel selected", picture: "marker" };
const popup = { group: "panel action", box: "shade", text: "close title subtitle legal" };
const layout = { group: "root toggle body", illustration: "cover", text: "hint" };

export const screenTheme = rows("screen-theme", {
  "screen-settings": {
    group: [page.group, header.group, progress.group].join(" "),
    text: [page.text, header.text, progress.text].join(" "),
    box: page.box + " " + progress.box, picture: [page.picture, header.picture, progress.picture].join(" "),
  },
  "theme-frame": page, "theme-header": header, "theme-progress": progress, "theme-popups": popup,
  "part-popup": popup,
  "part-exit-offer": { ...popup, text: popup.text + " decline price" },
  "part-older": {
    group: "root back cta step panel autoAdvance", picture: "logo picture", box: "track fill",
    text: "brand secure icon label footerLink footerText trust disclosure details heading message",
  },
  "part-picture": { group: "root", picture: "picture", text: "caption" },
  "part-card": layout, "part-group": layout, "part-columns": layout, "part-grid": layout,
  "part-foldout": { group: "root toggle body" },
  "part-scratch": { group: "root", illustration: "cover", text: "hint" },
}, {
  ...alignment("picture"),
  ...alignment("card", "more-placement/alignment"),
  ...native("picture", "picture", "corners", "corners", "props.dyn.picture_radius_px"),
  ...native("card", "root", "borderWidth", "border-width", "props.dyn.card_detail.border_px"),
  ...native("group", "root", "gap", "space-between-parts", "props.gap_px"),
  ...native("foldout", "toggle", "size", "title-size", "props.dyn.display_details.title_size_px"),
});
