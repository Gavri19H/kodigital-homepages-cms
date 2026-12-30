import { embedFn } from "../embed-fn";
import type { StudioModule } from "../inspector/types";
import { jsonForScriptTag } from "../dynamic/l11/connectors-ui";
import { previewRequestBody } from "./preview";
import { parseSectionContinueVisibleWhen } from "../../../public/leadgen/config-dto";
import { LG_DYN_ENGINE_JS } from "../../../public/leadgen/dynamic/client/dyn-engine.generated";
import { BACK_ARROW_SVG } from "../../../public/leadgen/dynamic/l6/back-arrow";
import { LG_DYN_PACKS } from "../../../public/leadgen/dynamic/packs.generated";
import { ACTION_OPEN_POPUP } from "../../../public/leadgen/dynamic/shared/actions";
import { POPUP_LOOK_FIELDS } from "../../../public/leadgen/dynamic/r6-p09/model";
import { LEADGEN_COMPONENT_OPERATOR_NAMES } from "../../../public/leadgen/components/content-schema";
import { COMPONENT_CATALOG, type ComponentType } from "../../../public/leadgen/components/registry";
import { LEADGEN_PREVIEW_SIM_STATES, type LeadgenPreviewSimState } from "../preview-sim";

const stateLabels: Record<LeadgenPreviewSimState, string> = {
  default: "Normal", selected: "Picked", error: "Error", dependency: "Waiting on another answer",
  validation_success: "Valid", validation_error: "Not valid",
};
const questionTypes = Object.fromEntries(Object.entries(COMPONENT_CATALOG)
  .filter(([, component]) => component.produces)
  .map(([type, component]) => [type, { label: LEADGEN_COMPONENT_OPERATOR_NAMES[type as ComponentType], kind: component.produces }]));

// The section endpoint inlines packs for a single section. Quote settings
// can require additional visitor scripts, even when every section is classic.
const quotePackNames = ["l1", "l1-calc", "l7", "l7-triggers", "l3-prefetch", "l12", "l6-text", "l6-progress"];
const inlineSource = (js: string) => js.replace(/<\/script/gi, "<\\/script");
// A pack absent from the manifest (tests mock it) inlines as empty instead of
// failing the whole admin import; the real manifest carries them all.
const quotePackScripts = Object.fromEntries(quotePackNames.map(name => [name, inlineSource(LG_DYN_PACKS[name]?.js ?? "")]));

// Mounted only in the V2 Play module. The table keeps draft edits local until
// Apply. Stored choice values can be strings, numbers, booleans or a list.
const sampleTable = `
    var toolsPanel = root.querySelector('#lg-test-tools');
    var questionRows = root.querySelector('[data-sample-questions]');
    var extraRows = root.querySelector('[data-sample-extra]');
    var names = root.querySelector('#lg-sample-question-names');
    var sampleStatus = root.querySelector('[data-sample-status]');
    var sampleError = root.querySelector('[data-sample-error]');
    var legacySamples = document.getElementById('lg-dependency-answers');
    var applied = Object.create(null), knownFields = [], otherQuestions = [];
    var shape, questionsReady = false, simState = 'default', extraVariant;
    var types = ${jsonForScriptTag(questionTypes)};
    function appliedAnswers() {
      if (!legacySamples) return applied;
      sampleError.textContent = '';
      if (!legacySamples.value.trim()) return Object.create(null);
      try {
        var parsed = JSON.parse(legacySamples.value);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return Object.assign(Object.create(null), parsed);
      } catch (_) {}
      sampleError.textContent = 'Sample answers were skipped. Check the quotes and braces.';
      return Object.create(null);
    }
    function append(parent, tag, text) {
      var el = document.createElement(tag);
      if (text !== undefined) el.textContent = text;
      parent.appendChild(el);
      return el;
    }
    function option(select, label, value) {
      var el = append(select, 'option', label);
      el.value = value;
      return el;
    }
    function answerEditor(cell, field, value) {
      var target = cell;
      if (field.caption) target = append(cell, 'label', field.caption + ' ');
      var choices = (field.choices || []).slice();
      var list = field.kind === 'array';
      var picked = value === undefined ? [] : Array.isArray(value) ? value : [value];
      if (choices.length) {
        picked.forEach(function (stored) {
          if (!choices.some(function (choice) { return choice.value === stored; })) choices.push({ label: 'Custom (kept)', value: stored });
        });
      }
      var input;
      if (choices.length) {
        input = append(target, 'select');
        if (list) input.setAttribute('multiple', '');
        else option(input, 'Choose an answer', '');
        choices.forEach(function (choice) {
          // Encoded values distinguish, for example, false from the text "false".
          var opt = option(input, choice.label, JSON.stringify(choice.value));
          opt.selected = picked.indexOf(choice.value) !== -1;
        });
        if (!list) input.value = picked.length ? JSON.stringify(picked[0]) : '';
      } else {
        input = append(target, 'input');
        var numeric = field.kind === 'number' || field.kind === 'currency';
        input.setAttribute('type', numeric ? 'number' : 'text');
        if (numeric) input.setAttribute('step', 'any');
        input.value = value === undefined ? '' : String(value);
      }
      input.className = 'form-input';
      input.setAttribute('aria-label', field.label);
      input.setAttribute('data-sample-field', field.key);
      if (field.member) input.setAttribute('data-sample-member', field.member);
    }
    function collectSamples(body) {
      var result = Object.create(null);
      Array.prototype.forEach.call(body.querySelectorAll('[data-sample-field]'), function (input) {
        var key = input.getAttribute('data-sample-field');
        if (!key) return;
        var value = input.value;
        if (input.hasAttribute('multiple')) {
          value = Array.prototype.filter.call(input.querySelectorAll('option'), function (item) { return item.selected; })
            .map(function (item) { return JSON.parse(item.value); });
          if (!value.length) return;
        } else if (value === '') return;
        else if (input.tagName === 'SELECT') value = JSON.parse(value);
        else if (input.getAttribute('type') === 'number') value = Number(value);
        var member = input.getAttribute('data-sample-member');
        if (member) {
          if (!result[key] || typeof result[key] !== 'object') result[key] = Object.create(null);
          result[key][member] = value;
        } else result[key] = value;
      });
      return result;
    }
    function updateNames() {
      names.textContent = '';
      knownFields.concat(otherQuestions).forEach(function (field) { option(names, field.label, field.label); });
    }
    function addSampleRow(name, initialValue) {
      var row = append(extraRows, 'tr');
      var label = append(append(row, 'td'), 'input');
      label.className = 'form-input';
      label.setAttribute('aria-label', 'Question');
      label.setAttribute('list', names.id);
      label.value = name;
      var cell = append(row, 'td'), lastField;
      function choose(value) {
        var key = label.value.trim();
        var field = knownFields.concat(otherQuestions).find(function (item) { return item.label === key || item.key === key; });
        field = field || { key: key, label: key || 'Answer' };
        if (lastField === field.key) return;
        lastField = field.key;
        cell.textContent = '';
        answerEditor(cell, field, value);
      }
      label.addEventListener('input', function () { choose(); });
      label.addEventListener('change', function () { choose(); });
      choose(initialValue);
      return label;
    }
    function renderQuestions(model, rendered) {
      var questions = [], counts = Object.create(null);
      function visit(node, headline) {
        var type = types[node.type];
        if (!type) return;
        var props = node.props || {}, key = node.internal_field;
        var base = (props.label || '').trim() || headline || type.label;
        counts[base] = (counts[base] || 0) + 1;
        var label = counts[base] === 1 ? base : base + ' (' + counts[base] + ')';
        var fields = [];
        function part(field, caption, kind, member) {
          if (fields.some(function (other) { return other.key === field && other.member === member; })) return;
          fields.push({ key: field, caption: caption, label: label + ' · ' + caption, kind: kind, member: member });
        }
        if (node.type === 'NameFieldsGroup') {
          ['first', 'last'].forEach(function (slot, i) {
            var field = (props.fields || [])[i] || slot;
            part(key || field, props[slot + 'Label'] || (i ? 'Surname' : 'First name'), 'string', key && slot);
          });
        } else if (node.type === 'AddressAutocompleteQuestion' ||
            (node.type === 'NumberRangeQuestion' && (props.slider_type === 'dual_range' || props.slider_type === 'from_to'))) {
          // The visitor renderer has already resolved the address fill names,
          // sibling collisions and slider bounds. Read precisely its input keys.
          var element = rendered && rendered[node.question_id];
          if (element) Array.prototype.forEach.call(element.querySelectorAll('[data-lg-field]'), function (wrap) {
            var input = wrap.querySelector('[data-lg-input]');
            if (!input) return;
            var caption = wrap.querySelector('label') || wrap.querySelector('.lg-label');
            part(wrap.getAttribute('data-lg-field'), (caption && caption.textContent.trim()) ||
              input.getAttribute('aria-label') || input.getAttribute('placeholder') || label,
              node.type === 'NumberRangeQuestion' ? 'number' : 'string');
          });
        } else if (key) {
          var choices = node.choices || [];
          if (props.other && props.other.enabled && props.other.choices) choices = choices.concat(props.other.choices);
          if (!choices.length && node.valid_values) choices = node.valid_values.map(function (v) { return { label: String(v), value: v }; });
          if (props.choice_source === 'vehicle') {
            var vehicle = rendered && rendered[node.question_id];
            choices = vehicle ? Array.prototype.filter.call(vehicle.querySelectorAll('option'), function (o) { return o.value !== ''; })
              .map(function (o) { return { label: o.textContent, value: o.value }; }) : [];
          }
          if (node.type === 'TwoButtonYesNo') choices = [{ label: props.yesLabel || 'Yes', value: true }, { label: props.noLabel || 'No', value: false }];
          fields.push({ key: key, label: label, kind: node.answer_type || type.kind,
            choices: choices.map(function (choice) { return { label: choice.label, value: choice.value }; }) });
        }
        questions.push({ label: label, fields: fields });
      }
      // A question can be labelled by the Question headline above it. As in
      // ui-quotes.ts headlinesOfLeaves, each column or grid cell has its own scope.
      function walk(nodes, headline, cells) {
        nodes.forEach(function (node) {
          if (node.type === 'QuestionHeadline' && !cells) headline = (node.props && node.props.text || '').trim() || headline;
          if (node.children) walk(node.children, headline, node.type === 'Columns' || node.type === 'GridContainer');
          visit(node, headline);
        });
      }
      walk(model.content.components, model.headline_text, false);
      var next = JSON.stringify(questions);
      if (next === shape) return;
      var saved = Object.assign(Object.create(null), appliedAnswers());
      knownFields.forEach(function (field) { delete saved[field.key]; });
      Object.assign(saved, collectSamples(questionRows));
      shape = next;
      knownFields = [];
      questionRows.textContent = '';
      questions.forEach(function (question) {
        var row = append(questionRows, 'tr');
        append(row, 'th', question.label).setAttribute('scope', 'row');
        var cell = append(row, 'td');
        question.fields.forEach(function (field) {
          var value = saved[field.key];
          answerEditor(cell, field, field.member && value ? value[field.member] : value);
          knownFields.push(field);
        });
      });
      updateNames();
    }
    root.querySelector('[data-sample-add]').addEventListener('click', function () {
      var label = addSampleRow('');
      label.focus();
      var version = preview && preview.querySelector('[data-preview-version]');
      var variant = version && version.value;
      if (!variant || variant === extraVariant) return;
      extraVariant = variant;
      otherQuestions = [];
      updateNames();
      read('/variants/' + encodeURIComponent(variant) + '/rule-fields').then(function (reply) {
        if (version.value !== variant || extraVariant !== variant) return;
        otherQuestions = reply.fields.filter(function (q) { return q.group === 'question' &&
          !knownFields.some(function (f) { return f.key === q.internal_field; }); }).map(function (q) {
          return { key: q.internal_field, label: q.label, kind: q.value_type,
            choices: q.stored_choices ? q.stored_choices.map(function (c) { return { label: c.label, value: c.stored }; }) : q.choices };
        });
        updateNames();
      }).catch(function () {
        if (extraVariant === variant) { extraVariant = null; sampleStatus.setAttribute('role', 'alert'); sampleStatus.textContent = 'Could not load the other questions in this funnel.'; }
      });
    });`;

