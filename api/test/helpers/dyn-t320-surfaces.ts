import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { applyPartLooksToNodes, applyQuotePartLooks } from "../../src/public/leadgen/dynamic/r6-m02/looks";
import { partKeptBack, partReadBack, partLookEdits, partWithoutEchoes, writePartEdits } from "../../src/public/leadgen/look/write-through";

type Obj = Record<string, any>;
// sections-handlers keeps this canvas converter private. Execute its body with
// the shipped write-through functions, supplying the stored section in memory.
const handlers = readFileSync(new URL("../../src/admin/leadgen/sections-handlers.ts",import.meta.url),"utf8");
const converter = handlers.match(/^function partsAsStored\([^]*?^\}/m)![0];
const partsAsStored = new Function("partKeptBack","partLookEdits","partWithoutEchoes","writePartEdits","isRecord",
  stripTypeScriptTypes(converter)+"\nreturn partsAsStored;")(
    partKeptBack,partLookEdits,partWithoutEchoes,writePartEdits,
    (x: unknown)=>x !== null && typeof x === "object" && !Array.isArray(x));

export function surfaces(parts: Obj[], part_looks: Obj = {}) {
  const stored = {components:structuredClone(parts)};
  const section = {content_json:JSON.stringify(stored)};
  applyQuotePartLooks([{section}],{quote:{part_looks}});
  const visitor: Obj[] = JSON.parse(section.content_json).components;
  const draft = partReadBack(structuredClone(stored)) as Obj;
  const canvas = applyPartLooksToNodes(partsAsStored(stored,draft,true).components as Obj[],part_looks);
  return {visitor,canvas};
}
