// node --import tsx scripts/dyn-look/b29-census.ts
// Enter the editor import cycle before the inspector loads ui-offers.
import "../../src/admin/leadgen/quotes-tabs/funnel";
import { strict as assert } from "node:assert";
import { readdirSync, readFileSync } from "node:fs";
import { bindingCensus } from "./binding-census";

// Read the actual catalogue files. The runtime also appends direct controls without catalogue entries.
const dir = new URL("../../src/public/leadgen/look/map/", import.meta.url);
const catalogue = readdirSync(dir).filter(f=>f.endsWith(".json") && !f.startsWith("_"))
  .flatMap(f=>JSON.parse(readFileSync(new URL(f,dir),"utf8")));
const audit=bindingCensus([],catalogue);
console.log({listed:audit.controls.size,mapped:audit.mapped.length,unclassified:audit.unclassified.length,storageFailures:audit.storageFailures.length});
console.log(audit.problems, audit.storageFailures);
assert.deepEqual(audit.problems, []);
assert.equal(audit.controls.size, catalogue.length);
assert.equal(audit.mapped.length, audit.controls.size);
