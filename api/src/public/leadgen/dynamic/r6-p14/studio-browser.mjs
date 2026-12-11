// The Worker serializes these browser functions into the existing flag-on Studio script.
// Their implementation is checked in the DOM runtime project, separately from the Worker.
export { installForm, installSettings, installCanvas, installFlow } from "./client/studio.ts";
export { drawAccount, ACCOUNT_CSS } from "./client/presentation.ts";
