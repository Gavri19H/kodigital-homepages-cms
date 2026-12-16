import { escapeHtml } from "../../../../editor/sanitize";
import type { LeadgenChoice } from "../../components/content-schema";
import { validStyles } from "../exact-style/css";
import { record } from "../exact-style/fields";
import { isChoiceType } from "./shared/answer-label";

// Multi-select has no classic badge field. Only an authored badge style
// opts the stored answers into this extra markup, in display order.
export function exactMultiChoiceBadges(exact: unknown, choices: readonly LeadgenChoice[]) {
  if (!validStyles(exact, "part") ||
      !(exact["part-multi-select"]?.badge || exact["part-answers-table"]?.badge)) return;
  return choices.map(({ badge }) => typeof badge === "string" && badge
    ? `<span class="lg-card-badge">${escapeHtml(badge)}</span>` : "");
}

export function needsAnswerPack(exact: unknown, node: Record<string, unknown>) {
  const dyn = record(node.props) && node.props.dyn;
  if (!record(dyn) || !validStyles(exact, "part")) return;
  if (dyn.after_answer && exact["part-answer-toast"]) return true;
  if (dyn.units && exact["part-number"]?.suffix) return true;
  if (dyn.choice_units && Object.values(exact).some(roles => roles.units || roles.unit || roles.pickedUnit)) return true;
}

// Grid item percentages normally refer to one cell. Express a share of the
// usable row as a share of one track and let the grid subtract its own gaps.
// For example, 50% fills two equal tracks, 40% fills 80% of each of two.
function tracks(value: unknown) {
  if (typeof value !== "string" || !value.endsWith("%")) return;
  const percent = parseFloat(value);
  if (!percent) return;
  const count = Math.min(100, Math.max(1, Math.floor(100 / percent)));
  return { count, width: percent * count };
}

export function answerLayout(exact: unknown, node: Record<string, unknown>, html: string, classic?: boolean) {
  if (classic || !isChoiceType(node.type) || !validStyles(exact, "part")) return html;
  const cards = Object.values(exact).find(roles => roles.answer)?.answer;
  if (!cards) return html;
  const phone = tracks(cards.width);
  const desktop = tracks(cards.widthDesktop);
  if (!phone && !desktop) return html;

  // Scope both breakpoints together so two grids with different desktop
  // overrides can share a page. Only validated numeric lengths enter CSS.
  const key = [phone?.count, phone?.width, desktop?.count, desktop?.width, cards.widthDesktop ? 1 : 0].join("-");
  const root = '[data-lg-exact][data-lg-row-share="' + key + '"]';
  const item = root + " > button:is([data-lg-choice],[data-lg-vslot],[data-lg-other-trigger])";
  function rules(plan: NonNullable<typeof phone>) {
    return root + "{grid-template-columns:repeat(" + plan.count + ",minmax(0,1fr))!important}" +
      item + "{grid-column:auto!important;width:" + plan.width + "%!important;justify-self:center}";
  }
  const base = phone ? rules(phone) : "";
  const css = (base && cards.widthDesktop ? "@media(width < 640px){" + base + "}" : base) +
    (desktop ? "@media(min-width:640px){" + rules(desktop) + "}" : "");
  return html.replace(/ data-component-type="/, ' data-lg-row-share="' + key + '"$&') +
    "<style>@layer lg-part{" + css + "}</style>";
}