// Play › Use sample answers: keep the complete screen in the document and let the visitor runtime
// apply rules and fill parts that read earlier answers (line chart, scale, bars…).
// Runs inside the played document: once the first screen enters, record each sample answer whose question is
// NOT on a played screen (those the person answers while playing; recording them would fire their After an
// answer moves) through the engine's own recordAnswer, so every pack gets the normal answer hook.
// The runtime names an answer ref ("answer:<key>", calculations) only from the played screens' questions
// (l1/client/resolve.ts indexQuestions), so a question on an unplayed screen of the funnel (`others`, from the
// funnel preview) is also recorded under each of its ref names (l1/answer-key.ts answerRefNames).
// `charts` (Play with sample answers, one entry per played screen: the values the editor's canvas draws its charts with): each question on
// a played screen starts with its sample too, as its default answer in the engine's own copy of the settings. So what reads it on that
// screen is filled. The engine shows a picked choice itself; a box, a list and a slider are written here, once, when their screen opens.
export type PlayRefQuestion = { question_key?: string; question_id?: string; internal_field: string };
export function seedPlayAnswers(answers: Record<string, unknown>, others: PlayRefQuestion[] = [], charts: (Record<string, unknown> | null)[] | null = null): void {
  type Choice = { value: unknown };
  type Node = { internal_field?: string; question_id?: string; question_key?: string; type?: string; children?: Node[]; choices?: Choice[]; default_answer?: object;
    props?: { choice_source?: string; other?: { choices?: Choice[] } }; dyn?: { secret?: unknown; hidden_typing?: unknown } };
  type Box = Element & { value: string; type: string; dispatchEvent(event: Event): boolean };
  type Api = { config: { sections: { components: Node[] }[] }; answers(): Record<string, unknown>; current?(): number; sectionEl?(index: number): (Element & { hidden: boolean }) | null;
    recordAnswer?(field: string, value: unknown, questionId: string, host: Element): void };
  // The played document runs this source: its global object is the window.
  const runtime = (globalThis as unknown as { __LG_DYN__?: { register(lane: string, hooks: object): void;
    answerRefNames?(question: PlayRefQuestion): string[] } }).__LG_DYN__;
  if (!runtime) return;
  let api: Api | undefined;
  let seeded = false;
  let opened: Record<number, true> = {};
  const fields: Record<string, { name: string; value: unknown }> = Object.create(null); // by question id: the questions that start with a sample
  const keys: Record<string, true> = Object.create(null); // the names the engine reports those answers under
  let touched = false, drawing = false;
  const start = (node: Node, chart: Record<string, unknown> | null | undefined) => {
    (node.children || []).forEach(child => start(child, chart));
    const field = node.internal_field, id = node.question_id;
    if (!field || !id || (node.dyn && (node.dyn.secret || node.dyn.hidden_typing)) || (node.props && node.props.choice_source === "vehicle")) return;
    const has = (from: object, name: string) => Object.prototype.hasOwnProperty.call(from, name);
    const name = chart ? [field, node.question_key || "", "q_" + id].find(name => has(chart, name)) : undefined;
    let value = has(answers, field) ? answers[field] : name && chart![name];
    if (node.type === "MultiChoiceCardGroup" && value !== undefined && !Array.isArray(value)) value = [value];
    if (value === undefined || value === null || value === "" || (typeof value === "object" && !Array.isArray(value))) return;
    const offered = (node.choices || []).concat((node.props && node.props.other && node.props.other.choices) || []);
    if (offered.length) {
      const picked = ([] as unknown[]).concat(value).map(one => offered.find(choice => String(choice.value) === String(one)));
      if (picked.some(choice => !choice)) return;
      value = Array.isArray(value) ? picked.map(choice => choice!.value) : picked[0]!.value;
    }
    node.default_answer = { value, answer_source: "default_applied" };
    fields[id] = { name: field, value };
    keys[node.question_key || field] = true;
  };
  const page = globalThis as unknown as { addEventListener?(name: string, run: () => void, first: boolean): void };
  if (charts) ["click", "keydown"].forEach(name => page.addEventListener && page.addEventListener(name, () => { touched = true; }, true));
  runtime.register("play-samples", {
    // A sample is no tap: no message comes up and nothing moves on. Those parts leave a closed screen alone (l2/client/after-answer.ts),
    // and the engine gives a sample to the open first screen, once more when its session has started.
    answer(key: string) {
      const open = (!touched || drawing) && keys[key] && api && api.sectionEl && api.sectionEl(api.current!());
      if (!open || open.hidden) return;
      open.hidden = true;
      void Promise.resolve().then(() => { open.hidden = false; });
    },
    boot(engine: Api) {
      api = engine; seeded = false; opened = {};
      if (charts) engine.config.sections.forEach((section, at) => section.components.forEach(node => start(node, charts[at])));
    },
    screenEnter(index: number, _section: unknown, el: Element) {
      if (api && charts && !opened[index]) {
        opened[index] = true;
        const now = api.answers();
        const boxes = (el as unknown as { querySelectorAll(q: string): ArrayLike<Box> }).querySelectorAll("[data-lg-input]");
        Array.from(boxes).forEach(box => {
          const host = (box as unknown as { closest(q: string): Element | null }).closest("[data-lg-question]");
          const sample = host && fields[host.getAttribute("data-lg-question") || ""];
          if (!sample || box.type === "radio" || box.type === "checkbox") return;
          // The very first screen opens before the engine has given it its answers.
          const value = Object.prototype.hasOwnProperty.call(now, sample.name) ? now[sample.name] : sample.value;
          if (value === undefined || value === null || typeof value === "object") return;
          box.value = String(value);
          // The engine draws a slider's number and track on its event, once it listens.
          if (box.type === "range") void Promise.resolve().then(() => { drawing = true; box.dispatchEvent(new Event("input", { bubbles: true })); drawing = false; });
        });
      }
      if (seeded || !api || typeof api.recordAnswer !== "function") return;
      seeded = true;
      const played: Record<string, true> = Object.create(null);
      const walk = (nodes: Node[] | undefined) => (nodes || []).forEach(node => {
        if (!node) return;
        if (node.internal_field) played[node.internal_field] = true;
        walk(node.children);
      });
      api.config.sections.forEach(section => walk(section.components));
      const have = api.answers();
      const record = (name: string, value: unknown) => {
        if (!name || played[name] || Object.prototype.hasOwnProperty.call(have, name)) return;
        played[name] = true;
        api!.recordAnswer!(name, value, "", el);
      };
      Object.keys(answers).forEach(field => {
        if (played[field] || Object.prototype.hasOwnProperty.call(have, field)) return;
        record(field, answers[field]);
        others.forEach(question => {
          if (question.internal_field !== field) return;
          // Without the account pack's answerRefNames, a plain question id still has its "q_<id>" name
          // (answer-key.ts answerRefNames: only an id with other characters needs the hashed suffix).
          const names = runtime.answerRefNames ? runtime.answerRefNames(question)
            : [question.question_key || "", question.question_id && /^[A-Za-z0-9_-]+$/.test(question.question_id) ? "q_" + question.question_id : ""];
          names.forEach(name => record(name, answers[field]));
        });
      });
    },
  });
}

/** The played screens' place among all the funnel's screens decides the progress row and Back, as for a visitor who walked there:
 *  one screen shown alone (Preview), or Play from a later screen. */
