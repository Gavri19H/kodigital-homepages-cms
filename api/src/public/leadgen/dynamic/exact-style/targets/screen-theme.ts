import { target, type Registration, type Targets } from "./define";

// The frame is shared by all the sections. Follow the visible section on
// navigation, including Back. An open dialog has left main and must never
// restyle the screen behind it. The unit canvas puts the card directly in main.
const active = ":is(#lg-funnel-root,.lg-preview):has(.lg-content>[data-lg-section]:not([hidden])>&,.lg-content>&)";
const footerCopy = ":is(.lg-footerbar-legal,.lg-footerbar-trust-item,.lg-frame-footer-logo-text,.lg-frame-footer2-about," +
  ".lg-frame-footer2-heading,.lg-frame-footer2-address,.lg-frame-footer2-list,.lg-frame-footer2-disclosure,.lg-frame-footer-disclosure)";
const links = ":is(.lg-footerbar-link,.lg-frame-footer2-link,.lg-frame-footer2-social,.lg-frame-footer2-about a)";
const heading = ":is(.lg-headline,.lg-text-heading)";
const caption = ":is(.lg-subheadline,.lg-helper)";
const buttonText = ":is(.lg-btn-label,.lg-tscard-title,.lg-card-title)";
const pinnedGroup = ":is(.lg-stack,.lg-card-panel,.lg-columns,.lg-grid-container)";

function page(root: string): Targets {
  const local = root === active;
  const card = local ? "&" : "& .lg-question-card";
  const slot = local ? "&+.lg-continue-slot" : "& .lg-continue-slot";
  const footer = root + " .lg-frame-footer";
  return {
    page: target("Page", root),
    column: target("Content column", root + ">:is(.lg-frame-slot,.lg-content)"),
    content: target("Screen content", root + " .lg-content"),
    card: target("Page card", card),
    pinned: target("Pinned area", slot + "," + card + ">.lg-pinned-area," + card + " " + pinnedGroup +
      ":is([data-lg-stick=bottom],[data-lg-stick-active=bottom],[data-lg-stick=bottom_after_first],:has(>.lg-continue:only-child),:has(>[data-lg-pin]))," +
      card + ">.lg-el:has(>[data-lg-pin])", "group", ".lg-btn-label"),
    background: target("Page background", root + ">.lg-frame-background," + root + ":not(:has(>.lg-frame-background))", "box"),
    picture: target("Background image", root + " .lg-frame-bg-img", "picture"),
    trust: target("Trust strip", root + " :is(.lg-frame-trust .lg-logo-strip,.lg-frame-benefit .lg-trustbar,.lg-frame-trustrow)", "group",
      ":is(.lg-trustbar-text,.lg-frame-trustrow-text)"),
    trustLogo: target("Trust logo", root + " .lg-frame-trust .lg-logo-strip-img", "picture"),
    disclosure: target("Disclosure", root + " :is([data-frame-region=disclosure] :is(.lg-disclosure,.lg-disclosure-panel)," +
      ".lg-frame-footer-disclosure,.lg-frame-disc2)", "text"),
    footer: target("Footer", footer, "group", footerCopy),
    footerText: target("Footer text", footer + " " + footerCopy, "text"),
    footerLink: target("Footer links", footer + " " + links, "text"),
    footerLogo: target("Footer logo", footer + " :is(.lg-frame-footer-logo,.lg-frame-footer2-logo-img,.lg-logo-img)", "picture"),
  };
}

function header(root: string): Targets {
  const row = root + " .lg-frame-header";
  return {
    header: target("Header row", row),
    band: target("Logo row", row + " .lg-header-inner"),
    logo: target("Logo", row + " .lg-logo-img", "picture"),
    brand: target("Brand name", row + " :is(.lg-frame-brand-name,.lg-logo,.lg-frame-logo-fallback)", "text"),
    tagline: target("Tagline", row + " .lg-frame-tagline", "text"),
    counter: target("Screen counter", row + " .lg-frame-header-counter", "text"),
    back: target("Back button", root + " .lg-frame-back .lg-back"),
    cta: target("Header button", row + " :is(.lg-frame-header-cta,.lg-frame-cta-link)"),
    secure: target("Secure badge", row + " .lg-secure-badge", "group", ".lg-secure-badge-text"),
  };
}

function progress(root: string): Targets {
  const row = root + " .lg-frame-progress";
  const segment = "[data-lg-dyn-seg]";
  // The named and counter packs draw the same track/fill pair in their
  // script-free previews. The counter itself can be omitted on some screens.
  const marker = row + ".lg-frame-progress--icon_on_track .lg-progress-fill";
  const track = ":is(.lg-progress-track," + segment + ">div:last-child,[data-lg-dyn-progress=dyn_counter]>div:not([data-lg-dyn-counter]))";
  return {
    progress: target("Progress row", row),
    bar: target("Progress bar", row + " :is(.lg-progress:not([data-lg-dyn-progress=dyn_sections]),[data-lg-dyn-progress=dyn_sections]>div,.lg-steps)"),
    track: target("Track", row + " " + track, "box"),
    fill: target("Fill", row + " " + track + ">div", "box"),
    label: target("Progress label", row + " :is([data-lg-progress-label],[data-lg-dyn-counter])", "text", "span"),
    step: target("Step", row + " :is(.lg-step," + segment + ")", "group", ">div:first-child"),
    stepLabel: target("Step label", row + " :is(.lg-steps--numbered .lg-step," + segment + ">div:first-child)", "text"),
    // Named steps already mark the current label with an inline 700 (600
    // for earlier steps, 500 for upcoming). CSSOM adds a space in Play and
    // on the visitor page. Exact weights override the paint, not that state.
    selected: target("Current step", row + " :is(.lg-step[data-active]," + segment +
      '>div:first-child:is([style*="font-weight:700"],[style*="font-weight: 700"]))', "text"),
    marker: {
      ...target("Marker", marker + "::after", "picture"),
      effects: marker + "::after," + marker + "::before," + marker + ">[data-lg-marker-art]",
      backgroundImage: marker + "::before",
    },
  };
}

