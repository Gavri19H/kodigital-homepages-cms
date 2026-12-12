// Activity level icons for the answer picker. Only these fixed shapes may reach SVG markup.
export const SIGNAL_ICONS = [1, 2, 3].map(level => ({
  value: "signal-" + level, label: "Signal – " + level + (level === 1 ? " bar" : " bars"),
}));

export function signalSvg(name: unknown, px: number): string | undefined {
  const level = SIGNAL_ICONS.findIndex(icon => icon.value === name) + 1;
  if (!level) return undefined;
  const bars = [1, 2, 3].map(n =>
    `<rect x="${7 * n - 5}" y="${22 - 6 * n}" width="5" height="${6 * n}" rx="1" opacity="${n <= level ? 1 : .2}"/>`,
  ).join("");
  return `<svg data-signal="${level}" width="${px}" height="${px}" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">${bars}</svg>`;
}
