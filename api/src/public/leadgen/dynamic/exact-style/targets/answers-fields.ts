import { target, type Registration, type Targets } from "./define";

const text = (label: string, selector: string) => target(label, selector, "text");
const box = (label: string, selector: string) => target(label, selector, "box");

// A field can be the hydration root itself. Its label, help and validation
// live in the surrounding box. Card grids can put a tile sheet or a unit
// switch between their label and the grid.
const root = "&[data-component-type]";
const boxed = ".lg-field-boxed:has(&)";
const messages = {
  label: text("Question label", ".lg-label:has(+ &,+ .lg-field-boxed > &,+ style + &,+ [data-l2-choice-units] + &,+ style + [data-l2-choice-units] + &)," +
    boxed + " > .lg-label,& :is(.lg-label,.lg-address-field-label,.lg-range-ft-label)"),
  help: text("Help text", "& + .lg-field-help,& + style + .lg-field-help,& .lg-field-help," + boxed + " > .lg-field-help," + boxed + " + .lg-field-help"),
  error: text("Error message", "& [data-lg-error-for],& + [data-lg-error-for]," + boxed + " > [data-lg-error-for]"),
};

const card = "button:is([data-lg-choice],[data-lg-vslot],[data-lg-other-trigger])";
const selected = ":is(.lg-selected,[aria-checked=true],[aria-pressed=true],[data-selected=true])";
const titles = ":is(.lg-vlabel,.lg-tscard-title,.lg-card-title,.lg-answer-label,[data-p02-alt-label])";
const lines = ":is(.lg-card-desc,.lg-tscard-subtitle,.lg-l2-sub)";
// For per-answer overrides the positioned media box is a span. Size
// that box once (including percentages), then let its image use the
// same crop and corners. The same rule fits a catalogue SVG in its icon.
function fitMedia(part: string) {
  const scope = part + " > button";
  return scope + " > [data-l2-media=picture] > img{width:100%!important;height:100%!important;" +
    "border-radius:inherit!important;object-fit:inherit!important;object-position:inherit!important}" +
    scope + " > :is([data-l2-media=icon],.lg-card-icon) > svg{width:100%!important;height:100%!important}";
}
const media = {
  answerImage: { ...target("Answer picture", ":is(.lg-card-img,.lg-card-logo,[data-l2-media=picture])", "picture"), rules: fitMedia },
  answerIcon: { ...text("Answer icon", ":is(.lg-card-icon,[data-l2-media=icon],[data-l2-media=emoji])"), rules: fitMedia },
  marker: box("Selection mark", "& :is(.lg-card-check,.lg-check-badge,.lg-check-hollow)," +
    "&:is([data-l2-look=list_circles],[data-l2-look=list_ticks]) > button[data-lg-choice]::before"),
};

// A plain answer has a text node, sometimes after two tick spans. Reuse
// the label that the unit switch, vehicle slots and canvas already update.
function wrapLabels(html: string) {
  return html.replace(/(<button\b[^<>]* data-lg-(?:choice|other-trigger)\b[^<>]*>)([\s\S]*?)<\/button>/g,
    (button, open: string, body: string) => {
      if (/class="[^"]*\b(?:lg-vlabel|lg-tscard-title|lg-card-title)\b/.test(body)) return button;
      const label = body.replace(/^((?:<span class="lg-check-(?:hollow|badge)"[^>]*>[\s\S]*?<\/span>|<span class="lg-l2-media"[^>]*>[\s\S]*?<\/span>)*)([^<]+)/,
        '$1<span class="lg-vlabel">$2</span>');
      return open + label + "</button>";
    });
}

function unitSwitch(scope: string) {
  return {
    units: target("Unit switch", scope),
    unit: text("Inactive unit", scope + " [data-l2-unit][aria-pressed=false]"),
    pickedUnit: text("Active unit", scope + " [data-l2-unit][aria-pressed=true]"),
  };
}

const answers = {
  root: target("Answer area", root),
  ...messages,
  ...unitSwitch("&[data-l2-units]"),
  answer: target("Answer card", "& > " + card, "group", titles),
  ...media,
  // Icon and image grids draw a literal check with its own type rules.
  marker: text("Selection mark", media.marker.selector),
  answerLabel: { ...text("Answer label", "& > " + card + " > " + titles), partMarkup: wrapLabels },
  secondary: text("Small line", "& > " + card + " > " + lines),
  badge: text("Badge", ".lg-card-badge"),
  other: target("Other answer", "button[data-lg-other-trigger]", "group", titles),
  otherList: text("Other list", "[data-lg-other-panel]"),
  picked: target("Picked answer", "& > " + card + selected, "group", ":is(" + titles + "," + lines + ")"),
};

const icon = text("Field icon", ".lg-field-box:has(&) > .lg-field-icon,& :is(.lg-field-icon,.lg-amount-icon)");
const valid = text("Valid tick", "[data-l2-valid-box]:has(&) > [data-l2-valid-tick],& [data-l2-valid-tick]");
const inputs = ":is(input,textarea,select).lg-input";
const inputTargets = {
  root: target("Field area", boxed + "," + root + ":not(.lg-field-boxed *)"),
  ...messages,
  field: text("Input box", "&.lg-input,& " + inputs),
  icon, valid,
};
const children = {
  label: text("Labels", ":is(.lg-label,.lg-address-field-label)"),
  help: text("Help text", ".lg-field-help"),
  error: text("Error message", "[data-lg-error-for]"),
  field: text("Input boxes", inputs),
};
const reveal = text("Show password", ".l2-secret:has(&) [data-l2-reveal]," + boxed + " [data-account-reveal]");
const digits = "&.lg-input,& + .l2-number [data-l2-proxy]";
const rangeValue = ":is(.lg-range-value,.lg-range-handle-value,.lg-range-from,.lg-range-to)";

