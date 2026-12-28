import type { LgDynRuntime } from "../../client/hooks";
import { popupOffset, type PopupPart } from "../../r6-p09/model";

// P13 (R6) visitor pack: the Exit offer's own pop-up motion (How it appears / How it leaves) and its report name.
// Loaded only for a page whose pop-up section stores dyn.exit_offer (registry sectionPacks).
declare const window: Window & { __LG_DYN__: LgDynRuntime };
const runtime = window.__LG_DYN__;
// The projected section dyn.exit_offer (../model.ts readExitOffer), restated here: the browser pack imports no server code.
type ExitOfferSettings = { appear?: string; leave?: string; name?: string; nudge?: { x: number; y: number } };
type ExitSection = { section_public_id?: string; dyn?: { exit_offer?: ExitOfferSettings; popup_part?: PopupPart } };

const css = `
.lg-dyn-popup-host>[data-lg-section][data-p13-appear]{animation-timing-function:ease-out}
.lg-dyn-popup-host>[data-lg-section][data-p13-appear=none]{animation:none}
.lg-dyn-popup-host>[data-lg-section][data-p13-appear=fade_up]{animation-name:p13-exit-fade-up}
.lg-dyn-popup-host>[data-lg-section][data-p13-appear=rise]{animation-name:p13-exit-rise}
.lg-dyn-popup-host>[data-lg-section][data-p13-appear=pop]{animation-name:p13-exit-pop}
.lg-dyn-popup-closing>[data-lg-section][data-p13-leave=drop]{animation:p13-exit-drop var(--lg-dyn-motion-ms,200ms) ease-in both}
@keyframes p13-exit-fade-up{from{opacity:0;transform:translateY(1rem)}}
@keyframes p13-exit-rise{from{transform:translateY(100vh)}}
@keyframes p13-exit-pop{0%{opacity:0;transform:scale(.8)}70%{transform:scale(1.04)}}
@keyframes p13-exit-drop{to{opacity:0;transform:translateY(100vh)}}
@media (prefers-reduced-motion: reduce){.lg-dyn-popup-host>[data-lg-section][data-p13-appear],.lg-dyn-popup-closing>[data-lg-section][data-p13-leave]{animation:none}}
`;
const sheet = document.createElement("style");
sheet.setAttribute("id", "lg-dyn-r6-p13");
sheet.textContent = css;
document.head.appendChild(sheet);

const names = new Map<string, string>();
runtime.register("r6-p13", {
  boot(engine) {
    for (const section of engine.config.sections as ExitSection[]) {
      const settings = section.dyn?.exit_offer;
      if (settings?.name && section.section_public_id) names.set(section.section_public_id, settings.name);
    }
    if (!names.size) return;
    // Pop-up shown / converted / closed carry the pop-up's section id (l7/client/popup.ts momentProps).
    const emit = runtime.emit.bind(runtime);
    runtime.emit = (moment, props) => {
      const name = typeof props?.popup === "string" && moment.startsWith("popup_") ? names.get(props.popup) : undefined;
      emit(moment, name ? { ...props, popup_name: name } : props);
    };
  },
  screenEnter(_index, section, el) {
    const dyn = (section as ExitSection).dyn;
    const settings = dyn?.exit_offer;
    if (!settings) return;
    if (settings.appear && settings.appear !== "default") el.setAttribute("data-p13-appear", settings.appear);
    if (settings.leave === "drop") el.setAttribute("data-p13-leave", "drop");
    if (settings.nudge) {
      // This inline translation replaces the pop-up rule, including its lift.
      const { x, y } = popupOffset({ pull_up: dyn?.popup_part?.pull_up, nudge: settings.nudge });
      el.style.setProperty("translate", x + "px " + y + "px");
    }
  },
});
