// M02: which stored part paths make up a part's "look" — its own Style controls (catalogue: "make this part's look the
// funnel default for every part of its kind"), minus placement (More placement / the placement rows of More style),
// typed text, and the funnel-look control itself. Read from the live bindings, so a Style control another slice binds
// later joins the look without a change here. Embedded in the editor (widgets/r6/m02.ts, embedFn) and used by the
// admin PUT (routes.ts) — written in ES5 so the embedded copy runs as is.

export interface LookControl { id: string; t: string; label?: string }
export interface LookUnit { id: string; label: string; paths: string[] }

export function lookUnitsFor(
  entryId: string, controls: readonly LookControl[], bindings: Readonly<Record<string, unknown>>,
): LookUnit[] {
  var placement = ["width-in-its-row", "height", "side-by-side-with-the-next-part",
    "fine-tune-position-up-to-48-px-each-way", "pull-up-over-the-part-above",
    "space-above-and-below-overrides-the-section-gap", "sit-on-a-corner-of-the-part-above", "stick-to-the-screen"];
  var prefix = entryId + "/style/";
  var units: LookUnit[] = [];
  controls.forEach(function (control) {
    var id = control.id;
    if (id.indexOf(prefix) !== 0 || control.t === "text" || control.t === "area") return;
    var rest = id.slice(prefix.length).split("/");
    var pictureSpace = id === "part-picture/style/more-placement/space-above-and-below-overrides-the-section-gap";
    if (rest[0] === "look-for-the-whole-funnel" || (rest[0] === "more-placement" && !pictureSpace)) return;
    if (!pictureSpace && rest.length > 1 && placement.indexOf(rest[rest.length - 1]!) !== -1) return;
    // A note stuck to the bottom of the screen: where the part sits, and no other kind of part may store it.
    if (id === "part-legal/style/position") return;
    var binding = bindings[id] as Record<string, any> | undefined;
    if (!binding || (binding.owner && binding.owner !== "part")) return;
    var paths: string[] = [];
    function add(path: unknown) {
      // Never copy the bar list to other charts. Reset handles each row's
      // local colour separately via LOOK_RESET_KEEPS.
      if (path === "props.bars.items") return;
      // These compound editors also own answers, navigation, links, or
      // question identity. Never copy those to a different question or
      // discard them when resetting just the presentation.
      if (path === "props.dyn.tick_box") path = "props.dyn.tick_box.look";
      if (path === "props.dyn.answer_media" || path === "props.dyn.after_answer" ||
          path === "props.dyn.linked_words" || path === "props.dyn.answer_motion" ||
          path === "props.slider_type" || path === "props.dyn.units.height_input" ||
          path === "props.dyn.units.switch_order" || path === "props.dyn.label_for_input") return;
      if (typeof path === "string" && path && path.indexOf("$") === -1 && path.indexOf("layout.width") !== 0 &&
          paths.indexOf(path) === -1) paths.push(path);
    }
    if (binding.kind === "scalar") {
      add(binding.path);
      (binding.valueMap || []).forEach(function (entry: { path?: string }) { add(entry.path); });
      var clears = binding.clears;
      if (Array.isArray(clears)) clears.forEach(add);
      else if (clears && typeof clears === "object") {
        Object.keys(clears).forEach(function (option) { (clears[option] || []).forEach(add); });
      }
    } else if (binding.kind === "widget" && Array.isArray(binding.owns)) {
      binding.owns.forEach(add);
    } else return;
    if (paths.length) units.push({ id: id, label: control.label || id, paths: paths });
  });
  return units;
}

// What a part has set in its Style tab that the press does not send (`sent` = lookPaths): it stays on this part, and the
// message names it. `looks` = the names of the element kinds and keys a part's own look can hold. ES5: embedded in the editor.
export function lookStays(
  entryId: string, controls: readonly LookControl[], bindings: Readonly<Record<string, unknown>>,
  sent: readonly string[], record: unknown, looks: { roles: Record<string, string>; keys: Record<string, string> },
): string[] {
  var names: string[] = [];
  function add(name: string) {
    name = name.replace(/ \(.*\)$/, "");
    if (names.indexOf(name) === -1) names.push(name);
  }
  function has(path: string): boolean {
    var value = path.split(".").reduce(function (parent: any, key) {
      return parent !== null && typeof parent === "object" && Object.prototype.hasOwnProperty.call(parent, key) ? parent[key] : undefined;
    }, record);
    return value !== undefined && value !== null && value !== "";
  }
  controls.forEach(function (control) {
    if (control.id.indexOf(entryId + "/style/") !== 0 || control.id.indexOf("/look-for-the-whole-funnel") !== -1) return;
    var binding = bindings[control.id] as Record<string, any> | undefined;
    if (!binding || (binding.owner && binding.owner !== "part")) return;
    var paths: unknown[] = binding.kind === "widget" ? binding.owns || []
      : [binding.path].concat((binding.valueMap || []).map(function (entry: { path?: string }) { return entry.path; }));
    if (paths.some(function (path) {
      return typeof path === "string" && path && path.indexOf("$") === -1 && has(path) && !sent.some(function (other) {
        return other === path || path.indexOf(other + ".") === 0 || other.indexOf(path + ".") === 0;
      });
    })) add(control.label || control.id);
  });
  var own = (record && (record as Record<string, any>).look) || {};
  Object.keys(own).forEach(function (role) {
    Object.keys(own[role] || {}).forEach(function (key) {
      var at = key.split("@")[0]!;
      // The picture's own space is read back as its setting, which goes along.
      if (role === "slot" && (at === "place.above" || at === "place.below") && sent.indexOf("props.dyn.spacing.space_above_below") !== -1) return;
      add((looks.roles[role] || role.replace(/_/g, " ")) + ": " + (looks.keys[at] || at.replace(/[._]/g, " ")).toLowerCase());
    });
  });
  return names;
}

