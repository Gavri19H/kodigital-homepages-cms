import type { ControlId } from "../../types";

// Shared reason rows of part-picture (moved from spec/pending.ts). The slice that binds a control deletes its row here
// in the same commit.
export const ROWS: Readonly<Record<ControlId, string>> = {
  "part-picture/content/show": "NEEDS: one source editor for Site logo (props.source) and Video / Moving picture (props.dyn.media), including the video file.",
  "part-picture/content/create-with-ai/make": "NEEDS: L6b-18 picture sets in the shared AI picker. Sets currently require answer rows.",
  "part-picture/content/create-with-ai/pictures-in-the-set": "NEEDS: L6b-18 set count in the shared AI picker. Its count comes from answer choices.",
  "part-picture/content/create-with-ai/shape": "NEEDS: L6b-18 shape selection in the shared AI picker. Its square size is read-only.",
  "part-picture/content/crop": "NEEDS: L1-G4-2 / K6b-08 crop and focus editor in the shared picker.",
  "part-picture/content/picture-changes-with-an-answer": "NEEDS: L6b-20 / K6b-09 in the ImageBlock picture validator.",
  "part-picture/content/picture-for-each-answer": "NEEDS: L6b-20 / K6b-10 and L4-03b for picked answer and media rows.",
  "part-picture/content/video-and-moving-picture/sound-off-plays-by-itself": "NEEDS: a stored sound and autoplay choice. Videos always play muted.",
  "part-picture/style/height": "NEEDS: the pixel measurement for Custom (drag the edge).",
  "part-picture/style/shadow": "NEEDS: L6b-20 / K6b-11 in the ImageBlock picture validator.",
  "part-picture/action/on-tap": "NEEDS: a button_action target editor for ImageBlock. Open a link requires links.other and Open a pop-up requires popup.",
};
