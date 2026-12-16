import { rows } from "./model";

export const DONE = true;
// The Button's four looks share one owner and one set of controls, even
// for Text link. The two stores and the two answers are independent.
export const buttons = rows("buttons", {
  "part-button": { group: "root disabled", text: "buttonLabel small", icon: "icon", box: "spinner" },
  "part-get-app": { container: "root", group: "badge ios android rating", text: "open", icon: "icon stars" },
  "part-yes-no": { container: "root", group: "answer yes no picked" },
  "part-sticky": { group: "root" },
  "screen-settings": { group: "continue pinnedButton", container: "continueArea" },
}, {
  "part-button/buttonLabel/size": { id: "part-button/style/label-size", path: "props.dyn.button_look.label_px" },
  "part-button/root/capitals": { id: "part-button/style/letters", path: "props.dyn.button_look.letters" },
  "part-button/root/align": { id: "part-button/style/more-style/alignment", path: "props.dyn.button_style.align" },
  "part-yes-no/root/align": { id: "part-yes-no/style/alignment", path: "layout.align" },
});
