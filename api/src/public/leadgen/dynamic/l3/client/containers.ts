import type { LgDynHooks } from "../../client/hooks";
import { slidesHooks } from "./slides";

// R3: the collapsible container has its own pack (pack-fold.ts) so the slide
// settings fit in this one.
export const containerHooks: Partial<LgDynHooks>[] = [slidesHooks];