// Every path of the look once, an ancestor standing for the paths under it.
export function lookPaths(units: readonly LookUnit[]): string[] {
  var all: string[] = [];
  units.forEach(function (unit) { unit.paths.forEach(function (path) { if (all.indexOf(path) === -1) all.push(path); }); });
  return all.filter(function (path) {
    return !all.some(function (other) { return other !== path && path.indexOf(other + ".") === 0; });
  });
}

// FULL-U1 (sweep B1): "Back to the funnel default" clears only look settings, never content the part needs.
// Each kind's needed paths stay as they are; a path listed with item fields is a content list whose items keep
// everything but those look fields (a bars chart keeps its bars, each bar loses only its own colour). The section
// validator requires these: Bars › direction and items (l6/visual-model.ts readBars), Scratch › cover
// (l3/options.ts scratchOption), Line chart › shape, fill and colour change (readLine), Stuck to the screen › edge
// (props.dyn.stick.to).
export const LOOK_RESET_KEEPS: Readonly<Record<string, Readonly<Record<string, readonly string[]>>>> = {
  "part-bars-chart": { "props.bars.direction": [], "props.bars.items": ["colour"] },
  "part-line-chart": { "props.line.shape": [], "props.line.area": [], "props.line.gradient": [] },
  "part-scratch": { "props.dyn.scratch.cover": [] },
  "part-sticky": { "props.dyn.stick.to": [] },
};

// The paths that make a part this kind (its type-map terms, e.g. "TextBlock?props.dyn.icon_list" → props.dyn.icon_list)
// plus the content LOOK_RESET_KEEPS names: a reset never removes them, not even as an emptied parent.
export function lookResetKeeps(entryId: string, typeMap: Readonly<Record<string, string>>): string[] {
  var keeps: string[] = [];
  function add(path: string) { if (path && keeps.indexOf(path) === -1) keeps.push(path); }
  Object.keys(typeMap).forEach(function (key) {
    var at = key.indexOf("?");
    if (typeMap[key] !== entryId || at === -1) return;
    key.slice(at + 1).split("&").forEach(function (term) {
      if (term.charAt(0) === "!") return;
      var equals = term.indexOf("=");
      add(equals === -1 ? term : term.slice(0, equals));
    });
  });
  Object.keys(LOOK_RESET_KEEPS[entryId] || {}).forEach(add);
  return keeps;
}

// What a reset clears on this record: every look path except the kept ones and their ancestors; a kept list's
// items lose only their look fields. Written in ES5: embedded in the editor (widgets/r6/m02.ts).
export function lookResetPaths(
  paths: readonly string[], keeps: readonly string[], itemFields: Readonly<Record<string, readonly string[]>>,
  record: unknown,
): string[] {
  function read(path: string): unknown {
    return path.split(".").reduce(function (parent: unknown, key) {
      return parent !== null && typeof parent === "object" && Object.prototype.hasOwnProperty.call(parent, key)
        ? (parent as Record<string, unknown>)[key] : undefined;
    }, record);
  }
  var out = paths.filter(function (path) {
    return !keeps.some(function (keep) { return keep === path || keep.indexOf(path + ".") === 0; });
  });
  // A content list can have resettable style fields even when the list
  // itself is excluded from the paths a funnel look may inherit.
  Object.keys(itemFields).forEach(function (path) {
    var fields = itemFields[path] || [];
    var list = fields.length ? read(path) : undefined;
    if (!Array.isArray(list)) return;
    list.forEach(function (item, index) {
      fields.forEach(function (field) {
        if (item !== null && typeof item === "object" && Object.prototype.hasOwnProperty.call(item, field)) {
          out.push(path + "." + index + "." + field);
        }
      });
    });
  });
  return out;
}
