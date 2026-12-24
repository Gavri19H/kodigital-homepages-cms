import { expect } from "vitest";

/** Contract X86: [the old text, the text now] of the old editor's rule script. */
const RULE_LINES: [string, string][] = [
  ["",
    "  var openedRule = null;        // the open rule as this page had read it\n  function lgWithOpened(body, rule) {\n    var opened = {}, key;\n    for (key in body) { opened[key] = rule[key] == null ? null : rule[key]; }\n    body.opened = opened;\n    return body;\n  }\n"],
  ["",
    "    openedRule = rule;\n"],
  ["",
    "    if (editingPublicId) { lgWithOpened(body, openedRule); }\n"],
  ["  function toggleRule(rule) { var next = rule.status === 'disabled' ? 'active' : 'disabled'; cardAction(rule.public_id, API + '/routing-rules/' + encodeURIComponent(rule.public_id), { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ status: next }) }, next === 'active' ? 'turn on' : 'turn off'); }",
    "  function toggleRule(rule) { var next = rule.status === 'disabled' ? 'active' : 'disabled'; cardAction(rule.public_id, API + '/routing-rules/' + encodeURIComponent(rule.public_id), { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(lgWithOpened({ status: next }, rule)) }, next === 'active' ? 'turn on' : 'turn off'); }"],
];

/** A recorded old editor page as it was before contract X86; every new line has to stand in it exactly once. */
export const beforeRuleLines = (page: string): string => RULE_LINES.reduce((text, [old, now]) => {
  expect(text.split(now)).toHaveLength(2);
  return text.replace(now, () => old);
}, page);
