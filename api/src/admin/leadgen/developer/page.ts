import type { UiContext } from "../ui";
import { escapeHtml } from "../../templates/layout";
import { inspectorWidgets, widgetServerHtml } from "../inspector/adapter";
import { WIDGET_ID as SAVED_VALUES } from "../inspector/widgets/saved-values";
import { messagesCss, messagesDemo, messagesScript } from "../studio/messages";
import { module as play } from "../studio/play";
import { leadgenSectionEditorPage } from "../ui-sections";

// WI-03: /admin/leadgen/developer?section=<id>, linked from Advanced. It is the Studio page of the saved section with one
// mark on <html>. The mark shows the tools the Studio keeps out of sight (studio/play.ts, inspector/engine.ts), so each tool
// works on this page's own section and canvas with the code it always had. Save is the Studio's own: "Raw part data" is the only way to change a stored value that has no control.
const developerMark = "html[data-developer]";
const developerCss = `${developerMark} :is([data-studio-module="copy-look"],[data-studio-module="different-here"],[data-studio-module="header-part"],[data-part-palette],
  .studio-outline-tools,.builder-fields,[data-insp-root]>[aria-labelledby="lg-insp-changes-title"],
  .developer-settings .builder-pop>:is(a,button,[data-studio-tools])){display:none!important}
${developerMark} .developer-bar{display:flex;flex-wrap:wrap;align-items:center;gap:12px;padding:8px 16px;background:#fff;border-bottom:1px solid var(--c-border);font-size:13px}
${developerMark} .developer-bar a{white-space:nowrap}
${developerMark} [data-builder-studio] [data-studio-module="play"]{order:-1;flex:none;display:flex;flex-wrap:wrap;gap:8px;width:100%;box-sizing:border-box;padding:12px;background:#fff;border:1px solid var(--c-border);border-radius:12px}
${developerMark} [data-builder-studio] [data-studio-module="play"] .developer-tools{flex-basis:100%;min-width:0}
${developerMark} [data-builder-studio] [data-studio-module="play"] .builder-pop{position:static;width:auto;max-height:none;box-shadow:none;border:0;padding:8px 0 0}
${developerMark} .studio-topbar{flex-wrap:wrap}
@media(max-width:900px){${developerMark} [data-builder-studio] .studio-topbar{flex-wrap:wrap}}
${developerMark} .developer-settings>summary{display:none}
${developerMark} .developer-settings .builder-pop{position:static;display:flex;flex-wrap:wrap;align-items:center;gap:8px;max-height:none;box-shadow:none;border:0;padding:0}
${developerMark} .developer-settings .builder-pop :is(label,select){width:auto}
${developerMark} [data-studio-module="play"] .lg-insp-control{margin:0}
${developerMark} [data-studio-module="play"] :is(.lg-insp-control label,.lg-insp-toggle){display:flex;align-items:center;gap:6px}
${developerMark} [data-studio-module="play"] .lg-insp-control .form-label{margin:0}
${developerMark} [data-studio-overlay-toggle]{width:fit-content}
${developerMark} [data-messages-demo]{flex-basis:100%;min-width:0;font-size:13px}
${developerMark} [data-messages-demo] h2{margin:0 0 8px;font-size:13px}`;

// The tools stand open, the marks are painted on the editable canvas, and a part is selected so its settings show.
const developerScript = `window.addEventListener('load', function () {
  var tools = document.querySelector('[data-studio-module="play"] details');
  if (!tools) return;
  // Both menus of the Studio stay open here, in the page: a press beside a menu would close it (studio/workspace.ts).
  tools.className = 'developer-tools';
  tools.open = true;
  var settings = document.querySelector('.builder-context');
  settings.className = 'developer-settings';
  settings.open = true;
  // The inspector draws its switch in the panel of the selected part. Here it stands with the other tools.
  var sources = document.querySelector('[data-insp-control*="/show-where-each-setting-comes-from"]');
  if (sources) tools.querySelector('.builder-pop').appendChild(sources);
  var edit = document.querySelector('.studio-preview-edit');
  if (edit) edit.click();
  var part = document.querySelector('[data-outline-row="part"]');
  if (part) part.click();
});`;

export async function leadgenDeveloperPage(c: UiContext): Promise<Response> {
  const page = await leadgenSectionEditorPage(c);
  if (page.status !== 200) return page;
  const back = `/admin/leadgen/sections/${encodeURIComponent(c.req.query("section") ?? "")}/edit`;
  const bar = `<div class="developer-bar"><a href="${escapeHtml(back)}">‹ Back to the section</a><strong>Developer tools</strong><span>Last saved version</span></div>`;
  // The two switches of the answers table, beside "Mapping on canvas". Their scripts look for these places.
  const switches = `<div data-insp-widget-slot="${SAVED_VALUES}">${widgetServerHtml(inspectorWidgets().find((widget) => widget.id === SAVED_VALUES)!)}</div>
  <label class="lg-insp-toggle"><span data-developer-switch="offers"></span> Show which offer each answer reaches</label>`;
  return c.html((await page.text())
    .replace(/(data-studio-module="play">)(<\/div>)/, (_, open, close) => open + play.html({ sectionPublicId: null, quoteId: null, live: false }).replace("Mapping on canvas</button>", (button) => button + switches)
      + `<script>${messagesScript}</script>${messagesDemo}` + close)
    .replace("<html", "<html data-developer")
    .replace("</head>", () => `<style>${developerCss}${messagesCss}</style></head>`)
    .replace(/<div class="studio-root"[^>]*>/, (open) => open + bar)
    .replace(/<\/body>(?![\s\S]*<\/body>)/, () => `<script>${developerScript}</script></body>`));
}
