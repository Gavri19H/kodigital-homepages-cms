import { cardLookShapesOption } from "../../../../admin/leadgen/dynamic/l5/card-look-ui";
import { numberLookShapesOption, toastThemeSection } from "../../../../admin/leadgen/dynamic/l5/looks-ui";
import { motionInspectorGroup } from "../../../../admin/leadgen/dynamic/l5/motion-inspector";
import { motionThemeTab } from "../../../../admin/leadgen/dynamic/l5/theme-tab";
import { timelineInspectorGroup } from "../../../../admin/leadgen/dynamic/l5/timeline";
import {
  registerDynInspectorGroup, registerDynThemeShapesOption, registerDynThemeTab, registerDynThemeTabSection,
} from "../../../../admin/leadgen/dynamic/slots";
import { registerDynOptionGroup, registerDynThemeGroup } from "../registry";
import { cardLookGroup } from "./card-look";
import { numberLookGroup, toastGroup } from "./looks";
import { motionOptionGroup } from "./motion-option";
import { motionThemeGroup } from "./theme-motion";

export function register(): void {
  registerDynThemeGroup(motionThemeGroup);
  registerDynThemeGroup(cardLookGroup);
  registerDynThemeGroup(toastGroup);
  registerDynThemeGroup(numberLookGroup);
  registerDynThemeTab(motionThemeTab);
  registerDynThemeTabSection(toastThemeSection);
  registerDynThemeShapesOption(cardLookShapesOption);
  registerDynThemeShapesOption(numberLookShapesOption);
  registerDynOptionGroup(motionOptionGroup);
  registerDynInspectorGroup(motionInspectorGroup);
  registerDynInspectorGroup(timelineInspectorGroup);
}
