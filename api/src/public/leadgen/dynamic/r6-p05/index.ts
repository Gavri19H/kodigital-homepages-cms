import { registerHighlight } from "./highlight";
import { registerIconlist } from "./iconlist";
import { registerPicture } from "./picture";

// P05 stores its new settings in its own option groups (keys/r6-p05.ts), so
// no existing group gains a part type here.
export function register(): void {
  registerHighlight();
  registerPicture();
  registerIconlist();
}
