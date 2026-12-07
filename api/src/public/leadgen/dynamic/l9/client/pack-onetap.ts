import type { LgDynRuntime } from "../../client/hooks";
import { addonChoices, addonPicker, renderOneTap, type OneTapHost } from "./onetap";
import { installOneTapStyle } from "./style";

declare const window: Window & { __LG_DYN__: LgDynRuntime };

window.__LG_DYN__.register("l9-onetap", {
  boot: installOneTapStyle,
  renderComponent(_comp, host) {
    const mount = (host as OneTapHost).l9OneTap;
    if (!mount) return false;
    mount({ choices: addonChoices, picker: addonPicker, render: renderOneTap });
    return true;
  },
});
