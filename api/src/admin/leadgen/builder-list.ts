import { escapeHtml } from "../templates/layout";
import { builderCount } from "./builder-design";

export function listHeader(title: string, count: number | null, action: string): string {
  return `<div class="builder-head"><h1>${escapeHtml(title)}</h1>${builderCount(count)}<span class="builder-spacer"></span>${action}</div>`;
}

// Real links keep bookmarks, back/forward, and all the other filters, including custom dates.
function filterLinks(query: URLSearchParams, key: string, selected: string, choices: [string, string][]): string {
  return choices.map(([value, name]) => {
    const next = new URLSearchParams(query);
    next.delete("page");
    if (value) next.set(key, value);
    else next.delete(key);
    return `<a href="?${escapeHtml(next.toString())}"${value === selected ? ' aria-current="true"' : ""} title="${escapeHtml(name)}">${escapeHtml(name)}</a>`;
  }).join("");
}

export function listFilter(
  query: URLSearchParams, key: string, label: string, selected: string, choices: [string, string][],
): string {
  const selectedName = choices.find(([value]) => value === selected)?.[1] ?? selected;
  return `<details class="builder-filter" data-filter="${escapeHtml(key)}" data-field="${escapeHtml(key)}"${selected !== choices[0]?.[0] ? " data-filtered" : ""}>
    <summary aria-label="${escapeHtml(label)} · ${escapeHtml(selectedName)}" title="${escapeHtml(selectedName)}"><span>${escapeHtml(selectedName)}</span></summary>
    <div class="builder-pop">${filterLinks(query, key, selected, choices)}</div>
  </details>`;
}

// The same links as one bar. listStyles shows the bar on a computer and the list on a phone, never both.
export function listFilterBar(
  query: URLSearchParams, key: string, label: string, selected: string, choices: [string, string][],
): string {
  return `<div class="builder-filter-bar" role="group" aria-label="${escapeHtml(label)}">${filterLinks(query, key, selected, choices)}</div>
    ${listFilter(query, key, label, selected, choices)}`;
}

export function listChoices(all: string, values: string[]): [string, string][] {
  return [["", all], ...values.map((value): [string, string] => [value, value])];
}

// Keep the real table headings for assistive technology and the data-metric
// cells for the existing analytics loaders. Those loaders replace cell text.
export function reportCells(columns: readonly { label: string; metric?: string }[], initial = '<span class="skel" aria-hidden="true"></span>'): string {
  return columns.filter(col => col.metric).map(col =>
    `<td data-column="${escapeHtml(col.label)}" data-metric="${escapeHtml(col.metric!)}">${initial}</td>`
  ).join("");
}

export const reportButton = '<button type="button" data-report-toggle aria-expanded="false">Report</button>';

export const listScript = `
(function () {
  function closeFilters(keep) {
    Array.prototype.forEach.call(document.querySelectorAll('.builder-filter[open],.builder-create[open]'), function (filter) {
      if (filter !== keep) filter.open = false;
    });
  }
  document.addEventListener('click', function (event) {
    if (!event.target.closest) return;
    closeFilters(event.target.closest('.builder-filter,.builder-create'));
    var button = event.target.closest('[data-report-toggle]');
    if (button) button.setAttribute('aria-expanded', String(button.getAttribute('aria-expanded') !== 'true'));
  });
  document.addEventListener('keydown', function (event) {
    if (event.key !== 'Escape') return;
    var open = document.querySelector('.builder-filter[open],.builder-create[open]');
    if (open) { closeFilters(null); open.querySelector('summary').focus(); }
  });
}());`;

