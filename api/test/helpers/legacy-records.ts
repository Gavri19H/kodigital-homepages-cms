import { legacyPresets } from "./legacy-preset";
import type { Data } from "./catalogue-edits";
import type { ProductionCatalogue } from "./live-shell";

type Case = { label: string; parts: Data[]; frame?: Data; section?: Data; theme?: Data; quote?: Data; unbranded?: boolean };
const text = { type: "TextBlock", question_id: "sample", props: { text: "Original" } };
const picture = { type: "ImageBlock", question_id: "art", props: { logoMediaId: "hero.webp" } };

function* sizes(c: ProductionCatalogue, node: Data): Generator<Case> {
  const width = [...c.LEADGEN_SIZE_WIDTH_PRESETS, ...[200, 300, 600].map(custom_px => ({ custom_px }))];
  const height = [...c.LEADGEN_SIZE_HEIGHT_PRESETS, ...[4, 124, 600].map(custom_px => ({ custom_px }))];
  const canPlace = !c.validateSectionContent({ components: [{ ...node, layout: { width: "m", align: "start" } }] })
    .errors.some(error => error.code === "invalid_placement");
  const axes: Data[] = [...width.map(width => ({ width })), ...height.map(height => ({ height }))];
  // Sweep every point of both four-pixel grids. Rotate the width also
  // through layout.width, whose values are independent of the size bag.
  for (let h = 4; h <= 600; h += 4) {
    const w = 200 + (h - 4) % 404;
    const size = { width: { custom_px: w }, height: { custom_px: h } };
    yield { label: node.type + " drag " + w + "x" + h, parts: [{ ...node,
      design_overrides: { ...node.design_overrides, size }, ...(canPlace && { layout: { ...node.layout, width: { custom_px: 800 - w } } }) }] };
  }
  if (node.type === "ImageBlock") {
    const pixels = (custom_px: number) => ({ custom_px, exact: true });
    for (let w = 1; w <= c.PICTURE_PX_MAX; w++)
      axes.push({ width: pixels(w), height: pixels(c.PICTURE_PX_MAX + 1 - w) });
    for (const w of [undefined, ...width, ...[1, 206, 2048].map(pixels)]) {
      for (const h of [undefined, ...height, ...[1, 124, 2048].map(pixels)]) {
        axes.push({ width: w, height: h });
      }
    }
  }
  if (canPlace) for (const value of width) yield { label: node.type + " layout " + JSON.stringify(value),
    parts: [{ ...node, layout: { ...node.layout, width: value } }] };
  if (canPlace) for (const align of c.LEADGEN_PLACEMENT_ALIGNS) yield { label: node.type + " align " + align,
    parts: [{ ...node, layout: { ...node.layout, align } }] };
  for (const size of axes) yield { label: node.type + " " + JSON.stringify(size), parts: [
    { ...node, design_overrides: { ...node.design_overrides, size } },
  ] };
}

// Include non-grid typed pixels from the old picture editor. They predate
// More style. Exercise responsive widths both with and without a parked size.
function* pictures(c: ProductionCatalogue): Generator<Case> {
  const sources = [{}, { logoMediaId: "hero.webp" }, { source: "media", logoMediaId: "hero.webp" },
    { source: "auto_logo" }, { source: "auto_logo", logoUrl: "/own.svg", siteName: "Own" },
    { source: "auto_logo", logoMediaId: "own.webp" }, { source: "auto_logo", siteName: "Fallback" }];
  const sizes = [undefined, { width: "full" }, { width: "l", height: "small" }, { width: { custom_px: 300 } },
    { width: { custom_px: 206, exact: true } }, { height: { custom_px: 124, exact: true } },
    { width: { custom_px: 206, exact: true }, height: { custom_px: 124, exact: true } }];
  const settings = [undefined, { edge_to_edge: true }, { extend_to_frame: true }, { column_width: "content" },
    { column_width: "edge" }, { column_width: "edge", column_inset: 17 }, { desktop_height_px: 345 },
    { edge_to_edge: true, extend_to_frame: true }, { edge_to_edge: true, column_width: "content" }];
  for (const src of sources) for (const image_fit of [undefined, ...c.LEADGEN_IMAGE_FIT_MODES]) {
    for (const size of sizes) for (const setting of settings) {
      const node = { type: "ImageBlock", question_id: "picture", props: { ...src, image_fit,
        ...(setting && { dyn: { picture: setting } }) }, ...(size && { design_overrides: { size } }) };
      for (const unbranded of src.source === "auto_logo" ? [true, false] : [false]) {
        yield { label: JSON.stringify(node) + (unbranded ? " no branding" : ""), parts: [node], unbranded };
      }
    }
  }
}

