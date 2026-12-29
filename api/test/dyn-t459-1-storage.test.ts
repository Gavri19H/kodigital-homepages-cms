import { describe, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { png } from "./helpers/media-browser";
import { seed } from "./helpers/dyn-look-s6-apply";
import { ctxCapture, makeKvStub } from "./helpers/leadgen-analytics-harness";
import { addSite, env } from "./helpers/x06-a2-sqlite";

const limit = 10 * 1024 * 1024;
describe("piece 1", () => {
  for (const source of ["file", "AI"]) {
    it("T459.1-3 P07:R3-08 " + source + " refuses or reduces an oversized PNG before storage", async () => {
      const db = seed();
      addSite(db, "studio", "Garden Studio", "finance");
      const writes: number[] = [];
      const MEDIA = {
        async put(key: string, bytes: ArrayBuffer | Blob) {
          writes.push(bytes instanceof Blob ? bytes.size : bytes.byteLength);
          return { key };
        },
      };
      const bindings = { ...env(db), MEDIA, CACHE: makeKvStub().kv, OPENAI_API_KEY: "test-only", OPENAI_IMAGE_MODEL: "gpt-image-2" };
      const { ctx, promises } = ctxCapture();
      const bytes = png(20, 20, 9, limit + 1);
      const form = new FormData();
      form.append("file", new File([new Uint8Array(bytes)], "heavy.png", { type: "image/png" }));
      // Only the generator transport supplies fixture bytes. The app owns every
      // size check, object write and SQL insert (including the AI receipt).
      const generated = vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
        Response.json({ data: [{ b64_json: bytes.toString("base64") }] }));
      try {
        const res = await admin.request(source === "file" ? "/api/admin/media/upload" : "/api/admin/ai/image",
          source === "file" ? { method: "POST", body: form } : {
            method: "POST", headers: { "content-type": "application/json" },
            body: JSON.stringify({ site_id: "studio", prompt: "Greenhouse portrait", size: "512x512" }),
          }, bindings as unknown as import("../src/env").Env, ctx);
        await Promise.all(promises);
        if (source === "AI") expect(generated, await res.clone().text()).toHaveBeenCalled();
        const rows = db.prepare("SELECT size_bytes FROM media").all();
        const result = await res.text();
        const message = source + " submitted 10 MB + 1 byte, HTTP " + res.status + ", stored [" + writes +
          "], expected size refusal without writes or smaller PNG. " + result.slice(0, 145);
        expect(res.ok
          ? writes.length === 1 && writes[0]! > 0 && writes[0]! <= limit && rows.length === 1
          : /too large.*10 ?MB/i.test(result) && !writes.length && !rows.length, message).toBe(true);
      } finally {
        generated.mockRestore();
        db.close();
      }
    });
  }
});

import { MAP_ROWS } from "../src/public/leadgen/look/map/index";

describe("piece 2", () => {
  for (const entry of ["part-choice", "part-multi-select", "part-picture-answers"]) {
    it("T459.1-1 P06:CRB-004 exact place binding " + entry, () => {
      const row = MAP_ROWS.find(r => r.control === entry + "/style/pictures-and-icons-on-the-answers/place");
      const field = "props.dyn.answer_media.place";
      const values = Object.fromEntries(Object.entries({ left: "before", right: "after", top: "above", background: "behind" })
        .map(([key, value]) => [key, { "place.order": value }]));
      const seen = [row?.kind, row?.role, row?.binding.path || row?.binding.owns?.join(","), row?.look, row?.options];
      const want = ["look","answer_picture",field,["place.order"],values];
      expect(isDeepStrictEqual(seen,want),entry + " Place mapped to " + JSON.stringify(seen) + ", expected exact answer_picture.place.order presets").toBe(true);
    });
  }
});
import { isDeepStrictEqual } from "node:util";

import { SEC } from "./helpers/dyn-look-s6-apply";
import { call } from "./helpers/x06-a2-sqlite";
import { readVariableSamples } from "../src/public/leadgen/dynamic/l1/samples";

describe("piece 14",()=>{
  it("T459.2-12 P07:R7-269 clear an answer example used in a calculation",async()=>{
    const db=seed();
    try {
      const path="/api/admin/leadgen/dyn/l1/variables?quote_id=61";
      const question={type:"NumberInputQuestion",question_id:"q_weight",question_key:"weight",internal_field:"weight",answer_type:"number",props:{label:"Weight"}};
      const parts=[question,{type:"ContinueButton",question_id:"go",props:{label:"Continue"}}];
      const patch=await call(db,"PATCH","/api/admin/leadgen/sections/"+SEC.a,{content_json:{components:parts}});
      expect(patch.status,JSON.stringify(patch.json).slice(0,250)).toBe(200);
      const settings={v:1,timers:[],calcs:[{id:"c1",label:"Double weight",tree:{op:"add",args:[{var:"answer:weight"},{var:"answer:weight"}]}}]};
      const initial=await call(db,"PUT",path,{...settings,samples:{"answer:weight":84}});
      expect(initial.status,JSON.stringify(initial.json).slice(0,250)).toBe(200);
      const reset=await call(db,"PUT",path,{...settings,samples:{}});
      expect(reset.status,"Cleared Weight and saved, saw "+JSON.stringify(reset.json).slice(0,250)+" expected default without deleting definition").toBe(200);
      const again=await call(db,"GET",path);
      expect(again.json.settings).toEqual({...settings,samples:{}});
    } finally {db.close();}
  });
  it("T459.2-15 P07:R7-268 if with Today in both branches retains date type",async()=>{
    const db=seed();
    try {
      const data=await readVariableSamples(env(db).DB,61,{v:1,timers:[],samples:{},calcs:[{id:"c2",label:"Plan date",tree:{op:"if",cond:{groups:[]},args:[{var:"ready:today"},{var:"ready:today"}]}}]},Date.UTC(2026,11,29));
      const got=data.calculation("c2");
      expect(got.valueType,"Chose Today in both branches, saw "+got.valueType+" expected date").toBe("date");
    } finally {db.close();}
  });
});