export const listStyles = `
[data-builder] .builder-filters{display:flex;align-items:center;flex-wrap:wrap;gap:6px;padding:9px 12px;background:white;border-bottom:1px solid var(--a-line);min-width:0}
[data-builder] .builder-filters :is(.toolbar-search,form.toolbar-filters){flex:1 1 170px;min-width:0;max-width:100%;margin:0}
[data-builder] .builder-filters input[type=search]{display:block;padding:5px 10px;min-height:30px;width:100%;font-size:12px;border-radius:8px}
[data-builder] .builder-filter{position:relative;min-width:0;max-width:min(100%,210px)}
[data-builder] .builder-filter>summary,[data-builder] .lg-offer-filters>summary{
  display:flex;align-items:center;gap:6px;border:1px solid var(--a-line);border-radius:999px;list-style:none;
  padding:5px 10px;font:600 11px/1.45 var(--a-font);color:var(--a-navy);background:white}
[data-builder] .builder-filter summary::-webkit-details-marker,[data-builder] .lg-offer-filters summary::-webkit-details-marker{display:none}
[data-builder] .builder-filter>summary span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
[data-builder] :is(.builder-filter,.lg-offer-filters)>summary::after{content:"";border:4px solid transparent;border-bottom:0;border-top-color:currentColor}
[data-builder] :is(.builder-filter,.lg-offer-filters):is([open],[data-filtered])>summary{background:var(--a-tint);border-color:#cbd8e6}
[data-builder] .builder-filter .builder-pop{left:0;right:auto;width:max-content;max-width:min(280px,90vw);max-height:min(310px,62vh);padding:4px;gap:1px}
[data-builder] .builder-filter .builder-pop a{padding:6px 9px;border-radius:6px;font-size:12px;color:var(--a-ink);overflow-wrap:anywhere}
[data-builder] .builder-filter .builder-pop a:is(:hover,[aria-current]){background:var(--a-tint);color:var(--a-navy)}
[data-builder] .builder-filters :is(.lg-section-used,.lg-offer-chip-group){max-width:100%;flex-wrap:wrap;overflow:visible;font-size:11px;color:var(--a-muted);gap:3px}
[data-builder] .builder-filters :is(.lg-section-used,.lg-offer-chip-group) a{font:600 11px/1.45 var(--a-font);padding:5px 9px;max-width:100%;overflow-wrap:anywhere;border-radius:999px}
[data-builder] .builder-filters :is(.lg-section-used,.lg-offer-chip-group) a[aria-current]{background:var(--a-navy);color:white}
[data-builder] .lg-dw{gap:0;align-items:center;border-radius:999px;border:1px solid var(--a-line);background:white;max-width:100%;margin-left:auto}
[data-builder] .lg-dw :is(.lg-dw-toggle,.lg-dw-arrow){font-size:11px;min-height:28px;padding:3px 6px;border:0;border-radius:999px;white-space:nowrap}
[data-builder] .lg-dw .lg-dw-arrow{font-size:16px;min-width:28px;padding:0}
[data-builder] .lg-dw .lg-dw-toggle{gap:5px;min-width:0}
[data-builder] .lg-dw-label{overflow:hidden;text-overflow:ellipsis}
[data-builder] .lg-dw-panel{border-radius:9px;box-shadow:0 8px 20px rgba(20,35,60,.14)}
[data-builder] .lg-dw-presets .btn{font-size:11px;padding:4px 9px;border-radius:999px}
[data-builder] .pagination{padding:8px 14px;color:var(--a-muted);font-size:11px;flex-wrap:wrap;background:white}
[data-builder] .pagination-links :is(span,a){font:600 11px/1.45 var(--a-font);padding:4px 8px;border-radius:7px}
[data-builder] .pagination-links .current{color:var(--a-navy);background:var(--a-tint);border-color:var(--a-line)}

[data-builder] .builder-results,[data-builder] .builder-results .table-wrapper{padding:0;min-width:0;margin:0;border:0;overflow:visible;background:var(--a-bg)}
[data-builder] [data-builder-rows]{container-type:inline-size;display:block;position:relative;width:100%;min-width:0;border:0;background:var(--a-bg)}
[data-builder] [data-builder-rows] thead{display:block;position:absolute;clip-path:inset(50%);width:1px;height:1px;overflow:hidden;white-space:nowrap}
[data-builder] [data-builder-rows] tbody{display:grid;grid-template-columns:minmax(0,1fr);padding:14px;gap:6px}
[data-builder] [data-builder-rows] tbody>tr{
  display:flex;flex-wrap:wrap;align-items:center;gap:2px 12px;min-width:0;padding:7px 10px;
  border:1px solid var(--a-line);border-radius:7px;background:white}
[data-builder] [data-builder-rows] tbody>tr:is(:hover,:focus-within){border-color:#b9cadd}
[data-builder] [data-builder-rows] tbody>tr::before{content:"";order:1;flex-basis:100%}
[data-builder] [data-builder-rows] tbody>tr>td{
  display:flex;align-items:center;gap:5px;order:2;min-width:0;max-width:100%;white-space:normal;overflow-wrap:anywhere;
  padding:0;border:0;font:400 11.5px/1.45 var(--a-font);font-variant-numeric:tabular-nums;color:var(--a-muted);text-align:left}
[data-builder] [data-builder-rows] tbody>tr>td[data-row-name],[data-builder] [data-builder-rows] .builder-name{
  flex:1 1 0;order:0;font:600 13px/1.45 var(--a-font);min-width:0;overflow-wrap:anywhere;color:var(--a-ink)}
[data-builder] [data-builder-rows] tbody>tr>td:is([data-row-status],[data-row-actions]){order:0}
[data-builder] [data-builder-rows] [data-column]::before{content:attr(data-column);color:var(--a-muted);font-weight:400}
[data-builder] [data-builder-rows] .table-actions{display:flex;align-items:center;gap:5px;flex-wrap:wrap}
[data-builder] [data-builder-rows] :is(.btn,button,summary){min-height:26px;font:600 11.5px/1.4 var(--a-font);border-radius:7px;padding:4px 9px}
[data-builder] [data-builder-rows] [data-kebab-toggle]{font-size:0;width:28px;padding:0;gap:0}
[data-builder] [data-builder-rows] [data-kebab-toggle]::before{content:"⋯";font:700 15px/1 var(--a-font)}
body:has([data-builder-rows])>[data-kebab-menu]{min-width:150px;max-width:90vw;border-radius:8px;padding:4px;box-shadow:0 8px 20px rgba(20,35,60,.14)}
body:has([data-builder-rows])>[data-kebab-menu] .lg-kebab-item{font-size:12px;padding:6px 9px;border-radius:5px;white-space:normal}
[data-builder] [data-builder-rows] .badge{font-weight:600;white-space:normal;padding:2px 8px;color:var(--a-muted);background:var(--a-tint);text-transform:capitalize}
[data-builder] [data-builder-rows] .badge-published{color:#216344;background:#e9f4ee}
[data-builder] [data-builder-rows] .badge-scheduled{color:#895806;background:#fbf1dc}
[data-builder] [data-builder-rows] .badge-archived{color:#923c38;background:#fbeeed}
[data-builder] [data-builder-rows] [data-report-toggle][aria-expanded=true]{background:var(--a-tint)}
[data-builder] [data-builder-rows] tr:has([data-report-toggle][aria-expanded=true])::after{content:"";order:3;flex-basis:100%;margin:6px 0;border-top:1px solid var(--a-line)}
/* Names take the space left of the numeric columns. The same cells stay
   visible when Report expands them below the row or the pane narrows. */
[data-builder] [data-builder-rows] tbody>tr:has(>td[data-metric]){gap:5px 8px;--metric-width:10%}
[data-builder] [data-builder-rows] tbody>tr:has(>td[data-metric])>td[data-row-actions],
[data-builder] [data-builder-rows] tr:has(>td[data-metric]) [data-offer-heading]>.table-actions{order:3;margin-left:auto}
[data-builder] [data-builder-rows] tbody>tr>td[data-metric]{
  order:0;flex:0 0 var(--metric-width);align-self:stretch;align-items:flex-end;justify-content:flex-end;
  flex-direction:column;gap:2px;color:var(--a-ink);font:600 13px/1.35 var(--a-font);font-variant-numeric:tabular-nums;text-align:right}
[data-builder] [data-builder-rows] td[data-metric]::before{font:500 11px/1.25 var(--a-font)}
[data-builder] [data-builder-rows] tbody>tr>td[data-metric=validation_error_rate]{flex-basis:13%}
[data-builder] [data-builder-rows] tbody>tr[data-offer-kind=lead]:has(>td[data-metric]){--metric-width:7%}
[data-builder] [data-builder-rows] tbody>tr:has([data-report-toggle][aria-expanded=true])>td[data-metric]{
  order:4;flex-grow:1;font-size:16px;background:var(--a-tint);border-radius:7px;padding:6px 8px}
@container(max-width:860px){
  [data-builder] [data-builder-rows] tbody>tr:has(>td[data-metric])::after{content:"";order:3;flex-basis:100%}
  [data-builder] [data-builder-rows] tbody>tr>td[data-metric][data-column],
  [data-builder] [data-builder-rows] tbody>tr:has([data-report-toggle][aria-expanded])>td[data-metric]{
    order:4;flex:1 0 calc((100% - 16px)/3);padding:5px 4px;border-top:1px solid var(--a-line)}
}
[data-builder] [data-builder-rows] td[colspan]{width:100%}
[data-builder] [data-builder-rows] .empty-state{padding:20px 8px;width:100%;font-size:13px}
[data-builder] [data-builder-rows] .empty-state p{margin:0}

/* Offers keeps its native widget slots and its report, readiness and usage actions. */
[data-builder] [data-insp-native=offers-list] :is(.lg-insp-host>[data-insp-root],.lg-insp-control,.table-wrapper){padding:0;margin:0;overflow:visible}
[data-builder] [data-insp-native=offers-list] .builder-filters .lg-insp-control:has(.toolbar-search){flex:1 1 185px}
[data-builder] [data-insp-native=offers-list] .builder-filters [data-insp-widget-slot]{overflow:visible}
[data-builder] .lg-offer-filters[open]{flex:1 0 100%;max-width:100%}
[data-builder] .lg-offer-filters>summary{width:fit-content}
[data-builder] .lg-offer-filters .lg-offer-chip-group b{min-width:100px;font-weight:600}
[data-builder] [data-builder-rows] tbody>tr>td[data-offer-heading]{display:contents}
[data-builder] [data-builder-rows] [data-offer-heading]>.builder-name{order:-2}
[data-builder] [data-builder-rows] [data-offer-kind]>td[data-row-status]{order:-1}
[data-builder] [data-builder-rows] [data-offer-heading]>details{order:3}
[data-builder] [data-builder-rows] [data-offer-heading]>details[open]{flex-basis:100%}
[data-builder] [data-builder-rows] :is([data-offer-usage-links],[data-eligibility-cell]){flex-wrap:wrap}
[data-builder] [data-builder-rows] :is([data-offer-usage-links],[data-offer-heading]) summary{padding-inline:3px}
[data-builder] [data-builder-rows] [data-offer-usage-links] details{max-width:100%}
[data-builder] [data-builder-rows] [data-offer-usage-links] a{color:var(--a-navy)}
[data-builder] [data-builder-rows] .lg-offer-report{grid-template-columns:auto minmax(0,1fr);margin:4px 0;padding:10px;font-size:12px;background:#f8fafc;border-radius:7px}
[data-builder] [data-builder-rows] .lg-offer-report dt{color:var(--a-muted)}
[data-builder] [data-builder-rows] .lg-offer-report dd{overflow-wrap:anywhere}
@media(max-width:760px){
  [data-builder] .builder-filters .toolbar-search{flex-basis:100%}
  [data-builder] .builder-filter .builder-pop{position:fixed;top:calc(15vh - 60px);left:5vw;right:5vw;width:auto;max-width:none}
  [data-builder] [data-builder-rows] tbody{padding:8px}
  [data-builder] [data-builder-rows] tbody>tr{gap:4px 8px;padding:8px}
  [data-builder] [data-builder-rows] tbody>tr>td[data-row-actions],[data-builder] [data-builder-rows] [data-offer-heading] .table-actions{order:5;flex-basis:100%;margin-top:4px;justify-content:flex-end}
  [data-builder] [data-builder-rows] tbody>tr>td[data-row-status]{margin-left:auto}
}
/* The list of funnels alone (T222): the CMS design's sizes, colours and places. */
[data-builder]:has(.leadgen-quotes-list) .leadgen-tabs{gap:4px}
@media(min-width:390px){[data-builder]:has(.leadgen-quotes-list) .leadgen-tabs{flex-wrap:nowrap!important}}
[data-builder]:has(.leadgen-quotes-list) .leadgen-tab{flex:none;margin:0;padding:3px 8px;border:0;border-radius:6px;font:600 11px/1.45 var(--a-font);color:var(--a-muted);background:none;white-space:nowrap}
[data-builder]:has(.leadgen-quotes-list) .leadgen-tab.active{color:var(--a-navy);background:var(--a-tint)}
[data-builder]:has(.leadgen-quotes-list) .builder-head{flex-wrap:nowrap}
[data-builder]:has(.leadgen-quotes-list) .builder-head h1{font:700 13px/1.45 var(--a-font)}
[data-builder]:has(.leadgen-quotes-list) :is(.builder-head .btn,[data-builder-rows] .table-actions>:is(.btn,button)){box-sizing:border-box;height:28px;min-height:0;padding:5px 12px;border-radius:7px;font:600 11.5px/16px var(--a-font);white-space:nowrap}
[data-builder]:has(.leadgen-quotes-list) [data-builder-rows] .table-actions>:is(.btn,button){border:1px solid var(--a-line)}
[data-builder]:has(.leadgen-quotes-list) [data-builder-rows] .table-actions>:is(.btn,button):not([aria-expanded=true]){background:#fff}
[data-builder]:has(.leadgen-quotes-list) [data-builder-rows] .table-actions [data-kebab-toggle]{height:28px;min-height:0}
[data-builder]:has(.leadgen-quotes-list) :is(.builder-head .lg-chip,[data-builder-rows] .badge){padding:2px 8px;border-radius:999px;font:600 10.5px/1.45 var(--a-font);white-space:nowrap}
[data-builder]:has(.leadgen-quotes-list) [data-builder-rows] tbody>tr{border-radius:9px}
[data-builder]:has(.leadgen-quotes-list) [data-builder-rows] .badge{color:var(--a-muted);background:var(--a-tint)}
[data-builder]:has(.leadgen-quotes-list) [data-builder-rows] .badge-published{color:#1F8A5B;background:#E3F4EC}
[data-builder]:has(.leadgen-quotes-list) .builder-filters :is(input[type=search],.builder-filter>summary,.lg-dw){box-sizing:border-box;height:31px;min-height:0;border:1px solid #E1E6EE;border-radius:7px;background:#fff}
[data-builder]:has(.leadgen-quotes-list) .builder-filters :is(input[type=search],.builder-filter>summary){padding:6px 8px;font:400 11.5px/17px var(--a-font);color:var(--a-ink)}
/* An empty search box gives the place of its hidden x to its words. */
[data-builder]:has(.leadgen-quotes-list) .builder-filters input[type=search]:placeholder-shown::-webkit-search-cancel-button{display:none}
[data-builder]:has(.leadgen-quotes-list) .builder-filter{flex:none}
[data-builder]:has(.leadgen-quotes-list) .builder-filter>summary span{flex:1;min-width:0}
[data-builder]:has(.leadgen-quotes-list) .builder-filter>summary::after{content:"▾";border:0;font:400 10px/1 var(--a-font);color:var(--a-faint)}
[data-builder]:has(.leadgen-quotes-list) .builder-filter .builder-pop{top:calc(100% + 4px);max-width:min(420px,90vw);border:1px solid #D6DDE8;border-radius:8px}
[data-builder]:has(.leadgen-quotes-list) .builder-filter .builder-pop a{padding:4px 7px;font:600 11.5px/17px var(--a-font);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;flex:none}
[data-builder]:has(.leadgen-quotes-list) .lg-dw{flex:none}
[data-builder]:has(.leadgen-quotes-list) .lg-dw :is(.lg-dw-toggle,.lg-dw-arrow){height:29px;min-height:0;border-radius:6px;font:400 11.5px/17px var(--a-font);color:var(--a-ink)}
[data-builder]:has(.leadgen-quotes-list) .lg-dw .lg-dw-arrow{font-weight:600}
[data-builder]:has(.leadgen-quotes-list) .lg-dw .lg-dw-caret{font-size:10px;color:var(--a-faint)}
[data-builder]:has(.leadgen-quotes-list) .builder-filter-bar{box-sizing:border-box;display:flex;flex:none;height:31px;overflow:hidden;border:1px solid var(--a-line);border-radius:7px;background:#fff}
[data-builder]:has(.leadgen-quotes-list) .builder-filter-bar a{display:flex;align-items:center;padding:5px 8px;font:600 10.5px/1.45 var(--a-font);color:var(--a-muted);background:#fff;white-space:nowrap;text-decoration:none}
[data-builder]:has(.leadgen-quotes-list) .builder-filter-bar a+a{border-left:1px solid #EEF1F6}
[data-builder]:has(.leadgen-quotes-list) .builder-filter-bar a[aria-current]{color:#fff;background:var(--a-navy)}
[data-builder]:has(.leadgen-quotes-list) .builder-filter-bar a[aria-current]:focus-visible{outline-color:#fff;outline-offset:-4px!important}
[data-builder]:has(.leadgen-quotes-list) .builder-filter[data-filter=status]{display:none}
@media(max-width:760px){
  [data-builder]:has(.leadgen-quotes-list) .builder-filters{position:relative}
  [data-builder]:has(.leadgen-quotes-list) .builder-filter-bar{display:none}
  [data-builder]:has(.leadgen-quotes-list) .builder-filter[data-filter=status]{display:block}
  [data-builder]:has(.leadgen-quotes-list) .builder-filters .toolbar-search{flex:1 1 110px;min-width:110px}
  [data-builder]:has(.leadgen-quotes-list) .builder-filter{max-width:115px}
  [data-builder]:has(.leadgen-quotes-list) .builder-filter .builder-pop{position:absolute;left:auto;right:0;width:max-content}
  /* This box stands in the middle: its menu ends at the row's right edge and is wide enough to reach back under it. */
  [data-builder]:has(.leadgen-quotes-list) .builder-filter[data-filter=activity]{position:static}
  [data-builder]:has(.leadgen-quotes-list) .builder-filter[data-filter=activity] .builder-pop{top:auto;right:12px;margin-top:4px;min-width:200px;max-width:calc(100% - 24px)}
  [data-builder]:has(.leadgen-quotes-list) .lg-dw{flex:1 0 100%}
  [data-builder]:has(.leadgen-quotes-list) .lg-dw .lg-dw-toggle{flex:1;justify-content:center}
}
`;