export function placeAloneScreen(before: number, after: number, alone = true): void {
  // The played document runs this source: its global object is the window.
  // Element here is the worker's own type, not a browser's: it knows attributes only.
  type Row = Element & { hidden: boolean; style: { width: string }; textContent: string | null; querySelector(q: string): Row | null; querySelectorAll(q: string): ArrayLike<Row> };
  type Watch = { observe(el: Row, what: object): void; takeRecords(): unknown };
  const { document, MutationObserver, addEventListener, __LG_DYN__: runtime } = globalThis as unknown as { document: { querySelectorAll(q: string): ArrayLike<Row> };
    MutationObserver: new (seen: (records: { target: Row }[]) => void) => Watch; addEventListener(name: string, run: () => void): void;
    __LG_DYN__?: { register(lane: string, hooks: object): void } };
  const paint = (el: Row, now: number, total: number) => {
    const words = "Step " + now + " of " + total, share = Math.round(now / total * 100) + "%";
    el.setAttribute("aria-valuemax", String(total));
    el.setAttribute("aria-valuenow", String(now));
    el.setAttribute("data-lg-progress-current", String(now));
    el.setAttribute("data-lg-progress-total", String(total));
    if (el.hasAttribute("aria-valuetext")) el.setAttribute("aria-valuetext", words);
    const bar = el.querySelector("[data-lg-progress-bar]"), label = el.querySelector("[data-lg-progress-label]");
    const text = el.getAttribute("data-mode") === "percent" ? share : words;
    if (bar) bar.style.width = share;
    Array.from(el.querySelectorAll(".lg-step")).forEach((dot, i) => { if (i === now - 1) dot.setAttribute("data-active", "true"); else dot.removeAttribute("data-active"); });
    if (label) label.textContent = text;
    else if (!bar) el.textContent = text;
  };
  if (!runtime) {
    // The older engine calls nobody. It writes the total on each row after every change: count the other screens in then.
    addEventListener("DOMContentLoaded", () => Array.from(document.querySelectorAll("[data-lg-progress]")).forEach(row => {
      const count = () => {
        const total = Number(row.getAttribute("data-lg-progress-total"));
        if (total) paint(row, Number(row.getAttribute("data-lg-progress-current")) + before, total + before + after);
        watch.takeRecords();
      };
      const watch = new MutationObserver(count);
      count();
      watch.observe(row, { attributes: true, attributeFilter: ["data-lg-progress-total"] });
    }));
    return;
  }
  runtime.register("play-alone", {
    // The engine writes Back and then the progress rows after every change; it calls this for each row it wrote.
    progress(index: number, total: number, el: Row) {
      // In Play a still picture of Back stands there until the person has a screen to go back to (assemble).
      if (before && alone) Array.from(document.querySelectorAll("[data-lg-back]")).forEach(back => { back.hidden = false; });
      paint(el, index + 1 + before, total + before + after);
      return true;
    },
  });
}

export function installPlayOffers(offers: Record<string, unknown>): void {
  // This function is serialized into Play's sandbox, never installed on the admin page.
  globalThis.fetch = async (resource, options) => {
    if (resource === "/lg/dyn/l8/offer" && typeof options?.body === "string") {
      const source = JSON.parse(options.body)?.source;
      const id = source?.auction ?? source?.offer;
      if (typeof id === "string" && Object.hasOwn(offers, id)) return Response.json(offers[id]);
    }
    return Response.json({ error: "no_offer" }, { status: 404 });
  };
}

type PlayRoute = { page_plan: { section_public_id: string; page_id: string; slot_id: string; assignment_reason: string }[]; cps: string[] };
/** Play's preview engine asks no server for its attempt and has no connection. This gives it the plan and the screens where an answer
 *  can open another funnel, and carries its question about the answer (/lg/ck) to the editor, so the engine moves as on the visitor's page. */
export function installPlayRoute(route: PlayRoute): void {
  // This function is serialized into Play's sandbox, never installed on the admin page.
  type Said = { source: unknown; data?: { type?: string; id?: number; answer?: unknown } };
  const page = globalThis as unknown as { fetch: typeof fetch; parent: { postMessage(data: object, to: string): void };
    addEventListener(name: string, run: (event: Said) => void): void; removeEventListener(name: string, run: (event: Said) => void): void };
  // The engine makes its preview attempt itself. The first time it reads one of these two from it, the attempt gets it as its own.
  (["page_plan", "cps"] as const).forEach(name => Object.defineProperty(Object.prototype, name, { configurable: true, get(this: Record<string, unknown>) {
    if (!Object.prototype.hasOwnProperty.call(this, "funnel_attempt_id")) return undefined;
    delete (Object.prototype as unknown as Record<string, unknown>)[name];
    return this[name] = route[name];
  } }));
  const other = page.fetch;
  let asked = 0;
  page.fetch = (async (resource: string, options?: { body?: unknown }) => {
    if (resource !== "/lg/ck") return other(resource, options as never);
    const { v, a } = JSON.parse(String(options!.body)) as { v: string; a: unknown };
    const id = ++asked;
    return new Promise<Response>(resolve => {
      const hear = (event: Said) => {
        if (event.source !== page.parent || !event.data || event.data.type !== "lg-play-route" || event.data.id !== id) return;
        page.removeEventListener("message", hear);
        resolve(Response.json(event.data.answer));
      };
      page.addEventListener("message", hear);
      page.parent.postMessage({ type: "lg-play-answer", id, v, a }, "*");
    });
  }) as unknown as typeof fetch;
}

export function studioOffersScript(offers: Record<string, unknown>): string {
  return `<script>(${embedFn(installPlayOffers)})(${jsonForScriptTag(offers)});</script>`;
}

// There is no engine-wide pause. Capture the painted state in the opaque
// runtime document. Its parent replaces the frame, destroying its timers.
const freezeScreen = `window.addEventListener('message', function (event) {
  if (event.source !== window.parent || event.data !== 'lg-play-pause') return;
  (document.getAnimations ? document.getAnimations() : []).forEach(function (animation) {
    animation.pause();
    try { animation.commitStyles(); } catch (_) { /* e.g. a pseudo-element */ }
  });
  var page = document.documentElement;
  Array.prototype.forEach.call(page.querySelectorAll('input,select,textarea'), function (field) {
    if (field.tagName === 'SELECT') {
      Array.prototype.forEach.call(field.options, function (option) { option.toggleAttribute('selected', option.selected); });
    } else if (field.tagName === 'TEXTAREA') field.textContent = field.value;
    else {
      field.setAttribute('value', field.value);
      field.toggleAttribute('checked', field.checked);
    }
  });
  Array.prototype.forEach.call(page.querySelectorAll('script,iframe,object,embed'), function (node) { node.parentNode.removeChild(node); });
  Array.prototype.forEach.call(page.querySelectorAll('[autoplay]'), function (node) { node.removeAttribute('autoplay'); });
  var style = document.createElement('style');
  style.textContent = '*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}';
  document.head.appendChild(style);
  if (window.scrollY) {
    page.style.overflow = 'hidden';
    document.body.style.position = 'relative';
    document.body.style.top = -window.scrollY + 'px';
  }
  window.parent.postMessage({ type: 'lg-play-frozen', html: '<!doctype html>' + page.outerHTML }, '*');
});
document.addEventListener('DOMContentLoaded', function () { window.parent.postMessage({ type: 'lg-play-running' }, '*'); });`;

// The enclosing document owns frame-src. Even a visitor action that assigns
// location in the inner frame cannot navigate it to a tracking or payment URL.
// The screen inherits connect-src, including the restriction on sendBeacon.
const playShell = `<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; frame-src about:; connect-src 'none'; form-action 'none'; base-uri 'none'; script-src 'unsafe-inline'; script-src-attr 'none'; style-src 'unsafe-inline' https: http:; img-src https: http: data: blob:; font-src https: http: data:; media-src https: http: data: blob:">
<style>html,body,iframe{display:block;width:100%;height:100%;margin:0;border:0}</style></head><body>
<iframe sandbox="allow-scripts" title="Playing screen"></iframe><script>
var screenFrame = document.querySelector('iframe');
var paused = false;
window.addEventListener('message', function (event) {
  var data = event.data;
  if (event.source === window.parent) {
    if (data === 'lg-play-pause') {
      paused = true;
      screenFrame.contentWindow.postMessage(data, '*');
    } else if (data && data.type === 'lg-play-document' && !screenFrame.hasAttribute('srcdoc')) {
      screenFrame.setAttribute('srcdoc', data.html);
    } else if (data && data.type === 'lg-play-route') screenFrame.contentWindow.postMessage(data, '*');
    return;
  }
  if (event.source !== screenFrame.contentWindow || !data) return;
  if (!paused && (data.type === 'lg-preview-event' || data.type === 'lg-play-running' || data.type === 'lg-play-answer')) {
    window.parent.postMessage(data, '*');
  } else if (paused && data.type === 'lg-play-frozen') {
    var still = document.createElement('iframe');
    still.setAttribute('title', 'Paused screen');
    still.setAttribute('sandbox', '');
    still.setAttribute('inert', '');
    still.setAttribute('srcdoc', data.html);
    screenFrame.parentNode.replaceChild(still, screenFrame);
    screenFrame = still;
    window.parent.postMessage({ type: 'lg-play-paused' }, '*');
  }
});
window.parent.postMessage({ type: 'lg-play-ready' }, '*');
</script></body></html>`;

// WI-03: developer tools. Only the developer page draws them (developer/page.ts).
const playTools = `<button type="button" data-play-screen title="Play this screen">▶ Play</button>
  <button type="button" data-play-pause disabled>Pause</button>
  <details class="builder-menu">
  <summary aria-label="Play options and test tools" title="Play options and test tools">Test tools ▴</summary>
  <div class="builder-pop">
  <div data-play-controls id="lg-play-panel" role="tabpanel" aria-labelledby="lg-play-tab">
    <button type="button" data-play-start>Play from the start</button>
    <div data-play-answers role="group" aria-label="Answers while playing">
      <span>Answers while playing</span>
      <button type="button" class="btn btn-sm" data-play-mode="ask" aria-pressed="false">Ask me</button>
      <button type="button" class="btn btn-sm" data-play-mode="sample" aria-pressed="true">Use sample answers</button>
    </div>
  </div>
  <div data-play-tabs role="tablist" aria-label="Preview and Play">
    <button type="button" role="tab" id="lg-play-tab" aria-controls="lg-play-panel" aria-selected="true">Play</button>
    <button type="button" role="tab" id="lg-test-tools-tab" aria-controls="lg-test-tools" aria-selected="false" tabindex="-1">Test tools</button>
  </div>
  <span data-sample-error role="alert"></span>
  <section id="lg-test-tools" role="tabpanel" aria-labelledby="lg-test-tools-tab" hidden>
    <fieldset aria-label="State simulator"><legend>Show the part as</legend>${LEADGEN_PREVIEW_SIM_STATES.map(state =>
      `<button type="button" class="btn btn-sm" data-play-state="${state}"${state === "validation_success" ? ' title="Validation success"' : ""} aria-pressed="${state === "default"}">${stateLabels[state]}</button>`).join("")}</fieldset>
    <table><caption>Sample answers</caption><thead><tr><th scope="col">Question</th><th scope="col">Answer</th></tr></thead>
      <tbody data-sample-questions></tbody><tbody data-sample-extra></tbody>
    </table>
    <datalist id="lg-sample-question-names"></datalist>
    <button type="button" class="btn btn-sm" data-sample-add>+ Add an answer</button>
    <button type="button" class="btn btn-sm btn-primary" data-sample-apply>Apply sample answers</button>
    <span data-sample-status role="status"></span>
    <details><summary>Advanced</summary>
      <label>Sample answers (JSON)<textarea id="lg-dependency-answers" rows="3" data-dependency-answers aria-label="Sample answers for the state sims" placeholder='{ "currently_insured": true }'></textarea></label>
      <button type="button" data-json-apply>Apply JSON</button>
      <div data-dependency-answers-error role="alert" hidden></div>
      <div data-dependency-status role="status"></div>
    </details>
  </section>
  <button type="button" data-studio-overlay-toggle aria-pressed="false" title="Offer mapping overlay">Mapping on canvas</button>
  <details data-studio-events-panel><summary>Events</summary>
    <button type="button" data-studio-events-clear>Clear</button>
    <iframe id="lg-events-probe-frame" title="Test events" sandbox="allow-scripts" tabindex="-1" hidden></iframe>
    <ol class="studio-events-list" data-studio-events-list aria-live="polite"></ol>
  </details>
  </div></details>
  <span data-play-status role="status"></span>`;

