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
  // A copied question has the original's save name with an ending (admin/leadgen/section-copy-identity.ts).
  const fullName = only(nodes.filter(n => n.type === "NameFieldsGroup" ||
    (n.type === "FreeTextQuestion" && /^(?:full_?name|first_?name|name)(?:_c[0-9a-z]{6})?$/i.test(n.internal_field ?? ""))));
  const terms = only(nodes.filter(n => n.type === "TwoButtonYesNo" && dyn(n)?.tick_box));
  const submit = only(nodes.filter(n => n.type === "ContinueButton" &&
    (!dyn(n)?.button_action || dyn(n)?.button_action.do === "continue")));
  return { fullName, email, password, confirm, terms, submit };
}
