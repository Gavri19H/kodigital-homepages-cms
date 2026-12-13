// Commas separate a pasted row. In a multiline list they belong to the captions.
export function fixedPointLabels(value: string): string[] {
  return value.includes("\n") ? value.split(/\r?\n/) : value.split(",").map(label => label.trim());
}
