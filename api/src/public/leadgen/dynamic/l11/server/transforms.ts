import { sha256Hex } from "../../../../../leadgen/meta-hash";
import { applyTransformPipeline } from "../../../../../leadgen/payload";
import type { Transform } from "../shared/model";
import { splitName } from "../shared/picks";

export async function applyTransforms(value: unknown, transforms: Transform[] | undefined): Promise<unknown> {
  for (const transform of transforms ?? []) {
    if (typeof transform === "object") {
      if (value === undefined || value === "") value = transform.default;
      continue;
    }
    if (value === undefined) continue;

    switch (transform) {
      case "sha256": {
        const text = String(value ?? "");
        value = text === "" ? "" : await sha256Hex(text);
        break;
      }
      case "lower":
        value = String(value ?? "").toLowerCase();
        break;
      case "upper":
        value = String(value ?? "").toUpperCase();
        break;
      case "trim":
        value = applyTransformPipeline(value, [{ kind: "trim" }]);
        break;
      case "e164": {
        const digits = String(value ?? "").replace(/\D/g, "");
        value = digits === "" ? "" : (digits.length === 10 ? "+1" : "+") + digits;
        break;
      }
      case "number":
        value = applyTransformPipeline(value, [{ kind: "toNumber" }]);
        break;
      case "text":
        value = String(value ?? "");
        break;
      case "bool":
        value = applyTransformPipeline(value, [{ kind: "mapBoolean" }]);
        break;
      case "first_word":
      case "after_first_word":
        value = splitName(value, transform);
        break;
      case "iso_date":
      case "unix_s":
      case "unix_ms": {
        // The event clock and numeric date inputs are epoch milliseconds.
        const date = typeof value === "number" || typeof value === "string" ? new Date(value) : value;
        if (!(date instanceof Date) || !Number.isFinite(date.getTime())) value = undefined;
        else if (transform === "iso_date") value = date.toISOString();
        else if (transform === "unix_s") value = Math.floor(date.getTime() / 1000);
        else value = date.getTime();
        break;
      }
    }
  }
  return value;
}
