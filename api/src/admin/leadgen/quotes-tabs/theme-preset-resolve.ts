// LeadGen admin UI — shared ES5 island snippet: RESOLVE an applied theme
// preset into inline theme_json values.
//
// R2 P2 tail (item 2): closes the R7 residual quotes-tabs/themes.ts's own
// THEMES_TAB_SCRIPT header documented but explicitly left open — "the
// pre-existing 'one-Save' button in quotes-tabs/funnel.ts constructs its OWN
// PUT from a stale in-memory object outside this slice's ownership." R2 P2
// FIX-FIRST (MINOR-1) upgraded themes.ts's rail-edit save (flushThemeEdits)
// from R7's "drop theme_id, lose the preset" branch to this one: RESOLVE the
// theme_id pointer into the preset's own inline values BEFORE merging the
// edit, so the preset's palette/typography/buttons survive. This module
// extracts that resolve step (inlineThemeFromPreset + its bridge constants)
// out of themes.ts so quotes-tabs/funnel.ts's own one-Save theme path
// (normalizedThemePut) can reuse the IDENTICAL algorithm instead of a
// hand-copied duplicate.
//
// Client-side islands (THEMES_TAB_SCRIPT / QUOTE_EDITOR_SCRIPT) are each
// their OWN independent <script> — a served page has no shared JS module
// scope between the two — so this cannot be a normal function import at
// runtime. Instead this exports the ES5 SOURCE TEXT (a template literal
// string) that both islands' own template literals interpolate directly
// into their own IIFE, giving both a byte-identical copy of the algorithm
// compiled from ONE TypeScript source, never two hand-maintained copies.
// Strict ES5 (var/function only — no arrow/const/let/backtick/async/spread/
// destructure/optional-chaining), matching every other island in this file
// family.
//
// Declares, in the including IIFE's scope: PRESET_ROLE_BRIDGE,
// PRESET_EXTRA_ROLE_BRIDGE, PRESET_FONT_BRIDGE, PRESET_CORNERS_BRIDGE,
// PRESET_BUTTON_SIZE_BRIDGE, PRESET_FIELD_HEIGHT_BRIDGE, hasAnyKey(o),
// inlineThemeFromPreset(rec), presetCopyDrops(rec), PRESET_LOAD_FAILED_MESSAGE,
// presetInlineOrAbort(themeId).
import { COLOUR_NAMES } from "../colour-names";
import { CHANGED_ELSEWHERE } from "../save-fetch";
import {
  THEME_FONT_IDS,
  THEME_FONT_STACKS,
  THEME_RECORD_BUTTON_SIZE_TO_INLINE_MIN_HEIGHT,
  THEME_RECORD_CORNERS_TO_RADIUS_SCALE,
  THEME_RECORD_EXTRA_ROLE_TO_TOKEN_ROLE,
  THEME_RECORD_FIELD_FOCUS_ROLES,
  THEME_RECORD_FIELD_HEIGHT_TO_INLINE_MIN_HEIGHT,
  THEME_RECORD_FIELD_LABELS,
  THEME_RECORD_FIELD_LOOKS,
  THEME_RECORD_FONT_NAMES,
  THEME_RECORD_FONT_STACKS,
  THEME_RECORD_ROLE_TO_TOKEN_ROLE,
} from "../../../public/leadgen/designs/theme";

