import { registerDynSectionField, type DynSectionFieldDef } from "../registry";
import { varsOption } from "./vars-option";

export const sectionVarsField: DynSectionFieldDef = {
  lane: "l1",
  key: "vars_section",
  packs: ["l1"],
  validate: value => varsOption.validate(value, {}),
  project: value => varsOption.project(value, {}),
};

export function registerL1SectionVars(): void {
  registerDynSectionField(sectionVarsField);
}
