"""Builds this fixture from the read-only production snapshot F/prod-snapshot-3 (CMS configuration only).

usage: python3 -I _build.py <path to F/prod-snapshot-3>

Keeps every row of the configuration tables the tests read (no row is edited apart from the redactions
below), drops the tables no test needs, and redacts credential-like values. Rows are written one per line.
"""
import json
import os
import sys

SRC = sys.argv[1]
OUT = os.path.dirname(os.path.abspath(__file__))

# Not needed by any test: site_settings holds site contact addresses and ad / analytics scripts.
DROP = {"site_settings"}
# leadgen_offer_payload_schemas: only the versions a row points at (leadgen_offers.active_payload_schema_id,
# leadgen_section_answer_maps.payload_schema_id; both are foreign keys), with every sample / static field value
# redacted and the provider's sample response dropped (they hold sample lead values and partner identifiers).
REDACTED = "REDACTED-IN-FIXTURE"
APPLOVIN_KEY = "00000000-0000-4000-8000-000000000000"
redactions = []


def load(name):
    with open(os.path.join(SRC, name)) as f:
        return json.load(f)


def write(name, rows):
    path = os.path.join(OUT, name)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w") as f:
        if isinstance(rows, list):
            f.write("[\n" + ",\n".join(json.dumps(r, separators=(",", ":")) for r in rows) + "\n]\n")
        else:
            json.dump(rows, f, separators=(",", ":"))
            f.write("\n")


def redact_values(node):
    if isinstance(node, dict):
        for key, value in node.items():
            if key == "value" and isinstance(value, str):
                node[key] = REDACTED
            elif key == "value" and isinstance(value, (int, float)) and not isinstance(value, bool):
                node[key] = 0
            else:
                redact_values(value)
    elif isinstance(node, list):
        for item in node:
            redact_values(item)


def redact(table, rows):
    if table == "leadgen_offer_headers":
        for r in rows:
            if r["header_name"] == "kodigital" and r["value_kind"] == "static" and r["value_text"]:
                r["value_text"] = "0" * len(r["value_text"])
                redactions.append(f"leadgen_offer_headers id {r['id']} (kodigital) value_text -> zeros, same length")
    if table == "leadgen_offer_placements":
        # The same partner account number is that offer's placement id.
        secret = {(h["offer_id"], h["value_text"]) for h in load("leadgen_offer_headers.json")
                  if h["header_name"] == "kodigital" and h["value_kind"] == "static" and h["value_text"]}
        for r in rows:
            if (r["offer_id"], r["placement_id"]) in secret:
                r["placement_id"] = "0" * len(r["placement_id"])
                redactions.append(f"leadgen_offer_placements id {r['id']} placement_id (same partner account number) -> zeros, same length")
    if table == "leadgen_dyn_product_offers":
        for r in rows:
            doc = json.loads(r["settings_json"]) if r.get("settings_json") else None
            ids = ((doc or {}).get("payment_settings") or {}).get("test_user_ids")
            if ids:
                doc["payment_settings"]["test_user_ids"] = [format(i + 1, "024x") for i in range(len(ids))]
                r["settings_json"] = json.dumps(doc, separators=(",", ":"), ensure_ascii=False)
                redactions.append(f"leadgen_dyn_product_offers id {r['id']} payment_settings.test_user_ids -> placeholder ids")
    if table == "leadgen_offer_payload_schemas":
        offers = load("leadgen_offers.json")
        maps = load("leadgen_section_answer_maps.json")
        used = {r["active_payload_schema_id"] for r in offers} | {r["payload_schema_id"] for r in maps}
        rows = [r for r in rows if r["id"] in used]
        for r in rows:
            doc = json.loads(r["schema_json"])
            redact_values(doc)
            r["schema_json"] = json.dumps(doc, separators=(",", ":"), ensure_ascii=False)
            r["sample_response_json"] = None
        redactions.append(f"leadgen_offer_payload_schemas: kept the {len(rows)} referenced versions; every schema field value -> {REDACTED!r} / 0; sample_response_json -> null")
    if table == "leadgen_offers":
        for r in rows:
            if r.get("api_token_cipher"):
                r["api_token_cipher"] = REDACTED
                redactions.append(f"leadgen_offers id {r['id']} api_token_cipher")
    if table == "leadgen_dyn_quote_settings":
        for r in rows:
            doc = json.loads(r["json"])
            changed = False
            for c in doc.get("connectors", []):
                if (c.get("applovin") or {}).get("event_key"):
                    c["applovin"]["event_key"] = APPLOVIN_KEY
                    changed = True
                    redactions.append(f"leadgen_dyn_quote_settings quote {r['quote_id']} {r['area']} connector {c['id']} applovin.event_key")
            if changed:
                r["json"] = json.dumps(doc, separators=(",", ":"), ensure_ascii=False)
    return rows


manifest = load("manifest.json")
tables = {}
for name, count in sorted(manifest["tables"].items()):
    if name in DROP:
        continue
    rows = redact(name, load(name + ".json"))
    assert len(rows) == count or name == "leadgen_offer_payload_schemas", name
    write(name + ".json", rows)
    tables[name] = len(rows)

inventory = load("_tables.json")
schemas = [t for e in inventory for t in (e["results"] if "results" in e else [e]) if t["name"] in tables]
write("_tables.json", [{"results": schemas}])
write("kv/lg-funnel-themes.json", load("kv/lg-funnel-themes.json"))
write("manifest.json", {
    "source": "kodigital-homepages-cms-dynfunnel-evidence/F/prod-snapshot-3 (" + manifest["taken_at_utc"] + ", base " + manifest["base_sha"] + ")",
    "note": "CMS configuration rows only (no visitor, lead or log tables); see _build.py for what is dropped and redacted",
    "tables": tables, "kv_keys": manifest["kv_keys"], "published_pages": manifest["published_pages"],
    "dropped_tables": sorted(DROP), "redacted": redactions,
})
print(len(tables), "tables;", len(redactions), "redactions")