export const module: StudioModule = {
  key: "play",
  region: "canvas",
  html: () => playTools,
  // These rows show on the developer page only: a switch for its mapping overlay, "Part id" and "Raw part data", and the rows of "Preview settings" that press the tools above.
  css: `html:not([data-developer]) :is([data-insp-control^="scr-answer-offer-map/preview/show-mapping-on-the-page"],
    [data-insp-control$="/advanced/part-id"],[data-insp-control$="/advanced/raw-part-data"],
    [data-insp-control^="fn-preview/play/"]:not([data-insp-control$="/jump-to-screen"]),[data-insp-control^="fn-preview/test-tools/"],
    [data-insp-entry="fn-preview"] [data-insp-tab-btn="Test tools"]){display:none!important}
    [data-insp-root]:has([data-insp-entry]:not([hidden]) [data-developer-link])>[data-insp-developer],
    [data-insp-root]:has([data-insp-entry]:not([hidden]) [data-insp-tab]:not([hidden],[data-insp-tab="Content"]))>[data-insp-developer]{display:none}
    [data-developer-link]{display:inline-block;margin:8px 0;font-size:12px}
    [data-play-controls]{display:flex;align-items:center;flex-wrap:wrap;gap:6px}
    [data-play-answers]{display:flex;align-items:center;flex-wrap:wrap;gap:4px}
    [data-play-mode][aria-pressed="true"],[data-play-state][aria-pressed="true"]{font-weight:700;background:var(--c-primary,#1b3a5c);color:#fff}
    [data-play-controls][hidden],#lg-test-tools[hidden]{display:none}
    [data-play-tabs]{display:flex;gap:4px;margin-bottom:6px}
    [data-play-tabs] button{font:inherit;cursor:pointer;padding:4px 8px;border:0;background:transparent}
    [data-play-tabs] [aria-selected="true"]{font-weight:700;border-bottom:2px solid var(--c-primary)}
    #lg-test-tools fieldset{border:0;margin:0;padding:0}
    #lg-test-tools table{border-collapse:collapse;margin:8px 0}
    #lg-test-tools caption,#lg-test-tools th{text-align:start}
    #lg-test-tools th,#lg-test-tools td{padding:3px 10px 3px 0}
    #lg-test-tools label{display:block}
    .studio-root .lg-states-simulator,.studio-root [data-dependency-panel] :is(label,textarea,#lg-dependency-apply){display:none}
    [data-play-controls] p{flex-basis:100%;margin:0}
    .studio-play-host{position:relative}
    .studio-play-surface{position:absolute;inset:0;z-index:2;overflow:hidden;background:var(--c-surface,#fff)}
    .studio-root .studio-play-surface iframe{position:absolute;left:50%;top:0;max-width:none;border:0;transform-origin:top center}`,
  script: `window.__LG_INSPECTOR__.module('play', { mount: function (root, studio) {
    // The Studio draws no tools, yet ▶ Preview builds its page here: they stand in memory, with the sample answers on.
    var inMemory = !root.querySelector('[data-play-screen]');
    if (inMemory) { root = document.createElement('div'); root.innerHTML = ${jsonForScriptTag(playTools)}; }
    var buildBody = ${embedFn(previewRequestBody)};
    var continueRule = ${embedFn(parseSectionContinueVisibleWhen)};
    var host = document.querySelector('.studio-cell-canvas');
    var preview = document.querySelector('[data-studio-module="preview"]');
    var picker = preview && preview.querySelector('[data-preview-in]');
    var pause = root.querySelector('[data-play-pause]');
    var status = root.querySelector('[data-play-status]');
    var surface = document.createElement('div');
    surface.className = 'studio-play-surface';
    var frame, request, pendingHtml, width, playRoute;
    ${sampleTable}

    var modeKey = 'lg-studio-play-answers';
    var mode = 'sample';
    // The choice belongs to the tools: a Studio without them could not switch it back.
    try { if (!inMemory && window.localStorage.getItem(modeKey) === 'ask') mode = 'ask'; } catch (_) {}
    var modes = root.querySelectorAll('[data-play-mode]');
    function showMode() {
      Array.prototype.forEach.call(modes, function (button) {
        button.setAttribute('aria-pressed', String(button.getAttribute('data-play-mode') === mode));
      });
    }
    showMode();
    Array.prototype.forEach.call(modes, function (button) {
      button.addEventListener('click', function () {
        var next = button.getAttribute('data-play-mode');
        if (next === mode) return;
        stop();
        mode = next;
        try { window.localStorage.setItem(modeKey, mode); } catch (_) {}
        showMode();
      });
    });
    function answersForPlay() {
      if (mode === 'ask') return null;
      var answers = appliedAnswers();
      return Object.keys(answers).length ? answers : null;
    }

    var probe = root.querySelector('#lg-events-probe-frame');
    var events = root.querySelector('[data-studio-events-panel]');
    function stop() {
      if (probe && probe.hasAttribute('srcdoc')) probe.removeAttribute('srcdoc');
      if (request) request.abort();
      request = null;
      frame = null;
      playRoute = null;
      pendingHtml = null;
      surface.textContent = '';
      if (surface.parentNode) surface.parentNode.removeChild(surface);
      if (host) host.classList.remove('studio-play-host');
      pause.disabled = true;
      status.textContent = '';
      sampleStatus.textContent = '';
      sampleError.textContent = '';
    }
    function fit() {
      if (!frame || !surface.clientWidth) return;
      var scale = Math.min(1, surface.clientWidth / width);
      frame.style.width = width + 'px';
      frame.style.height = Math.ceil(surface.clientHeight / scale) + 'px';
      frame.style.transform = 'translateX(-50%) scale(' + scale + ')';
    }
    if (host && window.ResizeObserver) new window.ResizeObserver(fit).observe(host);

    function viewport() {
      var button = preview && preview.querySelector('[data-preview-device][aria-pressed="true"]');
      var desktop = button && button.getAttribute('data-preview-device') === 'desktop';
      width = desktop ? 1280 : 390;
      return desktop ? 'desktop' : 'mobile';
    }
    function showFrame(title, sandbox, html) {
      frame = document.createElement('iframe');
      frame.setAttribute('title', title);
      frame.setAttribute('sandbox', sandbox);
      frame.setAttribute('srcdoc', html);
      host.classList.add('studio-play-host');
      host.appendChild(surface);
      surface.appendChild(frame);
      fit();
      // On a narrow Studio the canvas cell sits far below these buttons. Chrome pauses animation frames in an
      // off-screen cross-origin frame, so the played screen's frame-timed parts (ranked list numbers, reveals)
      // never drew. Bring the played screen into view when it is out of sight.
      var box = surface.getBoundingClientRect();
      if (surface.scrollIntoView && (box.bottom <= 0 || box.top >= (window.innerHeight || 0))) surface.scrollIntoView({ block: 'start' });
    }

    function read(path, signal, body) {
      var init = { credentials: 'same-origin', signal: signal, headers: { Accept: 'application/json' } };
      if (body !== undefined) {
        init.method = 'POST';
        init.headers['Content-Type'] = 'application/json';
        init.body = JSON.stringify(body);
      }
      return window.fetch('/api/admin/leadgen' + path, init).then(function (response) {
        if (!response.ok) throw new Error('Could not load the screen for Play.');
        return response.json();
      });
    }
    function selectedVariant(funnel, editedId, signal) {
      // L2-05 draws the exact picked variant and quote IDs on its preview root.
      var canvas = preview.querySelector('.studio-preview-canvas');
      var drawn = canvas && canvas.contentDocument && canvas.contentDocument.getElementById('lg-funnel-root');
      if (drawn && drawn.getAttribute('data-funnel-id') === funnel && drawn.getAttribute('data-funnel-variant-id')) {
        return Promise.resolve(drawn.getAttribute('data-funnel-variant-id'));
      }
      // The picker can change before its canvas paints. Use the same first
      // usage row per funnel as preview.ts, including an inactive picked arm.
      var usage = editedId ? read('/sections/' + encodeURIComponent(editedId) + '/usage', signal) : Promise.resolve(null);
      return usage.then(function (reply) {
        var row = reply && reply.usage.variants.find(function (item) { return item.funnel_public_id === funnel; });
        if (row && row.variant_public_id) return row.variant_public_id;
        return read('/funnels/' + encodeURIComponent(funnel), signal).then(function (owner) {
          var variant = owner.variants.find(function (v) { return v.status === 'active'; }) || owner.variants[0];
          if (!variant) throw new Error('This funnel has no version to play.');
          return variant.public_id;
        });
      });
    }
    // theme: undefined follows the Studio's own theme choice. The overlay names an id, null (the default look) or
    // '' (the picked quote's own theme, whatever the Studio's hidden list holds).
    function sectionBody(id, model, device, inFrame, chosenTheme) {
      var version = preview && preview.querySelector('[data-preview-version]');
      var site = preview && preview.querySelector('[data-preview-site]');
      var body = buildBody({ content: model.content, designOverrides: model.design_overrides, viewport: device, funnelPublicId: inFrame && picker ? picker.value : null,
        variantPublicId: inFrame && version ? version.value : null, siteId: inFrame && site ? site.value : null });
      var theme = preview && preview.querySelector('[data-studio-preview-theme]');
      var design = document.getElementById('lg-preview-design');
      if (chosenTheme !== undefined) { if (chosenTheme) body.theme_id = chosenTheme; }
      else if (theme && theme.value) body.theme_id = theme.value;
      if (design && design.value) body.design_id = design.value;
      if (id) body.section_public_id = id;
      if (id === studio.state().public_id) body.look_read_back = true;
      body.headline = model.headline_text;
      body.subheadline = model.subheadline_text;
      body.continue_mode = model.continue_mode;
      body.address_validation_enabled = model.address_validation_enabled;
      body.design_overrides = model.design_overrides;
      body.continue_timing = model.continue_timing;
      body.dyn = model.dyn;
      body.display_mode = model.display_mode;
      return body;
    }
    function screenDocument(id, model, device, signal, answers, themeFrom, sampleScreen, chosenTheme, sibling) {
      // frame_context returns composed markup before the handler's runtime branch.
      var body = sectionBody(id, model, device, false, chosenTheme);
      if (sibling && /"Checkout"/.test(body.content_json)) body.studio_sibling = sibling;
      body.runtime = true;
      if (/"(conditional|continue_visible_when|requiredWhen)"/.test(body.content_json)) body.play_screen = true;
      // P15 A1: the picked funnel's theme (and its saved dyn styles) themes Play like the visitor page.
      if (themeFrom && !chosenTheme && chosenTheme !== null) body.theme_from = { funnel_public_id: themeFrom.funnel_public_id, variant_public_id: themeFrom.variant_public_id };
      if (/"(Checkout|Visual|Rating|button_look|button_action|stick|conditional|units)"/.test(body.content_json)) {
        body.studio_play = true;
        if (sampleScreen) body.studio_answers = answers || {};
        if (themeFrom) {
          // A screen of a funnel that an answer opens sells that funnel's offers.
          var owner = themeFrom.opened && themeFrom.opened[id];
          body.studio_funnel = owner ? owner.funnel : themeFrom.funnel_public_id;
          body.studio_variant = owner ? owner.variant : themeFrom.variant_public_id;
        }
      }
      if (answers) body.sim = { answers: answers };
      return read('/sections/preview', signal, body).then(function (reply) {
        if (!reply.preview || !reply.preview.events_html) throw new Error('The runtime preview is unavailable.');
        var doc = new DOMParser().parseFromString(reply.preview.events_html, 'text/html');
        var shell = doc.getElementById('lg-funnel-root');
        if (!shell || shell.getAttribute('data-lg-preview') !== '1') throw new Error('The runtime preview is unavailable.');
        var config = JSON.parse(doc.getElementById('lg-config').textContent);
        var section = config.sections[0];
        var rule = continueRule(body.content_json);
        if (rule && !section.continue_visible_when) section.continue_visible_when = rule;
        var unit = { doc: doc, config: config, section: section, el: shell.querySelector('[data-lg-section]'),
          offers: reply.preview.studio_offers, version: reply.preview.studio_version, chartAnswers: reply.preview.chart_answers };
        var inspector = window.__LG_INSPECTOR__;
        var layout = inspector && inspector.layoutPreview && inspector.layoutPreview(section.components, id, true);
        if (!layout) return unit;
        return layout.then(function (preview) {
          if (preview.css) doc.head.appendChild(doc.createElement('style')).textContent = preview.css;
          return unit;
        });
      });
    }
    function questionElements(doc) {
      var found = Object.create(null);
      if (doc) Array.prototype.forEach.call(doc.querySelectorAll('[data-lg-question]'), function (node) {
        found[node.getAttribute('data-lg-question')] = node;
      });
      return found;
    }
    // A still simulation uses the event-only document when the operator opens Events.
    function testEvents(model, sim, controller) {
      if (!probe || !events.open) return;
      var body = sectionBody(studio.state().public_id, model, viewport(), false);
      body.runtime = true;
      body.sim = sim;
      read('/sections/preview', controller.signal, body).then(function (reply) {
        if (request === controller && events.open && reply.preview.events_html) probe.setAttribute('srcdoc', reply.preview.events_html);
      }).catch(function () { if (request === controller) sampleStatus.textContent = 'Events unavailable'; });
    }
    if (events) events.addEventListener('toggle', function () {
      if (!events.open) probe.removeAttribute('srcdoc');
      else if (!toolsPanel.hidden) simulate(false);
    });
    function simulate(refreshQuestions) {
      stop();
      var model = studio.draftSection();
      var toggle = preview && preview.querySelector('[data-preview-frame]');
      var body = sectionBody(studio.state().public_id, model, viewport(), toggle && toggle.checked);
      var controller = request = new AbortController();
      var answers = appliedAnswers();
      var sim = { state: simState };
      if (Object.keys(answers).length || simState !== 'default') sim.answers = answers;
      function render(simulation) { return read('/sections/preview', controller.signal, Object.assign({}, body, { sim: simulation })); }
      var result;
      if (refreshQuestions || !questionsReady) {
        questionsReady = false;
        // Start with the editable screen, including unsaved questions. The
        // normal render supplies every compound input, including hidden branches.
        if (shape === undefined) {
          var editor = document.getElementById('lg-studio-canvas-frame');
          renderQuestions(model, questionElements(editor && editor.contentDocument));
        }
        result = render({ state: 'default' }).then(function (normal) {
          if (request !== controller) return;
          var doc = new DOMParser().parseFromString(normal.preview.html, 'text/html');
          renderQuestions(model, questionElements(doc));
          questionsReady = true;
          return simState === 'default' && !sim.answers ? normal : render(sim);
        });
      } else result = render(sim);
      sampleStatus.setAttribute('role', 'status'); sampleStatus.textContent = 'Loading preview…';
      result.then(function (reply) {
        if (request !== controller) return;
        testEvents(model, sim, controller);
        var statusBox = root.querySelector('[data-dependency-status]');
        var dep = reply.dependencies;
        if (statusBox) statusBox.textContent = dep ? (dep.visible_question_ids || []).length + ' visible · ' +
          (dep.continue_blocked ? 'Required · ' + (dep.blocking_question_ids || []).join(', ') : 'Continue enabled') : '';
        if (host) showFrame('Test tools preview', '', '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>body{margin:0;overflow-wrap:anywhere}</style><style>' +
          reply.preview.css + '</style></head><body>' + reply.preview.html + '</body></html>');
        sampleStatus.textContent = '';
      }).catch(function () {
        if (request === controller) { sampleStatus.setAttribute('role', 'alert'); sampleStatus.textContent = 'Could not load the test preview. Try again.'; }
      });
    }
    var playPanel = root.querySelector('[data-play-controls]');
    var tabs = root.querySelector('[data-play-tabs]').querySelectorAll('[role="tab"]');
    playPanel.parentNode.appendChild(playPanel);
    Array.prototype.forEach.call(tabs, function (tab, index) {
      tab.addEventListener('click', function () {
        var testing = index === 1;
        Array.prototype.forEach.call(tabs, function (item) {
          item.setAttribute('aria-selected', String(item === tab));
          item.setAttribute('tabindex', item === tab ? '0' : '-1');
        });
        playPanel.hidden = testing;
        toolsPanel.hidden = !testing;
        if (testing) simulate(true);
        else stop();
      });
      tab.addEventListener('keydown', function (event) {
        var next;
        if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') next = tabs[1 - index];
        else if (event.key === 'Home') next = tabs[0];
        else if (event.key === 'End') next = tabs[1];
        else return;
        event.preventDefault();
        next.focus();
        next.click();
      });
    });
    var states = root.querySelectorAll('[data-play-state]');
    Array.prototype.forEach.call(states, function (button) {
      button.addEventListener('click', function () {
        simState = button.getAttribute('data-play-state');
        Array.prototype.forEach.call(states, function (item) { item.setAttribute('aria-pressed', String(item === button)); });
        simulate(false);
      });
    });
    root.querySelector('[data-json-apply]').addEventListener('click', function () {
      var parsed = appliedAnswers();
      if (sampleError.textContent) return;
      applied = parsed;
      shape = undefined;
      simulate(true);
    });
    root.querySelector('[data-sample-apply]').addEventListener('click', function () {
      applied = collectSamples(toolsPanel);
      if (legacySamples) {
        legacySamples.value = JSON.stringify(applied);
        if (legacySamples.dispatchEvent) legacySamples.dispatchEvent(new Event('change'));
      }
      simulate(false);
    });
    // dyn_engine: the server's engine answer (decideEngine) for the funnel played; a screen played alone has none, so
    // only its own preview's engine script (also decideEngine) loads the dyn engine. Fix round 1 (R-f, §6 rule 4).
    function assemble(units, quote, openPopup, answers, others, before, framePreview, dyn_engine, after, screenCss, prefill, pageMargin, route) {
      var first = units[0], doc = first.doc, mount = doc.querySelector('[data-lg-mount]');
      // The outer sandbox and the played document each have their own body.
      doc.head.appendChild(doc.createElement('style')).textContent = 'body{margin:' + (pageMargin ? '8px' : '0') + ';overflow-wrap:anywhere}' + (screenCss || '');
      var banners = mount.querySelector('[data-lg-banners]');
      var dynamicEngine, packs = new Map(), styles = new Set(), offers = Object.create(null);
      function addPack(name) {
        if (packs.has(name)) return;
        var scripts = ${jsonForScriptTag(quotePackScripts)};
        var tag = doc.createElement('script');
        tag.setAttribute('data-lg-dyn-pack', name);
        tag.textContent = scripts[name];
        packs.set(name, tag);
      }
      first.config.sections = units.map(function (unit, index) {
        if (unit.config.preview_units) {
          first.config.preview_units = Object.assign(first.config.preview_units || {}, unit.config.preview_units);
        }
        if (unit.offers) {
          Object.assign(offers, unit.offers);
          first.config.variant_label = unit.version;
        }
        unit.section.section_index = index;
        unit.el.setAttribute('data-lg-index', index);
        if (index) unit.el.setAttribute('data-screen-label', String(index + 1).padStart(2, '0') + ' · ' + unit.section.headline);
        unit.el.hidden = index !== 0;
        if (index) mount.insertBefore(unit.el, banners);
        // Answer media and choice styles depend on the parts in each screen.
        Array.prototype.forEach.call(unit.doc.querySelectorAll('head style'), function (style) {
          if (index && !styles.has(style.textContent)) doc.head.appendChild(style);
          styles.add(style.textContent);
        });
        dynamicEngine = dynamicEngine || unit.doc.querySelector('script[data-lg-dyn-engine]');
        Array.prototype.forEach.call(unit.doc.querySelectorAll('script[data-lg-dyn-pack]'), function (tag) {
          packs.set(tag.getAttribute('data-lg-dyn-pack'), tag);
        });
        return unit.section;
      });
      if (framePreview) {
        // Reuse the composed frame with its header, progress and Back controls.
        // Keep the safe preview root and the draft section mount built above.
        var frame = new DOMParser().parseFromString(framePreview.html, 'text/html').getElementById('lg-funnel-root');
        var shell = doc.getElementById('lg-funnel-root');
        var css = doc.createElement('style');
        css.textContent = framePreview.css;
        // Play this screen omits the preceding screens. Show the chosen look
        // without inventing a history entry or a second navigation control.
        if (before.length) {
          first.config.preview_progress_before = before;
          // Opt the header into the progress pack's full count. The engine
          // only knows about the screens included in this Play session.
          var counter = quote.progress && quote.progress.counter;
          if (counter && counter.place === 'header' && counter.start_offset === undefined) counter.start_offset = 0;
        }
        var back = before.length && frame.querySelector('.lg-frame-back');
        if (back) {
          var button = back.querySelector('[data-lg-back]');
          var still = doc.createElement('span');
          still.className = 'lg-back';
          still.setAttribute('data-play-back-preview', '');
          still.setAttribute('aria-hidden', 'true');
          if (button.hasAttribute('style')) still.setAttribute('style', button.getAttribute('style'));
          var arrow = quote.flow && quote.flow.screens.some(function (row) {
            return row.section === first.section.section_public_id && row.back_button === 'arrow_only';
          });
          still.innerHTML = arrow ? ${jsonForScriptTag(BACK_ARROW_SVG)} : button.innerHTML;
          back.appendChild(still);
          css.textContent += '[data-play-back-preview]{display:none!important;pointer-events:none}' +
            '#lg-funnel-root .lg-frame-back:has(>[data-play-back-preview])>[data-lg-back][hidden]{display:none!important}' +
            '#lg-funnel-root .lg-frame-back>[data-lg-back][hidden]+[data-play-back-preview]{display:inline-flex!important}';
        }
        doc.head.appendChild(css);
        shell.className += ' ' + frame.className;
        // With a theme picked by id the preview route leaves this mark out, and the theme's own styles need it.
        var template = frame.getAttribute('data-frame-template');
        if (template && !shell.hasAttribute('data-frame-template')) shell.setAttribute('data-frame-template', template);
        shell.removeAttribute('style');
        shell.removeChild(mount);
        // The slot can contain Back and progress just before its placeholder.
        // Replace only that placeholder so controls below the card stay below it.
        var placeholder = frame.querySelector('[data-lg-mount]');
        placeholder.parentNode.replaceChild(mount, placeholder);
        // Every area of the frame, in the visitor page's order.
        Array.from(frame.children).forEach(function (child) { shell.appendChild(child); });
        // The engine counts only the screens it plays. An area for certain screens keeps its place among all of them.
        Array.prototype.forEach.call(shell.querySelectorAll('[data-show-on],[data-frame-pages]'), function (area) {
          var on = area.getAttribute('data-show-on');
          if ((on === 'first' && before.length) || (on === 'final' && after && after.length)) return area.parentNode.removeChild(area);
          var pages = !on && area.getAttribute('data-frame-pages');
          if (pages) area.setAttribute('data-frame-pages', pages.replace(/\\d+/g, function (page) { return Math.max(0, page - before.length); }));
        });
        ['l1', 'l6-text', 'l6-progress'].forEach(addPack);
      }
      if (Object.keys(quote).length) {
        first.config.dyn = { quote: quote };
        if (quote.variables) ['l1', 'l1-calc'].forEach(addPack);
        if (quote.popups) ['l7', 'l7-triggers'].forEach(addPack);
        if (!dynamicEngine && dyn_engine === true) {
          dynamicEngine = doc.createElement('script');
          dynamicEngine.setAttribute('data-lg-dyn-engine', '');
          dynamicEngine.textContent = ${jsonForScriptTag(inlineSource(LG_DYN_ENGINE_JS))};
          ['l3-prefetch', 'l12'].forEach(addPack);
        }
      }
      function placeScreens() {
        var place = doc.createElement('script');
        place.textContent = '(' + ${jsonForScriptTag(embedFn(placeAloneScreen))} + ')(' + before.length + ',' + (after ? after.length : 0) + ',' + !!after + ');';
        doc.body.appendChild(place);
      }
      if (dynamicEngine) {
        // One engine and one instance of each visitor pack for the whole run.
        Array.prototype.forEach.call(doc.querySelectorAll('script[data-lg-runtime-version],script[data-lg-dyn-engine],script[data-lg-dyn-pack]'),
          function (tag) { tag.parentNode.removeChild(tag); });
        doc.body.appendChild(dynamicEngine);
        if (answers || prefill) {
          // Before the packs, so the answers stand when a part starts, as they do for a visitor. An answer that
          // comes after a filling chart has started jumps it to its end.
          var samples = doc.createElement('script');
          samples.textContent = '(' + ${jsonForScriptTag(embedFn(seedPlayAnswers))} + ')(' +
            [answers || {}, others || [], prefill ? units.map(function (unit) { return unit.chartAnswers || null; }) : null].map(function (value) { return JSON.stringify(value).replace(/</g, '\\\\u003c'); }).join(',') + ');';
          doc.body.appendChild(samples);
        }
        if (after) first.config.preview_progress_after = after;
        // Also before the packs: a header counter with numbers of its own writes over it.
        if (after || (framePreview && before.length)) placeScreens();
        packs.forEach(function (tag) { doc.body.appendChild(tag); });
      } else if (framePreview && (before.length || after)) placeScreens();
      doc.getElementById('lg-config').textContent = JSON.stringify(first.config).replace(/</g, '\\\\u003c');
      var bridge = doc.createElement('script');
      bridge.textContent = ${jsonForScriptTag(freezeScreen)};
      if (units.some(function (unit) { return unit.offers; })) {
        // Play's sandbox blocks all connections. Supply its isolated visitor
        // picker with the editor projection, which has no payment ticket.
        bridge.textContent += '\\n(' + ${jsonForScriptTag(embedFn(installPlayOffers))} + ')(' +
          JSON.stringify(offers).replace(/</g, '\\\\u003c') + ');';
      }
      if (route) {
        first.config.funnel_variant_id = route.variant;
        doc.getElementById('lg-config').textContent = JSON.stringify(first.config).replace(/</g, '\\\\u003c');
        bridge.textContent += '\\n(' + ${jsonForScriptTag(embedFn(installPlayRoute))} + ')(' +
          JSON.stringify({ page_plan: route.page_plan, cps: route.cps }).replace(/</g, '\\\\u003c') + ');';
      }
      if (openPopup) {
        bridge.textContent += '\\ndocument.addEventListener("DOMContentLoaded", function () { window.__LG_DYN__.actions.' +
          ${JSON.stringify(ACTION_OPEN_POPUP)} + '({section:' + JSON.stringify(openPopup).replace(/</g, '\\\\u003c') + ',via:"preview"}); });';
      }
      doc.body.appendChild(bridge);
      return '<!doctype html>' + doc.documentElement.outerHTML;
    }
    function quoteVariables(settings) {
      // GET returns validated settings. Mirror the visitor projection in
      // dynamic/l1/area.ts:193-207, including the unit source for calculations.
      var vars = {}, units = {};
      if (settings.calcs.length) vars.calcs = settings.calcs.map(function (calc) {
        if (calc.unit_from) units['calc:' + calc.id] = calc.unit_from;
        return { id: calc.id, tree: calc.tree };
      });
      if (Object.keys(units).length) vars.unit_from = units;
      if (settings.timers.length) vars.timers = settings.timers.map(function (timer) {
        var row = { id: timer.id, start: timer.start, seconds: timer.seconds };
        if (timer.counts_to) row.counts_to = { kind: timer.counts_to.kind, value: timer.counts_to.value };
        if (timer.at_zero) row.at_zero = timer.at_zero;
        if (timer.at_zero === 'go_screen') row.at_zero_screen = timer.at_zero_screen;
        return row;
      });
      return vars;
    }
    // FULL-FD (step 16): the pop-up's own rule — in the opened funnel (quote_id), else the first funnel using the
    // section that has one (ruling C-9, as the pop-up view finds it) — as a button-only copy: Play opens the pop-up
    // with its Shape and Panel colour and no trigger opens it again. Null when no funnel has a rule for it.
    function ownPopupRule(popupId, signal) {
      var root = document.querySelector('[data-insp-root]');
      var opened = root && root.getAttribute('data-insp-quote-id');
      var quotes = opened ? Promise.resolve([opened]) : read('/sections/' + encodeURIComponent(popupId) + '/usage', signal)
        .then(function (reply) {
          var seen = [];
          ((reply && reply.usage && reply.usage.variants) || []).forEach(function (row) {
            var id = row && row.quote_id != null ? String(row.quote_id) : null;
            if (id && seen.indexOf(id) === -1) seen.push(id);
          });
          return seen;
        });
      return quotes.then(function (ids) {
        function next(at) {
          if (at >= ids.length) return null;
          return read('/dyn/l7/settings?quote=' + encodeURIComponent(ids[at]), signal).then(function (settings) {
            var own = ((settings && settings.rules) || []).filter(function (rule) { return rule.popup === popupId; })[0];
            return own ? Object.assign({}, own, { trigger: { kind: 'manual' }, where: [], once: false }) : next(at + 1);
          });
        }
        return next(0);
      }).catch(function () { return null; });
    }
    // FULL-FK: "Look for the whole funnel" of the pop-up (M02 quote area part_looks, entry part-popup,
    // { "dyn.popup_part.<key>": value }), drawn into a played pop-up the way visitors get it (r6-m02/section-looks.ts
    // applySectionLooks): each look key the pop-up does not set itself takes the funnel's value. {} when none.
    var popupLookKeys = ${jsonForScriptTag(POPUP_LOOK_FIELDS)};
    function popupFunnelLook(funnels) {
      for (var at = 0; at < funnels.length; at++) {
        var stored = funnels[at] && funnels[at].looks && funnels[at].looks['part-popup'];
        if (!stored || typeof stored !== 'object') continue;
        var look = {}, paths = Object.keys(stored);
        var valid = paths.length > 0 && paths.every(function (path) {
          var key = path.indexOf('dyn.popup_part.') === 0 ? path.slice('dyn.popup_part.'.length) : '';
          if (popupLookKeys.indexOf(key) === -1) return false;
          look[key] = stored[path];
          return true;
        });
        if (valid) return look;
      }
      return {};
    }
    // The funnel whose look a played pop-up shows: the picked funnel's quote, else the quote the editor was opened from,
    // else the first funnel using the pop-up that has a pop-up look (ruling C-9, as the pop-up view finds it).
    function funnelPopupLook(quote, popupId, signal) {
      var root = document.querySelector('[data-insp-root]');
      var opened = root && root.getAttribute('data-insp-quote-id');
      var ref = quote != null && quote !== '' ? quote : opened;
      var query = ref ? 'quote=' + encodeURIComponent(ref) : 'section=' + encodeURIComponent(popupId);
      return read('/dyn/r6-m02/part-looks?' + query, signal).then(function (reply) {
        return popupFunnelLook((reply && reply.funnels) || []);
      }).catch(function () { return {}; });
    }
    function withPopupLook(model, look) {
      if (!model || model.display_mode !== 'popup' || !Object.keys(look).length) return model;
      var dyn = model.dyn && typeof model.dyn === 'object' ? model.dyn : {};
      var own = dyn.popup_part && typeof dyn.popup_part === 'object' ? dyn.popup_part : {};
      var part = Object.assign({}, own), added = false;
      Object.keys(look).forEach(function (key) {
        if (Object.prototype.hasOwnProperty.call(own, key)) return;
        part[key] = JSON.parse(JSON.stringify(look[key]));
        added = true;
      });
      if (!added) return model;
      return Object.assign({}, model, { dyn: Object.assign({}, dyn, { popup_part: part }) });
    }
    function start(fromStart) {
      if (!toolsPanel.hidden) tabs[0].click();
      stop();
      if (!host) return;
      var funnel = picker && picker.value;
      if (fromStart && !funnel) { status.setAttribute('role', 'alert'); status.textContent = 'Choose a funnel under ⋯ to play from the start.'; return; }
      var controller = request = new AbortController();
      status.setAttribute('role', 'status'); status.textContent = 'Loading Play…';
      buildPage({ fromStart: fromStart, funnel: funnel, device: viewport(), signal: controller.signal }).then(function (html) {
        if (request !== controller) return;
        pendingHtml = html;
        showFrame('Play this screen', 'allow-scripts', ${jsonForScriptTag(playShell)});
      }).catch(function (error) {
        if (request !== controller) return;
        stop();
        status.setAttribute('role', 'alert'); status.textContent = error.message || 'Could not load the screen for Play.';
      });
    }
    // The whole visitor page as one document: the edited screen, and in Play the screens after it. It owns no frame, so
    // Play and the Preview overlay each show their own. The overlay names the version and theme, and asks for one screen.
    function buildPage(options) {
      var fromStart = options.fromStart, funnel = options.funnel, device = options.device, signal = options.signal;
      var theme = options.theme;
      var session = options.session || 'play_' + Date.now() + String(Math.random()).slice(2), without = options.without || [];
      var editedId = studio.state().public_id;
      var draft = studio.draftSection();
      var answers = answersForPlay();
      var themeFrom = null;
      var popupLook = {};
      function unit(id) {
        if (id === editedId) return screenDocument(id, withPopupLook(draft, popupLook), device, signal, answers, themeFrom,
          !fromStart && mode === 'sample', theme);
        return read('/sections/' + encodeURIComponent(id), signal).then(function (row) {
          row.content = row.content_json;
          row.design_overrides = row.design_overrides_json;
          return screenDocument(id, withPopupLook(row, popupLook), device, signal, answers, themeFrom, false, theme,
            { id: editedId, content: draft.content, display_mode: draft.display_mode });
        });
      }
      var result;
      if (!funnel) {
        // FULL-FK: a pop-up played on its own shows its funnel's pop-up look (funnelPopupLook); other screens start at once.
        var current = draft.display_mode !== 'popup' ? unit(editedId)
          : funnelPopupLook(null, editedId, signal).then(function (look) { popupLook = look; return unit(editedId); });
        result = Promise.all([current, draft.display_mode === 'popup' ? ownPopupRule(editedId, signal) : null])
          .then(function (loaded) {
            var current = loaded[0], quote = {};
            // FULL-FD (step 16): a pop-up played on its own opens with its own rule (Shape, Panel colour, …).
            if (loaded[1]) quote.popups = { rules: [loaded[1]] };
            return assemble([current], quote, draft.display_mode === 'popup' && current.section.section_public_id, answers, [], [], null, false, undefined, '', mode === 'sample');
          });
      } else {
        result = (options.variant ? Promise.resolve(options.variant) : selectedVariant(funnel, editedId, signal)).then(function (variant) {
          themeFrom = { funnel_public_id: funnel, variant_public_id: variant };
          // The composed variant preview resolves the shared first page before
          // the chosen variant's screens (quotes-handlers.ts, sectionsFromPages).
          var site = preview && preview.querySelector('[data-preview-site]');
          var toggle = preview && preview.querySelector('[data-preview-frame]');
          var body = { mode: 'frame', play_header: !toggle || toggle.checked };
          // One visitor for the whole play: a funnel that an answer opens shows one of its versions and stays with it.
          if (!options.alone) Object.assign(body, { play_session: session, play_device: device });
          if (site && site.value && picker && funnel === picker.value) body.site_id = site.value;
          if (theme || theme === null) {
            body.draft_theme = theme ? { theme_id: theme } : null;
            if (options.overrides) body.draft_frame_overrides = Object.assign({}, options.overrides, { theme: undefined, theme_id: undefined });
          }
          return read('/variants/' + encodeURIComponent(variant) + '/preview', signal, body).then(function (reply) {
            var route = reply.play_route;
            if (!route) return reply;
            Object.assign(route, { variant: variant, session: body.play_session, device: device });
            var opened = themeFrom.opened = Object.create(null);
            // The screens of the funnels its answers open. One that can't be read is left out: its answer then stays in this funnel.
            route.variants = route.variants.filter(function (id) { return without.indexOf(id) === -1; });
            return Promise.all(route.variants.map(function (id) {
              return read('/variants/' + encodeURIComponent(id) + '/preview', signal, { mode: 'frame', play_header: false })
                .then(function (other) {
                  other.config.sections.forEach(function (s) { opened[s.section_public_id] = opened[s.section_public_id] || { funnel: other.config.funnel_id, variant: id }; });
                  return other.config.sections;
                }, function () { return []; });
            })).then(function (lists) { route.lists = lists; route.sections = [].concat.apply([], lists); return reply; });
          });
        }).then(function (reply) {
          var sections = reply.config.sections;
          var ids = sections.filter(function (s) {
            return (s.section_public_id === editedId ? draft.display_mode : s.display_mode) !== 'popup';
          }).map(function (s) { return s.section_public_id; });
          var before = [], after;
          if (!fromStart) {
            var at = ids.indexOf(editedId);
            if (at >= 0 && options.alone) after = ids.slice(at + 1);
            if (at > 0) before = ids.slice(0, at);
            ids = at < 0 || options.alone ? [editedId] : ids.slice(at);
          }
          if (!ids.length) throw new Error('This funnel has no screens to play.');
          var route = reply.play_route;
          if (route) {
            // The plan and the asking screens, for the screens that are played. A screen its version leaves out is played where Play starts with it.
            var stops = route.page_plan.filter(function (row) { return route.cps.indexOf(row.section_public_id) !== -1; }).map(function (row) { return row.page_id; });
            route.page_plan = route.page_plan.filter(function (row) { return ids.indexOf(row.section_public_id) !== -1; });
            if (!fromStart && !route.page_plan.some(function (row) { return row.section_public_id === ids[0]; }))
              route.page_plan.unshift({ section_public_id: ids[0], page_id: 'played', slot_id: '', assignment_reason: '' });
            route.cps = stops.map(function (page) { return route.page_plan.find(function (row) { return row.page_id === page; }); })
              .filter(Boolean).map(function (row) { return row.section_public_id; });
            if (!route.cps.length) route = null;
          }
          if (!route) delete themeFrom.opened;
          else {
            sections.forEach(function (s) { delete themeFrom.opened[s.section_public_id]; });
            route.before = before;
            sections = sections.concat(route.sections.filter(function (s, at) {
              return !sections.concat(route.sections.slice(0, at)).some(function (row) { return row.section_public_id === s.section_public_id; });
            }));
            route.sections.forEach(function (s) {
              var id = s.section_public_id;
              if (s.display_mode !== 'popup' && ids.indexOf(id) === -1 && before.indexOf(id) === -1) ids.push(id);
            });
            route.ids = ids.slice();
          }
          var quoteId = encodeURIComponent(reply.config.quote_id);
          return Promise.all([read('/dyn/l7/settings?quote=' + quoteId, signal),
            read('/dyn/l1/variables?quote_id=' + quoteId, signal),
            funnelPopupLook(reply.config.quote_id, editedId, signal)]).then(function (settings) {
            popupLook = settings[2];
            // Rules and target content come from the same quote as the preview.
            // The real l7 packs decide where, when and how often a rule fires.
            var quote = {}, vars = quoteVariables(settings[1].settings);
            // Preview of one screen: only the pop-ups its own buttons open come along.
            var opened = new Set();
            if (options.alone) (function walk(nodes) {
              (nodes || []).forEach(function (node) {
                var action = node && node.props && node.props.dyn && node.props.dyn.button_action;
                if (action && action.do === 'popup_open' && action.popup) opened.add(action.popup);
                if (node && node.children) walk(node.children);
              });
            })(draft.content && draft.content.components);
            // The progress pack counts the omitted screens once for both the bar and counter.
            if (reply.play_header) Object.assign(quote, reply.play_header);
            if (reply.play_backgrounds) {
              var flow = quote.flow || (quote.flow = { screens: [] });
              reply.play_backgrounds.forEach(function (paint) {
                var screen = flow.screens.find(function (row) { return row.section === paint.section; });
                if (screen) Object.assign(screen, paint);
                else flow.screens.push(paint);
              });
            }
            if (Object.keys(vars).length) quote.variables = vars;
            var previewed = !fromStart && draft.display_mode === 'popup' ? editedId : null;
            var rules = settings[0].rules.filter(function (rule) {
              if (previewed && rule.popup === previewed) return false;
              if (options.alone) return rule.trigger.kind === 'manual' && opened.has(rule.popup);
              return !rule.where.length || rule.where.some(function (id) { return ids.indexOf(id) !== -1; });
            });
            // FULL-FD (step 16): the previewed pop-up opens with its own rule (Shape, Panel colour, …), as visitors see
            // it. Its first rule rides along as a button-only copy, so the opening reads it and no trigger fires it again.
            var own = previewed && settings[0].rules.filter(function (rule) { return rule.popup === previewed; })[0];
            if (own) rules.push(Object.assign({}, own, { trigger: { kind: 'manual' }, where: [], once: false }));
            // The picked funnel has no rule for it: the pop-up's own rule where the pop-up view finds it.
            var fallback = previewed && !own ? ownPopupRule(previewed, signal) : null;
            return Promise.resolve(fallback).then(function (found) {
              if (found) rules.push(found);
              if (rules.length) quote.popups = { rules: rules };
              var popups = new Set();
              sections.forEach(function (s) { if (s.display_mode === 'popup' && (!options.alone || opened.has(s.section_public_id))) popups.add(s.section_public_id); });
              // Like resolver.ts:2050-2064, append only existing active pop-ups.
              // The settings route puts every rule target first in its picker.
              var active = new Set(settings[0].popups.map(function (row) { return row.section_public_id; }));
              rules.forEach(function (rule) { if (active.has(rule.popup)) popups.add(rule.popup); });
              opened.forEach(function (id) { if (active.has(id)) popups.add(id); });
              ids.forEach(function (id) { popups.delete(id); });
              var opens = options.alone && popups.size > 0;
              // The pop-up pack comes along also for a pop-up without a rule of its own.
              if (opens && !quote.popups) quote.popups = { rules: [] };
              ids = ids.concat(Array.from(popups));
              // Questions on the funnel's screens that are not played: sample answers stand in for them.
              var others = [], asked = [];
              function questionsOf(into, played) {
                (function walk(nodes) {
                  (nodes || []).forEach(function (node) {
                    if (node && node.internal_field && !(node.dyn && (node.dyn.secret || node.dyn.hidden_typing))) into.push({ question_key: node.question_key, question_id: node.question_id, internal_field: node.internal_field });
                    if (node && node.children) walk(node.children);
                  });
                })([].concat.apply([], sections.filter(function (s) { return (ids.indexOf(s.section_public_id) !== -1) === played; })
                  .map(function (s) { return s.components || []; })));
              }
              questionsOf(others, false);
              questionsOf(asked, true);
              if (mode === 'sample') {
                var samples = settings[1].settings.samples || {}, examples = settings[1].answers || [];
                // What the played screens hold, and the calculations they read.
                var read = JSON.stringify([draft, sections.filter(function (s) { return s.section_public_id !== editedId && ids.indexOf(s.section_public_id) !== -1; })]);
                var calcs = (settings[1].settings.calcs || []).slice();
                for (var c = 0; c < calcs.length; c++) {
                  if (read.indexOf('"calc:' + calcs[c].id + '"') === -1) continue;
                  read += JSON.stringify(calcs.splice(c, 1)[0].tree);
                  c = -1;
                }
                var stand = function (question, played) {
                  var names = ['answer:' + question.question_key, 'answer:q_' + question.question_id, 'answer:' + question.internal_field];
                  var sample = samples[names[0]] ?? samples[names[1]] ?? samples[names[2]];
                  if (sample === undefined && !played && names.some(function (name) { return read.indexOf('"' + name + '"') !== -1; })) {
                    // No sample saved: the example the editor's canvas draws the same text or chart with.
                    var example = examples.find(function (row) { return names.indexOf(row.id) !== -1; });
                    if (example && !example.readOnly) sample = example.defaultSample;
                  }
                  if (sample === undefined) return;
                  if (!answers) answers = {};
                  if (!Object.prototype.hasOwnProperty.call(answers, question.internal_field)) answers[question.internal_field] = sample;
                };
                others.forEach(function (question) { stand(question); });
                if (!options.alone) asked.forEach(function (question) { stand(question, true); });
              }
              var units = [], cursor = 0;
              var frameToggle = preview && preview.querySelector('[data-preview-frame]');
              function loadNext() {
                if (signal.aborted || cursor === ids.length) return;
                var index = cursor++;
                return unit(ids[index]).then(function (loaded) {
                  units[index] = loaded;
                  return loadNext();
                }, function (error) {
                  cursor = ids.length;
                  if (themeFrom.opened && themeFrom.opened[ids[index]]) error.without = route.variants.filter(function (id, at) {
                    return route.lists[at].some(function (s) { return s.section_public_id === ids[index]; });
                  });
                  throw error;
                });
              }
              return Promise.all(ids.slice(0, 4).map(loadNext)).then(function () {
                if (signal.aborted) return;
                if (route) playRoute = route;
                // Preview lets presses through on such a page only (preview-overlay.ts).
                if (opens) units[0].doc.documentElement.setAttribute('data-preview-opens', '');
                return assemble(units, quote, !fromStart && draft.display_mode === 'popup' && units[0].section.section_public_id, answers, others, before,
                  reply.play_frame && (!frameToggle || frameToggle.checked) && reply.preview, reply.dyn_engine, after, reply.screen_css, mode === 'sample' && !options.alone,
                  reply.page_margin && (!frameToggle || frameToggle.checked), route);
              });
            });
          });
        });
      }
      return result.catch(function (error) {
        // A screen of a funnel that an answer opens can't be loaded: the page is built as if that funnel weren't there.
        if (!error || !error.without || signal.aborted) throw error;
        return buildPage(Object.assign({}, options, { session: session, without: without.concat(error.without) }));
      });
    }
    window.__LG_INSPECTOR__.visitorPage = buildPage;
    window.addEventListener('message', function (event) {
      var data = event.data;
      if (!frame || event.source !== frame.contentWindow || !data) return;
      if (data.type === 'lg-play-ready' && pendingHtml) {
        frame.contentWindow.postMessage({ type: 'lg-play-document', html: pendingHtml }, '*');
        pendingHtml = null;
      } else if (data.type === 'lg-play-running') {
        pause.disabled = false;
        status.textContent = 'Playing';
      } else if (data.type === 'lg-play-answer' && playRoute) {
        // The visitor page's question to /lg/ck. Without an answer, or with screens that aren't here, the visit stays in its funnel.
        var asking = frame, route = playRoute;
        read('/variants/' + encodeURIComponent(data.v) + '/preview', request && request.signal, { play_answer: {
          session: route.session, from: route.variant, before: route.before, device: route.device, answers: data.a } }).then(function (answer) {
          return (answer.pp || []).every(function (row) { return route.ids.indexOf(row.section_public_id) !== -1; }) ? answer : {};
        }, function () { return {}; }).then(function (answer) {
          if (frame === asking) asking.contentWindow.postMessage({ type: 'lg-play-route', id: data.id, answer: answer }, '*');
        });
      } else if (data.type === 'lg-play-paused') {
        status.textContent = 'Paused';
      } else if (data.type === 'lg-preview-event' && Array.isArray(data.events)) {
        // The Studio listener accepts only its own two windows. Apply the same
        // source check above to this module's frame and use the existing list.
        var list = document.querySelector('[data-studio-events-list]');
        if (list) data.events.forEach(function (event) {
          var fields = Object.assign({}, event), name = String(fields.event_type || 'event');
          delete fields.event_type;
          var row = document.createElement('li'), label = document.createElement('span');
          label.className = 'studio-event-type';
          label.textContent = name;
          row.setAttribute('data-event-type', name);
          row.appendChild(label);
          row.appendChild(document.createTextNode(' ' + JSON.stringify(fields)));
          list.appendChild(row);
        });
      }
    });
    var statusHome = status.parentNode;
    function startIn(place, fromStart) { place.appendChild(status); start(fromStart); }
    root.querySelector('[data-play-screen]').addEventListener('click', function () { startIn(statusHome, false); });
    root.querySelector('[data-play-start]').addEventListener('click', function () { startIn(statusHome, true); });
    // The full Timing view plays without these buttons and gives its own place for the words (studio/section-view.ts).
    window.__LG_INSPECTOR__.playScreen = function (place) { startIn(place, false); };
    pause.addEventListener('click', function () {
      if (!frame || pause.disabled) return;
      pause.disabled = true;
      frame.contentWindow.postMessage('lg-play-pause', '*');
    });
    if (preview) {
      var refresh = preview.querySelector('[data-preview-refresh]');
      if (refresh) refresh.addEventListener('click', stop);
      var jump = document.querySelector('[data-preview-screen]');
      if (jump) jump.addEventListener('change', stop);
      function contextChanged() {
        extraVariant = null;
        otherQuestions = [];
        updateNames();
        if (toolsPanel.hidden) stop();
        else simulate(true);
      }
      Array.prototype.forEach.call(preview.querySelectorAll('[data-preview-in],[data-preview-version],[data-preview-site],[data-preview-frame],[data-studio-preview-theme]'),
        function (control) { control.addEventListener('change', contextChanged); });
      Array.prototype.forEach.call(preview.querySelectorAll('[data-preview-device]'), function (device) { device.addEventListener('click', contextChanged); });
      var design = document.getElementById('lg-preview-design');
      if (design) design.addEventListener('change', contextChanged);
    }
    function draftChanged() {
      if (toolsPanel.hidden) stop();
      else simulate(true);
    }
    studio.on('change', draftChanged);
    studio.on('saved', draftChanged);
    // Inspector controls publish pending edits before the Studio tree is saved.
    if (window.__LG_INSPECTOR__.on) window.__LG_INSPECTOR__.on('changes', draftChanged);
  }});`,
};
