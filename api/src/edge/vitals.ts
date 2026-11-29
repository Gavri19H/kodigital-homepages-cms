import { convertIPv6ToBinary, distinctRemoteAddr } from "hono/utils/ipaddr";
import type { Env } from "../env";
import { sha256Hex } from "../leadgen/meta-hash";
import { isAdminHost } from "../site/site-context";
import type { WaitUntilContext } from "../wait-until-context";

// Static browser code shared by the public renderers. Strip indentation once per
// isolate. Paint and TTFB are relative to navigation (or activation for prerenders).
// CLS uses the largest shift session. INP groups event durations by interaction
// and discards one slow interaction per 50 interactions before taking the worst.
// Rank the original durations before applying the 60 s cap to the reported INP.
// Snapshot the selector at observation time: quote steps can remove the target before pagehide.
export const VITALS_BEACON = `<script data-vitals>((p,n)=>{
  if(!n||!n.sendBeacon||!p)return;
  const d=document,{min,max}=Math,m={page_type:d.documentElement.dataset.pt},
    end=[],ids=new Map(),vis=!d.hidden||d.prerendering;
  let sent,at,last,sum=0,lcp,lo=Infinity,hi=0;
  function on(type,fn,ms){
    try{
      const O=PerformanceObserver;
      if(!O.supportedEntryTypes.includes(type))return;
      const o=new O(l=>l.getEntries().forEach(fn));
      o.observe({type,buffered:true,durationThreshold:ms});
      end.push(()=>{o.takeRecords().forEach(fn);o.disconnect()});
      return o;
    }catch(e){}
  }
  on("largest-contentful-paint",e=>lcp=e.startTime);
  if(on("layout-shift",({hadRecentInput:i,startTime:t,value:v})=>{
    if(i)return;
    if(!sum||t-last>=1e3||t-at>=5e3){at=t;sum=0}
    last=t;sum+=v;m.cls=min(5,max(m.cls,sum));
  }))m.cls=0;
  function hint(t){
    if(t){
      try{
        const a=t.getAttributeNames().find(k=>/^data-lg-/.test(k)),c=t.classList;
        return [t.localName+(t.id?"#"+t.id:"")+(a?" "+a:""),c[0],c[1]].filter(Boolean).join(".").slice(0,80);
      }catch(e){}
    }
  }
  function inp({interactionId:id,duration:ms,name:type,target,startTime:t,processingStart:s,processingEnd:f}){
    if(!id)return;
    lo=min(lo,id);hi=max(hi,id);
    if(ms<=(ids.get(id)||{}).ms)return;
    ids.set(id,{ms,type,target:hint(target),delay:s-t,proc:f-s,pres:t+ms-f,t});
  }
  on("event",inp,16);on("first-input",inp);
  function send(){
    if(sent)return;
    sent=true;end.forEach(f=>f());
    const v=p.getEntriesByType("navigation")[0]||{},b=v.activationStart||0;
    function ms(k,n){if(Number.isFinite(n))m[k+"_ms"]=min(6e4,max(0,n))}
    ms("ttfb",v.responseStart-b);
    if(vis){ms("fcp",(p.getEntriesByName("first-contentful-paint","paint")[0]||{}).startTime-b);ms("lcp",lcp-b)}
    if(ids.size){
      const rank=Math.floor((p.interactionCount||1+(hi-lo)/7)/50),
        e=[...ids.values()].sort((a,b)=>b.ms-a.ms)[min(ids.size-1,rank)];
      for(const k of Object.keys(e))m["inp_"+k]=e[k];
      ms("inp",e.ms);
    }
    if(Object.keys(m).length<2)return;
    const {description:e}=v.transferSize>0&&(v.serverTiming||[]).find(t=>t.name==="edge")||{};
    if(e==="HIT"||e==="MISS")m.edge=e;
    n.sendBeacon(location.origin+"/v/vitals",new Blob([JSON.stringify(m)],{type:"application/json"}));
  }
  addEventListener("pagehide",send);
  d.addEventListener("visibilitychange",()=>d.hidden&&send());
})(this.performance,this.navigator)</script>`.replace(/\n\s*/g, "");

const pageTypes = new Set(["home", "article", "category", "tag", "page", "listicle", "quote", "other"]);
const metrics = ["ttfb_ms", "fcp_ms", "lcp_ms", "inp_ms", "cls"] as const;
type Metric = typeof metrics[number];
type Sample = { page_type: string; edge?: "HIT" | "MISS" } & Partial<Record<Metric, number | null>>
  & Partial<Record<"inp_type" | "inp_target" | "inp_delay" | "inp_proc" | "inp_pres" | "inp_t", unknown>>;
const maxBodyBytes = 1024;

function attributionMs(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 60_000 ? value : null;
}

