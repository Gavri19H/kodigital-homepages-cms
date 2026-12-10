// Dynamic lane "r6-p13" of full-editor slice P13. Register its components, option groups and option-group type
// extensions here (lane: "r6-p13"). Visitor packs go in ./client/pack[-name].ts (discovered by folder, no list).
import { registerDynSectionField, type DynIssue } from "../registry";
import { readExitOffer } from "./model";

export function register(): void {
  // The Exit offer's pop-up motion and report name (keys KR6-P13-12…14). The pack loads only on a section storing it.
  registerDynSectionField({
    lane: "r6-p13",
    key: "exit_offer",
    packs: ["r6-p13"],
    validate(value) {
      const issues: DynIssue[] = [];
      readExitOffer(value, issues);
      return issues;
    },
    project: value => readExitOffer(value),
  });
}
