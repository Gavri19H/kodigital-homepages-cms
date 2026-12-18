# Fixed-address relay

Some partners only accept leads from internet addresses they have approved. The CMS runs on Cloudflare, which sends from an address shared by every Cloudflare customer, so those partners block it. This relay is a small AWS function on the KoDigital private network. Every call it makes leaves from that network's fixed address, **3.213.216.118**, which belongs only to us.

It isn't tied to one partner. An offer uses it when its Live or Test address points at the relay instead of straight at the partner.

First used for: Lendzi (offer #17), December 2026.

## How it works

```
CMS offer  ──>  https://<relay>/<partner-host>/<partner-path>  ──>  https://<partner-host>/<partner-path>
                (AWS Lambda, leaves from 3.213.216.118)
```

- The relay sends the request on unchanged: method, body, query and headers (including the partner's token).
- It drops headers that would reveal Cloudflare's or AWS's addresses.
- The partner's status, content type and body come back unchanged, so the CMS reads the answer exactly as if it had called the partner directly.
- It only forwards to hosts on its approved list (`ALLOWED_HOSTS`). Anything else gets `403 {"error":"host_not_allowed"}` and nothing is sent.
- `GET https://<relay>/__ip` answers `{"ip":"…"}`: the address calls leave from. Use it to confirm the address before telling a partner.
- If the partner is too slow (9 seconds), the relay answers `504 {"error":"upstream_timeout"}`. If the partner can't be reached, it answers `502 {"error":"upstream_unreachable"}`.
- The log keeps only the time, host, path, method, status and speed, for 14 days. It never stores lead details, headers or query strings.
- At most 20 requests run at the same moment.

**Relay address:** `https://vgu2dtedrpqcr66t7esjyzi6ma0tnxmc.lambda-url.us-east-1.on.aws`

Example offer setting (Lendzi Live address):
`https://vgu2dtedrpqcr66t7esjyzi6ma0tnxmc.lambda-url.us-east-1.on.aws/apiv2.lendzi.com/api/lead`

## Add a partner

1. Add the partner's host to `ALLOWED_HOSTS`. It's a comma-separated list, and the command replaces the whole list, so keep the existing hosts:
   ```bash
   aws lambda update-function-configuration --region us-east-1 --function-name cms-fixed-ip-relay --environment 'Variables={ALLOWED_HOSTS="apiv2.lendzi.com,stage-apiv2.lendzi.com,new.partner.com",RELAY_TIMEOUT_MS=9000}'
   ```
2. Give the partner the address **3.213.216.118** to approve.
3. In the CMS Offer editor (Request tab), set the Live and Test addresses to `<relay address>/<partner host>/<partner path>`.
4. Run the offer's Test tool.

## Run the tests

```bash
node --test infra/fixed-ip-relay/index.test.mjs
```

No packages are needed (Node 22 or newer).

## Deploy a code change

From the repo root, with the KoDigital AWS keys loaded:
```bash
set -a; source /Users/idoprager/Products/ops/.env; set +a
infra/fixed-ip-relay/deploy.sh
```
The script tests, zips `index.mjs`, uploads it, waits for the update and checks `/__ip`.

## Where it lives

- **AWS account:** KoDigital (`589426401114`), region us-east-1.
  - Function `cms-fixed-ip-relay` (Node 22, arm64, 256 MB, 15-second limit, 20 at once), with a public Function URL (no AWS sign-in; the approved-host list is the guard).
  - Permissions: role `cms-fixed-ip-relay-role` (AWS-managed `AWSLambdaVPCAccessExecutionRole` only).
  - Network: the existing private network `dev.vpc-kodigital` (`vpc-0580d0d7a20d551d1`), private subnets 1a/1b/1c. Network rule `cms-fixed-ip-relay-sg` allows outgoing HTTPS only and nothing in.
  - Fixed address: the existing gateway `nat-0371a777802d8555e` (address 3.213.216.118). About 250 other KoDigital jobs use the same gateway, so **don't remove that network or gateway**.
  - Logs: `/aws/lambda/cms-fixed-ip-relay`, kept 14 days.
  - Everything the relay added is tagged `Purpose=fixed-ip-relay`.
- **Keys:** `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY` in 1Password `haikov-env-dev`, used through `/Users/idoprager/Products/ops/.env`. The relay holds no keys of its own: partner tokens stay sealed in the CMS and only pass through.

## Things to know

- **Speed:** each send gets about 0.1 seconds slower. After roughly 10 quiet minutes, the first call takes up to about 1 second longer while the function wakes up. Check this against an auction's time limit (2.5 seconds by default) before a relayed offer goes live.
- **If the relay is down,** relayed offers fail in the CMS (their Test shows a 5xx; the partner request log shows the error). Other offers aren't affected. To roll an offer back, put its partner address back in the Offer editor. The partner will block it again, though, unless it also approves Cloudflare traffic.
- **If the Function URL is ever misused,** delete it and create a new one (`delete-function-url-config`, then `create-function-url-config` and the `add-permission` step below), and update the offers.

### One-time setup (already done, 17 Dec 2026)

```bash
# network rule: no inbound, outbound HTTPS only
aws ec2 create-security-group --group-name cms-fixed-ip-relay-sg --vpc-id vpc-0580d0d7a20d551d1 --description "cms-fixed-ip-relay: outbound HTTPS only, no inbound"
aws ec2 revoke-security-group-egress --group-id <sg> --ip-permissions '[{"IpProtocol":"-1","IpRanges":[{"CidrIp":"0.0.0.0/0"}]}]'
aws ec2 authorize-security-group-egress --group-id <sg> --ip-permissions '[{"IpProtocol":"tcp","FromPort":443,"ToPort":443,"IpRanges":[{"CidrIp":"0.0.0.0/0"}]}]'
# permissions and logs
aws iam create-role --role-name cms-fixed-ip-relay-role --assume-role-policy-document '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":{"Service":"lambda.amazonaws.com"},"Action":"sts:AssumeRole"}]}'
aws iam attach-role-policy --role-name cms-fixed-ip-relay-role --policy-arn arn:aws:iam::aws:policy/service-role/AWSLambdaVPCAccessExecutionRole
aws logs create-log-group --log-group-name /aws/lambda/cms-fixed-ip-relay
aws logs put-retention-policy --log-group-name /aws/lambda/cms-fixed-ip-relay --retention-in-days 14
# function, cap, public address
aws lambda create-function --function-name cms-fixed-ip-relay --runtime nodejs22.x --architectures arm64 --handler index.handler --role arn:aws:iam::589426401114:role/cms-fixed-ip-relay-role --zip-file fileb://relay.zip --timeout 15 --memory-size 256 --environment 'Variables={ALLOWED_HOSTS="apiv2.lendzi.com,stage-apiv2.lendzi.com",RELAY_TIMEOUT_MS=9000}' --vpc-config SubnetIds=subnet-0f0947b8f6fd82fd3,subnet-0fbe48b9d3ffe92a1,subnet-003d322a3d2fd5810,SecurityGroupIds=<sg>
aws lambda put-function-concurrency --function-name cms-fixed-ip-relay --reserved-concurrent-executions 20
aws lambda create-function-url-config --function-name cms-fixed-ip-relay --auth-type NONE
aws lambda add-permission --function-name cms-fixed-ip-relay --statement-id public-url --action lambda:InvokeFunctionUrl --principal '*' --function-url-auth-type NONE
```