const toast = "&:is([data-l2-toast],[data-r6-toast-preview])";
function toastMarkup(html: string, marker: string) {
  // The visitor can move this question's toast to the top of the screen.
  // Stamp the same scope on the script-free preview and on its source.
  return html.replace(' data-lg-exact="' + marker + '"', '$& data-lg-exact-toast')
    .replace(" data-r6-toast-preview=", ' data-lg-exact="' + marker + '" data-r6-toast-preview=');
}
const toastTargets: Targets = {
  toast: { ...target("Message box", toast, "group", "[data-lg-toast-text]"), partMarkup: toastMarkup },
  toastIcon: { ...text("Message icon", toast + "::before," + toast + " > [aria-hidden=true]"), partMarkup: toastMarkup },
  toastText: { ...text("Message text", toast + " > [data-lg-toast-text]"), partMarkup: toastMarkup },
};

export const targets: Registration = {
  "part-choice": answers,
  "part-picture-answers": answers,
  "part-multi-select": { ...answers, marker: media.marker },
  "part-answers-table": answers,
  "part-yes-no": { ...messages, ...media },
  "part-car": {
    ...answers, field: text("Input box", inputs), icon, valid,
    next: target("Next button", "[data-lg-vgo]", "group", ".lg-btn-label"),
  },
  "part-dropdown": {
    ...inputTargets,
    field: text("Dropdown box", "select&,& select,.lg-l2-wheel:has(+ &),& .lg-l2-wheel"),
    search: text("Search box", "[data-lg-dropdown-search]"),
    option: text("List item", "& option,& [role=option],.lg-l2-wheel:has(+ &) [role=option]"),
  },
  "part-number": {
    ...inputTargets,
    field: text("Input box", digits),
    number: text("Number", digits),
    suffix: {
      ...text("Unit label", "& + .l2-number .l2-unit-label"),
      partMarkup: html => html.replace(' data-lg-exact="', ' data-lg-unit-label data-lg-exact="'),
    },
    live: text("Live value", "& + .l2-number [data-l2-live-value],[data-l2-live-value]:has(+ &,+ .lg-field-box &)"),
    ...unitSwitch("& + .l2-number [data-l2-units]"),
  },
  "part-amount": {
    ...inputTargets,
    number: text("Amount", ".lg-currency-input"),
    suffix: text("Currency sign", ".lg-currency-prefix"),
  },
  "part-slider": {
    root: target("Slider", root), ...messages,
    field: text("Input box", ".lg-range-from-to-inputs .lg-input"),
    number: text("Number", rangeValue),
    bubble: text("Value bubble", ".lg-range-handle-value"),
    ends: text("End labels", ".lg-range-minmax > span"),
    stepper: text("Step buttons", ".lg-range-stepper-btn"),
    track: box("Track", ":is(.lg-range-track,.lg-range-radial-outer)"),
    fill: box("Filled track", ":is(.lg-range-fill,.lg-range-radial-fill)"),
    handle: box("Handle", ":is(.lg-range-handle,.lg-range-radial-handle)"),
  },
  "part-date": {
    ...inputTargets,
    field: text("Date box", "&.lg-input,& + .l1-date-look :is(.lg-input,.l1-wheel)"),
    option: text("Date option", "& + .l1-date-look :is(button,[data-value])"),
    skip: text("No date", ".l1-date-with-option:has(&) > label"),
  },
  "part-email": inputTargets,
  "part-phone": {
    ...inputTargets,
    country: target("Country picker", ".l1-phone-country:has(&) > select," + boxed + " select[aria-label=Country]"),
  },
  "part-name": {
    ...inputTargets,
    first: text("First name", "[data-name-field=first]"),
    last: text("Last name", "[data-name-field=last]"),
  },
  "part-address": { ...inputTargets, row: target("Address row", ".lg-address-fields") },
  "part-zip": inputTargets,
  "part-free-text": { ...inputTargets, reveal },
  "part-tick-box": {
    root: target("Tick box", ".l2-tick-label"), ...messages,
    tick: box("Tick", "[data-l2-tick]"),
    copy: text("Label", ".l2-tick-label > span"),
    link: text("Link", ".l2-tick-label [data-l2-link]"),
  },
  "part-question-group": {
    root: target("Question group", root), ...children,
    question: target("Question", ".lg-qgrid-q"),
    answer: target("Answer", card, "group", titles),
  },
  "part-contact": {
    root: target("Contact form", root), ...children, icon, valid,
    row: target("Field row", "& > :is(.lg-field-boxed,.lg-name-group,.lg-input,.lg-el)"),
  },
  "part-answer-toast": toastTargets,
  "part-create-account": {
    root: target("Account area"),
    form: target("Form", ":is([data-account-block],.lg-field-boxed,.lg-name-group)"),
    ...children, icon, valid,
    reveal: text("Show password", ":is([data-account-reveal],[data-l2-reveal])"),
    legal: text("Terms", ":is(.lg-legal,.l2-tick-label)"),
    submit: target("Submit button", "& [data-lg-continue],& + .lg-continue-slot [data-lg-continue]", "group", ".lg-btn-label"),
  },
};
