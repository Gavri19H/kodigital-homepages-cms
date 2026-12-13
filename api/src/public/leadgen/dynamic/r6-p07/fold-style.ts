// Only the owning fold's titles and separators pick up its display settings.
export const foldStyle = `
[data-lg-fold-weight]>*>[data-lg-fold-toggle]>:not(svg){font-weight:var(--lg-fold-title-weight)!important}
[data-lg-fold-size=small]{--lg-fold-title-size:.875rem}
[data-lg-fold-size=medium]{--lg-fold-title-size:1rem}
[data-lg-fold-size=large]{--lg-fold-title-size:1.25rem}
[data-lg-fold-size]>*>[data-lg-fold-toggle]>:not(svg){font-size:var(--lg-fold-title-size)!important}
[data-lg-fold-line]> * + * > [data-lg-fold-toggle],[data-lg-fold-line]>[data-lg-fold-item]{border-block-start-color:var(--lg-fold-line)!important}
[data-lg-fold-line][data-lg-fold-look=cards]>[data-lg-fold-item]{border-color:var(--lg-fold-line)!important}`;
