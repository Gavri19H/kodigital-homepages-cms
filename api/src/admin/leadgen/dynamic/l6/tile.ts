import { FUNNEL_TOKEN_ROLES, type FunnelTokenRole } from "../../../../public/leadgen/designs/theme";
import { defaultVisualProps, type VisualKind } from "../../../../public/leadgen/dynamic/l6/visual-model";
import type { DynLibraryTile } from "../slots";

export const visualTile: DynLibraryTile = {
  lane: "l6",
  dataName: "visual chart ring scale progress",
  label: "Visual",
  defaultType: "Visual",
  svg: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 4v16h16M7 15l4-5 4 2 5-7"/></svg>',
  defaultProps: defaultVisualProps("line"),
};

// The two mask layers supply geometry only. The canvas theme paints the track
// and ink, including any feature colour inherited from this particular Visual.
const previews = {
  line: {
    viewBox: "0 0 240 112",
    track: '<path d="M8 12h224M8 56h224M8 100h224" fill="none" stroke="currentColor" stroke-width="2"/>',
    ink: '<path d="M8 92C48 92 48 62 82 62S119 72 150 45S192 42 232 12" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round"/><circle cx="8" cy="92" r="5"/><circle cx="82" cy="62" r="5"/><circle cx="232" cy="12" r="5"/>',
  },
  bars: {
    viewBox: "0 0 240 96",
    track: '<rect x="5" y="8" width="230" height="18" rx="4"/><rect x="5" y="39" width="230" height="18" rx="4"/><rect x="5" y="70" width="230" height="18" rx="4"/>',
    ink: '<rect x="5" y="8" width="176" height="18" rx="4"/><rect x="5" y="39" width="115" height="18" rx="4"/><rect x="5" y="70" width="208" height="18" rx="4"/>',
  },
  scale: {
    viewBox: "0 0 240 38",
    track: '<rect x="2" y="18" width="76" height="14" rx="4"/><rect x="82" y="18" width="76" height="14" rx="4"/><rect x="162" y="18" width="76" height="14" rx="4"/>',
    ink: '<rect x="82" y="18" width="76" height="14" rx="4" opacity=".55"/><path d="M119 3h16l-8 12z"/>',
  },
  ring: {
    viewBox: "0 0 100 100",
    track: '<circle cx="50" cy="50" r="40" fill="none" stroke="currentColor" stroke-width="9"/>',
    ink: '<circle cx="50" cy="50" r="40" fill="none" stroke="currentColor" stroke-width="9" stroke-linecap="round" stroke-dasharray="163 252" transform="rotate(-90 50 50)"/>',
  },
  cycle: {
    viewBox: "0 0 110 110",
    track: '<circle cx="55" cy="55" r="40" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="90" cy="75" r="7"/><circle cx="55" cy="95" r="7"/><circle cx="20" cy="75" r="7"/>',
    ink: '<circle cx="20" cy="35" r="7"/><circle cx="55" cy="15" r="7"/><circle cx="90" cy="35" r="7"/>',
  },
} satisfies Record<VisualKind, { viewBox: string; track: string; ink: string }>;

function mask(viewBox: string, shapes: string) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}">${shapes}</svg>`;
  return `mask:url("data:image/svg+xml,${encodeURIComponent(svg)}") center / contain no-repeat`;
}

const visual = ".studio-canvas-render .lg-dyn-visual";
// funnelChromeCss publishes these resolved colours inside each design scope.
// The other roles are available in Studio's resolved swatch palette.
const canvasTokens = {
  brand_primary: "primary", accent: "accent", success: "success", error: "error",
  card_background: "card", surface_wash: "primary-wash", border: "border",
} satisfies Partial<Record<FunnelTokenRole, string>>;
const canvasRoles = Object.entries(canvasTokens).map(([role, token]) => `--lg-dyn-role-${role}:var(--lg-${token})`).join(";");
const swatchRoles = FUNNEL_TOKEN_ROLES.filter(role => !Object.hasOwn(canvasTokens, role));
const previewCss = `
${visual}{position:relative;${canvasRoles}}
${visual}::before,${visual}::after{content:"";position:absolute;inset:9% 5%;max-width:28rem;margin-inline:auto;pointer-events:none}
${visual}::before{background-color:var(--lg-border)}
${visual}::after{background-color:var(--lg-dyn-visual-line,var(--lg-primary))}
${Object.entries(previews).map(([kind, { viewBox, track, ink }]) => `
${visual}--${kind}::before{${mask(viewBox, track)}}
${visual}--${kind}::after{${mask(viewBox, ink)}}`).join("")}`;

// Studio replaces the render region on edits. Its frame head persists until
// the next document load, so new Visuals and kind changes use these same rules.
export const visualCanvasPreviewScript = `(function () {
  var frame = document.getElementById('lg-studio-canvas-frame');
  if (!frame) return;
  var seed = document.getElementById('lg-studio-meta');
  var swatches = {};
  if (seed) {
    try { swatches = JSON.parse(seed.textContent).roles || {}; } catch (e) {}
  }
  var colours = '';
  ${JSON.stringify(swatchRoles)}.forEach(function (role) {
    var value = swatches[role];
    if (typeof value === 'string' && /^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(value)) {
      colours += '--lg-dyn-role-' + role + ':' + value + ';';
    }
  });
  function install() {
    var doc = frame.contentDocument;
    if (!doc || !doc.head || doc.getElementById('lg-l6-canvas-preview')) return;
    var style = doc.createElement('style');
    style.setAttribute('id', 'lg-l6-canvas-preview');
    style.textContent = ${JSON.stringify(previewCss)} + '${visual}{' + colours + '}';
    doc.head.appendChild(style);
  }
  frame.addEventListener('load', install);
  install();
}());`;
