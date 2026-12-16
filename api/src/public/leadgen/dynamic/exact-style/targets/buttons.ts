import { target, type Registration } from "./define";

const storeText = ":is(.lg-get-app-name,.lg-btn-label)";
const choice = ".lg-tscard-title";
function continueButton(state = "") {
  const button = "button.lg-continue[data-lg-continue]" + state;
  return "& " + button + ",& + .lg-continue-slot " + button;
}
export const buttons: Registration = {
  "part-button": {
    // All four looks, including Text link, use the same button and label.
    root: target("Button", "&", "group", ".lg-btn-label"),
    buttonLabel: target("Button label", ".lg-btn-label", "text"),
    small: target("Small line", ".lg-l4-sub-line", "text"),
    icon: target("Button icon", ".lg-l4-icon > svg", "icon"),
    spinner: target("Loading spinner", ".lg-btn-spinner", "box"),
    disabled: target("Disabled button", "&:is(:disabled,[aria-disabled=true])", "group", ".lg-btn-label"),
  },
  "part-get-app": {
    badge: target("Store buttons", "[data-lg-get-app-store]", "group", storeText),
    ios: target("App Store", '[data-lg-get-app-store="ios"]', "group", storeText),
    android: target("Google Play", '[data-lg-get-app-store="android"]', "group", storeText),
    open: target("Text link", "[data-lg-get-app-open]", "text"),
    icon: target("Store icon", ".lg-get-app-icon > svg", "icon"),
    rating: target("Store rating", ".lg-get-app-rating", "group", "strong"),
    stars: target("Rating stars", ".lg-get-app-stars > svg", "icon"),
    root: target("Button area", ".lg-get-app", "container"),
  },
  "part-yes-no": {
    root: target("Button area", "&", "container"),
    answer: target("Both buttons", "button[data-lg-choice]", "group", choice),
    yes: target("Yes button", 'button[data-lg-choice="true"]', "group", choice),
    no: target("No button", 'button[data-lg-choice="false"]', "group", choice),
    picked: target("Selected button", "button[data-lg-choice]:is(.lg-selected,[aria-checked=true],[data-selected=true])", "group", choice),
  },
  "part-sticky": {
    root: target("Pinned area"),
  },
  // The section's default Continue can exist without a Button node. In
  // below-unit layouts its slot is a sibling of the marked question card.
  "screen-settings": {
    continue: target("Continue", continueButton(), "group", ".lg-btn-label"),
    continueArea: target("Button area", "& + .lg-continue-slot", "container"),
    pinnedButton: target("Pinned button", continueButton("[data-lg-pin]"), "group", ".lg-btn-label"),
  },
};
