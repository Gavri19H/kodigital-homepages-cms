// FULL-Z0: the repository is public. Every file under api/test/fixtures/ is scanned for values that must
// never be committed: webhook URLs, partner / vendor hosts that are not our own sites, partner publisher
// ids (pcuid=), cloud / payment / ad / chat / code-host credential shapes, ad-account ids, e-mail addresses
// and phone numbers. Any hit fails the test with the file, line and pattern name (never the value itself).
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const ROOT = fileURLToPath(new URL("./fixtures/", import.meta.url));

// Our own public sites (prod-config-fixture sites.json / domains.json) and company domains.
const OWN_DOMAINS = ["thecontentandcareer.com", "moneylantern.com", "insurissimo.com", "playtrail.net", "kodigital.io", "move-club.co"];
// Reserved names (RFC 2606 / 6761) that can never resolve to a real partner.
const RESERVED_DOMAINS = ["example", "example.com", "example.org", "example.net", "invalid", "test", "localhost"];
// Public reference hosts that are not partners and carry no account: the XML / SVG namespace and the
// US-government vehicle data sources the vehicles fixtures were fetched from.
const PUBLIC_REFERENCE_HOSTS = ["www.w3.org", "vpic.nhtsa.dot.gov", "www.fueleconomy.gov"];
const ALLOWED_EMAILS = ["privacy@kodigital.io"];
const WEBHOOK_HOSTS = /(^|\.)(hooks\.zapier\.com|zapier\.com|make\.com|integromat\.com|pipedream\.net|hooks\.slack\.com|webhook\.site|ifttt\.com|n8n\.cloud)$/;

function hostAllowed(host: string): boolean {
  const h = host.toLowerCase().replace(/\.$/, "");
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(h)) return h.startsWith("127.") || h === "0.0.0.0";
  if (PUBLIC_REFERENCE_HOSTS.includes(h)) return true;
  return [...OWN_DOMAINS, ...RESERVED_DOMAINS].some((d) => h === d || h.endsWith("." + d));
}

type Hit = { file: string; line: number; rule: string };

