// Dynamic lane "r6-p17" of full-editor slice P17. Register its components, option groups and option-group type
// extensions here (lane: "r6-p17"). Visitor packs go in ./client/pack[-name].ts (discovered by folder, no list).
import { registerDynBannerDesign } from "../../../../admin/leadgen/dynamic/slots";
import { COMPACT_BANNER_ID } from "../../designs/registry";

export function register(): void {
  registerDynBannerDesign({ lane: "r6-p17", id: COMPACT_BANNER_ID });
}
