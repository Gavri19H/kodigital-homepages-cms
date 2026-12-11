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
    if (rest[0] === "look-for-the-whole-funnel" || rest[0] === "more-placement") return;
    if (rest.length > 1 && placement.indexOf(rest[rest.length - 1]!) !== -1) return;
    var binding = bindings[id] as Record<string, any> | undefined;
    if (!binding || (binding.owner && binding.owner !== "part")) return;
    var paths: string[] = [];
    function add(path: unknown) {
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

// Every path of the look once, an ancestor standing for the paths under it.
export function lookPaths(units: readonly LookUnit[]): string[] {
  var all: string[] = [];
  units.forEach(function (unit) { unit.paths.forEach(function (path) { if (all.indexOf(path) === -1) all.push(path); }); });
  return all.filter(function (path) {
    return !all.some(function (other) { return other !== path && path.indexOf(other + ".") === 0; });
  });
}
