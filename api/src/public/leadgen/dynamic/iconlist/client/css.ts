import { FUNNEL_TOKEN_ROLES } from "../../../designs/theme";

export function iconListCss(): string {
  const list = "[data-l3-icons]";
  const mediaBox = `${list} > .lg-text-li > .lg-l2-media`;
  // applyComponentVisibility (runtime/render.ts:105) sets hidden on the list itself.
  const oneColumn = `${list}[data-l3-icon-columns-phones="1"]:not([hidden])`;
  const twoColumns = `${list}[data-l3-icon-columns-phones="2"]:not([hidden])`;
  const colours = FUNNEL_TOKEN_ROLES.map(role =>
    `${list}[data-l3-icon-colour=${role}]{--lg-list-icon-colour:var(--lg-dyn-role-${role},var(--lg-role-${role},currentColor))}`,
  ).join("");
  return colours + `
${list}[data-l3-icon-size=small]{--lg-list-icon-size:.75em}
${list}[data-l3-icon-size=medium]{--lg-list-icon-size:1em}
${list}[data-l3-icon-size=large]{--lg-list-icon-size:1.5em}
${list}[data-l3-icon-colour] > .lg-text-li > svg{stroke:var(--lg-list-icon-colour)}
${list}[data-l3-icon-size] > .lg-text-li > svg{width:var(--lg-list-icon-size);height:var(--lg-list-icon-size)}
${mediaBox}{display:inline-flex;align-self:center;align-items:center;justify-content:center;flex:none;line-height:1;
  font-size:var(--lg-list-icon-size,1em);width:1em;height:1em;
  color:var(--lg-list-icon-colour,var(--lg-dyn-role-success,var(--lg-role-success,currentColor)))}
${mediaBox} > svg,${mediaBox} > img{display:block;width:100%;height:100%;object-fit:contain}
@media (max-width: 480px) {
  ${oneColumn}, ${twoColumns} {
    display: grid;
    min-width: 0;
    max-width: 100%;
    overflow-wrap: anywhere;
    column-gap: 0.5em;
  }
  ${oneColumn} { grid-template-columns: minmax(0, 1fr); }
  ${twoColumns} { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}`;
}

/** The same rules for a sheet the server writes, only where a list has items: their icons need a size before any script. */
export function iconListItemsCss(nodes: unknown): string {
  const holds = (list: unknown): boolean => Array.isArray(list) && list.some(node =>
    !!node?.props?.dyn?.icon_list?.items?.length || !!node?.dyn?.icon_list?.items?.length || holds(node?.children));
  return holds(nodes) ? iconListCss() : "";
}
