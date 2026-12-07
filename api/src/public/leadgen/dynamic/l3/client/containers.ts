import type { LgDynHooks } from "../../client/hooks";
import { collapsibleHooks } from "./collapsible";
import { slidesHooks } from "./slides";

export const containerHooks: Partial<LgDynHooks>[] = [slidesHooks, collapsibleHooks];
