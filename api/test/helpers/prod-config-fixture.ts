import { fileURLToPath } from "node:url";

// The committed CMS-configuration fixture the production-data tests read (X6): every row of the configuration tables
// of the read-only production snapshot F/prod-snapshot-3 those tests use, with credential-like values redacted and
// no visitor, lead or log data. It travels with the repository, so these tests run in CI and never skip for a
// missing local snapshot. Rebuild with `python3 -I test/fixtures/prod-config-fixture/_build.py <F/prod-snapshot-3>`.
export const PROD_CONFIG_DIR = fileURLToPath(new URL("../fixtures/prod-config-fixture", import.meta.url));
