import { SPAN_TOKEN_RE } from "../../../public/leadgen/dynamic/shared/variables";
import { visualFormatScript } from "../dynamic/l6/inspector-formats";

// Look > Templates (newer editor): the ten page elements and Progress are set in Layout alone. Their groups stay in the
// Settings list and lead to the element there; only Progress has its settings in the inspector, shown beside the canvas.
export const LAYOUT_GROUPS: Readonly<Record<string, string>> = { "theme-frame": "background", "theme-header": "logo", "theme-progress": "progress" };

const STEPS = "theme-progress/style/step-names-named-steps";
const STYLE = "theme-progress/style/";
const LOOK = "theme-progress/look/";

/** Before the inspector starts: the order, folds and short names of the progress settings in the funnel editor. */
export const PROGRESS_PANEL_MARKUP_SCRIPT = String.raw`(function () {
  var entry = document.querySelector('[data-insp-templates-host] [data-insp-entry="theme-progress"]');
  var boot = document.getElementById('lg-inspector-bootstrap');
  if (!entry || !boot) return;
  var data = JSON.parse(boot.textContent);
  var steps = data.bindings['${STEPS}'];
  steps.widget = 't127-steps';
  steps.owns = ['sections.segments', 'sections.hide_on', 'counter.hide_on', 'counter.bar_hide_on'];
  boot.textContent = JSON.stringify(data);
  function field(id) { return entry.querySelector('[data-insp-control="' + id + '"]'); }
  // The track is the Chart colours' own setting; the notes explain older screens.
  ['${LOOK}track-same-colour-as-chart-colours-track', '${STYLE}these-are-today-s-progress-sections-a-label-and-its-screens-',
    '${LOOK}numbered-always-shows-its-numbers', '${LOOK}changes-apply-at-once-there-is-no-separate-save-button-today'].forEach(function (id) {
    var gone = field(id);
    if (gone) gone.remove();
  });
  Array.prototype.forEach.call(field('${STYLE}style').querySelectorAll('[data-insp-option]'), function (button) {
    button.textContent = button.getAttribute('data-insp-option');
  });
  function name(id, words, styles) {
    var row = field(id), label = row && row.querySelector('.form-label');
    if (!row) return;
    if (label) { if (label.textContent !== words) label.title = label.textContent; label.textContent = words; }
    if (styles) row.setAttribute('data-progress-for', styles);
  }
  function fold(words, ids, styles) {
    var rows = ids.map(field).filter(Boolean);
    if (!rows.length) return;
    var box = document.createElement('details'), summary = document.createElement('summary');
    box.className = 'lg-insp-group';
    summary.textContent = words;
    box.appendChild(summary);
    rows[0].parentNode.appendChild(box);
    rows.forEach(function (row) { box.appendChild(row); });
    if (styles) box.setAttribute('data-progress-for', styles);
  }
  field('${STEPS}').querySelector('.form-label').remove();
  field('${STEPS}').setAttribute('data-progress-for', 'Named steps|Counter + bar');
  name('${STYLE}marker-icon-on-track', 'Marker', 'Icon on track');
  name('${STYLE}marker-image', 'Marker image', 'Icon on track');
  name('${STYLE}hide-on-screens-that-are-in-no-step', 'Hide outside steps');
  name('${STYLE}count-the-current-screen-as-done', 'Count current screen');
  name('${LOOK}show-the-label-e-g-step-2-of-5', 'Show label', 'Thin bar|Counter + bar|Named steps|Dots|Percent|Icon on track');
  name('${LOOK}active-and-completed-steps', 'Active steps');
  name('${LOOK}upcoming-steps', 'Upcoming steps');
  name('${LOOK}position-on-phones', 'Phone position');
  name('${LOOK}width-on-desktop', 'Desktop width');
  name('${LOOK}stays-on-top-while-scrolling', 'Stay on top');
  name('${LOOK}sticky-row-minimum-height', 'Row height');
  name('${LOOK}space-above-sticky-row', 'Space above');
  name('${LOOK}sticky-row-vertical-padding', 'Row padding');
  fold('Step look', ['${STYLE}step-look', '${STYLE}segment-gap', '${STYLE}segment-corners', '${STYLE}step-labels'], 'Named steps');
  fold('More', ['${STYLE}fills-by', '${STYLE}hide-on-screens-that-are-in-no-step', '${STYLE}count-the-current-screen-as-done'], 'Named steps');
  fold('Size and place', ['${LOOK}position-on-phones', '${LOOK}thickness', '${LOOK}width', '${LOOK}width-on-desktop']);
  fold('Scrolling', ['${LOOK}stays-on-top-while-scrolling', '${LOOK}sticky-row-minimum-height', '${LOOK}space-above-sticky-row', '${LOOK}sticky-row-vertical-padding']);
}());`;
