// Look role "legal_text" (draw-api v1 §5): the fine-print legal note. Selectors verified in today's code
// (components/presets.ts): renderLegalNote `div.lg-legal` :5086 (LegalNote, catalogue part-legal) and
// renderTextBlockLegal `div.lg-legal` :5268 (a Text part, TextBlock, whose role is Legal; the editor opens a stored one
// as part-legal, parts-content.ts typeMap "TextBlock?props.role=legal"). The newer engine's legal lane
// (dynamic/legal/index.ts) keeps this root and only adds root attributes and inline links / paragraphs inside it, so the
// note's text is still drawn by `div.lg-legal`. The tag keeps out the plan renewal line `small.lg-legal` (l9).
import type { RoleDef } from "../roles";

const NOTE = "div.lg-legal";

export const role: RoleDef = {
  id: "legal_text", label: "Legal text", owner: "S3",
  elements: [
    { part: "part-legal", selector: NOTE },
    { part: "part-text", selector: NOTE },
  ],
};
