# Manual QA: fixed-address relay

Relay address: `https://vgu2dtedrpqcr66t7esjyzi6ma0tnxmc.lambda-url.us-east-1.on.aws`

| # | Scenario | How | Expected |
|---|---|---|---|
| 1 | Unit tests | `node --test infra/fixed-ip-relay/index.test.mjs` | 14 pass, 0 fail |
| 2 | Outgoing address | `curl <relay>/__ip` | `{"ip":"3.213.216.118"}` |
| 3 | Unlisted host refused | `curl <relay>/example.com/` | `403 {"error":"host_not_allowed"}` |
| 4 | Partner reached (after the partner approves the address) | Offer Test tool, Test environment, relay address | The partner's own JSON answer, not a Cloudflare "you have been blocked" page |
| 5 | Live test send | Offer Test tool, Production | Partner accepts (Lendzi: `"success": true`); offer test status "passed" |
| 6 | Logs hold no lead data | AWS log group `/aws/lambda/cms-fixed-ip-relay` after scenario 5 | Lines show only route, host, path, method, status, ms |
| 7 | Regression: other offers untouched | Any other offer's Test tool | Same result as before; their addresses don't point at the relay |