export function* legacyRecords(c: ProductionCatalogue): Generator<Case> {
  const age = { ...c.sample("NumberInputQuestion", "part-number"), question_id: "age", internal_field: "age" };
  for (const input of records(c)) {
    // Use what a JSON save actually persists. Some scalar presets are
    // represented by removing a property, including a number of toggles.
    const row: Case = JSON.parse(JSON.stringify(input));
    for (const node of row.parts) {
      const props = node.props, dyn = props?.dyn;
      if (props?.requiredWhen?.when === "age" || node.conditional?.when === "age" ||
          props?.reviews?.some((v: Data) => v.conditional?.when === "age")) {
        row.parts = [age, ...row.parts];
      }
      if (props?.line?.callout) props.line.callout.text ??= "Goal";
      if (props?.line?.zone) props.line.zone.label ??= "Target";
      if (!dyn) continue;
      if (dyn.limit?.gap_s !== undefined) dyn.limit.reveal = "one_by_one";
      if (dyn.input_look?.layout_boxes === "one_box_only") props.fields = [{ field: "street", mode: "manual" }];
      if (dyn.text_look?.box_strength || dyn.text_look?.box_shape || dyn.text_look?.box_width)
        dyn.text_look.background = "soft_box_theme_colour";
      if (dyn.over_picture) dyn.over_picture.picture = "first";
      if ((dyn.scratch?.cover === "picture" || dyn.over_picture) &&
          !node.children?.some((child: Data) => child.type === "ImageBlock")) (node.children ??= []).unshift(picture);
      if (dyn.answer_toast?.height === "custom") dyn.answer_toast.height_px ??= 124;
      if (dyn.show_as?.autoplay_s) dyn.show_as.mode ??= "slides";
      if (dyn.button_action?.do === "link") dyn.button_action.links ??= { other: "/sample" };
    }
    yield row;
  }
}