// Pattern rules: [name, regex, optional filter that returns true when a match is acceptable].
const RULES: Array<[string, RegExp, ((m: RegExpExecArray) => boolean)?]> = [
  ["partner publisher id (pcuid=)", /pcuid=/gi],
  ["AWS access key id", /\b(AKIA|ASIA|AGPA|AIDA|AROA)[0-9A-Z]{16}\b/g],
  ["AWS secret key assignment", /aws_?secret_?access_?key["'\s:=]+[A-Za-z0-9/+]{40}/gi],
  ["Stripe key", /\b(sk|rk|pk)_(live|test)_[0-9A-Za-z]{10,}/g],
  ["Stripe webhook secret", /\bwhsec_[0-9A-Za-z]{10,}/g],
  ["PayPal access token", /access_token\$(production|sandbox)\$/g],
  ["Facebook access token", /\bEAA[A-Za-z0-9]{30,}/g],
  ["Slack token", /\bxox[abposr]-[0-9A-Za-z-]{10,}/g],
  ["GitHub token", /\b(gh[pousr]_[0-9A-Za-z]{30,}|github_pat_[0-9A-Za-z_]{30,})/g],
  ["Google API key", /\bAIza[0-9A-Za-z_-]{35}\b/g],
  ["private key block", /-----BEGIN [A-Z ]*PRIVATE KEY-----/g],
  ["JWT", /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g],
  // Ad-account ids: an all-zero placeholder is the only accepted value.
  ["Google Analytics measurement id", /\bG-[A-Z0-9]{8,12}\b/g, (m) => /^G-[X0]+$/.test(m[0])],
  ["Google Ads tag id", /\bAW-\d{6,}\b/g, (m) => /^AW-0+$/.test(m[0])],
  ["Facebook pixel / dataset id", /(pixel_ids?|dataset_id|dataset)(\\?")?\s*[:=]\s*\[?\s*(\\?")?([1-9]\d{11,})/gi],
  ["Meta dataset id in text", /Meta dataset [1-9]\d{11,}/g],
  [
    "e-mail address",
    /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}\b/g,
    (m) => {
      const v = m[0].toLowerCase();
      const domain = v.slice(v.indexOf("@") + 1);
      if (ALLOWED_EMAILS.includes(v)) return true;
      // Reserved example domains (RFC 2606) are sample inputs, not people.
      if (RESERVED_DOMAINS.some((d) => domain === d || domain.endsWith("." + d))) return true;
      // "image@2x.png"-style asset names are not addresses.
      if (/\.(png|jpe?g|webp|gif|svg|avif|css|js|mjs|json|woff2?)$/.test(domain)) return true;
      return false;
    },
  ],
  // 555 numbers are the reserved fictional range used in placeholders ("e.g. +1 555 123 4567").
  ["phone number", /(?<![\w.\-/:#])(\+?1[\s.-])?\(?[2-9]\d{2}\)?[\s.-]\d{3}[\s.-]\d{4}(?![\w-])/g, (m) => /(^|\D)555\D/.test(m[0])],
  ["international phone number", /(?<![\w.\-/:#])\+[1-9]\d{9,13}(?![\w-])/g],
];

const URL_RE = /https?:(?:\\?\/){2}([A-Za-z0-9.-]+)/g;

function listFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...listFiles(p));
    else out.push(p);
  }
  return out.sort();
}

export function scanText(file: string, text: string): Hit[] {
  const hits: Hit[] = [];
  const lineOf = (index: number) => text.slice(0, index).split("\n").length;
  for (const m of text.matchAll(URL_RE)) {
    const host = (m[1] ?? "").toLowerCase();
    if (WEBHOOK_HOSTS.test(host)) hits.push({ file, line: lineOf(m.index!), rule: "webhook URL" });
    else if (/amazonaws\.com$|\.run\.app$|\.cloudfunctions\.net$|\.azurewebsites\.net$/.test(host)) hits.push({ file, line: lineOf(m.index!), rule: "cloud endpoint" });
    else if (!hostAllowed(host)) hits.push({ file, line: lineOf(m.index!), rule: "partner / vendor host not on the allowlist" });
  }
  for (const [rule, re, accept] of RULES) {
    for (const m of text.matchAll(re)) {
      if (accept && accept(m as RegExpExecArray)) continue;
      hits.push({ file, line: lineOf(m.index!), rule });
    }
  }
  return hits;
}

describe("FULL-Z0 committed test fixtures carry no production secrets or partner identifiers", () => {
  const files = listFiles(ROOT);

  it("finds the fixture files", () => {
    expect(files.length).toBeGreaterThan(50);
    expect(files.some((f) => f.endsWith(join("prod-config-fixture", "leadgen_offers.json")))).toBe(true);
  });

  it("no fixture file contains a webhook, partner host, credential shape, account id, e-mail or phone number", () => {
    const hits: Hit[] = [];
    for (const f of files) hits.push(...scanText(relative(ROOT, f), readFileSync(f, "latin1")));
    // Names and positions only; the matched value is never printed.
    expect(hits.map((h) => `${h.file}:${h.line} ${h.rule}`)).toEqual([]);
  });

  it("the scanner catches each class it guards (self-check on synthetic samples)", () => {
    const samples: Record<string, string> = {
      "webhook URL": "https://hooks.zapier.com/hooks/catch/1/abc/",
      "partner / vendor host not on the allowlist": "https://partner-network.com/feed",
      "cloud endpoint": "https://abc.execute-api.us-east-1.amazonaws.com",
      "partner publisher id (pcuid=)": "feed?pcuid=abc",
      "AWS access key id": "AKIA" + "ABCDEFGHIJKLMNOP",
      "Stripe key": "sk_" + "live_" + "abcdefghijklmnop",
      "Slack token": "xox" + "b-1234567890-abc",
      "GitHub token": "gh" + "p_" + "a".repeat(36),
      "Google Analytics measurement id": "G-" + "AB12CD34EF",
      "Google Ads tag id": "AW-" + "123456789",
      "Facebook pixel / dataset id": '"pixel_ids":["' + "123456789012345" + '"]',
      "e-mail address": "someone" + "@" + "partner.com",
      "phone number": "call (212) 484-0199 now",
    };
    for (const [rule, text] of Object.entries(samples)) {
      expect(scanText("sample", text).map((h) => h.rule)).toContain(rule);
    }
    expect(scanText("sample", "privacy@kodigital.io sample@example.com +1 555 123 4567 https://thecontentandcareer.com/x https://partner.example.invalid/a G-XXXX0000XX AW-00000000000")).toEqual([]);
  });
});
