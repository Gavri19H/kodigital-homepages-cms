import { createTriggers, type L7Runtime } from "./triggers";

declare const window: Window & { __LG_DYN__: L7Runtime };

// Both deferred packs run before boot. The base pack owns the hooks and the open dialog.
window.__LG_DYN__.createL7Triggers = createTriggers;
