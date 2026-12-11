"""Builds this fixture from the read-only production snapshot F/prod-snapshot-3 (CMS configuration only).

usage: python3 -I _build.py <path to F/prod-snapshot-3>

Keeps every row of the configuration tables the tests read (no row is edited apart from the redactions
below), drops the tables no test needs, and redacts credential-like values. Rows are written one per line.
FULL-Z0 (the repository is public): every URL whose host is not one of our own sites becomes
https://partner.example.invalid/<same path shape> (AWS endpoints -> api-gateway / s3-bucket.example.invalid, webhooks ->
https://hooks.example.invalid/redacted), and partner / publisher / account / ad ids and token-like query values become
same-shape placeholders (digits -> 0, letters -> x). test/fixtures-no-secrets.test.ts guards the result.
"""
import json
import os
import re
import sys

SRC = sys.argv[1] if __name__ == "__main__" else None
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


# FULL-Z0 (the repository is public): partner endpoints, partner / publisher / account ids, ad-account ids and
# webhooks are replaced by same-shape placeholders. Our own sites and reserved names stay as they are.
OWN_HOSTS = ("thecontentandcareer.com", "moneylantern.com", "insurissimo.com", "playtrail.net", "kodigital.io", "move-club.co",
             "example", "example.com", "example.org", "example.net", "invalid", "test", "localhost")
WEBHOOK_HOST = re.compile(r"(^|\.)(zapier\.com|make\.com|integromat\.com|pipedream\.net|hooks\.slack\.com|webhook\.site|ifttt\.com|n8n\.cloud)$")
URL = re.compile(r"https?://([A-Za-z0-9.-]+)([^\s\"'\\<>]*)")
GA4_ID = re.compile(r"\bG-[A-Z0-9]{8,12}\b")
GADS_ID = re.compile(r"\bAW-\d{6,}\b")
STRIPE_ID = re.compile(r"\b(price|prod|acct|cus|sub|pi|pm|cs|promo|coupon|plan)_([A-Za-z0-9]{14,})\b")
# Tables whose rows carry the partner / account ids collected below (provider_id, placement_id, pixel ids).
ID_TABLES = {"leadgen_offers", "leadgen_offer_placements", "leadgen_offer_payload_schemas", "leadgen_offer_headers",
             "leadgen_funnels", "leadgen_dyn_quote_settings", "leadgen_dyn_product_offers"}
DUMMY_PLACEMENTS = {"123", "12345"}


def shape(value):
    """Shape only: digits -> 0, letters -> x (X when upper case), other characters kept."""
    return re.sub(r"[A-Za-z]", lambda m: "X" if m.group().isupper() else "x", re.sub(r"\d", "0", value))


PLACEHOLDERS = {}


def placeholder(value):
    """Same-shape placeholder that stays unique per original value (the same value always maps to the same
    placeholder, so joins between tables still hold): shape(), then a running number written into the trailing
    digit positions (letter positions when the value has no digits)."""
    if value not in PLACEHOLDERS:
        out, n = list(shape(value)), len(PLACEHOLDERS) + 1
        for i in reversed([i for i, c in enumerate(out) if c == "0"]):
            if not n:
                break
            out[i], n = str(n % 10), n // 10
        for i in reversed([i for i, c in enumerate(out) if c in "xX"]):
            if not n:
                break
            letter = chr(ord("a") + n % 26)
            out[i], n = (letter.upper() if out[i] == "X" else letter), n // 26
        assert not n, "placeholder space too small"
        PLACEHOLDERS[value] = "".join(out)
    return PLACEHOLDERS[value]


def own_host(host):
    h = host.lower().rstrip(".")
    return any(h == d or h.endswith("." + d) for d in OWN_HOSTS)


def scrub_url(m):
    host, rest = m.group(1), m.group(2)
    if own_host(host):
        return m.group(0)
    if WEBHOOK_HOST.search(host.lower()):
        return "https://hooks.example.invalid/redacted"
    h = host.lower()
    new_host = ("api-gateway.example.invalid" if ".execute-api." in h and h.endswith(".amazonaws.com")
                else "s3-bucket.example.invalid" if ".s3." in h and h.endswith(".amazonaws.com")
                else "partner.example.invalid")
    path, _, query = rest.partition("?")

    def seg(s):
        return placeholder(s) if re.fullmatch(r"\d{3,}", s) or (len(s) >= 6 and re.search(r"\d", s) and re.search(r"[A-Za-z]", s)) else s

    path = "/".join(seg(s) for s in path.split("/"))
    if query:
        parts = []
        for kv in query.split("&"):
            k, eq, v = kv.partition("=")
            if k.lower() == "pcuid":
                k = "pubid"
            if eq and v and "{" not in v:
                v = placeholder(v)
            parts.append(k + eq + v)
        path += "?" + "&".join(parts)
    return "https://" + new_host + path


def collect_ids():
    """Partner / publisher / account / ad ids that also appear outside URLs (provider_id, pixel ids, dataset ids)."""
    ids = set()
    for r in load("leadgen_offer_placements.json"):
        if r["placement_id"] and r["placement_id"] not in DUMMY_PLACEMENTS:
            ids.add(r["placement_id"])
    for r in load("leadgen_offers.json"):
        if r.get("clickout_meta_dataset_id"):
            ids.add(r["clickout_meta_dataset_id"])
    for r in load("leadgen_funnels.json"):
        if r.get("meta_pixel_id"):
            ids.add(str(r["meta_pixel_id"]))
    for r in load("leadgen_dyn_quote_settings.json"):
        for c in json.loads(r["json"]).get("connectors", []):
            ids.update(str(p) for p in (c.get("facebook") or {}).get("pixel_ids") or [])
    return sorted((i for i in ids if i.strip("0")), key=lambda i: (-len(i), i))


def scrub_text(text, ids=()):
    """Returns (new text, sorted rule names applied)."""
    rules = set()
    for rule, pattern, fn in (
        ("partner / webhook / cloud URL", URL, scrub_url),
        ("Google Analytics id", GA4_ID, lambda m: "G-" + shape(m.group(0)[2:])),
        ("Google Ads tag id", GADS_ID, lambda m: "AW-" + shape(m.group(0)[3:])),
        ("Stripe object id", STRIPE_ID, lambda m: m.group(1) + "_" + placeholder(m.group(2))),
    ):
        new = pattern.sub(fn, text)
        if new != text:
            rules.add(rule)
            text = new
    for i in ids:
        new = re.sub(r"(?<![0-9A-Za-z])" + re.escape(i) + r"(?![0-9A-Za-z])", placeholder(i), text)
        if new != text:
            rules.add("partner / account id")
            text = new
    return text, sorted(rules)


def scrub_rows(table, rows, ids):
    for r in rows:
        for key, value in r.items():
            if isinstance(value, str):
                new, rules = scrub_text(value, ids if table in ID_TABLES else ())
                if new != value:
                    r[key] = new
                    row = f"id {r['id']}" if "id" in r else f"quote {r.get('quote_id')} {r.get('area')}"
                    redactions.append(f"{table} {row} {key}: {', '.join(rules)} -> same-shape placeholder")
    return rows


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


def main():
    manifest = load("manifest.json")
    ids = collect_ids()
    for i in ids:
        placeholder(i)
    tables = {}
    for name, count in sorted(manifest["tables"].items()):
        if name in DROP:
            continue
        rows = scrub_rows(name, redact(name, load(name + ".json")), ids)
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


if __name__ == "__main__":
    main()
