import { previewStyles } from "./preview";
import { registerDynOptionGroup, registerDynThemeGroup, type DynIssue } from "../registry";
import { exactThemeCss, validStyles } from "./css";

function issues(value: unknown, owner: "part" | "theme"): DynIssue[] {
  return validStyles(value, owner) ? [] :
    [{ path: "", code: "invalid_exact_style", message: "Check the values under More style." }];
}

export function register() {
  // Already rendered in the shared server HTML. No copy in the visitor's
  // JSON and no runtime pack to download.
  registerDynOptionGroup({
    lane: "exact-style", key: "exact_style", forTypes: "*", packs: [],
    validate: value => issues(value, "part"),
    project: () => undefined,
    previewMarkup: previewStyles,
  });
  // Older picture controls wrote the same exact pixel axes. Only a new
  // edit opts a classic image into sizing the media as well as its box.
  registerDynOptionGroup({
    lane: "exact-style", key: "picture_pixels", forTypes: ["ImageBlock"], packs: [],
    validate: value => value === true || value === "width" || value === "height" ? [] :
      [{ path: "", code: "invalid_picture_pixels", message: "Check the picture size." }],
    project: () => undefined,
  });
  registerDynThemeGroup({
    lane: "exact-style", key: "exact_frame", serverOnly: true, defaults: {}, cssVars: () => ({}),
    validate: value => issues(value, "theme"),
    css: exactThemeCss,
  });
}
