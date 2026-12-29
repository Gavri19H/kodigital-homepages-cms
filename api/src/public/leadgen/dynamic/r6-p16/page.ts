import { leadgenStandalonePageShell, useInspectorV2, type UiContext } from "../../../../admin/leadgen/ui";
import { CATALOGUE } from "../../../../admin/leadgen/inspector/catalogue.generated";
import { choices, control, enc, field, h, inInspector, scopeFor, screens, selectScript, table, type PageBody, type Screen } from "./context";
import { focusScript } from "../../../../admin/leadgen/inspector/widgets/r6/p16-bindings";
import { rulesPage } from "./rules";
import { mappingPage } from "./mapping";
import { connectionsPage } from "./connections";

const styles = `
main.p16{max-width:64rem;margin:auto;padding:clamp(12px,3vw,30px);overflow-wrap:anywhere}
.p16 [hidden]{display:none!important}.p16 h1{font-size:1.35rem}.p16 .form-group{min-width:0;margin:0 0 1rem}
.p16-choices,.p16-fields{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(14rem,100%),1fr));gap:0 1rem}
.p16 label,.p16 input,.p16 select{max-width:100%}.p16 .table-wrapper{overflow:auto}
.p16 .table{width:100%;border-collapse:collapse}.p16 td,.p16 th{padding:.4rem;text-align:start;vertical-align:top}
.p16 fieldset{min-width:0}.p16 .lg-rb-row,.p16 .lg-rb-val,.p16 .table-actions{display:flex;align-items:center;flex-wrap:wrap;gap:.5rem}
.p16 .lg-rb-row{margin:.6rem 0}.p16 .lg-rb-value,.p16 .lg-rb-from,.p16 .lg-rb-to{width:auto}
.p16 .p16-radio{display:inline-flex;align-items:center;gap:.25rem;margin:0 .65rem .3rem 0}.p16 pre{white-space:pre-wrap}
.p16 .p16-error{color:var(--c-danger,#a11)}.p16 a{overflow-wrap:anywhere}`;

const refusal = `
.p16 #p16-rule-status.p16-error{margin:0 0 4px;font-size:11.5px;font-weight:600;line-height:1.45;color:#C0392B}
.p16 #p16-rule .table-actions button{scroll-margin:6px}`;

export async function editorPage(c: UiContext): Promise<Response> {
  const screen = c.req.param("screen") as Screen;
  if (!screens.includes(screen)) return c.notFound();
  const entry = CATALOGUE.find(e => e.id === screen)!;
  const builder = useInspectorV2(c);
  const panel = inInspector(c);
  let body: PageBody;
  let navigation = "";
  let back = "";
  try {
    const scope = await scopeFor(c);
    if (scope.section) {
      const quote = c.req.query("quote_id");
      back = "/admin/leadgen/sections/" + enc(scope.section) + "/edit" + (quote ? "?quote_id=" + enc(quote) : "");
    } else if (scope.quote) {
      back = "/admin/leadgen/quotes/" + enc(scope.quote.public_id) + "/edit"
        + (scope.variant ? "?variant=" + enc(scope.variant.public_id) : "");
    }
    if (screen === "scr-build-path") {
      const order = control(screen, "Steps", "The order");
      const { rows } = order.drawn as { rows: string[][] };
      body = { html: field(order, table(order.cols!, rows)) };
    } else {
      // FULL-FN (C-27): on the traffic split's own page the rules panel already picks the quote, funnel and version and
      // lists the rules, so each embedded view draws only its own part ("intro" = the split and where else it opens,
      // "rule" = the rule window).
      const only = (panel || c.req.query("embedded")) && screen === "scr-funnel-offer-rules" ? c.req.query("only") : undefined;
      navigation = only === "intro" || only === "rule" ? "" : choices(scope, screen);
      if (screen === "scr-funnel-offer-rules") body = await rulesPage(c, scope, only);
      else if (screen === "scr-answer-offer-map") body = await mappingPage(c, scope);
      else body = await connectionsPage(c, scope);
    }
  } catch (error) {
    const msg = error instanceof Error ? error.message : "Could not load the editor.";
    if (panel) return c.json({ error: msg }, 503);
    return c.html(leadgenStandalonePageShell({ builder, content: '<main class="p16"><h1>' + h(entry.name)
      + '</h1><p role="alert">' + h(msg) + '</p></main>', styles }), 503);
  }
  if (panel) {
    // A panel is part of the host inspector. Keep its fields out of the host's
    // catalogue and avoid collisions with the existing rules and connector forms.
    const html = (navigation + body.html).replaceAll(' data-insp-control="', ' data-p16-field="')
      .replace('id="lg-frr-cond-mount"', 'id="p16-cond-mount"')
      .replace('id="p16-connection"', 'data-p16-connection');
    return c.json({ html, data: body.panel ?? {} }, 200, { "Cache-Control": "no-store" });
  }
  const content = '<main class="p16" data-p16-screen="' + h(screen) + '">'
    + (back && !c.req.query("embedded") ? '<a href="' + h(back) + '">' + (builder ? "← Back to editor" : "← Back to the editor") + '</a>' : "")
    + "<h1>" + h(entry.name) + "</h1>" + navigation + body.html + "</main>";
  return c.html(leadgenStandalonePageShell({ builder, content, styles: builder ? styles + refusal : styles, scripts: selectScript + "\n" + (body.script ?? "")
    + (builder && screen === "scr-funnel-offer-rules" ? focusScript : "") }));
}