function validSample(value: unknown): value is Sample {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const sample = value as Record<string, unknown>;
  if (typeof sample.page_type !== "string" || !pageTypes.has(sample.page_type)) return false;
  if (sample.edge !== undefined && sample.edge !== "HIT" && sample.edge !== "MISS") return false;
  let measured = false;
  for (const key of metrics) {
    const n = sample[key];
    if (n == null) continue;
    if (typeof n !== "number" || !Number.isFinite(n) || n < 0 || n > (key === "cls" ? 5 : 60_000)) return false;
    measured = true;
  }
  return measured;
}

async function readSample(request: Request): Promise<Sample | 400 | 413> {
  if (Number(request.headers.get("Content-Length")) > maxBodyBytes) return 413;
  if (!request.body) return 400;
  const reader = request.body.getReader();
  const bytes = new Uint8Array(maxBodyBytes);
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value.byteLength > maxBodyBytes - size) {
        void reader.cancel().catch(() => {});
        return 413;
      }
      bytes.set(value, size);
      size += value.byteLength;
    }
    const parsed: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(bytes.subarray(0, size)));
    return validSample(parsed) ? parsed : 400;
  } catch {
    return 400;
  } finally {
    reader.releaseLock();
  }
}

function deviceFromHeaders(headers: Headers): "mobile" | "tablet" | "desktop" {
  if (headers.get("Sec-CH-UA-Mobile") === "?1") return "mobile";
  const ua = headers.get("User-Agent") ?? "";
  if (/iPad|Tablet/i.test(ua)) return "tablet";
  return /Mobi|Android|iPhone|iPod/i.test(ua) ? "mobile" : "desktop";
}

function sourceFromIp(ip: string | null): string {
  if (!ip) return "unknown";
  if (distinctRemoteAddr(ip) === "IPv4") return ip;
  try {
    const prefix = (convertIPv6ToBinary(ip) >> 64n).toString(16).padStart(16, "0");
    return prefix.match(/.{4}/g)!.join(":");
  } catch {
    return "unknown";
  }
}

export async function handleVitals(
  request: Request, env: Env, ctx: WaitUntilContext | undefined, resolveSiteId: (url: URL) => Promise<string | null>,
): Promise<Response> {
  const url = new URL(request.url);
  const headers = { "Cache-Control": "no-store" };
  if (isAdminHost(url.hostname, env)) return new Response(null, { status: 404, headers });
  if (request.method !== "POST") return new Response(null, { status: 405, headers: { ...headers, Allow: "POST" } });
  const sample = await readSample(request);
  if (typeof sample === "number") return new Response(null, { status: sample, headers });

  let siteId: string | null;
  try {
    siteId = await resolveSiteId(url);
  } catch {
    return new Response(null, { status: 503, headers });
  }
  if (!siteId) return new Response(null, { status: 404, headers });

  const source = sourceFromIp(request.headers.get("CF-Connecting-IP"));
  if (env.VITALS_RATE_LIMITER) {
    try {
      const { success } = await env.VITALS_RATE_LIMITER.limit({ key: source });
      if (!success) return new Response(null, { status: 429, headers });
    } catch {
      console.error("[vitals] rate limiter failed");
    }
  }

  const country = request.cf?.country;
  const device = deviceFromHeaders(request.headers);
  const utcDate = new Date().toISOString().slice(0, 10);
  // A browser-cached navigation can report zero without measuring network TTFB.
  if (sample.ttfb_ms != null && sample.ttfb_ms <= 0) sample.ttfb_ms = null;
  const insert = sha256Hex(`${source}|${utcDate}|${siteId}`).then(hash => {
    const clientKey = hash.slice(0, 16);
    return env.DB.prepare(`INSERT INTO vitals_samples
      (created_at, site_id, page_type, country, ttfb_ms, fcp_ms, lcp_ms, inp_ms, cls, worker_version, device, client_key, edge,
       inp_type, inp_target, inp_delay_ms, inp_proc_ms, inp_pres_ms, inp_t_ms)
      VALUES (unixepoch(), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(siteId, sample.page_type, typeof country === "string" ? country : null,
        ...metrics.map(key => sample[key] ?? null), env.CF_VERSION_METADATA?.id ?? null, device, clientKey, sample.edge ?? null,
        typeof sample.inp_type === "string" && /^[a-z]{1,24}$/.test(sample.inp_type) ? sample.inp_type : null,
        typeof sample.inp_target === "string" && /^[A-Za-z0-9#._: -]{1,80}$/.test(sample.inp_target) ? sample.inp_target : null,
        attributionMs(sample.inp_delay), attributionMs(sample.inp_proc), attributionMs(sample.inp_pres), attributionMs(sample.inp_t)).run();
  }).catch(() => console.error("[vitals] insert failed", siteId));
  if (ctx) ctx.waitUntil(insert);
  else await insert;
  return new Response(null, { status: 204, headers });
}
