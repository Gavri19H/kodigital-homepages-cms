// Lane entry point. The target-level partMarkup hook only receives HTML
// and a marker. The option group hook also receives the authored lengths,
// including on plain grids with no answer presets.
import { validStyles } from "./exact-style/css";
import { register as registerStyles } from "./exact-style/index";
import { answerLayout, needsAnswerPack } from "./l2/exact-answers";
import { dynOptionGroups } from "./registry";

export function register() {
  registerStyles();
  const styles = dynOptionGroups().find(group => group.key === "exact_style")!;
  // Only elements created at runtime need a pack. Keep the style values on
  // the server and publish just the opt-in flag for these questions.
  styles.project = needsAnswerPack;
  // Play previews a raw unit without frame composition. Only that draft
  // pass sees the stored styles. The visitor gets the helper from its frame.
  styles.valuePacks = flag => flag === true ? ["l2-exact"] :
    validStyles(flag, "part") && Object.values(flag).some(roles => roles.cover) ? ["l3-exact-frame"] : [];
  const markup = styles.markup;
  styles.markup = (value, node, html, classic) =>
    answerLayout(value, node, markup?.(value, node, html, classic) ?? html, classic);
}
