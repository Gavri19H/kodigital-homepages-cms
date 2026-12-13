// Activity level icons for the answer picker. Only these fixed shapes may reach SVG markup.
export const SIGNAL_ICONS = [1, 2, 3].map(level => ({
  value: "signal-" + level, label: "Signal – " + level + (level === 1 ? " bar" : " bars"),
})).concat([1, 3, 5].map(level => ({
  value: "signal-5-" + level, label: "Signal – " + level + " of 5",
})));

export function signalSvg(name: unknown, px: number): string | undefined {
  if (name === "signal-5-1" || name === "signal-5-3" || name === "signal-5-5") {
    const lit = Number(name.slice(-1));
    const columns = [1, 2, 3, 4, 5].map(n =>
      `<rect x="${6 * n - 4}" y="${28 - 5 * n}" width="5" height="${5 * n}" rx="1" opacity="${n <= lit ? 1 : .2}"/>`,
    ).join("");
    return `<svg data-signal="5-${lit}" width="${px}" height="${px}" viewBox="0 0 32 32" fill="currentColor" aria-hidden="true">${columns}</svg>`;
  }
  const level = SIGNAL_ICONS.findIndex(icon => icon.value === name) + 1;
  if (!level) return undefined;
  const bars = [1, 2, 3].map(n =>
    `<rect x="${7 * n - 5}" y="${22 - 6 * n}" width="5" height="${6 * n}" rx="1" opacity="${n <= level ? 1 : .2}"/>`,
  ).join("");
  return `<svg data-signal="${level}" width="${px}" height="${px}" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">${bars}</svg>`;
}
