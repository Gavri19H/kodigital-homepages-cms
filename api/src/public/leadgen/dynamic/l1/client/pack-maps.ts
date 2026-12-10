// Google Places address autocomplete for dynamic pages (runtime/maps.ts). The
// classic runtime bundles it; the dynamic engine calls runtime.maps at the same
// point of init, and registry.ts packsFor serves this pack only to pages with an
// AddressAutocompleteQuestion or ZIPInputQuestion (the only data-lg-maps hosts).
import type { LgDynRuntime } from "../../client/hooks";
import { wireMapsFields } from "../../../runtime/maps";

declare const window: Window & { __LG_DYN__: LgDynRuntime & { maps?: typeof wireMapsFields } };
window.__LG_DYN__.maps = wireMapsFields;