function* records(c: ProductionCatalogue): Generator<Case> {
  const part = (label: string, node: Data) => ({ label, parts: [node] });
  yield* pictures(c);
  yield* composites(c);
  const pick = legacyPresets(c);
  for (const template of c.FRAME_TEMPLATE_IDS) for (const logo_source of [...c.FRAME_LOGO_SOURCES, "none"]) {
    for (const logo_size of c.FRAME_SIZES) for (const unbranded of [true, false]) {
      yield { label: [template, logo_source, logo_size].join(" "), unbranded,
        parts: [text, picture], frame: { version: 1, template, header: { enabled: true, logo_source, logo_size,
          logo_media_id: logo_source === "manual" ? "manual.svg" : null } } };
    }
  }
  for (const source of c.FRAME_TRUST_SOURCES) for (const mobile of c.FRAME_TRUST_MOBILE_MODES)
    for (const placement of c.FRAME_TRUST_PLACEMENTS) {
      const logos = ["one.webp", "two.webp"].map(media_id => ({ media_id, alt: "Example" }));
      yield { label: [source, placement, mobile].join(" "), parts: [text], frame: { version: 1, template: "centered",
        trust_strip: { enabled: true, source, mobile, placement, logos } } };
    }
  const seen = new Set<string>();
  for (const [key, entry] of Object.entries(c.typeMap)) {
    const node = c.sample(key, entry);
    seen.add(node.type);
    yield part(key, node);
    yield* dependentPresets(c, entry, node);
    yield* sizes(c, node);
    if (node.type === "ImageBlock") for (const image_fit of c.LEADGEN_IMAGE_FIT_MODES) {
      yield part(key + " " + image_fit, { ...node, props: { ...node.props, image_fit } });
    }
    if (node.choices?.length) for (const style of [
      ...[...c.LEADGEN_CHOICE_SIZE_PRESETS, ...Array.from({ length: 150 }, (_, i) => ({ custom_px: 4 * (i + 1) }))].map(size => ({ size })),
      ...c.LEADGEN_CHOICE_TEXT_ALIGNS.map(align => ({ align })),
      ...c.LEADGEN_CHOICE_EMPHASES.map(emphasis => ({ emphasis })),
      ...["wash", "mark"].map(selected_marker => ({ selected_marker })),
    ]) {
      const copy = structuredClone(node);
      copy.choices[0].style = style;
      yield part(key + " choice " + JSON.stringify(style), copy);
    }
  }
  for (const type of Object.keys(c.COMPONENT_CATALOG)) if (!seen.has(type)) {
    const node = { type, question_id: "older", props: { text: "Old" } };
    yield part(type, node);
    yield* sizes(c, node);
  }
  let panel: ReturnType<ProductionCatalogue["panel"]> | undefined, previous = "";
  for (const control of c.controls) {
    const id = control.id, entry = id.split("/")[0]!;
    if (!/^(?:part-|theme-|screen-settings)/.test(entry)) continue;
    if (id.startsWith("part-car/content/try-it/")) continue; // local search never saves
    const b = c.widgets.get(id) ?? c.bindings[id];
    if (!b) throw Error("Unbound production control " + id);
    if (b.kind !== "scalar" && b.kind !== "widget") continue;
    const owner = b.owner ?? "part";
    if (!["part", "theme", "frame", "section", "funnel-theme"].includes(owner)) continue;
    const keys = owner === "part" ? c.parts(entry, b) : [owner];
    const independent = b.kind === "widget" && !b.owns.length ? c.independentPanel(id, b) : undefined;
    if (b.kind === "widget" && !b.owns.length && !independent && !id.startsWith("part-picture/style/exact-")) continue;
    for (const key of keys) {
      const row = (record: Data, option = ""): Case => {
        const label = [id, key, option].join(" ");
        if (owner === "part") return part(label, record);
        const parts = [text, picture];
        if (owner === "frame") return { label, parts, frame: record };
        if (owner === "section") return { label, parts: record.content_json?.components ?? parts,
          section: { ...record, ...((entry === "part-popup" || entry === "part-exit-offer") && { display_mode: "popup" }) } };
        return { label, parts, theme: record };
      };
      try {
        const node = owner === "part" ? c.sample(key, entry) : owner === "frame" ? { version: 1, template: "centered" }
          : owner === "section" ? { content_json: { components: [structuredClone(text)] }, continue_mode: "button" }
          : structuredClone(c.savedThemeSample);
        if (b.kind === "scalar") {
          const edit = c.scalar(control, b, node);
          yield row(edit.record);
          const path = (b.typePaths?.[node.type] ?? b.path).replace("$row", "0");
          const values = b.valueMap ?? (b.presence ? [{ stored: b.presence.on }, { stored: undefined }]
            : control.t === "toggle" ? [{ stored: true }, { stored: false }]
            : b.number ? [b.number.min, b.number.max].filter(v => v !== undefined).map(v => ({ stored: v! * (b.number!.scale ?? 1) })) : []);
          for (const value of values) {
            const copy = structuredClone(node);
            const destination = "path" in value && typeof value.path === "string" ? value.path.replace("$row", "0") : path;
            c.set(copy, destination, value.stored);
            yield row(copy, JSON.stringify(value.stored));
          }
        } else {
          const looks = owner === "part" && id.endsWith("/look");
          if (!looks && ["chips", "pics"].includes(control.t) && !id.includes("answer-details-open-a-row") &&
              !id.startsWith("theme-header/") && ["part", "frame", "theme", "section"].includes(owner)) {
            for (const { label } of control.options ?? []) {
              const stored = pick(id, b, node, label);
              if (stored) yield row(stored, label);
            }
          }
          for (const option of looks ? control.options!.map(o => o.label) : [undefined]) {
            const before = structuredClone(node);
            const edit = independent ? independent(before) : c.formEdit(id, b, before, option);
            if (edit) yield row(edit.record, option);
            else {
              if (!panel || previous !== entry) { panel = c.panel(entry); previous = entry; }
              yield row(panel(id, b, before, option).record, option);
            }
          }
        }
      } catch (error) { throw Error(id + " " + key, { cause: error }); }
    }
  }
}

