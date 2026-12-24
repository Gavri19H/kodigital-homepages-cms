// A Ranked list in the tap order of an answer keeps each row's option under the row's ID (props.dyn.limit.tap_rows,
// public/leadgen/dynamic/l3/options.ts tapRows). A link whose row is gone blocks saving, so a link goes, moves and is copied with its row.
export const PRUNE_RANKED_LINKS = `    function pruneRankedLinks(list) {
      (list || []).forEach(function (part) {
        var limit = part.props && part.props.dyn && part.props.dyn.limit, links = limit && limit.tap_rows;
        if (links && typeof links === 'object' && !Array.isArray(links)) {
          var ids = (part.children || []).map(function (row) { return row.question_id; });
          var kept = Object.keys(links).filter(function (id) { return ids.indexOf(id) !== -1; });
          if (kept.length !== Object.keys(links).length) {
            if (kept.length) { limit.tap_rows = kept.reduce(function (rows, id) { rows[id] = links[id]; return rows; }, {}); }
            else { delete limit.tap_rows; }
          }
        }
        pruneRankedLinks(part.children);
      });
    }
    if (typeof state !== 'undefined' && state.content) { pruneRankedLinks(state.content.components); }
`;
// Inside regenerateIds, around the renewal of the children's IDs.
export const COPIED_ROW_IDS = `    var copiedRowIds = (node.children || []).map(function (row) { return row.question_id; });
`;
export const COPY_RANKED_LINKS = `    var rankedLimit = node.props && node.props.dyn && node.props.dyn.limit;
    if (rankedLimit && rankedLimit.tap_rows) {
      rankedLimit.tap_rows = Object.keys(rankedLimit.tap_rows).reduce(function (rows, id) {
        var at = copiedRowIds.indexOf(id);
        rows[at === -1 ? id : node.children[at].question_id] = rankedLimit.tap_rows[id];
        return rows;
      }, {});
    }
`;
