// Two windows on one funnel's Flow settings: what this window changed goes onto the settings as they are stored now, setting by setting,
// and in a list row by row. The Flow tab and the settings panel both embed these functions (embedFn), so they are ES5 and read nothing outside.

export interface FlowClash { field: string; name: string; screen?: string; /** A row of a list that somebody else took away. */ removed?: boolean; now: string }

/** Writes the changes from `before` to `edited` into `fresh` and returns the settings that somebody else changed as well. `sent` = a save of
 *  this window that had no answer: what it stored is this window's own, and is put back when the person went back to the old value. */
export function mergeFlow(fresh: any, before: any, edited: any, sent: any): FlowClash[] {
  var names: any = { remember: "Remember progress", links: "Links to a screen", ads: "Keep ad details", codes: "Apply codes from the link",
    link: "the link", removed_ab_names: "the name of an A/B version", removed_prefill: "an answer from the link", test_all: "Treat every visit as a test", ab_names: "A/B version names", prefill: "Answers from the link", header: "Header", logo: "Logo",
    logo_align: "Logo alignment", counter_number: "Counter number", back_button: "Back button", background: "Background",
    background_role: "Background", background_media: "Background", keep_on_top: "Keep on top while scrolling", back: "Back", stay: "Back",
    report_name: "Name in reports", address: "Address name", quiz_end: "The quiz ends after this screen", show_when: "Show this screen only when" };
  // A list keeps one row per this field. A screen's row is a bag of settings of their own; any other row is one thing.
  var lists: any = { links: "id", screens: "section", ab_names: "variant", prefill: "question" };
  // One choice can use several stored fields: they count, and go, together.
  var groups = [["back", "stay"], ["background", "background_role", "background_media"]];
  var clashes: FlowClash[] = [];
  function text(value: any) { return JSON.stringify(value) || ""; }
  function copy(value: any) { return value === undefined ? undefined : JSON.parse(JSON.stringify(value)); }
  function has(list: any[], value: any) { return list.indexOf(value) !== -1; }
  function keysOf(objects: any[]) {
    var keys: string[] = [];
    objects.forEach(function (object) { Object.keys(object || {}).forEach(function (key) { if (!has(keys, key)) keys.push(key); }); });
    return keys;
  }
  /** The fields to write: changed here, or stored by the save that had no answer. */
  function changed(old: any, next: any, lost: any, keys: string[]) {
    return keys.filter(function (key) { return text(old[key]) !== text(next[key]) || text(lost[key]) !== text(next[key]); });
  }
  function foreign(now: any, old: any, next: any, lost: any) { return text(now) !== text(old) && text(now) !== text(next) && text(now) !== text(lost); }
  function put(target: any, key: string, value: any) { if (value === undefined) delete target[key]; else target[key] = copy(value); }
  function rowOf(list: any, by: string, id: any) { return (list || []).filter(function (row: any) { return row[by] === id; })[0]; }
  function mergeList(setting: string, by: string) {
    var lists = [before, edited, sent || before].map(function (settings) { return settings[setting] || []; });
    if (text(lists[1]) === text(lists[0]) && text(lists[1]) === text(lists[2])) return;
    // Nobody else touched the list: it is stored as it stands here, in this order. So is one with a row twice, for the server to refuse.
    var twice = lists[1].some(function (row: any, at: number) { return rowOf(lists[1], by, row[by]) !== lists[1][at]; });
    if (twice || !foreign(fresh[setting] || [], lists[0], lists[1], lists[2])) { put(fresh, setting, edited[setting]); return; }
    var rows = fresh[setting] || [], hadRows = rows.length > 0, screens = setting === "screens", ids: any[] = [];
    lists.forEach(function (list) { list.forEach(function (row: any) { if (!has(ids, row[by])) ids.push(row[by]); }); });
    ids.forEach(function (id) {
      var old = rowOf(lists[0], by, id), next = rowOf(lists[1], by, id), lost = rowOf(lists[2], by, id), target = rowOf(rows, by, id);
      if (!screens) {
        if (text(old) === text(next) && text(lost) === text(next)) return;
        if (foreign(target, old, next, lost)) {
          var link = setting === "links";
          clashes.push({ field: setting + " " + id, name: link ? names.link : names[(target ? "" : "removed_") + setting],
            screen: link ? (target || old || next).section : undefined, removed: !target, now: text(target) });
        }
        if (!next) rows = rows.filter(function (row: any) { return row !== target; });
        else if (target) rows[rows.indexOf(target)] = copy(next);
        else rows.push(copy(next));
        return;
      }
      var fields = changed(old || {}, next || {}, lost || {}, keysOf([old, next, lost]).filter(function (key) { return key !== by; }));
      if (!fields.length) return;
      groups.forEach(function (group) {
        if (group.some(function (key) { return has(fields, key); })) group.forEach(function (key) { if (!has(fields, key)) fields.push(key); });
      });
      fields.forEach(function (key) {
        var now = (target || {})[key];
        if (foreign(now, (old || {})[key], (next || {})[key], (lost || {})[key])) clashes.push({ field: id + " " + key, name: names[key] || key, screen: id, now: text(now) });
        if (!target && next && next[key] !== undefined) { target = {}; target[by] = id; rows.push(target); }
        if (target) put(target, key, (next || {})[key]);
      });
      if (target && Object.keys(target).length === 1) rows.splice(rows.indexOf(target), 1);
    });
    // What only one row can have: the end of the quiz, and a link to a screen. Taken here, it goes from the row that somebody else gave it.
    var only = screens ? "quiz_end" : setting === "links" ? "section" : "";
    lists[1].forEach(function (mine: any) {
      var old = rowOf(lists[0], by, mine[by]) || {};
      if (!only || !mine[only] || text(old[only]) === text(mine[only])) return;
      rows.filter(function (row: any) {
        var here = rowOf(lists[1], by, row[by]);
        return row[by] !== mine[by] && row[only] === mine[only] && !(here && here[only] === mine[only]);
      }).forEach(function (row: any) {
        var shown = !screens && rowOf(lists[1], by, row[by]);
        clashes.push({ field: setting + " " + only + " " + row[by], name: screens ? names[only] : names.link, screen: row.section, now: text(row) });
        if (screens) delete row[only];
        // A link this page still shows, leading elsewhere: it goes back to that, or the page would show a link that is gone.
        if (shown) rows[rows.indexOf(row)] = copy(shown);
        else if (!screens || Object.keys(row).length === 1) rows.splice(rows.indexOf(row), 1);
      });
    });
    if (rows.length) fresh[setting] = rows;
    else if (hadRows) delete fresh[setting];
  }
  keysOf([before, edited, sent]).forEach(function (key) {
    if (lists[key]) { mergeList(key, lists[key]); return; }
    if (!changed(before, edited, sent || before, [key]).length) return;
    if (foreign(fresh[key], before[key], edited[key], (sent || before)[key])) clashes.push({ field: key, name: names[key] || key, now: text(fresh[key]) });
    put(fresh, key, edited[key]);
  });
  return clashes;
}

/** Said once per value: the message for the clashes that `told` does not hold yet, or "". The next Save knowingly keeps this window's values. */
export function tellFlowClash(clashes: FlowClash[], told: Record<string, string>, screenName?: (id: string) => string | undefined): string {
  var news = clashes.filter(function (clash) { return !Object.prototype.hasOwnProperty.call(told, clash.field) || told[clash.field] !== clash.now; });
  var names: string[] = [];
  function nameOf(clash: FlowClash) {
    var screen = clash.screen && screenName && screenName(clash.screen);
    return clash.name + (screen ? (clash.name === "the link" ? " to \"" : " on \"") + screen + "\"" : "");
  }
  news.forEach(function (clash) {
    told[clash.field] = clash.now;
    if (names.indexOf(nameOf(clash)) === -1) names.push(nameOf(clash));
  });
  if (!names.length) return "";
  if (news.length === 1 && news[0]!.removed) return "Someone else removed " + names[0] + ". Save again to put yours back.";
  var last = names.pop();
  return "Someone else changed " + (names.length ? names.join(", ") + " and " : "") + last + ". Save again to use yours.";
}
