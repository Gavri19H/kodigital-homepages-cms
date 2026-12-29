import { readFileSync } from "node:fs";
import { PROD_CONFIG_DIR } from "./prod-config-fixture";

// Same frozen configuration as dyn-t477-1-walk, before any changes to routing.
export function walkCalculations(): { id: string, label: string }[] {
  const rows: { quote_id: number, json: string }[] = JSON.parse(
    readFileSync(PROD_CONFIG_DIR + "/leadgen_dyn_quote_settings.json", "utf8"));
  const settings = rows.filter(row => row.quote_id === 16).map(row => JSON.parse(row.json));
  return settings.flatMap(row => row.calcs ?? []);
}

import { isDeepStrictEqual } from "node:util";
import { API, openKit, type Obj } from "./t02-nothing-lost";
import { check } from "./dyn-t466-capture";

export async function roundTrip(edit: "looks" | "content") {
  const kit = await openKit();
  try {
    // Compare the editable export. The HTML cache is generated and revisions advance on every PATCH.
    const rows = () => kit.database.prepare("SELECT * FROM leadgen_sections ORDER BY id").all().map(
      ({ updated_at, content_version, section_mapping_version, content_html, content_json, ...rest }: Obj) =>
        ({ ...rest, content_json: JSON.parse(content_json) }));
    const capture: Obj[] = rows();
    const original = capture.find(s => s.id === 74)!;
    const path = API + "/sections/" + original.public_id;
    const expected = structuredClone(capture);
    const changed = expected.find(s => s.id === 74)!.content_json;
    const answer = changed.components[2];
    if (edit === "looks") answer.props.dyn.answer_media.size = "l";
    else answer.choices[0].label = "Mostly seated";
    const verify = (press: string, want: Obj[]) => {
      const got = rows();
      const diffs = got.filter((s: Obj, i: number) => !isDeepStrictEqual(s, want[i]))
        .map((s: Obj) => [s.id, Object.keys(s).filter(k =>
          !isDeepStrictEqual(s[k], want.find(w => w.id === s.id)?.[k]))]);
      check(press + " compare section export", [got.length, diffs], [want.length, []]);
    };
    async function request(method: string, want: Obj, tag?: string, code = 200) {
      const res = await kit.ask(path, { method, headers: {
        "content-type": "application/json", ...(tag ? { "if-match": tag } : {}),
      }, body: tag ? JSON.stringify({ content_json: want }) : undefined });
      const body = await res.json() as Obj;
      check(method + " Walk 005 " + edit, [res.status, body.error], [code, undefined], res.status === code);
      if (code === 200) {
        check(method + " read answer grid", body.content_json?.components?.[2],
          want.components[2], isDeepStrictEqual(body.content_json, want));
      }
      return res.headers.get("etag")!;
    }
    const start = await request("GET", original.content_json);
    check("capture revision", start, "ETag", !!start);
    await request("PATCH", changed, start);
    verify("save " + edit, expected);
    const latest = await request("GET", changed);
    check("read after save", latest, "new revision", !!latest && latest !== start);
    await request("PATCH", original.content_json, start, 412);
    verify("refuse stale undo", expected);
    await request("PATCH", original.content_json, latest);
    await request("GET", original.content_json);
    verify("restore capture", capture);
  } finally {
    await kit.close();
    kit.database.close();
  }
}
