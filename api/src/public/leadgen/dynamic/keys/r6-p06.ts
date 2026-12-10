import { TRUST_DISPLAY_KEYS } from "../r6-p06/trust";
import type { KeyDef } from "./index";

const titleEntries = ["part-headline", "part-subheadline"];
export const KEYS_R6_P06: readonly KeyDef[] = [
  {
    id: "KR6-P06-01", record: "part", path: "props.dyn.title_appearance.size", owner: "4", status: "new",
    type: "enum: medium / large / extra_large (headline); small / medium / large (subheadline)",
    backs: titleEntries.map(entry => entry + "/style/size"),
  },
  {
    id: "KR6-P06-02", record: "part", path: "props.dyn.title_appearance.line", owner: "4", status: "new",
    type: "true (With a line under)", backs: ["part-headline/style/look"],
  },
  {
    id: "KR6-P06-03", record: "part", path: "props.dyn.title_appearance.word_styles", owner: "4", status: "new",
    type: "list of {words, how: bold / underlined}, up to 20 highlighted phrases",
    backs: titleEntries.flatMap(entry => ["btns-1", "highlighted"].map(id => entry + "/content/highlight-words/" + id)),
  },
  ...TRUST_DISPLAY_KEYS,
];
