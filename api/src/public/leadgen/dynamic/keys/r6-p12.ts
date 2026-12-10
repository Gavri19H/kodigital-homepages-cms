import type { KeyDef } from "./index";

// Owner 4 is the inspector's motion-parts spec. Nothing in this slice seeds a library tile.
const timer = (n: string, group: string, field: string, type: string, control: string): KeyDef => ({
  id: "KR6-P12-" + n, owner: "4", record: "part-type:Timer", status: "new",
  path: "props.dyn." + group + "." + field, type, backs: ["part-timer/" + control],
});
const field = (n: string, part: "LoadingSteps" | "InPageProgress", path: string, type: string, control: string): KeyDef => ({
  id: "KR6-P12-" + n, owner: "4", record: `part-type:${part}`, status: "new", path, type,
  backs: [(part === "LoadingSteps" ? "part-loading-steps/" : "part-in-page-progress/") + control],
});
export const KEYS_R6_P12: readonly KeyDef[] = [
  timer("01", "timer_end", "action", "enum: go_screen / hide / message / restart", "action/at-zero"),
  timer("02", "timer_end", "message", "string", "action/message-at-zero"),
  timer("03", "timer_end", "screen", "section public id", "action/screen"),
  timer("04", "timer_face", "before", "string", "content/words-before"),
  timer("05", "timer_face", "under", "string", "content/words-under-the-digits"),
  timer("06", "timer_face", "format", "timer units", "content/show"),
  timer("07", "timer_face", "size", "enum: small / medium / large", "style/size"),
  timer("08", "timer_face", "separator", "enum: colon / words", "style/separator"),
  timer("09", "timer_face", "colour", "theme role", "style/digits-colour"),
  timer("10", "timer_face", "background", "theme role", "style/background"),
  field("11", "LoadingSteps", "props.bars.thickness", "enum: thin / medium / thick", "style/bar-thickness"),
  field("12", "LoadingSteps", "props.bars.order", "enum: sequence / together", "animation/bars-fill"),
  field("13", "LoadingSteps", "props.fill.counts", "enum: with_bar / off", "animation/the-counts"),
  field("14", "LoadingSteps", "props.label_size", "enum: small / medium", "style/more-style/label-size"),
  field("15", "LoadingSteps", "props.align", "enum: left / center", "style/more-style/alignment"),
  field("16", "InPageProgress", "props.labels", "enum: under / hidden", "style/labels"),
  field("17", "InPageProgress", "props.size", "enum: small / medium", "style/size"),
];
