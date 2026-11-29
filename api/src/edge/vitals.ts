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
// Each interaction retains [max duration, earliest start, first processingStart, last processingEnd,
// longest individual handler, [event name, selector]]. Keep only scalars when quote steps replace the DOM.
// The six values in m.a follow the same order as the attribution columns in handleVitals.
export const VITALS_BEACON = `<script data-vitals>((p,n)=>{
  if(!p||!n?.sendBeacon)return;
  let d=document,{min:M,max:X}=Math,m={page_type:d.documentElement.dataset.pt},
    z=[],I=new Map,V=!d.hidden||d.prerendering;
  let P,a,l,w=0,L,j=1/0,k=0;
  function o(type,f,r){
    try{
      let O=PerformanceObserver;
      if(O.supportedEntryTypes.includes(type)){
        let o=new O(l=>l.getEntries().forEach(f));
        o.observe({type,buffered:true,durationThreshold:r});
        return z.push(()=>{o.takeRecords().forEach(f);o.disconnect()})
      }
    }catch{}
  }
  o("largest-contentful-paint",e=>L=e.startTime);
  if(o("layout-shift",({hadRecentInput:i,startTime:t,value:v})=>{
    if(!i){
      if(!w||t-l>=1e3||t-a>=5e3){a=t;w=0}
      l=t;w+=v;m.cls=M(5,X(m.cls,w))
    }
  }))m.cls=0;
  function q(t){
    try{
      t=t.closest?.("button,a,input,select,textarea,label,[role],[data-lg-choice]")||t;
      let a=t.getAttributeNames().find(k=>/^data-lg-/.test(k)),c=t.classList;
      return [t.localName+(t.id&&"#"+t.id)+(a?" "+a:""),c[0],c[1]].filter(x=>x).join(".").slice(0,80)
    }catch{}
  }
  function u({interactionId:i,duration:d,name:n,target:x,startTime:t,processingStart:s,processingEnd:f}){
    if(i){
      j=M(j,i);k=X(k,i);
      let [D,T,S,F,H,A]=I.get(i)||[d,t,s,f,-1],h=f-s;
      I.set(i,[X(d,D),M(t,T),M(s,S),X(f,F),X(h,H),H>=h?A:[n,x&&q(x)]])
    }
  }
  o("event",u,16);o("first-input",u);
  function g(){
    if(P)return;
    P=1;z.forEach(f=>f());
    let v=p.getEntriesByType("navigation")[0]||{},b=v.activationStart||0;
    function ms(k,n){if(isFinite(n))m[k+"_ms"]=M(6e4,X(0,n))}
    ms("ttfb",v.responseStart-b);
    if(V){ms("fcp",p.getEntriesByName("first-contentful-paint","paint")[0]?.startTime-b);ms("lcp",L-b)}
    if(I.size){
      let [d,t,s,f,,a]=[...I.values()].sort((a,b)=>b[0]-a[0])[M(I.size-1,Math.floor((p.interactionCount||1+(k-j)/7)/50))];
      ms("inp",d);m.a=[...a,s-t,f-s,t+d-f,t]
    }
    if(Object.keys(m).length>1){
      let e=v.transferSize>0&&v.serverTiming?.find(t=>t.name==="edge")?.description;
      if(e==="HIT"||e==="MISS")m.edge=e;
      n.sendBeacon(location.origin+"/v/vitals",new Blob([JSON.stringify(m)],{type:"application/json"}))
    }
  }
  addEventListener("pagehide",g);
  d.addEventListener("visibilitychange",()=>d.hidden&&g())
})(this.performance,this.navigator)</script>`.replace(/\n\s*/g, "");

const pageTypes = new Set(["home", "article", "category", "tag", "page", "listicle", "quote", "other"]);
const metrics = ["ttfb_ms", "fcp_ms", "lcp_ms", "inp_ms", "cls"] as const;
type Metric = typeof metrics[number];
type Sample = { page_type: string; edge?: "HIT" | "MISS"; a?: unknown } & Partial<Record<Metric, number | null>>
  & Partial<Record<"inp_type" | "inp_target" | "inp_delay" | "inp_proc" | "inp_pres" | "inp_t", unknown>>;
const maxBodyBytes = 1024;

function attributionMs(value: unknown, min = 0, max = 60_000): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max) return null;
  return Math.max(0, value);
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
    // Cached HTML from the previous release still sends named attribution fields.
    const [type, target, delay, processing, presentation, startTime] = Array.isArray(sample.a) ? sample.a : [
      sample.inp_type, sample.inp_target, sample.inp_delay, sample.inp_proc, sample.inp_pres, sample.inp_t,
    ];
    return env.DB.prepare(`INSERT INTO vitals_samples
      (created_at, site_id, page_type, country, ttfb_ms, fcp_ms, lcp_ms, inp_ms, cls, worker_version, device, client_key, edge,
       inp_type, inp_target, inp_delay_ms, inp_proc_ms, inp_pres_ms, inp_t_ms)
      VALUES (unixepoch(), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(siteId, sample.page_type, typeof country === "string" ? country : null,
        ...metrics.map(key => sample[key] ?? null), env.CF_VERSION_METADATA?.id ?? null, device, clientKey, sample.edge ?? null,
        typeof type === "string" && /^[a-z]{1,24}$/.test(type) ? type : null,
        typeof target === "string" && /^[A-Za-z0-9#._: -]{1,80}$/.test(target) ? target : null,
        attributionMs(delay), attributionMs(processing), attributionMs(presentation, -16), attributionMs(startTime, 0, 3_600_000)).run();
  }).catch(() => console.error("[vitals] insert failed", siteId));
  if (ctx) ctx.waitUntil(insert);
  else await insert;
  return new Response(null, { status: 204, headers });
}
