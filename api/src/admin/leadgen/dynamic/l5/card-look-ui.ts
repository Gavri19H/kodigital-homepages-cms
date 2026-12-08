import { escapeHtml } from "../../../templates/layout";
import { funnelTokenRoleLabel, type ThemeRecord } from "../../../../public/leadgen/designs/theme";
import type { ThemeRecordDyn } from "../../../../public/leadgen/designs/theme-dyn";
import {
  CARD_LOOK_DEFAULTS, CARD_LOOK_OPTIONS, CARD_SELECTED_BAND_OPTIONS, CARD_SELECTED_DEFAULTS,
} from "../../../../public/leadgen/dynamic/l5/card-look";
import type { DynThemeShapesOption } from "../slots";
import { segmentedControl } from "./segmented-control";

const fields = [["picture", "Picture shape"], ["label", "Label style"]] as const;
const labels = {
  square: "Square", rounded: "Rounded", round: "Round", round_pop: "Round, picture rises above",
  plain: "Plain", pill: "Pill", band: "Band",
};

export const cardLookShapesOption: DynThemeShapesOption = {
  lane: "l5",
  key: "card_look",
  render(theme: ThemeRecord & ThemeRecordDyn) {
    const settings = theme.dyn?.card_look;
    const controls = fields.map(([name, legend]) => {
      const options = CARD_LOOK_OPTIONS[name];
      const current = options.find(option => option === settings?.[name]) ?? CARD_LOOK_DEFAULTS[name];
      return segmentedControl(name, legend, options, labels, current);
    });
    // The selected band colour is picked from the theme's own colours.
    const band = CARD_SELECTED_BAND_OPTIONS.find(option => option === settings?.selected_band) ?? CARD_SELECTED_DEFAULTS.selected_band;
    const bands = CARD_SELECTED_BAND_OPTIONS.map(option => {
      const text = option === "same" ? "Same as the band" : funnelTokenRoleLabel(option);
      return `<option value="${escapeHtml(option)}"${option === band ? " selected" : ""}>${escapeHtml(text)}</option>`;
    }).join("");
    const tick = settings?.selected_tick === true ? " checked" : "";
    controls.push(
      `<label class="form-group lg-l5-field" style="display:block"><span class="form-label">Selected band colour</span>` +
      `<select class="form-select" name="selected_band" aria-label="Selected band colour">${bands}</select></label>`,
      `<label class="form-group lg-l5-field" style="display:block"><input type="checkbox" name="selected_tick"${tick}> Tick on the selected card</label>`,
    );
    return `<fieldset class="lg-l5-section"><legend class="form-label">Card look</legend><p>For answer cards with photos</p>${controls.join("")}</fieldset>`;
  },
};