// Some options are only offered after selecting a row, adding a picture,
// choosing a unit pair, or opening a second dialog. Exercise the stored
// records directly as well as driving the top-level production widgets.
function* dependentPresets(c: ProductionCatalogue, entry: string, node: Data): Generator<Case> {
  const leaves = new Set(c.controls.filter(item => item.id.startsWith(entry + "/")).map(item => item.id.split("/").at(-1)));
  function* values(path: string, options: readonly unknown[]) {
    for (const option of options) {
      const copy = structuredClone(node);
      if (path === "props.dyn.show_as" && node.type === "Reviews") copy.props.layout = "carousel";
      if (path === "props.dyn.scratch" && (option as Data).cover === "picture") (copy.children ??= []).unshift(picture);
      if (path === "props.vehicle_asks" && option !== "make") {
        copy.props.vehicle_make_field = "vehicle_make";
        if (option === "model") copy.props.vehicle_year_field = "vehicle_year";
      }
      if (path === "props.current_step_from" && option === "value") copy.props.current_step_value = "answer:step";
      if (path === "choices.0.emoji") delete copy.choices[0].icon;
      c.set(copy, path, option);
      yield { label: [entry, path, JSON.stringify(option)].join(" "), parts: [copy] };
    }
  }
  const answer = String(node.choices?.[0]?.value ?? "true");
  const screen = "lgs_01ARZ3NDEKTSV4RRFFQ69G5FAV";
  if (leaves.has("question-label-on-the-page") && entry !== "part-name") yield* values("props.dyn.choice_look.label", ["hidden"]);
  if (["part-choice", "part-multi-select", "part-picture-answers"].includes(entry)) yield* values("props.dyn.choice_look.phone_cols", [1, 2]);
  if (leaves.has("after-the-answer")) yield* values("props.dyn.after_answer", [
    { then: "go_to", go_to: { "*": screen } },
  ]);
  if (leaves.has("units")) {
    const number = entry === "part-number";
    for (const pair of ["kg_lbs", "cm_ftin", "custom"]) for (const start of ["a", "b", "country"]) {
      const base = { pair, start, ...(pair === "custom" && { custom: { a: "km", b: "mi", ...(number && { factor: 0.62 }) } }) };
      for (const switch_look of ["segmented", "text_links", "hidden"]) {
        if (number) yield* values("props.dyn.units", [{ ...base, switch_look }]);
        else for (const switch_place of ["above_answers", "under_headline"]) {
          yield* values("props.dyn.choice_units", [{ ...base, switch_look, switch_place, labels: { [answer]: "Sample" } }]);
        }
      }
    }
  }
  if (node.choices?.length) {
    yield* values("choices.0.value_calc", c.LEADGEN_CHOICE_CALC_UNITS.map(unit => ({ kind: "date_ago", amount: 2, unit })));
    if (node.type !== "IconCardAnswerGrid") yield* values("choices.0.emoji", ["🍎"]);
    yield* values("choices.0.imageMediaId", ["sample.webp"]);
    if (["part-choice", "part-multi-select", "part-picture-answers"].includes(entry)) {
      for (const place of ["left", "right", "top", "background"]) for (const size of ["s", "m", "l", "xl"])
        yield* values("props.dyn.answer_media", [{ place, size, items: { [answer]: { kind: "emoji", emoji: "🍎" } } }]);
      const messages = { [answer]: { text: "Next" } };
      yield* values("props.dyn.after_answer", [{ then: "message_stay", messages },
        ...(entry === "part-multi-select" ? [] : [{ then: "message_move", delay_ms: 1500, messages }]),
        { then: "popup", popup: screen }, { then: "popup", popup: screen, popup_for: [answer] }]);
    }
  }
  if (leaves.has("several-numbers")) for (const in_turn of [false, true]) {
    yield* values("props.dyn.count_up", ["steady", "slows_end"].map(speed => ({ in_turn, speed })));
  }
  if (leaves.has("count-by")) yield* values("props.dyn.clamp", [{ unit: "lines", max: 2 }, { unit: "characters", max: 80 }]);
  if (leaves.has("icon-before-the-text-reassurance-secure-badge")) yield* values("props.icon", ["shield", "shield-check"]);
  if (leaves.has("boxes-come-in")) yield* values("props.dyn.limit", [{ reveal: "one_by_one" }]);
  if (leaves.has("ranked-list-order")) yield* values("props.dyn.limit", [{ ranked: true, tap_order: "answer:activities" }]);
  if (leaves.has("scratch-cover") || entry === "part-scratch") {
    yield* values("props.dyn.scratch", [{ cover: "brand_primary" }, { cover: "picture" }]);
    for (const action of [{ do: "continue" }, { do: "go_to", screen }, { do: "price_list", list: "sale" }])
      yield* values("props.dyn.scratch", [{ cover: "brand_primary", on_reveal: [action] }]);
  }
  if (leaves.has("strength")) yield* values("props.dyn.card_colour", ["tint", "solid"].map(strength => ({ strength, colour: "success" })));
  if (leaves.has("slides-move")) {
    for (const nav of ["dots", "arrows", "swipe"]) for (const transition of ["fade", "up", "across"])
      yield* values("props.dyn.show_as", [{ mode: "slides", nav, transition, autoplay_s: 4 }]);
  }
  if (entry === "part-button" || leaves.has("on-tap")) {
    if (entry === "part-button") yield* values("props.dyn.button_action",
      ["left", "right"].map(place => ({ do: "continue", icon: { name: "check", place } })));
    yield* values("props.dyn.button_action", [{ do: "popup_open", popup: screen },
      ...[false, true].map(new_tab => ({ do: "link", new_tab, links: { other: "/example" } }))]);
  }
  switch (entry) {
    case "part-picture":
      yield* values("props.dyn.media", [{ kind: "video", video: "sample.mp4" }, { kind: "moving" }]);
      yield* values("props.dyn.picture_ai.make", ["one", "set"]);
      break;
    case "part-car": yield* values("props.vehicle_asks", ["make", "year", "model"]); break;
    case "part-amount": yield* values("props.currency", ["$", "€", "£", "₪", "CAD"]); break;
    case "part-table": yield* values("props.last_column", ["bold", "brand_primary"]); break;
    case "part-ring-loader":
      yield* values("props.ring.emoji", ["★"]);
      yield* values("props.ring.picture", ["sample.webp"]);
      break;
    case "part-loading-steps": yield* values("props.fill.show", ["percent", "none"]); break;
    case "part-rating":
      yield* values("props.avatar", [{ letter: "AB" }, { var: "answer:name" }, { picture: "sample.webp" }]);
      break;
    case "part-timer":
      yield* values("props.dyn.timer_face.format", c.timerFormats);
      yield* values("props.dyn.stick", [{ to: "top" }, { to: "bottom" }]);
      break;
    case "part-in-page-progress": yield* values("props.current_step_from", ["fixed", "screens", "value"]); break;
    case "part-plan-cards":
    case "part-checkout":
    case "part-addon-offer":
      for (const key of ["picked_first", "most_popular"]) yield* values("props." + key, ["weekly", "monthly", "yearly"]);
      break;
  }
}

