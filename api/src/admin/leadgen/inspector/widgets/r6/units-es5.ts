// Leaf module: NO widget registration. ES5-token twins of dynamic/l2/shared/units-math.ts unitLabels / startUnit for
// the inspector's inline browser scripts (p01.ts, p02.ts); the inspector-engine-client gate allows no const / let /
// arrows. test/full-int2-follow-ups.test.ts checks they return what units-math.ts returns.
export const unitLabelsEs5 = String.raw`function (units) {
    if (units.pair === "kg_lbs") return { a: "kg", b: "lbs" };
    if (units.pair === "cm_ftin") return { a: "cm", b: "ft + in" };
    return { a: units.custom.a, b: units.custom.b };
  }`;
export const startUnitEs5 = String.raw`function (units, country) {
    if (units.start !== "country") return units.start;
    var countries = units.b_countries || ["US", "LR", "MM"];
    return typeof country === "string" && countries.indexOf(country.toUpperCase()) !== -1 ? "b" : "a";
  }`;
/** dynamic/shared/look-mark.ts takeLookMark: the switch built beside a question takes over the part's look mark. */
export const takeLookMarkEs5 = String.raw`function (from, built) {
    var marked = from.closest("[data-lg-look]"), id = marked && marked.getAttribute("data-lg-look");
    if (!id || marked.closest(".lg-el") !== from.closest(".lg-el") || built.closest('[data-lg-look="' + id + '"]')) return;
    built.setAttribute("data-lg-look", id);
  }`;