// L7 re-parents the section into the dialog. The close control and the
// backdrop are outside the marked card, and two dialogs can be stacked.
function popup(theme = false): Targets {
  const panel = theme ? "& .lg-dyn-popup-host>[data-lg-section]" : ":is([data-lg-section],.lg-preview>.lg-content):has(>&)";
  const shade = theme ? "& .lg-dyn-popup-backdrop" : ".lg-dyn-popup-host:has(>[data-lg-section]>&)>.lg-dyn-popup-backdrop";
  return {
    panel: target("Pop-up", panel),
    shade: target("Backdrop", shade, "box"),
    close: target("Close button", panel + " [data-lg-dyn-popup-x]", "text"),
    title: target("Title", panel + " " + heading, "text"),
    subtitle: target("Subtitle", panel + " " + caption, "text"),
    action: target("Buttons", panel + " :is(.lg-btn,button[data-lg-choice])", "group", buttonText),
    legal: target("Legal text", panel + " .lg-legal", "text"),
  };
}

// Before hydration (including the canvas), the first text part in an
// item is its title. L3 moves it into the toggle at interactive boot.
const unwrapped = "&:not([data-lg-show-as])>*>";
const title = ":nth-child(1 of :is([data-component-type=TextBlock],.lg-headline,.lg-subheadline))";
const fold = {
  toggle: target("Foldout title", "&>*>[data-lg-fold-toggle]," + unwrapped + title, "group", ">:not(svg)"),
  body: target("Foldout content", "&>*>[data-lg-fold-body]," + unwrapped + "[data-component-type]:not(" + title + ")", "group", ">div>[data-component-type]"),
};
const scratch = {
  cover: {
    ...target("Scratch cover", "&>:is([data-lg-exact-cover],[data-lg-scratch-preview],[data-studio-layout-cover])", "illustration"),
    // The measured host contains the prize. Fade only the erasable bitmap
    // and relinquish opacity to the reveal transition as soon as it opens.
    effects: "&>[data-lg-exact-cover]>canvas[data-lg-scratch-cover]:not([data-lg-scratch-revealed])," +
      "&>:is([data-lg-scratch-preview],[data-studio-layout-cover])",
  },
  hint: target("Scratch hint", ":is([data-lg-scratch-hint],[data-studio-layout-hint])", "text"),
};
const layout = (label: string) => ({ root: target(label), ...fold, ...scratch });

export const targets: Registration = {
  "screen-settings": { ...page(active), ...header(active), ...progress(active) },
  "theme-frame": page("&"),
  "theme-header": header("&"),
  "theme-progress": progress("&"),
  "theme-popups": popup(true),
  "part-popup": popup(),
  "part-exit-offer": {
    ...popup(),
    decline: target("Decline button", ":is([data-lg-dyn-close],.lg-continue:last-of-type:not(:only-of-type))", "text", ".lg-btn-label"),
    price: target("Price", "[data-l9-exit-price]", "text", ":is(b,s)"),
  },
  "part-older": {
    root: target("Whole part"),
    back: target("Back button", "&.lg-back,& .lg-headerbar-back"),
    cta: target("Header button", ".lg-headerbar-cta"),
    logo: target("Logo", ":is(.lg-headerbar-logo,.lg-logo-img)", "picture"),
    brand: target("Brand name", ":is(.lg-logo,.lg-logo-accent)", "text"),
    secure: target("Badge text", ":is(.lg-headerbar-secure,.lg-secure-badge-text,.lg-badge-text)", "text"),
    icon: target("Icon", ":is(.lg-badge-icon,.lg-secure-badge-icon,.lg-headerbar-secure-icon,.lg-success-icon)", "text"),
    step: target("Step", ".lg-step"),
    track: target("Track", ".lg-progress-track", "box"),
    fill: target("Fill", ".lg-progress-fill", "box"),
    label: target("Progress label", ".lg-progress-text", "text"),
    footerLink: target("Footer links", ".lg-footerbar-link", "text"),
    footerText: target("Footer text", ".lg-footerbar-legal", "text"),
    trust: target("Trust message", ".lg-footerbar-trust-item", "text"),
    disclosure: target("Disclosure", ".lg-disclosure", "text"),
    details: target("Disclosure text", ".lg-disclosure-panel", "text"),
    panel: target("Panel", ".lg-bg-panel-inner"),
    picture: target("Background image", ".lg-bg-panel-img", "picture"),
    heading: target("Heading", ".lg-success-heading", "text"),
    message: target("Message", "&.lg-error,& .lg-success-message", "text"),
    autoAdvance: target("Continue", "&.lg-auto-advance"),
  },
  "part-picture": {
    root: target("Picture frame"),
    picture: target("Picture", ":is(img,video)", "picture"),
    caption: target("Logo text", ":is(.lg-logo,.lg-logo-accent)", "text"),
  },
  "part-card": layout("Card"),
  "part-group": layout("Group"),
  "part-columns": layout("Columns"),
  "part-grid": layout("Grid"),
  "part-foldout": { root: target("Foldout"), ...fold },
  "part-scratch": { root: target("Scratch card"), ...scratch },
};