function* composites(c: ProductionCatalogue): Generator<Case> {
  const t = c.themes;
  const button = { ...c.sample("ContinueButton", "part-button"), question_id: "button" };
  const section = [c.sample("EmailInputQuestion", "part-email"), button];
  const themeChoices = {
    "controls.field_height": t.THEME_RECORD_FIELD_HEIGHTS, "controls.button_size": t.THEME_RECORD_BUTTON_SIZES,
    "controls.corners": t.THEME_RECORD_CORNERS, "controls.field_look": t.THEME_RECORD_FIELD_LOOKS,
    "controls.field_label": t.THEME_RECORD_FIELD_LABELS, "controls.field_focus_role": t.THEME_RECORD_FIELD_FOCUS_ROLES,
    "typography.body_font": t.THEME_RECORD_FONT_NAMES, "typography.headline_font": t.THEME_RECORD_FONT_NAMES,
    "typography.headline_px": t.THEME_HEADLINE_PX_OPTIONS, "typography.headline_weight": t.THEME_HEADLINE_WEIGHTS,
    "button_style.fill": t.THEME_BUTTON_STYLES, "button_style.layout": t.THEME_BUTTON_LAYOUTS,
    "button_style.selected": t.THEME_BUTTON_SELECTED_STYLES,
  };
  for (const [path, choices] of Object.entries(themeChoices)) for (const option of choices) {
    const theme = structuredClone(c.savedThemeSample);
    c.set(theme, path, option);
    yield { label: "theme " + path + " " + option, theme, parts: section };
  }
  const p = c.popup;
  const popupChoices = {
    buttons: p.POPUP_BUTTONS, button_look: p.POPUP_BUTTON_LOOKS, close: p.POPUP_CLOSE,
    width: p.POPUP_WIDTHS, height: [...p.POPUP_HEIGHTS, p.HEIGHT_PX.min, 345, p.HEIGHT_PX.max],
    pull_up: p.POPUP_PULL_UP, space: p.POPUP_SPACES, appear: p.POPUP_APPEAR, leave: p.POPUP_LEAVE,
  };
  for (const [key, choices] of Object.entries(popupChoices)) for (const value of choices)
    yield { label: "popup " + key + " " + value, parts: [text, button],
      section: { display_mode: "popup", dyn: { popup_part: { [key]: value } } } };
  const accountChoices = {
    field_look: ["theme", "filled", "outline"], labels: ["above", "inside"], show_password: [true, false],
    enter: ["theme", "none", "fade_up", "slide", "pop"], start: ["show", "after_prev", "scroll"],
    loop: ["none", "pulse", "shine", "float"], space_above_below: p.POPUP_SPACES,
    side_by_side: [true], width_in_row: p.POPUP_WIDTHS, pull_up: p.POPUP_PULL_UP,
  };
  for (const [key, choices] of Object.entries(accountChoices)) for (const value of choices)
    yield { label: "registration " + key + " " + value, parts: section,
      section: { dyn: { create_account: { [key]: value } } } };
}