// R2 P2 FIX-FIRST-2 (MINOR residue): the record-font-name -> inline-font-id
// bridge, DERIVED (never hand-typed) from the two compile-checked stack
// tables. theme.ts's own THEME_RECORD_FONT_STACKS comment states the P6
// widening REUSES THEME_FONT_STACKS' values verbatim so "the record path and
// the inline path produce byte-IDENTICAL stack strings for the same family" —
// so string equality of the two CSS stacks IS the exact-counterpart test. A
// family present on both sides pairs automatically (add one to both tables and
// it maps itself); a record-only family (its stack exists nowhere in
// THEME_FONT_STACKS) is simply absent here and keeps resolving from the base
// design.
function recordFontToInlineId(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const name of THEME_RECORD_FONT_NAMES) {
    const stack = THEME_RECORD_FONT_STACKS[name];
    for (const id of THEME_FONT_IDS) {
      if (THEME_FONT_STACKS[id] === stack) {
        out[name] = id;
        break;
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// R2 F-1 FOLLOW-UP — WHY controls.corners IS CARRIED ACROSS THE FORK.
//
// This rationale lives HERE, in TypeScript, and not inside the emitted snippet
// below: the snippet is shipped verbatim into two admin pages on every load, so
// prose belongs on the compile side, not the wire.
//
// THE FORK. Inline theme_json and a {theme_id} preset are MUTUALLY EXCLUSIVE by
// construction: validateTheme rejects the combination outright ("theme_id can't
// be combined with other theme settings", a 400), and resolveTokens empties
// `theme` for a reference (isThemeIdRef) while loading `record` ONLY for a pure
// reference. So the operator's first Themes-rail edit converts theme_json from
// a pointer into inline values, and the record leaves resolution for good.
// Every preset value this resolver does not carry is SILENTLY LOST at that
// instant — the exact class of defect the owner has rejected repeatedly.
//
// THE MEASURED LOSS (live visitor page, both arms, driven through the real
// Themes manager + the real rail): apply a PILL preset -> painted card/answer/
// continue 20/14/14; then edit ONE unrelated rail control (a colour) -> 16/10/
// 10. Sharp: 10/6/6 -> 16/10/10. The stored theme_json went from
// {"theme_id":"thm_..."} to {"palette":{...}} with no corner value anywhere.
// The operator changed a colour and lost their corner shape, with nothing said.
//
// WHY IT IS FIXABLE NOW. Until F-1 the honest line in this module was that
// controls.corners "cannot be carried by ANY inline theme_json — not a mapping
// choice", because the inline vocabulary had no controls axis. F-1
// (THEME_RECORD_CORNERS_TO_RADIUS_SCALE in designs/theme.ts) gave the record's
// corner words an exact counterpart in the §9.3 radius SCALE —
// sharp/rounded/pill -> sharp/soft/round — so corners now has precisely the
// "byte-identical counterpart" property the font bridge above relies on. That
// sentence is therefore no longer true of corners, and has been corrected.
//
// WHY CARRY AT THE FORK, rather than keep the record alive beside the inline
// overrides: the mutual exclusivity above is an INVARIANT of both the validator
// and the resolver, so blending them would mean inventing a record-vs-inline
// precedence — a SECOND corner mechanism that would drift from applyRadiusScale
// the first time either ladder moved, and would resurrect the very trap F-1
// closed. Translating the record's word into the inline word it already equals
// keeps ONE derivation (applyRadiusScale) for both paths and adds no new
// resolution rule: after the fork the funnel is a plain inline theme like any
// other.
//
// ---------------------------------------------------------------------------
// R2 F-3 — …AND WHY controls.field_height AND controls.button_size ARE NOW
// CARRIED TOO. This paragraph REPLACES this module's previous closing sentence,
// "field_height/button_size stay uncarried for the original reason — unlike
// corners they have no equivalent inline axis to be translated INTO." That
// sentence was true of the vocabulary as it stood and false as a resting place:
// closing only the reported arm of a defect class and leaving its twins is the
// same silent loss the owner rejected in ADJ-A7, P5-F11 and P6-FIX-1.
//
// THE MEASURED LOSS (live visitor page, real Themes manager + real rail, both
// arms — docs/leadgen/r2/evidence/p7-owner/fork-survival/measurements.txt):
// apply a preset with Field height = Large, Button size = L and Corners = Pill
// -> painted field min-height 60px (box 60px), button min-height 60px, card
// radius 20px. Then click ONE colour in the rail -> field min-height 44px (box
// 54px), button min-height 52px; corners held at 20px (the F-1 carry working).
// The stored theme_json went from {"theme_id":…} to a palette + scales.radius
// object with no size anywhere. The operator changed a colour and lost both
// sizes, with nothing said.
//
// WHAT CHANGED SO THEY CAN BE CARRIED: designs/theme.ts now gives each of them
// the inline axis it lacked — `button_defaults.min_height` WIDENED from ["m","l"]
// to the full shared s/m/l ladder, and a new `field_defaults.min_height`
// (small/medium/large), both validated by validateTheme and both offered on the
// rail. Each inline vocabulary is deliberately spelled in the RECORD's own
// words, so the bridges below are compile-checked IDENTITIES
// (THEME_RECORD_*_TO_INLINE_MIN_HEIGHT, `satisfies`-pinned at their
// declaration) — exactly the "byte-identical counterpart" property the font and
// corners bridges rely on, and the SAME single carry idiom, not a second
// mechanism.
//
// L8a-44 also carries the field look, label and focus colour. Both copy
// prompts can ask presetCopyDrops which saved settings have no inline value.
// ---------------------------------------------------------------------------
export function themePresetResolveSnippet(newerNames = false): string {
  const fontBridge = recordFontToInlineId();
  // The newer editor names what a copy loses as its own rows do.
  const rowNames = { headline_font: "Display font", base_px: "Body text size", button_size: "Button height",
    ...Object.fromEntries(Object.entries({ ...THEME_RECORD_ROLE_TO_TOKEN_ROLE, ...THEME_RECORD_EXTRA_ROLE_TO_TOKEN_ROLE })
      .map(([key, role]) => [key, COLOUR_NAMES[role]])) };
  return `
  // The record-role -> FunnelTokenRole bridges, SERIALIZED FROM THE SAME
  // compile-checked constants resolveTokens itself applies (designs/
  // theme.ts THEME_RECORD_ROLE_TO_TOKEN_ROLE + THEME_RECORD_EXTRA_ROLE_TO_
  // TOKEN_ROLE) — never a hand-copied table here, so a renamed role can
  // never drift between the preset resolver and this island (a rename is a
  // compile error at this shared module's import above).
  var PRESET_ROLE_BRIDGE = ${JSON.stringify(THEME_RECORD_ROLE_TO_TOKEN_ROLE)};
  var PRESET_EXTRA_ROLE_BRIDGE = ${JSON.stringify(THEME_RECORD_EXTRA_ROLE_TO_TOKEN_ROLE)};
  // Record font family -> inline THEME_FONT_IDS id, derived at compile time
  // from the two byte-identical CSS-stack tables (see this module's
  // recordFontToInlineId above).
  var PRESET_FONT_BRIDGE = ${JSON.stringify(fontBridge)};
  // R2 F-1 follow-up: the record's controls.corners -> inline scales.radius,
  // SERIALIZED from the same compile-checked table resolveTokens reads on the
  // preset path (theme.ts THEME_RECORD_CORNERS_TO_RADIUS_SCALE), so the two
  // corner ladders can never drift apart.
  var PRESET_CORNERS_BRIDGE = ${JSON.stringify(THEME_RECORD_CORNERS_TO_RADIUS_SCALE)};
  // R2 F-3: button_size -> button_defaults.min_height, field_height ->
  // field_defaults.min_height — SERIALIZED from the same satisfies-pinned
  // tables designs/theme.ts declares (rationale in this module's TS comment).
  var PRESET_BUTTON_SIZE_BRIDGE = ${JSON.stringify(THEME_RECORD_BUTTON_SIZE_TO_INLINE_MIN_HEIGHT)};
  var PRESET_FIELD_HEIGHT_BRIDGE = ${JSON.stringify(THEME_RECORD_FIELD_HEIGHT_TO_INLINE_MIN_HEIGHT)};
  function hasAnyKey(o) {
    var k;
    for (k in o) { if (Object.prototype.hasOwnProperty.call(o, k)) { return true; } }
    return false;
  }
  function presetFontId(name) {
    return (typeof name === 'string' && Object.prototype.hasOwnProperty.call(PRESET_FONT_BRIDGE, name))
      ? PRESET_FONT_BRIDGE[name] : null;
  }
  // The first inline edit replaces the preset reference with this copy.
  function inlineThemeFromPreset(rec) {
    var out = {};
    var palette = {};
    var k;
    var roles = (rec && rec.roles) || {};
    for (k in PRESET_ROLE_BRIDGE) {
      if (Object.prototype.hasOwnProperty.call(PRESET_ROLE_BRIDGE, k) && typeof roles[k] === 'string' && roles[k] !== '') {
        palette[PRESET_ROLE_BRIDGE[k]] = roles[k];
      }
    }
    var extra = (rec && rec.extra_roles) || {};
    for (k in PRESET_EXTRA_ROLE_BRIDGE) {
      if (Object.prototype.hasOwnProperty.call(PRESET_EXTRA_ROLE_BRIDGE, k) && typeof extra[k] === 'string' && extra[k] !== '') {
        palette[PRESET_EXTRA_ROLE_BRIDGE[k]] = extra[k];
      }
    }
    if (hasAnyKey(palette)) { out.palette = palette; }
    var bstyle = (rec && rec.button_style) || null;
    var bd = {};
    if (bstyle) {
      if (bstyle.fill) { bd.fill = bstyle.fill; }
      if (bstyle.layout) { bd.layout = bstyle.layout; }
      if (bstyle.selected) { bd.selected = bstyle.selected; }
    }
    var typ = (rec && rec.typography) || null;
    if (typ) {
      var tp = {};
      if (typ.display_size) { tp.display_size = typ.display_size; }
      var displayId = presetFontId(typ.headline_font);
      if (displayId !== null) { tp.display = displayId; }
      var bodyId = presetFontId(typ.body_font);
      if (bodyId !== null) { tp.body = bodyId; }
      if (hasAnyKey(tp)) { out.typography = tp; }
    }
    // R2 F-1 FOLLOW-UP — carry the preset's Corners across the fork, as the
    // inline word for the same shape (PRESET_CORNERS_BRIDGE above). A record
    // ALWAYS carries a corners value (the manager's own default is 'rounded'),
    // and 'rounded' -> 'soft' is the identity resolveTokens already defaulted
    // to, so pinning it explicitly is byte-identical in paint while making the
    // operator's actual choice durable. An absent or off-table value writes
    // NOTHING (no scales key at all) — byte-identical to before this carry.
    // R2 F-3 — the SAME carry, for the other two controls. Each writes only
    // when the stored word is on its own closed bridge, so an absent or
    // off-table value writes NOTHING (byte-identical to before this carry) and
    // a corrupt record can never PUT an unvalidatable inline theme.
    var ctrls = (rec && rec.controls) || null;
    if (ctrls) {
      var sc = {};
      if (typeof ctrls.corners === 'string' && Object.prototype.hasOwnProperty.call(PRESET_CORNERS_BRIDGE, ctrls.corners)) {
        sc.radius = PRESET_CORNERS_BRIDGE[ctrls.corners];
      }
      if (hasAnyKey(sc)) { out.scales = sc; }
      if (typeof ctrls.button_size === 'string' && Object.prototype.hasOwnProperty.call(PRESET_BUTTON_SIZE_BRIDGE, ctrls.button_size)) {
        bd.min_height = PRESET_BUTTON_SIZE_BRIDGE[ctrls.button_size];
      }
      var fd = {};
      if (typeof ctrls.field_height === 'string' && Object.prototype.hasOwnProperty.call(PRESET_FIELD_HEIGHT_BRIDGE, ctrls.field_height)) {
        fd.min_height = PRESET_FIELD_HEIGHT_BRIDGE[ctrls.field_height];
      }
      if (${JSON.stringify(THEME_RECORD_FIELD_FOCUS_ROLES)}.indexOf(ctrls.field_focus_role) !== -1) {
        fd.focus_role = ctrls.field_focus_role;
      }
      if (${JSON.stringify(THEME_RECORD_FIELD_LOOKS)}.indexOf(ctrls.field_look) !== -1) {
        fd.look = ctrls.field_look;
      }
      if (${JSON.stringify(THEME_RECORD_FIELD_LABELS)}.indexOf(ctrls.field_label) !== -1) {
        fd.label = ctrls.field_label;
      }
      if (hasAnyKey(fd)) { out.field_defaults = fd; }
    }
    if (hasAnyKey(bd)) { out.button_defaults = bd; }
    ['card_defaults', 'dyn', 'looks'].forEach(function (key) {
      if (rec && rec[key]) out[key] = JSON.parse(JSON.stringify(rec[key]));
    });
    return out;
  }
  function presetCopyDrops(rec) {
    var drops = [];
    if (!rec) { return drops; }
    var copy = inlineThemeFromPreset(rec);
    var type = copy.typography || {};
    var fields = copy.field_defaults || {};
    var buttons = copy.button_defaults || {};
    var labels = {
      base_px: 'Base text size', font_media: 'Uploaded font', headline_px: 'Headline size',
      field_focus_role: 'Focus colour', spacing: 'Spacing label', shape: 'Shapes',
      popups: 'Pop-ups', toast: 'Short messages', number_look: 'Number answers'
    };${newerNames ? `
    Object.assign(labels, ${JSON.stringify(rowNames)});` : ""}
    function name(key) {
      if (Object.prototype.hasOwnProperty.call(labels, key)) { return labels[key]; }
      return key.charAt(0).toUpperCase() + key.slice(1).replace(/[_-]/g, ' ');
    }
    function reportMissing(stored, carried, bridge) {
      Object.keys(stored || {}).forEach(function (key) {
        var dest = bridge ? bridge[key] : key;
        if (stored[key] != null && (!Object.prototype.hasOwnProperty.call(carried, dest) || carried[dest] == null)) {
          drops.push(name(key));
        }
      });
    }
    reportMissing(rec.roles, copy.palette || {}, PRESET_ROLE_BRIDGE);
    reportMissing(rec.extra_roles, copy.palette || {}, PRESET_EXTRA_ROLE_BRIDGE);
    reportMissing(rec.button_style, { fill: buttons.fill, layout: buttons.layout, selected: buttons.selected });
    reportMissing(rec.typography, { headline_font: type.display, body_font: type.body, display_size: type.display_size });
    reportMissing(rec.controls, {
      corners: copy.scales && copy.scales.radius, button_size: buttons.min_height,
      field_height: fields.min_height, field_focus_role: fields.focus_role, field_look: fields.look, field_label: fields.label
    });
    // Identity stays on the preset. The groups above were checked field by field.
    // Every other stored top-level setting, including the spacing label, is lost.
    reportMissing(rec, { id: true, name: true, roles: true, extra_roles: true, button_style: true,
      typography: true, controls: true, dyn: true, card_defaults: true, looks: true });
    return drops;
  }
  // R2 P2 FIX-FIRST-2 (MINOR, fail-closed): fetching the applied preset is
  // where this algorithm used to fail OPEN — 'inlineThemeFromPreset(pb &&
  // pb.item)' turned ANY non-OK / unparseable preset GET into an EMPTY preset,
  // so the caller's PUT wiped the funnel's whole look with no error at all.
  // Now a preset that cannot be read ABORTS the edit (rejects): no PUT is
  // sent, the stored theme is untouched, and the operator is told. The
  // rejection carries lgOperatorMessage so a caller can tell "the preset could
  // not be read" apart from a bare network failure.
  var PRESET_LOAD_FAILED_MESSAGE = 'Couldn\\u2019t load the preset \\u2014 the change was not applied.';
  function presetLoadError() {
    var e = new Error(PRESET_LOAD_FAILED_MESSAGE);
    e.lgOperatorMessage = PRESET_LOAD_FAILED_MESSAGE;
    return e;
  }
  function presetInlineOrAbort(themeId) {
    return fetch('/api/admin/leadgen/themes/' + encodeURIComponent(themeId), {
      credentials: 'same-origin', headers: { 'Accept': 'application/json' }
    }).then(function (rp) {
      if (!rp.ok) { throw presetLoadError(); }
      return rp.json().then(function (pb) {
        if (!pb || !pb.item) { throw presetLoadError(); }
        return inlineThemeFromPreset(pb.item);
      }, function () { throw presetLoadError(); });
    }, function () { throw presetLoadError(); });
  }
`;
}

/** ES5 source for both Apply buttons. themeToApply gives the theme_json that puts a funnel on another theme, and asks
 *  before a value of the funnel goes: its values beside a saved theme by name (keep them, or not), a whole theme of its
 *  own as one. null = closed. `chosen` = the theme when the caller picked it itself;
 *  without a saved theme in it (Base design) there is nothing the values could stand beside, so they go or nothing does.
 *  themeOnVersion puts one version on a theme and gives the server's answer: read again, everything else the version holds stays.
 *  Both leave the way back in themeStep; offerUndo puts it as a button into the message that says it is applied. */
/** The quote page's theme saves go one after the other, in the page's one queue: each reads the theme the one before it stored. */
export function themeTurnSnippet(): string {
  return `
  // Leave invalidates queued edits and reads in both tabs. Only a PUT already on the wire must finish.
  var themeSaves = window.__lgThemeSaves || (window.__lgThemeSaves = { generation: 0 });
  function themeSent(request) {
    themeSaves.sent = request.then(function () {}, function () {});
    return request;
  }
  function themeTurn(run) {
    var inspector = window.__LG_INSPECTOR__;
    function queued() { return inspector && inspector.enqueue ? inspector.enqueue(run) : run(); }
    var turn = window.__lgThemeTurn ? window.__lgThemeTurn.then(queued) : queued();
    var over = turn.then(function () {}, function () {}).then(function () { if (window.__lgThemeTurn === over) { window.__lgThemeTurn = null; } });
    window.__lgThemeTurn = over;
    return turn;
  }
  // The funnel's own settings sit beside the preset reference. Keep the groups that use the same names on an inline
  // theme. copy(record) gives that inline theme, or a promise of it.
  function ownOverPreset(item, itsOwn, copy) {
    function over(base, patch) {
      Object.keys(patch).forEach(function (key) {
        var value = patch[key], both = [value, base[key]].every(function (part) { return part && typeof part === 'object' && !Array.isArray(part); });
        if (both) { over(base[key], value); } else { base[key] = value; }
      });
      return base;
    }
    var own = JSON.parse(JSON.stringify(itsOwn || {})), inline = {};
    ['button_defaults', 'card_defaults', 'scales', 'dyn'].forEach(function (key) {
      if (own[key]) { inline[key] = own[key]; delete own[key]; }
    });
    if (own.typography && own.typography.size) {
      inline.typography = { size: own.typography.size };
      delete own.typography.size;
    }
    return Promise.resolve(copy(over(item, own))).then(function (theme) { return over(theme, inline); });
  }`;
}

/** `quoteEditor`: the newer funnel editor, with its own look (builder-design.ts) and short words. */
export function themeToApplySnippet(quoteEditor = false): string {
  // The guard against another window's Save. ?inspector=1 stays as it was, so its text goes without.
  const guard = (text: string): string => quoteEditor ? text : "";
  return `
  var themeStep = null;
  function readToApply(url, what) {
    return fetch(url, { credentials: 'same-origin', headers: { 'Accept': 'application/json' } }).then(function (reply) {
      return reply.json().then(function (data) {
        if (reply.ok) return data;
        throw notApplied(data.error || 'Could not read ' + what + '. Nothing was changed.');
      });
    });
  }
  function notApplied(message) { var refusal = new Error(message); refusal.refused = true; return refusal; }
  function versionIn(quote, versionId${guard(", read")}) {
    var found = null;
    (quote.funnels || []).forEach(function (f) { (f.variants || []).forEach(function (v) { if (v.public_id === versionId) found = v; }); });
    if (!found) throw notApplied('This version is no longer available. Nothing was changed.');
    ${guard(`if (read) read.content_version = found.content_version; // for its save
    `)}return found.frame_overrides_json || null;
  }
  function versionSave(overrides) { return { frame_overrides_json: overrides }; }
  function versionStep(quoteUrl, versionId, before) {
    var keeps = Object.keys(before || {}).some(function (key) { return key !== 'theme_id'; });
    themeStep = { read: quoteUrl, version: versionId, url: '/api/admin/leadgen/variants/' + encodeURIComponent(versionId),
      body: versionSave(before), note: keeps ? ' This version keeps its own header and colours.' : '' };
  }
  ${guard(`// shown = the theme this window shows the version on. Changed since then: refused, unless this window sent it itself and
  // got no sure answer. Anything else stored between the reading and the saving: read again.
  var themesSent = [];
  `)}function themeOnVersion(quoteUrl, versionId, themeId${guard(", shown, again")}) {
    themeStep = null;${guard(" var read = {};")}
    return readToApply(quoteUrl, 'this version').then(function (quote) {
      var before = versionIn(quote, versionId${guard(", read")});
      ${guard(`var stands = (before && before.theme_id) || '';
      if (stands !== shown && stands !== themeId && themesSent.indexOf(stands) === -1) throw notApplied('${CHANGED_ELSEWHERE}');
      `)}versionStep(quoteUrl, versionId, before);
      return versionSave(Object.assign({}, before, { theme_id: themeId }));
    })${guard(`.then(function (save) {
      themesSent.push(themeId);
      return fetch(themeStep.url, { method: 'PUT', credentials: 'same-origin', headers: { 'content-type': 'application/json', 'Accept': 'application/json' },
        body: JSON.stringify(Object.assign(save, { read: Object.assign(read, themeStep.body) })) });
    }).then(function (reply) {
      if (reply.status >= 400 && reply.status < 500) themesSent.pop();
      if (reply.status !== 412) return reply;
      if ((again || 0) < 4) return themeOnVersion(quoteUrl, versionId, themeId, shown, (again || 0) + 1);
      throw notApplied('${CHANGED_ELSEWHERE}');
    })`)};
  }
  function storedNow(step${guard(", read")}) {
    return readToApply(step.read, 'the theme').then(function (data) {
      return JSON.stringify(step.version ? versionIn(data, step.version${guard(", read")}) : [data.theme, data.own || null]);
    });
  }
  function offerUndo(place, step, done) {
    if (!place || !step) return;
    var seen = storedNow(step).catch(function () { return null; }), el = document.createElement('button');
    el.type = 'button'; el.className = 'btn btn-outline'; el.textContent = 'Undo';
    el.setAttribute('data-lg-theme-undo', ''); el.setAttribute('style', 'margin-left:.75rem');
    el.addEventListener('click', function () {
      el.disabled = true;
      ${guard(`var tries = 0;
      function write() { var read = {}; `)}return Promise.all([seen, storedNow(step${guard(", read")})]).then(function (both) {
        if (both[0] !== both[1]) throw notApplied('The theme was changed since then. Nothing was undone.');
        return fetch(step.url, { method: 'PUT', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
          body: JSON.stringify(${guard("step.version ? Object.assign({ read: Object.assign(read, versionSave(JSON.parse(both[1]))) }, step.body) : ")}step.body) });
      })${guard(`.then(function (reply) {
        if (!step.version || reply.status !== 412) return reply;
        if (++tries < 5) return write(); // something else of this version was stored since the reading
        throw notApplied('The theme was changed since then. Nothing was undone.');
      }); }
      return write()`)}.then(function (reply) {
        return reply.json().then(function (data) { if (!reply.ok) throw notApplied(data.error || 'Could not undo.'); });
      }).then(done).catch(function (error) {
        place.textContent = error && error.refused ? error.message : 'Network error while undoing. Reload to see the theme as it is stored.';
      });
    });
    place.appendChild(el);
  }
  function themeToApply(themeUrl, themeId, chosen) {
    themeStep = null;
    return readToApply(themeUrl, 'the theme of this funnel').then(function (data) {
      themeStep = { read: themeUrl, url: themeUrl, body: { theme_json: Object.assign({}, data.theme, data.own) }, note: '' };
      var theme = chosen || { theme_id: themeId };
      var whole = data.theme && !data.theme.theme_id && Object.keys(data.theme).some(function (key) { return key !== 'version'; });
      if (!(data.own || whole) || (themeId && data.theme && data.theme.theme_id === themeId)) return theme;
      return new Promise(function (resolve) {
        var box = document.createElement('dialog'), text = document.createElement('p');
        box.setAttribute('data-lg-own-values', ''); box.className = 'card';
${quoteEditor ? "" : `        box.setAttribute('style', 'margin:auto;max-width:min(30rem,92vw);padding:1.25rem');
        text.setAttribute('style', 'margin:0 0 1rem');
`}        var has = data.own && 'This funnel has its own values on top of its theme: ' + data.own_words.join(', ') + '. ';
${quoteEditor ? `        text.textContent = !has ? "Replace this funnel's own theme? Save as new keeps it."
          : themeId ? "Keep this funnel's own values on the new theme?" : "Without a theme, this funnel's own values are removed.";
        box.className = 'studio-confirm';
        box.removeAttribute('data-lg-own-values');
        var heading = document.createElement('b');
        heading.textContent = 'Apply theme?';
        box.appendChild(heading);
` : `        text.textContent = !has ? 'This funnel has a theme of its own that is not in the library. The new theme replaces it. To keep it, cancel and use Save as a new theme first.'
          : themeId ? has + 'Keep them on the new theme?' : has + 'Without a saved theme they are removed.';
`}        box.appendChild(text);
${quoteEditor ? `        if (data.own_words) {
          var list = document.createElement('div');
          list.className = 'studio-confirm-items';
          data.own_words.forEach(function (words) {
            var row = document.createElement('div');
            row.textContent = words;
            list.appendChild(row);
          });
          box.appendChild(list);
        }
        var foot = box;
` : ""}        function answer(value) { if (box.parentNode) box.parentNode.removeChild(box); resolve(value); }
        function button(caption, look, value) {
          var el = document.createElement('button');
          el.type = 'button'; el.className = 'btn btn-sm ' + look; el.textContent = caption;${quoteEditor ? `
          el.className = 'studio-message-button' + (look.indexOf('primary') >= 0 || look.indexOf('is-main') >= 0 ? ' is-main' : '');
          if (caption === 'Replace it' || caption === 'Remove them') el.textContent = 'Apply theme';` : ""}${quoteEditor ? "" : " el.setAttribute('style', 'margin:0 .5rem .5rem 0');"}
          el.addEventListener('click', function () { answer(value); });
          ${quoteEditor ? "foot" : "box"}.appendChild(el);
        }
        if (has && themeId) {
${quoteEditor ? `          button('Cancel', 'btn-outline', null);
          button('Leave out', 'studio-message-button', theme);
          button('Apply and keep', 'studio-message-button is-main', Object.assign({}, theme, data.own));
` : `          button('Keep them', 'btn-primary', Object.assign({}, theme, data.own));
          button('Take the theme as it is', 'btn-outline', theme);
`}        } else {
          button('Cancel', '${quoteEditor ? "btn-outline" : "btn-primary"}', null);
          button(has ? 'Remove them' : 'Replace it', '${quoteEditor ? "btn-primary" : "btn-outline"}', theme);
        }
        box.addEventListener('cancel', function () { answer(null); });
        document.body.appendChild(box);
        if (box.showModal) box.showModal(); else box.setAttribute('open', '');
      });
    });
  }`;
}
