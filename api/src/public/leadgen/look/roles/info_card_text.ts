// Look role "info_card_text" (draw-api v1 §5; §10 CR-S4-2): the words of the text parts an author puts INSIDE a card.
// The card's children are drawn by their own renderers (components/presets.ts renderCardPanel :5713, children :5737),
// with the same classes as outside a card, so each element is `within: "info_card"` (written
// `:where(.lg-card-panel) <selector>`), on part-card: a text look for one card is stored on the card's node
// (node.look.info_card_text, CR-S4-2). Selectors verified in today's code (components/presets.ts):
// Text part heading `h2.lg-text-heading` (renderTextBlockHeading :5198); body `p.lg-text-body` (renderTextBlockBody
// :5223, icon list :5220); screen headline `h1.lg-headline` (renderQuestionHeadline :1294); sub-headline
// `p.lg-subheadline` (renderSubheadline :1316); legal note `div.lg-legal` (renderLegalNote :5086, Text legal :5268).
// Dispatch: renderComponent :6181 / :6183 / :6270 / :6272. Not the kicker `.lg-category` (chip) or Text helper
// `.lg-helper` (:5252, shared with question helpers :5061). No state: these texts have no state markup.
import type { RoleDef } from "../roles";

const HEADING = "h2.lg-text-heading";
const BODY = "p.lg-text-body";
const HEADLINE = "h1.lg-headline";
const SUBHEADLINE = "p.lg-subheadline";
const LEGAL = "div.lg-legal";

export const role: RoleDef = {
  id: "info_card_text", label: "Info card text", owner: "S4",
  elements: [
    { part: "part-card", selector: HEADING, within: "info_card" },
    { part: "part-card", selector: BODY, within: "info_card" },
    { part: "part-card", selector: HEADLINE, within: "info_card" },
    { part: "part-card", selector: SUBHEADLINE, within: "info_card" },
    { part: "part-card", selector: LEGAL, within: "info_card" },
  ],
};
