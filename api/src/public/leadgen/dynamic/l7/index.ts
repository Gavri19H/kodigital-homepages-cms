// L7 Pop-ups
import { registerDynInspectorGroup, registerDynQuoteTab, registerDynThemeTab } from "../../../../admin/leadgen/dynamic/slots";
import { listPopupsRoute } from "../../../../admin/leadgen/dynamic/l7/list-handler";
import { popupsQuoteTab } from "../../../../admin/leadgen/dynamic/l7/popups-tab";
import { removeNewPopupRoute } from "../../../../admin/leadgen/dynamic/l7/new-popup-handler";
import { getPopupSettingsRoute, putPopupSettingsRoute } from "../../../../admin/leadgen/dynamic/l7/settings-handlers";
import { showAsGroup } from "../../../../admin/leadgen/dynamic/l7/show-as";
import { popupsThemeTab } from "../../../../admin/leadgen/dynamic/l7/theme-tab";
import {
  registerDynAdminRoute, registerDynCloneStep, registerDynQuoteArea, registerDynSectionField, registerDynThemeGroup,
} from "../registry";
import { popupsCloneStep } from "./clone";
import { projectPopups, validatePopups, type PopupsSettings } from "./popups-model";
import { sheetField } from "./sheet";
import { popupsThemeGroup } from "./theme-popups";

export function register(): void {
  registerDynQuoteArea({
    lane: "l7", area: "popups", validate: validatePopups, project: projectPopups, packs: ["l7", "l7-triggers"],
    sections({ rules }: PopupsSettings) {
      return [...new Set(rules.map(rule => rule.popup))];
    },
  });
  registerDynCloneStep(popupsCloneStep);
  registerDynSectionField({
    lane: "l7", key: "display_mode", packs: ["l7"],
    validate: value => value === "screen" || value === "popup" || value === "header" ? [] : [
      { path: "", code: "invalid_display_mode", message: 'Choose "screen", "popup" or "header" for the display mode.' },
    ],
    project: value => value,
  });
  registerDynSectionField(sheetField);
  registerDynThemeGroup(popupsThemeGroup);
  registerDynThemeTab(popupsThemeTab);
  registerDynInspectorGroup(showAsGroup);
  registerDynQuoteTab(popupsQuoteTab);
  registerDynAdminRoute(listPopupsRoute);
  registerDynAdminRoute(getPopupSettingsRoute);
  registerDynAdminRoute(putPopupSettingsRoute);
  registerDynAdminRoute(removeNewPopupRoute);
}
