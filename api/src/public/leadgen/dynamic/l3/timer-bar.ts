// W2-J: Screen settings › Keep on top while scrolling = "Timer bar" (flow.screens[].keep_on_top "timer_bar").
// The runtime pins a Timer part when the screen has one (l3/client/stick.ts). A screen built from a
// Sticky area stuck to the top (the walk paywall: kicker, minute/second values, words, button) had no
// bar look, so it drew as a tall stacked block. This draws that area as the catalogue's timer bar
// (Timer canvas, catalogue 30-dynamic.js part-timer): kicker, "07 : 04" digits and the words under
// them on the left, the button on the right, in one slim row. Only screens that store "timer_bar"
// and have no Timer part get a rule; every other page gets "".

type Component = { type?: string; question_id?: string; dyn?: { stick?: { to?: string } }; children?: Component[] };
type Section = { section_public_id?: string; components?: Component[] };
type FlowScreen = { section?: string; keep_on_top?: string };

function* walk(components: readonly Component[] | undefined): Generator<Component> {
  for (const component of components ?? []) {
    yield component;
    if (Array.isArray(component.children)) yield* walk(component.children);
  }
}

const safeId = /^[A-Za-z0-9_-]+$/;

export function timerBarRules(part: string): string {
  return [
    `${part}{display:grid!important;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:2px 12px!important;padding:8px 16px!important;box-sizing:border-box}`,
    `${part}>*{grid-column:1;margin:0!important;min-width:0}`,
    `${part}>:is(.lg-btn,button,a){grid-column:2;grid-row:1/span 3;width:auto!important;min-width:0!important;min-height:44px;margin:0!important;padding:12px clamp(10px,4vw,20px)!important;font-size:14px}`,
    `${part}>.lg-category{font-size:10px;letter-spacing:.12em!important;line-height:1.3}`,
    `${part} .lg-columns:not([hidden]){display:flex!important;flex-direction:row!important;flex-wrap:nowrap;align-items:baseline;gap:0!important;grid-template-columns:none;width:auto!important;max-width:100%!important}`,
    // Before rules run (and in script-free previews), two mutually exclusive digit rows can both be visible.
    `${part}>.lg-columns[data-lg-node]:not([hidden]):has(>.lg-text-heading)~.lg-columns[data-lg-node]:has(>.lg-text-heading){display:none!important}`,
    `${part} .lg-columns[hidden]{display:none!important}`,
    `${part} .lg-columns>*{flex:none;width:auto!important;margin:0!important}`,
    `${part} .lg-columns>.lg-text-heading{font-size:28px;line-height:1.1;white-space:nowrap;font-variant-numeric:tabular-nums}`,
    `${part} .lg-text-heading :is([data-lg-var],[data-l1-chip],[data-l1-sample-chip]){background:none!important;border:0!important;padding:0!important;font:inherit!important;color:inherit!important}`,
    `${part} .lg-columns>.lg-text-heading~.lg-text-heading::before{content:":";margin:0 .3em}`,
    `${part} .lg-columns>.lg-helper{font-size:10px;line-height:1.2;text-transform:uppercase;letter-spacing:.06em;min-width:3.4em}`,
    `${part} .lg-columns>.lg-helper~.lg-helper{margin-left:1.4em!important}`,
  ].join("");
}

export function timerBarCss(config: { sections?: readonly Section[]; dyn?: { quote?: unknown } }): string {
  const flow = (config.dyn?.quote as { flow?: { screens?: FlowScreen[] } } | undefined)?.flow;
  const screens = flow?.screens?.filter(screen => screen.keep_on_top === "timer_bar") ?? [];
  let css = "";
  for (const screen of screens) {
    const section = config.sections?.find(item => item.section_public_id === screen.section);
    if (!section?.section_public_id || !safeId.test(section.section_public_id)) continue;
    const parts = [...walk(section.components)];
    // A real Timer part is what the runtime pins; it draws its own stored look.
    if (parts.some(part => part.type === "Timer")) continue;
    const area = parts.find(part => part.dyn?.stick?.to === "top");
    if (!area?.question_id || !safeId.test(area.question_id)) continue;
    css += timerBarRules(`#lg-funnel-root [data-lg-section-id="${section.section_public_id}"] [data-question-id="${area.question_id}"]`);
  }
  return css;
}
