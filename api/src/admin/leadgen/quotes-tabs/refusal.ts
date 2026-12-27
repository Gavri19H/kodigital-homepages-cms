/** What the funnel editor says when the server refuses a theme: the first refused setting, at most twelve words. */
export const REFUSAL_SNIPPET = `var NOT_SAVED = 'Not saved. Press Save to try again.';
  function refusalText(body) {
    var refused = ((body && body.problems) || []).filter(function (problem) { return problem && problem.severity === 'error' && problem.message; })[0];
    return refused ? refused.message.replace(/ \\u2014 you set .*$/, '.')
      .replace(/must be a (whole )?number of pixels between (\\d+) and (\\d+).*$/, 'must be whole, between $2 and $3 pixels.') : '';
  }`;
