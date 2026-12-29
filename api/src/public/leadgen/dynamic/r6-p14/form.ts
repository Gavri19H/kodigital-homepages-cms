// Walk's registration form is a set of existing questions. The hidden-typing confirmation
// identifies the password independently of its label, position, section name or translation.
export interface AccountPart {
  type: string;
  question_id: string;
  question_key?: string;
  internal_field?: string;
  props?: Record<string, any>;
  dyn?: Record<string, any>;
  children?: AccountPart[];
}

// build-p14-es5 carries local __ helpers into the standalone Studio function, but drops imports.
const __originalName = function (name: string): string {
  // The digit distinguishes a generated id from words such as "company".
  var COPY_SUFFIX = /_c(?=[a-z]*[0-9])[0-9a-z]{6}(?:_[1-9][0-9]*)?$/;
  return name.replace(COPY_SUFFIX, "") || name;
};
export { __originalName as originalName };

export function registrationParts(parts: readonly AccountPart[]) {
  const nodes: AccountPart[] = [];
  function visit(branch: readonly AccountPart[]) {
    for (const part of branch) {
      nodes.push(part);
      if (Array.isArray(part.children)) visit(part.children);
    }
  }
  visit(parts);
  function dyn(node: AccountPart) { return node.props?.dyn ?? node.dyn; }
  function only(list: AccountPart[]) { return list.length === 1 ? list[0] : undefined; }
  const secrets = nodes.filter(n => n.type === "FreeTextQuestion" && dyn(n)?.secret === true && dyn(n)?.hidden_typing);
  const confirm = only(secrets.filter(n => typeof dyn(n).hidden_typing.must_match === "string"));
  if (!confirm) return;
  const reference = dyn(confirm).hidden_typing.must_match;
  const password = only(secrets.filter(n => n !== confirm && !dyn(n).hidden_typing.must_match &&
    (reference === n.question_key || reference === "q_" + n.question_id || reference === n.internal_field)));
  if (!password) return;
  const email = only(nodes.filter(n => n.type === "EmailInputQuestion"));
  // A possible copy of "name" (e.g. name_company) must not displace an explicit full-name box.
  const names = nodes.filter(n => n.type === "NameFieldsGroup" ||
    (n.type === "FreeTextQuestion" && /^(?:full|first)_?name$/i.test(__originalName(n.internal_field ?? ""))));
  const fullName = only(names.length ? names : nodes.filter(n =>
    n.type === "FreeTextQuestion" && /^name$/i.test(__originalName(n.internal_field ?? ""))));
  const terms = only(nodes.filter(n => n.type === "TwoButtonYesNo" && dyn(n)?.tick_box));
  const submit = only(nodes.filter(n => n.type === "ContinueButton" &&
    (!dyn(n)?.button_action || dyn(n)?.button_action.do === "continue")));
  return { fullName, email, password, confirm, terms, submit };
}

// A lone password can submit an account without the confirmation-based form layout.
export function passwordSubmit(parts: AccountPart[]) {
  const passwords: AccountPart[] = [], buttons: AccountPart[] = [];
  function visit(part: AccountPart) {
    const dyn = part.props?.dyn ?? part.dyn;
    if (part.type === "FreeTextQuestion" && dyn?.secret === true && dyn.hidden_typing) passwords.push(part);
    if (part.type === "ContinueButton" && (!dyn?.button_action || dyn.button_action.do === "continue")) buttons.push(part);
    part.children?.forEach(visit);
  }
  parts.forEach(visit);
  if (passwords.length !== 1 || buttons.length !== 1) return;
  const password = passwords[0]!;
  if (!(password.props?.dyn ?? password.dyn)?.hidden_typing.must_match) return buttons[0];
}
