/** Reads a whole script as a browser that knows only ES5: "" when each word is understood, else what it doesn't know and where. */
import ts from "typescript";
const K = ts.SyntaxKind;
const NEWER = new Set<ts.SyntaxKind>([K.ArrowFunction, K.TemplateExpression, K.NoSubstitutionTemplateLiteral, K.TaggedTemplateExpression, K.ClassDeclaration, K.ClassExpression, K.SpreadElement, K.SpreadAssignment,
  K.ShorthandPropertyAssignment, K.MethodDeclaration, K.ComputedPropertyName, K.ObjectBindingPattern, K.ArrayBindingPattern, K.ForOfStatement, K.AwaitExpression, K.YieldExpression, K.BigIntLiteral,
  K.ImportDeclaration, K.ExportDeclaration, K.MetaProperty, K.SuperKeyword, K.QuestionDotToken, K.QuestionQuestionToken, K.AsteriskAsteriskToken, K.AsteriskAsteriskEqualsToken, K.QuestionQuestionEqualsToken, K.BarBarEqualsToken, K.AmpersandAmpersandEqualsToken]);
export function notEs5(code: string): string[] {
  const file = ts.createSourceFile("page.js", code, ts.ScriptTarget.ES2022, true, ts.ScriptKind.JS), out: string[] = [];
  const say = (what: string, at: number) => out.push(`${what}: …${code.slice(Math.max(0, at - 20), at + 60).replace(/\s+/g, " ")}…`);
  for (const d of (file as unknown as { parseDiagnostics: ts.Diagnostic[] }).parseDiagnostics) say("not understood at all", d.start ?? 0);
  const walk = (n: ts.Node): void => {
    const any = n as unknown as { asteriskToken?: unknown; initializer?: unknown; dotDotDotToken?: unknown };
    if (NEWER.has(n.kind)) say(K[n.kind], n.getStart());
    else if (ts.isVariableDeclarationList(n) && n.flags & ts.NodeFlags.BlockScoped) say(n.flags & ts.NodeFlags.Const ? "const" : "let", n.getStart());
    else if (ts.isFunctionLike(n) && (any.asteriskToken || ts.canHaveModifiers(n) && ts.getModifiers(n)?.length)) say("async or generator", n.getStart());
    else if (ts.isParameter(n) && (any.initializer || any.dotDotDotToken)) say("a parameter with a value of its own", n.getStart());
    else if (ts.isCatchClause(n) && !n.variableDeclaration) say("catch without a name", n.getStart());
    else if (n.kind === K.RegularExpressionLiteral && (/\/[a-z]*[suyvd][a-z]*$/.test(n.getText()) || /\(\?<|\\p\{/.test(n.getText()))) say("newer regular expression", n.getStart());
    else if (n.kind === K.NumericLiteral && /^0[bo]|_/i.test(n.getText())) say("newer number", n.getStart());
    ts.forEachChild(n, walk); };
  walk(file); return out;
}