// Row joins and canvas nudges are editor actions rather than scalar
// bindings. Some controls on part panels also belong to the quote.
export function* legacyActions(c: ProductionCatalogue): Generator<Case> {
  for (const [key, entry] of Object.entries(c.typeMap)) {
    const node = c.sample(key, entry);
    if (c.LEADGEN_PLACEMENT_EXCLUDED_TYPES.includes(node.type) && node.type !== "ContinueButton") continue;
    const placed = (layout: Data) => ({ ...node, layout: { ...node.layout, ...layout } });
    const controls = c.controls.filter(control => control.id.startsWith(entry + "/"));
    if (controls.some(({ id }) => id.includes("fine-tune-position"))) {
      for (let px = -48; px <= 48; px++) yield { label: key + " nudge " + px,
        parts: [placed({ nudge_x: px, nudge_y: -px })] };
    }
    if (controls.some(({ id }) => id.includes("side-by-side-with-the-next-part"))) {
      for (const mobile of [undefined, "keep"]) for (const count of [2, 3]) for (const width of [...c.LEADGEN_SIZE_WIDTH_PRESETS, { custom_px: 300 }]) {
        const layout = { row: "sample-row", ...(mobile && { mobile }) };
        const siblings = Array.from({ length: count - 1 }, (_, i) => ({ ...text, question_id: "next" + i, layout }));
        yield { label: key + " row " + JSON.stringify({ count, width, mobile }), parts: [placed({ ...layout, width }), ...siblings] };
      }
    }
  }
  const section = "lgs_01ARZ3NDEKTSV4RRFFQ69G5FAV";
  function area(name: string, settings: Data): Case {
    const def = c.quoteAreas().find(def => def.area === name)!;
    const errors = def.validate(settings);
    const value = def.project(settings);
    if (errors.length || value === undefined) throw Error(JSON.stringify({ name, settings, errors }));
    return { label: name + " " + JSON.stringify(settings), parts: [text], quote: { [name]: value },
      ...(name === "popups" && { section: { display_mode: "popup" } }) };
  }
  for (const setting of [
    { header: "hide" }, { logo: "hide" }, { back_button: "hide" }, { back_button: "arrow_only" },
    { background: "role", background_role: "accent" }, { background: "image", background_media: "sample.webp" },
    { counter_number: 4 }, { stay: true }, { report_name: "Profile" }, { address: "profile" }, { quiz_end: true },
    ...["left", "center", "right"].map(logo_align => ({ logo_align })),
    ...["none", "progress", "timer_bar"].map(keep_on_top => ({ keep_on_top })),
  ]) yield area("flow", { v: 1, screens: [{ section, ...setting }] });
  for (const format of ["number", "step_words"]) for (const side of ["left", "right"]) for (const hide_on of [[], [section]])
    yield area("progress", { counter: { place: "header", format, side, hide_on, total: 12, start_offset: 2 } });
  for (const fills of ["steps_passed", "screens_passed"]) for (const count_current of [false, true])
    for (const hide_unmapped of [false, true]) yield area("progress", { fill: { fills },
      sections: { segments: [{ label: "Step", screens: [section] }], hide_on: [], hide_unmapped, count_current } });
  const rule = { id: "sample", popup: "lgs_01ARZ3NDEKTSV4RRFFQ69G5FB0", trigger: { kind: "manual" }, where: [section], once: false };
  for (const option of [
    ...c.popupShapes.map(shape => ({ shape })), ...c.popupPanels.map(panel => ({ panel })),
    ...[true, false, "screen_visit"].map(once => ({ once })),
    ...["wait_then_open", "skip_time", "replace", "open_top"].map(if_another_open => ({ if_another_open })),
    ...["after_answer", "leave", "leave_pointer", "back_press", "manual"].map(kind => ({ trigger: { kind } })),
    { trigger: { kind: "time_on_screen", seconds: 3 } }, { trigger: { kind: "timer_end", timer: "timer:offer" } },
    { trigger: { kind: "condition", condition: { when: "age", op: "gte", value: 18 } } },
  ]) yield area("popups", { rules: [{ ...rule, ...option }] });
}
