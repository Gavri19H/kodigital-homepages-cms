import { expect, it } from "vitest";
import { LOOK_VERSION } from "../src/admin/leadgen/record-etag";
import { ADMIN, FUNNEL, routerFetch, seed } from "./helpers/dyn-look-s6-apply";

it("Restore refuses both broken texts and names Frame and Theme together", async () => {
  const db = seed(), send = routerFetch(db), path = ADMIN + "/api/admin/leadgen/funnels/" + FUNNEL + "/frame";
  try {
    const open = () => send(path,{headers:LOOK_VERSION});
    const tag = (await open()).headers.get("ETag")!;
    const reply = await send(path,{method:"PUT",headers:{...LOOK_VERSION,"If-Match":tag,"Content-Type":"application/json"},
      body:JSON.stringify({restore:{frame_config_json:'{"version":1,"template":"unknown"}',theme_json:'{"version":2}'}})});
    expect(reply.status).toBe(400);
    expect(await reply.json()).toMatchObject({error:"Validation failed",fields:{
      frame_config_json:expect.stringMatching(/frame/i), theme_json:expect.stringMatching(/theme/i),
    }});
    expect((await open()).headers.get("ETag")).toBe(tag);
  } finally { db.close(); }
});

// T434.1-2 accepts Large without a shared theme in release 2. Use a setting the server still refuses.
it("Save names an unknown theme setting and Preview carries the same refusal", async () => {
  const db = seed(), send = routerFetch(db);
  try {
    const theme = {version:1,palette:{text_primary:"#623187"},future:1};
    const variant = (db.prepare("SELECT public_id FROM leadgen_funnel_variants WHERE id=61").get() as {public_id:string}).public_id;
    for (const [method,path,body] of [
      ["PUT","/funnels/"+FUNNEL+"/theme",{theme_json:theme}],
      ["POST","/variants/"+variant+"/preview",{mode:"section",draft_theme:theme}],
    ] as const) {
      const reply = await send(ADMIN+"/api/admin/leadgen"+path,{method,
        headers:{...LOOK_VERSION,"Content-Type":"application/json"},body:JSON.stringify(body)});
      expect(reply.status).toBe(400);
      expect(await reply.text()).toContain("'future' isn't a recognised theme setting.");
    }
  } finally { db.close(); }
});

import { checkLookKeys, type Looks } from "../src/public/leadgen/look/shape";
it("A null look is refused, an empty Headline is kept", () => {
  expect(checkLookKeys(null as unknown as Looks,"theme")).toMatchObject({kept:{},refused:[{key:"looks"}]});
  expect(checkLookKeys({headline:{}},"theme")).toEqual({kept:{headline:{}},refused:[]});
});
