import type { LgComponentConfig, LgPublicConfig, LgSectionConfig } from "../../runtime/state";
import type { LgDynRuntime, LgDynSectionHost } from "../client/hooks";

type HeaderPart = LgComponentConfig & { dyn_id?: string; dyn?: object };
type Config = LgPublicConfig & { header?: { section: string; components: HeaderPart[] } };

declare const document: { querySelector(selector: string): LgDynSectionHost | null };
declare const CSS: { escape(value: string): string };

// Button listeners survive a second boot on the same DOM.
const decorated = new WeakSet<LgDynSectionHost>();

export function mountHeaderParts(runtime: LgDynRuntime, { header }: Config): void {
  if (!header) return;
  const row = document.querySelector(".lg-frame-header");
  if (!row) return;

  let sectionDecorated = false;
  for (const part of header.components) {
    if (!part.dyn_id && !part.dyn) continue;
    const id = part.dyn_id || part.question_id;
    if (!id) continue;
    const attr = part.dyn_id ? "data-lg-dyn-id" : "data-question-id";
    const host = document.querySelector(`.lg-frame-header [data-lg-header-slot] [${attr}="${CSS.escape(id)}"]`);
    if (!host) continue;

    // Progress rebuilds its views on boot and refreshes them on normal screenEnter.
    if (part.dyn_id) runtime.c("renderComponent", part, host);
    if (!part.dyn || decorated.has(host)) continue;
    if (!sectionDecorated) {
      // L4 captures the owning section for taps. The header has no screen index.
      const section = { section_public_id: header.section, components: header.components } as LgSectionConfig;
      runtime.c("decorateSection", section, row);
      sectionDecorated = true;
    }
    runtime.c("decorateComponent", part, host);
    decorated.add(host);
  }
}
