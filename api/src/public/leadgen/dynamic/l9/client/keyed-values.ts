// Source and product keys come from the offer, including ordinary words such
// as "constructor" that also exist on Object.prototype.
export function keyedValues<T>(saved?: Record<string, T>): Record<string, T> {
  return Object.assign(Object.create(null), saved);
}
